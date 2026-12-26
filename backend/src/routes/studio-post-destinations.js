import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { instagramConfigured, instagramProblem } from '../lib/instagram.js';
import { validate } from '../middleware/validate.js';

const destinationParams = z.object({ destinationId: z.string().uuid() });
const caption = z.string().trim().max(2200);
const version = z.number().int().positive().max(2147483646);
const futureTimestamp = z.iso.datetime({ offset: true })
  .refine((value) => Date.parse(value) > Date.now(), 'Choose a future posting time');
const batchFields = {
  postId: z.string().uuid(),
  destinations: z.array(z.object({
    id: z.string().uuid().transform((id) => id.toLowerCase()), version,
  })).min(2).max(10).refine((items) => new Set(items.map(({ id }) => id)).size === items.length)
};
const batchInput = z.discriminatedUnion('action', [
  z.object({ ...batchFields, action: z.literal('approve') }),
  z.object({ ...batchFields, action: z.literal('schedule'), scheduledAt: futureTimestamp, autoPublish: z.boolean().default(false) })
]);
const createInput = z.object({ postId: z.string().uuid(), accountId: z.string().uuid(), caption });
const actionInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), version, caption }),
  z.object({ action: z.literal('submit'), version }),
  z.object({ action: z.literal('approve'), version }),
  z.object({ action: z.literal('request_changes'), version, note: z.string().trim().min(1).max(1000) }),
  z.object({ action: z.literal('schedule'), version, scheduledAt: futureTimestamp, autoPublish: z.boolean().default(false) }),
  z.object({ action: z.literal('publish_now'), version }),
  z.object({ action: z.literal('cancel_schedule'), version }),
  z.object({ action: z.literal('publish_manually'), version, liveUrl: z.string().trim().max(2048).url().refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Enter a public HTTPS post link') }),
]);

// A post that is being sent to a platform cannot be changed until it finishes or fails.
const idle = "d.publish_state IS DISTINCT FROM 'processing'";
const resetPublishing = 'publish_state = NULL, publish_error = NULL, publish_attempts = 0, publish_next_at = NULL';
const connected = `EXISTS (
  SELECT 1 FROM studio_social_connections s JOIN studio_social_accounts sa ON sa.company_id = s.company_id AND sa.id = s.account_id
  WHERE s.company_id = d.company_id AND s.account_id = d.account_id AND s.status = 'connected' AND sa.platform = 'instagram'
    AND s.provider_config_id IS NOT NULL AND (s.expires_at IS NULL OR s.expires_at > now())
)`;

const actions = {
  edit: { role: 'editor', statuses: ['draft', 'changes_requested'], changes: 'caption = $8' },
  submit: { role: 'editor', statuses: ['draft', 'changes_requested'], changes: "status = 'in_review', reviewed_by = NULL, review_note = NULL" },
  approve: { role: 'approver', statuses: ['in_review'], changes: "status = 'approved', reviewed_by = $3" },
  request_changes: { role: 'approver', statuses: ['in_review'], changes: "status = 'changes_requested', reviewed_by = $3, review_note = $8" },
  schedule: { role: 'publisher', statuses: ['approved'], changes: `scheduled_at = $8::timestamptz, auto_publish = $9::boolean, scheduled_by = $3, ${resetPublishing}`, condition: `$8::timestamptz > clock_timestamp() AND ${idle} AND (NOT $9::boolean OR ${connected})` },
  publish_now: { role: 'publisher', statuses: ['approved'], changes: `scheduled_at = clock_timestamp(), auto_publish = true, scheduled_by = $3, ${resetPublishing}`, condition: `${idle} AND ${connected}` },
  cancel_schedule: { role: 'publisher', statuses: ['approved'], changes: `scheduled_at = NULL, auto_publish = false, ${resetPublishing}`, condition: `d.scheduled_at IS NOT NULL AND ${idle}` },
  publish_manually: { role: 'publisher', statuses: ['approved'], changes: `status = 'published_manually', published_by = $3, published_at = now(), live_url = $8, auto_publish = false, ${resetPublishing}`, condition: idle },
};

