import { addStoryRoutes } from './studio-stories.js';
import { reviewPlan } from '../lib/studio-review.js';
import express from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';

const maxMediaBytes = 25 * 1024 * 1024;
const parseUpload = express.raw({ type: 'multipart/form-data', limit: maxMediaBytes + 160 * 1024, inflate: false });
const captionInput = z.object({
  caption: z.string().trim().max(2200),
  align: z.enum(['left', 'center', 'right', 'justify']).nullable()
});
const postParams = z.object({ postId: z.string().uuid() });
const cursorInput = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  beforeId: z.string().uuid().optional(),
  view: z.literal('create').optional()
})
  .refine(({ before, beforeId }) => Boolean(before) === Boolean(beforeId), 'Both pagination fields are required');
const postVersion = z.string().datetime({ offset: true });
const removeDraftInput = z.object({ version: postVersion });
const draftDestination = "review_plan->>'storyId' IS NULL AND status IN ('draft', 'changes_requested') AND scheduled_at IS NULL AND published_at IS NULL AND publish_state IS NULL";
const destinationBatch = z.object({
  destinations: z.array(z.object({
    accountId: z.string().uuid().transform((id) => id.toLowerCase()),
    plan: reviewPlan.optional(), caption: z.string().trim().max(2200)
  })).min(1).max(10).refine((items) => new Set(items.map(({ accountId }) => accountId)).size === items.length),
  submit: z.boolean(),
  version: postVersion.optional()
});
const reviewInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approved'), version: postVersion }),
  z.object({ decision: z.literal('changes_requested'), version: postVersion, note: z.string().trim().min(1).max(1000) })
]);
const fields = `id, created_by, caption, caption_align, media_name, media_type, status, review_note, destination_mode,
  created_at, updated_at, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time`;

function requireStudioRole(...roles) {
  return (request, _response, next) => {
    const actor = request.studio;
    if (!actor.enabled || !(actor.role === 'company_admin' || roles.some((role) => actor.roles.includes(role)))) {
      return next(new AppError(403, 'forbidden', 'This action requires Studio access and the appropriate role'));
    }
    next();
  };
}

function receiveUpload(request, response, next) {
  parseUpload(request, response, (error) => {
    if (error?.type === 'entity.too.large') return next(new AppError(413, 'file_too_large', 'Choose a file up to 25 MB'));
    if (error?.status && error.status < 500) return next(new AppError(400, 'invalid_upload', 'The upload could not be read'));
    next(error);
  });
}

function mediaType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  return null;
}

async function readDraftUpload(request, { fileRequired }) {
  let form;
  try {
    form = await new Response(request.body, { headers: { 'Content-Type': request.get('Content-Type') || '' } }).formData();
  } catch {
    throw new AppError(400, 'invalid_upload', 'Choose a file to upload with your caption');
  }
  const parsed = captionInput.safeParse({ caption: form.get('caption'), align: form.get('captionAlign') });
  if (!parsed.success) throw new AppError(400, 'invalid_caption', 'Caption must be 2,200 characters or fewer, with a valid alignment');
  let batch;
  if (form.has('destinationBatch')) {
    try {
      const values = form.getAll('destinationBatch');
      if (values.length !== 1 || typeof values[0] !== 'string') throw new Error('Invalid destination field');
      batch = destinationBatch.parse(JSON.parse(values[0]));
      if (!fileRequired && !batch.version) throw new Error('Draft version required');
    } catch {
      throw new AppError(400, 'invalid_destinations', 'Choose up to 10 distinct accounts and captions of 2,200 characters or fewer.');
    }
  }
  const files = form.getAll('media');
  if (files.length === 0 && !fileRequired) return { ...parsed.data, batch };
  const file = files[0];
  if (files.length !== 1 || !file || typeof file === 'string' || !file.size) {
    throw new AppError(400, 'invalid_upload', 'Choose one JPEG photo, PNG photo, or MP4 video');
  }
  if (file.size > maxMediaBytes) throw new AppError(413, 'file_too_large', 'Choose a file up to 25 MB');
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = mediaType(bytes);
  if (!type) throw new AppError(400, 'invalid_media', 'Choose a JPEG photo, PNG photo, or MP4 video');
  const name = file.name.split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 180) || 'Studio media';
  return { ...parsed.data, bytes, type, name, batch };
}

