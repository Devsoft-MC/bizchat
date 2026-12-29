import { verifyPlan, checkPaidReel } from './studio-review.js';
import { uploadMetaInstagramAdVideo, getMetaAdVideoThumbnail, createPausedInstagramVideoAd, activateReviewedReel } from './meta-ads.js';

// Only a thumbnail lookup can be repeated. An interrupted write requires reconciliation in Meta.
export async function deliverNextAd(db) {
  const {rows:[job]} = await db.query(`WITH due AS (
    SELECT d.id FROM studio_post_destinations d JOIN companies c ON c.id=d.company_id
    JOIN users u ON u.company_id=d.company_id AND u.id=d.reviewed_by AND u.role='company_admin' AND u.status='active'
    WHERE d.ad_next_at<=now() AND c.status='active' AND c.settings->'studioEnabled'='true'::jsonb
      AND d.ad_delivery->>'state' IN ('queued','video')
      AND ((d.review_plan->>'mode'='paid' AND d.status='approved')
        OR (d.review_plan->>'mode'='both' AND d.status='published'))
    ORDER BY d.ad_next_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED
  ) UPDATE studio_post_destinations d SET ad_next_at=NULL,
    ad_delivery=ad_delivery||jsonb_build_object('state','processing','claimedAt',now())
    FROM due WHERE d.id=due.id RETURNING d.*`);
  if (!job) return;
  const {review_plan: plan,ad_delivery: delivery} = job;
  async function record(fields, poll=false) {
    const {rowCount} = await db.query(`UPDATE studio_post_destinations SET ad_delivery=ad_delivery || $2::jsonb,
      ad_next_at=CASE WHEN $3 THEN now()+interval '20 seconds' END, updated_at=now()
      WHERE id=$1 AND ad_delivery->>'state'='processing'`,[job.id,fields,poll]);
    if (!rowCount) throw Error('Delivery claim expired');
  }
  try {
    if (delivery.authorizedBy!==job.reviewed_by || delivery.authorizedMinor!==plan.budgetMinor
      || !delivery.outsideSpecialCategories) throw Error('Authorization mismatch');
    const {token,actor,pageId} = await verifyPlan(db,job.company_id,job.account_id,plan);
    if (actor !== delivery.identity?.actor || pageId !== delivery.identity?.pageId) throw Error('Linked account changed');
    const run = {id:job.id,ad_account_id:plan.account,page_id:pageId,instagram_user_id:actor,video_id:delivery.video_id};
    if (!run.video_id) {
      const {rows:[source]} = await db.query("SELECT media FROM studio_posts WHERE company_id=$1 AND id=$2 AND media_type='video/mp4'",[job.company_id,job.post_id]);
      checkPaidReel(source.media);
      const video_id = await uploadMetaInstagramAdVideo(token,run,source.media);
      return await record({state:'video',video_id,uploadedAt:new Date().toISOString()},true);
    }
    const video = await getMetaAdVideoThumbnail(token,run.video_id);
    if (video.failed || Date.now()-Date.parse(delivery.uploadedAt)>3600000) throw Error('Video processing failed');
    if (!video.thumbnail) return await record({state:'video'},true);
    const start = plan.scheduledAt ? Date.parse(plan.scheduledAt) : Math.ceil(Date.now()/1000)*1000;
    const endsAt = new Date(start+86400000).toISOString();
    if (Date.parse(endsAt)<=Date.now()) throw Error('Schedule expired');
    run.approved_snapshot = {budgetMinor:plan.budgetMinor,locationKey:plan.location.key,locationType:plan.location.type,
      startsAt:new Date(Math.max(start, Math.ceil(Date.now()/1000)*1000)).toISOString(),endsAt};
    await record({endsAt});
    const ids = {};
    await createPausedInstagramVideoAd(token,run,{caption:job.caption,thumbnail:video.thumbnail},async (field,id)=>{
      ids[field]=id;
      await record({[field]:id});
    });
    await activateReviewedReel(token,ids,run.approved_snapshot);
    await record({state:'activated'});
  } catch {
    await record({state:'needs_review'});
  }
}

export function startAdDelivery(db) {
  let busy = false;
  const timer = setInterval(async ()=>{
    if (busy) return;
    busy=true;
    try {
      await db.query(`UPDATE studio_post_destinations SET ad_delivery=ad_delivery||'{"state":"needs_review"}'::jsonb
        WHERE ad_delivery->>'state'='processing' AND (ad_delivery->>'claimedAt')::timestamptz < now()-interval '10 minutes'`);
      await deliverNextAd(db);
    } catch (error) {
      console.error('Studio promotion worker failed',error.message);
    } finally { busy=false; }
  },10000);
  return ()=>clearInterval(timer);
}