const permission = `($4::boolean OR EXISTS (
  SELECT 1 FROM studio_social_account_roles r
  WHERE r.company_id = d.company_id AND r.account_id = d.account_id AND r.user_id = $3 AND r.role = $5
))`;
const canRead = `($3::boolean OR EXISTS (
  SELECT 1 FROM studio_social_account_roles r
  WHERE r.company_id = d.company_id AND r.account_id = d.account_id AND r.user_id = $2
    AND (r.role = 'editor'
      OR (r.role = 'approver' AND d.status <> 'draft')
      OR (r.role = 'publisher' AND d.status IN ('approved', 'published_manually', 'published')))
))`;

function requireEnabledStudio(request, _response, next) {
  if (!request.studio.enabled || !['company_admin', 'user'].includes(request.studio.role)) {
    return next(new AppError(403, 'forbidden', 'This action requires access to an enabled Studio'));
  }
  next();
}

export function addStudioPostDestinationRoutes(router, db) {
  // Catches anything Instagram would refuse while someone is still there to fix it. `target` is company, post or destination,
  // user, administrator, role.
  async function checkAutoPublish(target, column, ids) {
    if (!instagramConfigured()) throw new AppError(503, 'instagram_unconfigured', 'Automatic Instagram posting is not set up on this server yet');
    const { rows } = await db.query(
      `SELECT d.caption, p.media_type, CASE WHEN p.media_type <> 'video/mp4' THEN p.media END AS media, ${connected} AS connected
       FROM studio_post_destinations d JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       WHERE d.company_id = $1 AND d.${column} = $2 AND ${permission} AND d.status = 'approved'
         AND ($6::uuid[] IS NULL OR d.id = ANY($6::uuid[]))`,
      [...target, ids]
    );
    if (rows.some((row) => !row.connected)) throw new AppError(409, 'instagram_not_connected', 'Connect each Instagram account before posting automatically');
    for (const { caption: copy, media_type: mediaType, media } of rows) {
      const problem = await instagramProblem({ caption: copy, mediaType, media });
      if (problem) throw new AppError(400, 'instagram_rejected', problem);
    }
  }

  router.use('/post-destinations', requireEnabledStudio, (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/post-destinations', asyncHandler(async (request, response) => {
    const { rows } = await db.query(
      `SELECT d.id, d.post_id, d.account_id, d.caption, d.status, d.version, d.review_note, d.live_url,
              d.scheduled_at, d.published_at, d.auto_publish, d.publish_state, d.publish_error,
              ($4::boolean AND ${connected}) AS can_auto_publish, p.caption AS source_caption, p.caption_align, p.created_by,
              d.updated_at,
              ($3::boolean OR EXISTS (
                SELECT 1 FROM studio_social_account_roles reviewer
                WHERE reviewer.company_id = d.company_id AND reviewer.account_id = d.account_id
                  AND reviewer.user_id = $2 AND reviewer.role = 'approver'
              )) AS can_approve,
              a.platform, a.display_name, a.handle, p.media_name, p.media_type
       FROM studio_post_destinations d
       JOIN studio_social_accounts a ON a.company_id = d.company_id AND a.id = d.account_id
       JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       WHERE d.company_id = $1 AND ${canRead}
       ORDER BY d.updated_at DESC, d.id DESC`,
      [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', instagramConfigured()]
    );
    response.json({ destinations: rows });
  }));

  router.post('/post-destinations', validate(createInput), asyncHandler(async (request, response) => {
    const { postId, accountId, caption: copy } = request.body;
    const { rows } = await db.query(
      `WITH target AS (
         SELECT a.id FROM studio_social_accounts a
         WHERE a.company_id = $1 AND a.id = $2 AND ($4::boolean OR EXISTS (
           SELECT 1 FROM studio_social_account_roles r
           WHERE r.company_id = a.company_id AND r.account_id = a.id AND r.user_id = $3 AND r.role = 'editor'
         ))
       ), source AS (
         UPDATE studio_posts p SET destination_mode = true
         FROM target t
         WHERE p.company_id = $1 AND p.id = $5 AND (p.created_by = $3 OR $4::boolean)
           AND p.status = 'draft'
         RETURNING p.company_id, p.id, t.id AS account_id
       ), inserted AS (
         INSERT INTO studio_post_destinations (company_id, post_id, account_id, caption)
         SELECT company_id, id, account_id, $6 FROM source
         ON CONFLICT (company_id, post_id, account_id) DO NOTHING
         RETURNING id
       )
       SELECT (SELECT id FROM inserted) AS id, EXISTS (SELECT 1 FROM source) AS eligible`,
      [request.studio.id, accountId, request.auth.sub, request.studio.role === 'company_admin', postId, copy]
    );
    if (!rows[0].eligible) throw notFound('Draft or editable destination account not found');
    if (!rows[0].id) throw new AppError(409, 'destination_exists', 'This draft already has a version for that account');
    response.status(201).json({ id: rows[0].id });
  }));

  router.get('/post-destinations/:destinationId/media', validate(destinationParams, 'params'), asyncHandler(async (request, response) => {
    const { rows: [post] } = await db.query(
      `SELECT p.media, p.media_type
       FROM studio_post_destinations d
       JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       WHERE d.company_id = $1 AND d.id = $4 AND ${canRead}`,
      [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', request.params.destinationId]
    );
    if (!post) throw notFound('Destination media not found');
    response.type(post.media_type).send(post.media);
  }));

  router.patch('/post-destinations/batch', validate(batchInput), asyncHandler(async (request, response) => {
    const { action, postId, destinations, scheduledAt, autoPublish } = request.body;
    const config = actions[action];
    const params = [
      request.studio.id, postId, request.auth.sub, request.studio.role === 'company_admin',
      config.role, JSON.stringify(destinations), config.statuses,
    ];
    if (scheduledAt !== undefined) params.push(scheduledAt, autoPublish);
    if (autoPublish) await checkAutoPublish(params.slice(0, 5), 'post_id', destinations.map(({ id }) => id));
    const { rows } = await db.query(
      `WITH eligible AS MATERIALIZED (
         SELECT d.id FROM studio_post_destinations d
         JOIN jsonb_to_recordset($6::jsonb) AS target(id uuid, version integer)
           ON d.id = target.id AND d.version = target.version
         WHERE d.company_id = $1 AND d.post_id = $2 AND ${permission}
           AND d.status = ANY($7::text[]) AND ${config.condition ?? 'TRUE'}
         ORDER BY d.id FOR UPDATE OF d
       )
       UPDATE studio_post_destinations d SET ${config.changes}, version = version + 1, updated_at = clock_timestamp()
       WHERE d.id IN (SELECT id FROM eligible)
         AND (SELECT count(*) FROM eligible) = jsonb_array_length($6::jsonb)
       RETURNING d.id`,
      params
    );
    if (!rows.length) throw new AppError(409, 'studio_destination_state', 'One or more destinations changed or are unavailable. Refresh and try again.');
    response.json({ ids: rows.map(({ id }) => id) });
  }));

  router.patch('/post-destinations/:destinationId', validate(destinationParams, 'params'), validate(actionInput), asyncHandler(async (request, response) => {
    const { action, version: currentVersion, caption: copy, note, liveUrl, scheduledAt, autoPublish } = request.body;
    const config = actions[action];
    const target = [request.studio.id, request.params.destinationId, request.auth.sub, request.studio.role === 'company_admin', config.role];
    const values = [...target, currentVersion, config.statuses];
    const value = copy ?? note ?? liveUrl ?? scheduledAt;
    if (value !== undefined) values.push(value);
    if (action === 'schedule') values.push(autoPublish);
    if (autoPublish || action === 'publish_now') await checkAutoPublish(target, 'id', null);
    const { rows: [destination] } = await db.query(
      `UPDATE studio_post_destinations d SET ${config.changes}, version = version + 1, updated_at = clock_timestamp()
       WHERE d.company_id = $1 AND d.id = $2 AND ${permission} AND d.version = $6 AND d.status = ANY($7::text[])
         AND ${config.condition ?? 'TRUE'}
       RETURNING d.id`,
      values
    );
    if (destination) return response.json(destination);
    const { rows } = await db.query(
      `SELECT d.id FROM studio_post_destinations d WHERE d.company_id = $1 AND d.id = $2 AND ${permission}`, target
    );
    if (!rows.length) throw notFound('Destination or account permission not found');
    throw new AppError(409, 'studio_destination_state', 'This destination changed. Refresh and try again.');
  }));
}