async function saveWithDestinations(db, request, upload) {
  const { caption, align, bytes, type, name, batch } = upload;
  const id = request.params.postId;
  const eligible = '(SELECT count(*) FROM targets) = jsonb_array_length($7::jsonb)';
  const source = id
    ? `UPDATE studio_posts SET caption = $3, caption_align = COALESCE($10, caption_align), media = COALESCE($4::bytea, media), media_type = COALESCE($5, media_type),
         media_name = COALESCE($6, media_name), destination_mode = true, status = 'draft',
         review_note = NULL, reviewed_by = NULL, updated_at = clock_timestamp()
       WHERE company_id = $1 AND id = $11 AND (created_by = $2 OR $9::boolean) AND NOT destination_mode
         AND status IN ('draft', 'changes_requested') AND updated_at = $12::timestamptz AND ${eligible}
       RETURNING ${fields}`
    : `INSERT INTO studio_posts (company_id, created_by, caption, media, media_type, media_name, destination_mode, caption_align)
       SELECT $1, $2, $3, $4, $5, $6, true, COALESCE($10, 'left') WHERE ${eligible}
       RETURNING ${fields}`;
  const params = [
    request.studio.id, request.auth.sub, caption, bytes ?? null, type ?? null, name ?? null,
    JSON.stringify(batch.destinations), batch.submit ? 'in_review' : 'draft', request.studio.role === 'company_admin', align,
  ];
  if (id) params.push(id, batch.version);
  const { rows: [result] } = await db.query(
    `WITH targets AS (
       SELECT a.id, input.caption, input.plan FROM jsonb_to_recordset($7::jsonb) AS input("accountId" uuid, caption text, plan jsonb)
       JOIN studio_social_accounts a ON a.id = input."accountId" AND a.company_id = $1
       WHERE $9::boolean OR EXISTS (
         SELECT 1 FROM studio_social_account_roles r
         WHERE r.company_id = a.company_id AND r.account_id = a.id AND r.user_id = $2 AND r.role = 'editor'
       )
     ), source AS (${source}), destinations AS (
       INSERT INTO studio_post_destinations (company_id, post_id, account_id, caption, status, review_plan)
       SELECT $1, source.id, targets.id, targets.caption, $8, targets.plan FROM source CROSS JOIN targets
     )
     SELECT ${eligible} AS eligible, (SELECT row_to_json(source) FROM source) AS post`,
    params
  );
  if (!result.eligible) throw new AppError(403, 'destination_forbidden', 'You no longer have editor access to every selected account.');
  if (!result.post) throw new AppError(409, 'studio_post_state', 'This draft changed. Reopen it before saving posts for the selected accounts.');
  return result.post;
}

