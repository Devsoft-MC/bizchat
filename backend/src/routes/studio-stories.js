import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, notFound } from '../lib/errors.js';
import { asyncHandler } from '../lib/async-handler.js';
import { validate } from '../middleware/validate.js';
import { instagramConfigured, instagramJpeg } from '../lib/instagram.js';
import { facebookConfigured } from '../lib/facebook.js';
import { inspectInstagramReel } from '../lib/instagram-reel.js';

const times = z.array(z.iso.datetime({offset:true}).nullable()).min(1).max(10);
const submission = z.object({
  accounts: z.array(z.uuid()).min(1).max(10), times, draft: z.boolean(),
}).strict();
const decision = z.object({
  action: z.enum(['submit','approve','changes','cancel']), times,
  versions: z.array(z.number().int().positive()).min(1).max(10),
  note: z.string().trim().max(1000).optional(),
}).strict();
const invalid = message => new AppError(400,'invalid_story',message);
function checkTimes(values) {
  const now = Date.now();
  let previous = 0;
  for (const value of values) {
    const at = value ? Date.parse(value) : now;
    if (value && at <= now) throw invalid('Choose future times or select On approval.');
    if (at < previous) throw invalid('Schedule stories in the order shown.');
    previous = at;
  }
}

async function transaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function accountsFor(client, req, ids, role, connected) {
  const {rows} = await client.query(
    `SELECT a.id,a.platform,s.provider_user_id,
       (s.status='connected' AND s.provider_config_id IS NOT NULL AND (s.expires_at IS NULL OR s.expires_at>now())) AS ready
     FROM studio_social_accounts a LEFT JOIN studio_social_connections s
       ON s.company_id=a.company_id AND s.account_id=a.id
     WHERE a.company_id=$1 AND a.id=ANY($2::uuid[]) AND a.platform IN ('instagram','facebook')
       AND ($3 OR EXISTS (SELECT 1 FROM studio_social_account_roles r WHERE r.company_id=a.company_id
         AND r.account_id=a.id AND r.user_id=$4 AND r.role=$5)) FOR SHARE OF a`,
    [req.studio.id, ids, req.studio.role==='company_admin', req.auth.sub, role]);
  if (rows.length !== ids.length) throw notFound('Check your Instagram or Facebook account permissions.');
  if (connected && rows.some(a => !a.ready || !(a.platform==='instagram' ? instagramConfigured() : facebookConfigured())))
    throw new AppError(409,'story_connection','Connect each selected Instagram business account or Facebook Page first.');
  return rows;
}

async function checkMedia(bytes, type) {
  if (!type) throw invalid('Use JPEG, PNG or H.264 MP4 files.');
  if (type === 'video/mp4') {
    let info;
    try { info = inspectInstagramReel(bytes); } catch { throw invalid('Unreadable MP4 file.'); }
    if (!info.duration || info.duration < 3 || info.duration > 60 || !info.tracks.some(t =>
      t.kind==='vide' && t.codecs.length && t.codecs.every(c=>['avc1','avc3'].includes(c))))
      throw invalid('Choose an H.264 MP4 between 3 and 60 seconds.');
  } else {
    const photo = await instagramJpeg(bytes).catch(()=>null);
    if (!photo || photo.length > 8_000_000) throw invalid('Use a readable photo under 8 MB after JPEG conversion.');
  }
}

