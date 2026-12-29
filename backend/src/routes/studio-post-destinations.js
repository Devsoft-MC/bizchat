import { checkPaidReel, reviewPlan, promotionAccess, verifyPlan } from '../lib/studio-review.js';
import { searchMetaAdsLocations } from '../lib/meta-ads.js';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { instagramConfigured, instagramJpeg, instagramProblem } from '../lib/instagram.js';
import { readReelSource, ReelPreparationError } from '../lib/instagram-reel.js';
import { facebookConfigured } from '../lib/facebook.js';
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
  z.object({ action: z.literal('set_promotion_mode'), version, promotionMode: z.enum(['organic', 'paid']) }),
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
  WHERE s.company_id = d.company_id AND s.account_id = d.account_id AND s.status = 'connected'
    AND (sa.platform = 'instagram' OR (sa.platform = 'facebook' AND d.publish_sent_at IS NULL))
    AND s.provider_config_id IS NOT NULL AND (s.expires_at IS NULL OR s.expires_at > now())
)`;

const actions = {
  edit: { role: 'editor', statuses: ['draft', 'changes_requested'], changes: 'caption = $8' },
  submit: { role: 'editor', statuses: ['draft', 'changes_requested'], changes: "status = 'in_review', reviewed_by = NULL, review_note = NULL" },
  approve: { role: 'approver', statuses: ['in_review'], changes: "status = 'approved', reviewed_by = $3" },
  request_changes: { role: 'approver', statuses: ['in_review'], changes: "status = 'changes_requested', reviewed_by = $3, review_note = $8" },
  set_promotion_mode: { role: 'publisher', statuses: ['approved'], changes: 'promotion_mode = $8', condition: `d.scheduled_at IS NULL AND d.published_at IS NULL AND d.publish_sent_at IS NULL AND d.publish_state IS DISTINCT FROM 'processing'` },
  schedule: { role: 'publisher', statuses: ['approved'], changes: `scheduled_at = $8::timestamptz, auto_publish = $9::boolean, scheduled_by = $3, ${resetPublishing}`, condition: `d.promotion_mode = 'organic' AND $8::timestamptz > clock_timestamp() AND ${idle} AND (NOT $9::boolean OR ${connected})` },
  publish_now: { role: 'publisher', statuses: ['approved'], changes: `scheduled_at = clock_timestamp(), auto_publish = true, scheduled_by = $3, ${resetPublishing}`, condition: `d.promotion_mode = 'organic' AND ${idle} AND ${connected}` },
  cancel_schedule: { role: 'publisher', statuses: ['approved'], changes: `scheduled_at = NULL, auto_publish = false, ${resetPublishing}`, condition: `d.promotion_mode = 'organic' AND d.scheduled_at IS NOT NULL AND ${idle}` },
  publish_manually: { role: 'publisher', statuses: ['approved'], changes: `status = 'published_manually', published_by = $3, published_at = now(), live_url = $8, auto_publish = false, ${resetPublishing}`, condition: `d.promotion_mode = 'organic' AND ${idle}` },
};

const permission = `($4::boolean OR EXISTS (
  SELECT 1 FROM studio_social_account_roles r
  WHERE r.company_id = d.company_id AND r.account_id = d.account_id AND r.user_id = $3 AND (r.role = $5 OR ($5='publisher' AND r.role='approver' AND d.review_plan IS NOT NULL))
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
  // Validate the media and connection before a publisher can save an automatic schedule.
  async function checkAutoPublish(target, column, ids, reviewing = false, revisedCaption) {
    const { rows } = await db.query(
      `SELECT d.post_id, d.caption, p.media_type, a.platform, d.publish_sent_at, (r.media IS NOT NULL) AS reel_ready,
              r.error AS reel_error, ${connected} AS connected
       FROM studio_post_destinations d JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       JOIN studio_social_accounts a ON a.company_id = d.company_id AND a.id = d.account_id
       LEFT JOIN studio_reel_preparations r ON r.company_id = p.company_id AND r.post_id = p.id
       WHERE d.company_id = $1 AND d.${column} = $2 AND ${permission} AND d.status = '${reviewing ? "in_review" : "approved"}'
         AND ($6::uuid[] IS NULL OR d.id = ANY($6::uuid[]))`,
      [...target, ids]
    );
    // Both the individual and batch routes operate on one source post.
    let media;
    for (const row of rows) {
      const { platform, caption: copy, media_type: mediaType } = row;
      const label = platform === 'facebook' ? 'Facebook' : 'Instagram';
      if (!['facebook', 'instagram'].includes(platform)) throw new AppError(400, 'unsupported_destination', 'This platform currently supports manual posting only.');
      if (!(platform === 'facebook' ? facebookConfigured() : instagramConfigured())) {
        throw new AppError(503, `${platform}_unconfigured`, `Automatic ${label} posting is not set up on this server yet`);
      }
      if (platform === 'facebook' && row.publish_sent_at) {
        throw new AppError(409, 'facebook_publish_unconfirmed', 'Check the Facebook Page before posting again. Facebook may already have received the photo.');
      }
      if (!row.connected) throw new AppError(409, `${platform}_not_connected`, `Connect the ${label} account before posting automatically`);
      if (row.reel_error) throw new AppError(400, 'instagram_rejected', row.reel_error);
      if (!media && (mediaType !== 'video/mp4' || (platform === 'instagram' && !row.reel_ready))) {
        const { rows: [source] } = await db.query('SELECT media FROM studio_posts WHERE company_id = $1 AND id = $2', [target[0], row.post_id]);
        if (!source) throw notFound('Studio post not found');
        media = source.media;
      }
      if (platform === 'instagram') {
        if (mediaType === 'video/mp4' && !row.reel_ready) {
          try {
            readReelSource(media);
          } catch (error) {
            if (!(error instanceof ReelPreparationError)) throw error;
            throw new AppError(400, 'instagram_rejected', error.message);
          }
        }
        const problem = await instagramProblem({ caption: revisedCaption ?? copy, mediaType, media });
        if (problem) throw new AppError(400, 'instagram_rejected', problem);
      } else {
        if (mediaType === 'video/mp4') throw new AppError(400, 'facebook_rejected', 'Facebook automatic posting currently supports photos. Post videos manually.');
        const photo = await instagramJpeg(media).catch(() => null);
        if (!photo || photo.length > 10_000_000) throw new AppError(400, 'facebook_rejected', 'Upload a readable photo that is under 10 MB after conversion.');
      }
    }
  }

  router.use('/post-destinations', requireEnabledStudio, (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.post('/post-destinations/promotion-options', validate(z.object({
    accountId: z.string().uuid(), countryCode: z.string().regex(/^[A-Z]{2}$/),
    query: z.string().trim().min(2).max(80),
  })), asyncHandler(async (request, response) => {
    const {accountId, countryCode, query} = request.body;
    const company = request.studio.id;
    if (request.studio.role !== 'company_admin') {
      const {rowCount} = await db.query(`SELECT 1 FROM studio_social_account_roles WHERE company_id=$1
        AND account_id=$2 AND user_id=$3 AND role IN ('editor','approver')`, [company,accountId,request.auth.sub]);
      if (!rowCount) throw notFound('Account unavailable');
    }
    const {rows, token, minimum} = await promotionAccess(db,company,accountId);
    const locations = await searchMetaAdsLocations(token,{countryCode,query});
    response.json({locations, account:rows[0].ad_account_id, currency:rows[0].currency, budgetMinor:minimum,
      pages:rows.map(row=>({id:row.page,name:row.display_name}))});
  }));

  const decision = z.object({
    action:z.enum(['submit','approve']), version, caption, plan:reviewPlan,
    manual:z.literal(true).optional(), authorizeMinor:z.number().int().positive().optional(), outsideSpecialCategories:z.literal(true).optional(),
  }).strict();
  router.post('/post-destinations/:destinationId/review', validate(destinationParams,'params'), validate(decision),
    asyncHandler(async (request,response)=>{
      const {action,version,caption,plan,authorizeMinor,outsideSpecialCategories} = request.body;
      const approving = action==='approve';
      const admin = request.studio.role==='company_admin';
      const paid = plan.mode!=='organic';
      const organic = plan.mode!=='paid';
      const target = [request.studio.id,request.params.destinationId,request.auth.sub,admin,approving?'approver':'editor'];
      const condition = `d.company_id=$1 AND d.id=$2 AND ${permission} AND d.version=$6 AND d.review_plan->>'storyId' IS NULL AND d.ad_delivery IS NULL
        AND d.status IN (${approving ? "'in_review'" : "'draft','changes_requested'"})`;
      const {rows:[item]} = await db.query(`SELECT d.post_id,d.account_id,a.platform,p.media_type
        FROM studio_post_destinations d JOIN studio_posts p ON p.id=d.post_id
        JOIN studio_social_accounts a ON a.id=d.account_id WHERE ${condition}`,[...target,version]);
      const changed = new AppError(409,'review_changed','Refresh the post and check your account permissions.');
      if (!item) throw changed;
      if (plan.scheduledAt && Date.parse(plan.scheduledAt)<=Date.now())
        throw new AppError(400,'past_schedule','Choose a future time or publish now.');
      if (paid && (item.platform!=='instagram'||item.media_type!=='video/mp4'))
        throw new AppError(400,'unsupported_ad','Automatic promotion requires an Instagram Reel.');
      let identity;
      if (approving && paid) {
        if (!admin || authorizeMinor!==plan.budgetMinor || !outsideSpecialCategories)
          throw new AppError(403,'spend_required','An administrator must authorize this exact budget and confirm the ad category.');
        const { rows: [source] } = await db.query('SELECT media FROM studio_posts WHERE company_id=$1 AND id=$2', [target[0], item.post_id]);
        if (!source) throw changed;
        checkPaidReel(source.media);
        const { actor, pageId } = await verifyPlan(db,target[0],item.account_id,plan);
        identity = { actor, pageId };
      }
      const manual = request.body.manual === true;
      if (manual && (paid || !approving || plan.scheduledAt)) throw new AppError(400,'manual_post','Manual approval requires an unscheduled organic post.');
      if (approving && organic && !manual) await checkAutoPublish(target,'id',null,true,caption);
      const {rows:[result]} = await db.query(`UPDATE studio_post_destinations d SET
        caption=$7,review_plan=$8,version=version+1,updated_at=clock_timestamp(),review_note=NULL,
        status=${approving?"'approved'":"'in_review'"},reviewed_by=${approving?'$3':'NULL'},
        promotion_mode=${organic?"'organic'":"'paid'"},
        scheduled_at=CASE WHEN $9 THEN COALESCE($10::timestamptz,now()) END,
        scheduled_by=CASE WHEN $9 THEN $3 END,auto_publish=$9 AND $11,
        ad_delivery=CASE WHEN $12 THEN jsonb_build_object('state','queued','authorizedAt',now(),
          'authorizedBy',$3::uuid,'authorizedMinor',$13::bigint,'outsideSpecialCategories',true,'identity',$14::jsonb) END,
        ad_next_at=CASE WHEN $12 THEN now() END
        WHERE ${condition} AND ($10::timestamptz IS NULL OR $10>now()) RETURNING id`,
        [...target,version,caption,plan,approving&&!manual,plan.scheduledAt,organic,approving&&paid,authorizeMinor??null,identity??null]);
      if (!result) throw changed;
      response.json(result);
    }));

  router.get('/post-destinations', asyncHandler(async (request, response) => {
    const { rows } = await db.query(
      `SELECT d.id, d.post_id, d.account_id, d.caption, d.status, d.version, d.review_note, d.live_url, d.promotion_mode, d.review_plan, d.ad_delivery,
              EXISTS (SELECT 1 FROM studio_paid_promotion_runs pr
                      WHERE pr.company_id=d.company_id AND pr.destination_id=d.id AND pr.ad_id IS NOT NULL) AS has_meta_ad,
              d.scheduled_at, d.published_at, d.auto_publish, d.publish_state, d.publish_error, d.publish_next_at,
              (d.publish_container_id IS NOT NULL) AS media_prepared, (d.publish_sent_at IS NOT NULL) AS publish_sent,
              CASE WHEN a.platform = 'instagram' AND p.media_type = 'video/mp4' AND d.review_plan->>'storyId' IS NULL THEN
                CASE WHEN r.media IS NOT NULL THEN 'ready' WHEN r.error IS NOT NULL THEN 'failed'
                  WHEN r.lease_until > clock_timestamp() THEN 'preparing'
                  WHEN d.status IN ('in_review', 'approved') THEN 'queued' END
              END AS reel_preparation, r.error AS reel_error,
              ((a.platform = 'instagram' AND $4::boolean OR a.platform = 'facebook' AND $5::boolean AND (d.review_plan->>'storyId' IS NOT NULL OR p.media_type <> 'video/mp4'))
                AND ${connected}) AS can_auto_publish, p.caption AS source_caption, p.caption_align, p.created_by,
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
       LEFT JOIN studio_reel_preparations r ON r.company_id = p.company_id AND r.post_id = p.id AND a.platform = 'instagram'
       WHERE d.company_id = $1 AND ${canRead}
       ORDER BY d.updated_at DESC, d.id DESC`,
      [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', instagramConfigured(), facebookConfigured()]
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
           AND p.status = 'draft' AND NOT EXISTS (SELECT 1 FROM studio_post_destinations sd
             WHERE sd.post_id=p.id AND sd.review_plan->>'storyId' IS NOT NULL)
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
    if (!rows[0].eligible) throw notFound('Draft or editable social account not found');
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
    if (!post) throw notFound('Post media not found');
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
           AND d.status = ANY($7::text[]) AND d.review_plan->>'storyId' IS NULL AND d.ad_delivery IS NULL AND ${['approve','submit','set_promotion_mode'].includes(action) ? 'd.review_plan IS NULL' : 'TRUE'} AND ${config.condition ?? 'TRUE'}
         ORDER BY d.id FOR UPDATE OF d
       )
       UPDATE studio_post_destinations d SET ${config.changes}, version = version + 1, updated_at = clock_timestamp()
       WHERE d.id IN (SELECT id FROM eligible)
         AND (SELECT count(*) FROM eligible) = jsonb_array_length($6::jsonb)
       RETURNING d.id`,
      params
    );
    if (!rows.length) throw new AppError(409, 'studio_destination_state', 'One or more posts changed or are unavailable. Refresh and try again.');
    response.json({ ids: rows.map(({ id }) => id) });
  }));

  router.patch('/post-destinations/:destinationId', validate(destinationParams, 'params'), validate(actionInput), asyncHandler(async (request, response) => {
    const { action, version: currentVersion, caption: copy, note, liveUrl, scheduledAt, autoPublish, promotionMode } = request.body;
    const config = actions[action];
    const target = [request.studio.id, request.params.destinationId, request.auth.sub, request.studio.role === 'company_admin', config.role];
    const values = [...target, currentVersion, config.statuses];
    const value = copy ?? note ?? liveUrl ?? scheduledAt ?? promotionMode;
    if (value !== undefined) values.push(value);
    if (action === 'schedule') values.push(autoPublish);
    if (autoPublish || action === 'publish_now') await checkAutoPublish(target, 'id', null);
    const { rows: [destination] } = await db.query(
      `UPDATE studio_post_destinations d SET ${config.changes}, version = version + 1, updated_at = clock_timestamp()
       WHERE d.company_id = $1 AND d.id = $2 AND ${permission} AND d.version = $6 AND d.status = ANY($7::text[])
         AND d.review_plan->>'storyId' IS NULL AND d.ad_delivery IS NULL AND ${['approve','submit','set_promotion_mode'].includes(action) ? 'd.review_plan IS NULL' : 'TRUE'} AND ${config.condition ?? 'TRUE'}
       RETURNING d.id`,
      values
    );
    if (destination) return response.json(destination);
    const { rows } = await db.query(
      `SELECT d.id FROM studio_post_destinations d WHERE d.company_id = $1 AND d.id = $2 AND ${permission}`, target
    );
    if (!rows.length) throw notFound('Post or account permission not found');
    throw new AppError(409, 'studio_destination_state', 'This post changed. Refresh and try again.');
  }));
}