export function addStudioPostRoutes(router, db) {
  const canRead = requireStudioRole('editor', 'approver');
  const canEdit = requireStudioRole('editor');
  addStoryRoutes(router, db, {canEdit, receiveUpload, mediaType});
  const canReview = requireStudioRole('approver');
  const postId = validate(postParams, 'params');

  router.use('/posts', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/posts', canRead, asyncHandler(async (request, response) => {
    const cursor = cursorInput.safeParse(request.query);
    if (!cursor.success) throw new AppError(400, 'invalid_cursor', 'Invalid Studio posts page');
    const { before, beforeId, view } = cursor.data;
    const { rows } = await db.query(
      `SELECT ${fields}, NOT EXISTS (
         SELECT 1 FROM studio_post_destinations d WHERE d.company_id = studio_posts.company_id
           AND d.post_id = studio_posts.id AND NOT (${draftDestination})
       ) AS draft_destinations_only FROM studio_posts WHERE company_id = $1
         AND NOT EXISTS (SELECT 1 FROM studio_post_destinations sd WHERE sd.post_id=studio_posts.id AND sd.review_plan->>'storyId' IS NOT NULL)
         AND (NOT destination_mode OR created_by = $4 OR $5::boolean)
         AND NOT ($6::boolean AND destination_mode
           AND EXISTS (SELECT 1 FROM studio_post_destinations d
             WHERE d.company_id = studio_posts.company_id AND d.post_id = studio_posts.id)
           AND NOT EXISTS (SELECT 1 FROM studio_post_destinations d
             WHERE d.company_id = studio_posts.company_id AND d.post_id = studio_posts.id
               AND d.status NOT IN ('published', 'published_manually')))
         AND ($2::timestamptz IS NULL OR (updated_at, id) < ($2::timestamptz, $3::uuid))
       ORDER BY updated_at DESC, id DESC LIMIT 21`,
      [request.studio.id, before ?? null, beforeId ?? null, request.auth.sub, request.studio.role === 'company_admin', view === 'create']
    );
    response.json({ posts: rows.slice(0, 20), hasMore: rows.length > 20 });
  }));

  router.post('/posts', canEdit, receiveUpload, asyncHandler(async (request, response) => {
    const upload = await readDraftUpload(request, { fileRequired: true });
    if (upload.batch) return response.status(201).json({ post: await saveWithDestinations(db, request, upload) });
    const { caption, align, bytes, type, name } = upload;
    const { rows: [post] } = await db.query(
      `INSERT INTO studio_posts (company_id, created_by, caption, media, media_type, media_name, caption_align)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 'left')) RETURNING ${fields}`,
      [request.studio.id, request.auth.sub, caption, bytes, type, name, align]
    );
    response.status(201).json({ post });
  }));

  router.get('/posts/:postId/media', canRead, postId, asyncHandler(async (request, response) => {
    const { rows: [post] } = await db.query(
      `SELECT media, media_type FROM studio_posts WHERE company_id = $1 AND id = $2
       AND (NOT destination_mode OR created_by = $3 OR $4::boolean)`,
      [request.studio.id, request.params.postId, request.auth.sub, request.studio.role === 'company_admin']
    );
    if (!post) throw notFound('Studio post not found');
    response.type(post.media_type).send(post.media);
  }));

  async function transition(request, response, statement, values) {
    const target = [request.studio.id, request.params.postId];
    const { rows: [post] } = await db.query(
      `UPDATE studio_posts SET ${statement} WHERE company_id = $1 AND id = $2 AND NOT destination_mode AND ${values.condition} RETURNING ${fields}`,
      [...target, ...values.params]
    );
    if (post) return response.json({ post });
    const existing = await db.query(
      'SELECT id FROM studio_posts WHERE company_id = $1 AND id = $2 AND (NOT destination_mode OR created_by = $3 OR $4::boolean)',
      [...target, request.auth.sub, request.studio.role === 'company_admin']
    );
    if (!existing.rows.length) throw notFound('Studio post not found');
    throw new AppError(409, 'studio_post_state', 'This post can no longer be changed this way. Reload Studio posts and try again.');
  }

  const editable = "status IN ('draft', 'changes_requested') AND (created_by = $3 OR $4::boolean)";

  router.delete('/posts/:postId', canEdit, postId, validate(removeDraftInput), asyncHandler(async (request, response) => {
    const target = [request.studio.id, request.params.postId, request.auth.sub, request.studio.role === 'company_admin', request.body.version];
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [post] } = await client.query(
        `SELECT ${editable} AND updated_at = $5::timestamptz AS removable
         FROM studio_posts WHERE company_id = $1 AND id = $2 AND (created_by = $3 OR $4::boolean) FOR UPDATE`, target
      );
      if (!post) throw notFound('Studio post not found');
      if (!post.removable) throw new AppError(409, 'studio_post_state', 'This draft changed or is no longer a draft. Refresh Studio posts and try again.');

      // Lock destinations so approval or submission cannot race with the cascading delete.
      const { rows: destinations } = await client.query(
        `SELECT (${draftDestination}) AS removable FROM studio_post_destinations
         WHERE company_id = $1 AND post_id = $2 ORDER BY id FOR UPDATE`, target.slice(0, 2)
      );
      if (destinations.some(({ removable }) => !removable)) {
        throw new AppError(409, 'studio_destination_state', 'A version is already in review, approved, scheduled, or published.');
      }
      await client.query('DELETE FROM studio_posts WHERE company_id = $1 AND id = $2', target.slice(0, 2));
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    response.status(204).end();
  }));

  router.put('/posts/:postId', canEdit, postId, receiveUpload, asyncHandler(async (request, response) => {
    const upload = await readDraftUpload(request, { fileRequired: false });
    if (upload.batch) return response.json({ post: await saveWithDestinations(db, request, upload) });
    const { caption, align, bytes, type, name } = upload;
    await transition(request, response,
      `caption = $5, media = COALESCE($6::bytea, media), media_type = COALESCE($7, media_type),
       media_name = COALESCE($8, media_name), caption_align = COALESCE($9, caption_align), updated_at = clock_timestamp()`, {
        condition: editable, params: [request.auth.sub, request.studio.role === 'company_admin', caption, bytes ?? null, type ?? null, name ?? null, align]
      });
  }));

  router.post('/posts/:postId/submit', canEdit, postId, asyncHandler(async (request, response) => {
    await transition(request, response, "status = 'in_review', reviewed_by = NULL, review_note = NULL, updated_at = clock_timestamp()", {
      condition: editable, params: [request.auth.sub, request.studio.role === 'company_admin']
    });
  }));

  router.post('/posts/:postId/review', canReview, postId, validate(reviewInput), asyncHandler(async (request, response) => {
    const { decision, note, version } = request.body;
    await transition(request, response, 'status = $3, reviewed_by = $4, review_note = $5, updated_at = clock_timestamp()', {
      condition: "status = 'in_review' AND updated_at = $6::timestamptz", params: [decision, request.auth.sub, note ?? null, version]
    });
  }));
}