export function addStoryRoutes(router, db, {canEdit, receiveUpload, mediaType}) {
  router.post('/stories',canEdit,receiveUpload,asyncHandler(async(req,res)=>{
    let files, plan;
    try {
      const form = await new Response(req.body,{headers:{'Content-Type':req.get('Content-Type')}}).formData();
      plan = submission.parse(JSON.parse(form.get('plan')));
      files = form.getAll('media');
      if (files.length !== plan.times.length || files.some(f=>!f.size) ||
          files.reduce((n,f)=>n+f.size,0)>25*1024*1024) throw Error();
    } catch { throw invalid('Select accounts and 1–10 stories, up to 25 MB total.'); }
    checkTimes(plan.times);
    const media = [];
    for (const file of files) {
      const bytes = Buffer.from(await file.arrayBuffer());
      const type = mediaType(bytes);
      await checkMedia(bytes,type);
      media.push({bytes,type,name:file.name.split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g,'').slice(0,180)||'Story'});
    }
    const groups = await transaction(db,async client=>{
      const accounts = await accountsFor(client,req,plan.accounts,'editor',!plan.draft);
      const groups = accounts.map(a=>({id:randomUUID(),account:a.id}));
      for (const [index,file] of media.entries()) {
        const label = 'Story '+(index+1)+' of '+media.length;
        const {rows:[post]} = await client.query(`INSERT INTO studio_posts
          (company_id,created_by,caption,media,media_type,media_name,destination_mode)
          VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id`,
          [req.studio.id,req.auth.sub,label,file.bytes,file.type,file.name]);
        for (const group of groups) {
          const review = {mode:'organic',storyId:group.id,position:index,count:media.length,scheduledAt:plan.times[index]};
          await client.query(`INSERT INTO studio_post_destinations
            (company_id,post_id,account_id,caption,status,review_plan) VALUES ($1,$2,$3,$4,$5,$6)`,
            [req.studio.id,post.id,group.account,label,plan.draft?'draft':'in_review',review]);
        }
      }
      return groups;
    });
    res.status(201).json({groups});
  }));

  router.post('/stories/:id',validate(z.object({id:z.uuid()}),'params'),validate(decision),asyncHandler(async(req,res)=>{
    if (!req.studio.enabled || !['company_admin','user'].includes(req.studio.role)) throw notFound('Story unavailable.');
    const {action,times,versions,note} = req.body;
    const approve = action==='approve';
    if (approve || action==='submit') checkTimes(times);
    if (action==='changes' && !note) throw invalid('Add a review note.');
    await transaction(db,async client=>{
      const {rows} = await client.query(`SELECT id,account_id,status,version,review_plan,publish_state,publish_sent_at
        FROM studio_post_destinations WHERE company_id=$1 AND review_plan->>'storyId'=$2
        ORDER BY (review_plan->>'position')::int FOR UPDATE`,[req.studio.id,req.params.id]);
      if (!rows.length) throw notFound('Story unavailable.');
      const [account] = await accountsFor(client,req,[rows[0].account_id],action==='submit'?'editor':'approver',approve || action==='submit');
      const allowed = action==='submit'?['draft','changes_requested']:action==='cancel'?['approved']:['in_review'];
      if (rows.length!==versions.length || rows.length!==times.length || rows.some((r,i)=>r.version!==versions[i]
        || r.account_id!==account.id || !allowed.includes(r.status) || r.review_plan.count!==rows.length ||
        r.review_plan.position!==i || r.publish_state==='processing' || r.publish_sent_at))
        throw new AppError(409,'story_changed','This Story set changed or publishing has started. Refresh before continuing.');
      const status = {submit:'in_review',approve:'approved',changes:'changes_requested',cancel:'in_review'}[action];
      for (const [i,row] of rows.entries()) {
        const plan = {...row.review_plan,scheduledAt:times[i],providerId:approve?account.provider_user_id:null};
        await client.query(`UPDATE studio_post_destinations SET status=$2,review_plan=$3,version=version+1,
          reviewed_by=$4,review_note=$5,auto_publish=$6,scheduled_by=$7,
          scheduled_at=CASE WHEN $6 THEN COALESCE($8::timestamptz,now()) END,
          publish_container_id=NULL,publish_container_at=NULL,publish_attempts=0,publish_state=NULL,
          publish_error=NULL,publish_next_at=NULL,updated_at=now() WHERE id=$1`,
          [row.id,status,plan,action==='submit'?null:req.auth.sub,action==='changes'?note:null,approve,
            approve?req.auth.sub:null,times[i]]);
      }
    });
    res.json({id:req.params.id});
  }));
}
