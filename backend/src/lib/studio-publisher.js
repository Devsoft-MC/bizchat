import {
  containerStatus, createContainer, decryptToken, findPublished, InstagramError, mediaError,
  mediaPermalink, publishContainer
} from './instagram.js';
import { facebookConfigured, FacebookError, publishFacebookPhoto, publishFacebookStory } from './facebook.js';
import { sendPushNotifications } from './push-notifications.js';

const maxAttempts = 6;
const retrySeconds = [20, 45, 90, 180, 300];

function platformName(job) {
  return job.platform === 'facebook' ? 'Facebook' : 'Instagram';
}

async function notify(db, companyId, userId, title, body) {
  if (!userId) return;
  try {
    const { rows } = await db.query(
      `SELECT push_token FROM user_devices
       WHERE company_id = $1 AND user_id = $2 AND status = 'active' AND push_token IS NOT NULL`,
      [companyId, userId]
    );
    await sendPushNotifications(rows.map((row) => row.push_token), { title, body }, { type: 'studio_publishing' });
  } catch {
    console.error('Studio publishing alert could not be sent');
  }
}

function readToken(job) {
  const ProviderError = job.platform === 'facebook' ? FacebookError : InstagramError;
  const platform = platformName(job);
  const reconnect = `The ${platform} connection has expired. Reconnect the account, then publish again.`;
  if (!job.token_encrypted) throw new ProviderError(`This ${platform} account is not connected. Connect it, then publish again.`);
  if (job.connection_status !== 'connected') throw new ProviderError(reconnect);
  if (!job.provider_config_id || (job.expires_at && new Date(job.expires_at) <= new Date())) {
    throw new ProviderError(reconnect, { expired: true });
  }
  try {
    return decryptToken(job.token_encrypted, job.account_id);
  } catch {
    throw new ProviderError(reconnect, { expired: true });
  }
}

// Every claim raises the version, and every update checks it, so two workers can never both finish one post.
async function claim(db) {
  const { rows } = await db.query(
    `WITH due AS (
       SELECT d.id FROM studio_post_destinations d JOIN companies c ON c.id = d.company_id
       JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       JOIN studio_social_accounts a ON a.company_id = d.company_id AND a.id = d.account_id
       LEFT JOIN studio_reel_preparations r ON r.company_id = p.company_id AND r.post_id = p.id
        WHERE d.auto_publish AND d.promotion_mode = 'organic' AND d.status = 'approved' AND d.scheduled_at <= clock_timestamp()
         AND d.publish_state IS DISTINCT FROM 'failed'
         AND (d.publish_next_at IS NULL OR d.publish_next_at <= clock_timestamp())
         AND c.status = 'active' AND c.settings->'studioEnabled' = 'true'::jsonb
         AND (d.review_plan->>'storyId' IS NULL OR NOT EXISTS (
           SELECT 1 FROM studio_post_destinations earlier
           WHERE earlier.company_id=d.company_id AND earlier.account_id=d.account_id
             AND earlier.review_plan->>'storyId'=d.review_plan->>'storyId'
             AND (earlier.review_plan->>'position')::int < (d.review_plan->>'position')::int
             AND earlier.status <> 'published' AND earlier.publish_state IS DISTINCT FROM 'failed'))
         AND (d.review_plan->>'storyId' IS NOT NULL OR a.platform <> 'instagram' OR p.media_type <> 'video/mp4' OR r.media IS NOT NULL OR r.error IS NOT NULL
           OR d.publish_container_id IS NOT NULL OR d.publish_sent_at IS NOT NULL)
       ORDER BY COALESCE(d.publish_next_at, d.scheduled_at) LIMIT 5 FOR UPDATE OF d SKIP LOCKED
     ), claimed AS (
       UPDATE studio_post_destinations d
       SET publish_state = 'processing', publish_next_at = clock_timestamp() + interval '5 minutes', version = version + 1
       FROM due WHERE d.id = due.id RETURNING d.*
     )
     SELECT d.*, a.platform, a.handle, p.media_type, s.token_encrypted, s.provider_user_id, s.provider_config_id, s.expires_at,
            s.status AS connection_status, r.error AS reel_error,
            d.scheduled_at < clock_timestamp() - interval '6 hours' AS missed
     FROM claimed d
     JOIN studio_social_accounts a ON a.company_id = d.company_id AND a.id = d.account_id
     JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
     LEFT JOIN studio_reel_preparations r ON r.company_id = p.company_id AND r.post_id = p.id AND a.platform = 'instagram'
     LEFT JOIN studio_social_connections s ON s.company_id = d.company_id AND s.account_id = d.account_id`
  );
  return rows;
}

async function save(db, job, changes, values = []) {
  const { rowCount } = await db.query(
    `UPDATE studio_post_destinations SET ${changes} WHERE id = $1 AND version = $2 AND status = 'approved'`,
    [job.id, job.version, ...values]
  );
  if (!rowCount) throw new Error('Publishing claim lost');
}

async function finish(db, job, token, found) {
  await save(db, job, `status = 'published', published_at = clock_timestamp(), published_by = scheduled_by,
    provider_media_id = $3, live_url = $4, publish_state = NULL, publish_error = NULL, publish_next_at = NULL,
    updated_at = clock_timestamp()`, [found?.id ?? null, found?.permalink ?? null]);
  if (job.review_plan?.storyId || !found?.id || found.permalink) return;
  // The post is live and recorded. A missing link must never cause a second post.
  const link = await mediaPermalink(token, found.id).catch(() => null);
  if (link) await db.query("UPDATE studio_post_destinations SET live_url = $2 WHERE id = $1 AND status = 'published'", [job.id, link]);
}

async function step(db, job) {
  const story = Boolean(job.review_plan?.storyId);
  if (story && job.review_plan.providerId !== job.provider_user_id)
    throw new InstagramError('The connected account changed. Review the Story again.');
  if (job.missed && !job.publish_container_id && !job.publish_sent_at && !job.publish_attempts) {
    throw new InstagramError('The posting time was missed by more than 6 hours, so it was not posted. Publish it now or choose a new time.');
  }
  if (job.platform === 'facebook') {
    if (job.publish_sent_at) throw new FacebookError('Facebook may have received this media. Check the Page before posting it again.');
    if (!facebookConfigured()) throw new FacebookError('Facebook publishing is unavailable. Check the server setup before rescheduling.');
    if (!story && job.media_type === 'video/mp4') throw new FacebookError('Facebook automatic posting currently supports photos. Post this video manually.');
    const token = readToken(job);
    await save(db, job, 'publish_sent_at = clock_timestamp(), publish_error = NULL');
    let photo;
    try {
      photo = story ? await publishFacebookStory({token, userId:job.provider_user_id, destinationId:job.id, video:job.media_type==='video/mp4'})
        : await publishFacebookPhoto({ token, userId: job.provider_user_id, destinationId: job.id, caption: job.caption });
    } catch (error) {
      if (error instanceof FacebookError && error.definite) await save(db, job, 'publish_sent_at = NULL');
      else if (story) throw new FacebookError('Check Facebook before retrying. Story publication was not confirmed.');
      throw error;
    }
    await finish(db, job, token, photo);
    return;
  }
  const token = readToken(job);
  if (!job.publish_container_id) {
    if (!story && job.media_type === 'video/mp4' && job.reel_error) throw new InstagramError(job.reel_error);
    if (job.publish_sent_at) throw new InstagramError('Studio could not identify the original upload. Check Instagram before posting again.');
    const container = await createContainer({
      token, userId: job.provider_user_id, destinationId: job.id, mediaType: job.media_type, caption: job.caption, story
    });
    await save(db, job, `publish_container_id = $3, publish_container_at = clock_timestamp(), publish_sent_at = NULL,
      publish_attempts = 0, publish_error = NULL,
      publish_next_at = clock_timestamp() + $4 * interval '1 second'`, [container, job.media_type === 'video/mp4' ? 30 : 5]);
    return;
  }

  const { code, subcode } = await containerStatus(token, job.publish_container_id);
  if (code === 'PUBLISHED') {
    const found = story ? null : await findPublished(token, job.provider_user_id, job.caption, job.publish_sent_at ?? job.publish_container_at).catch(() => null);
    await finish(db, job, token, found);
    return;
  }
  if (code === 'ERROR' || code === 'EXPIRED') {
    if (job.publish_sent_at) throw new InstagramError('Instagram could not confirm publication. Check the account before posting again.');
    await save(db, job, 'publish_container_id = NULL, publish_container_at = NULL, publish_sent_at = NULL');
    throw code === 'EXPIRED' ? new InstagramError('The upload expired before it was posted.', { transient: true }) : mediaError(subcode);
  }
  if (code !== 'FINISHED') {
    if (job.publish_sent_at) throw new InstagramError('Instagram has not confirmed publication. Studio is checking the original upload.', { transient: true });
    if (Date.now() - new Date(job.publish_container_at).getTime() > 30 * 60_000) {
      await save(db, job, 'publish_container_id = NULL, publish_container_at = NULL');
      throw new InstagramError('Instagram took too long to process the media. Try again.');
    }
    await save(db, job, "publish_next_at = clock_timestamp() + interval '60 seconds', publish_error = NULL");
    return;
  }
  if (job.publish_sent_at) throw new InstagramError('Instagram has not confirmed publication. Studio is checking the original upload.', { transient: true });
  await save(db, job, 'publish_sent_at = clock_timestamp(), publish_error = NULL');
  let id;
  try {
    id = await publishContainer(token, job.provider_user_id, job.publish_container_id);
  } catch (error) {
    if (error instanceof InstagramError && !error.unconfirmed) await save(db, job, 'publish_sent_at = NULL');
    throw error;
  }
  await finish(db, job, token, { id });
}

async function recordFailure(db, job, error) {
  if (!(error instanceof InstagramError || error instanceof FacebookError)) throw error;
  if (error.expired) {
    await db.query(
      `UPDATE studio_social_connections SET status = 'expired'
       WHERE company_id = $1 AND account_id = $2 AND token_encrypted = $3`,
      [job.company_id, job.account_id, job.token_encrypted]
    );
  }
  const attempts = job.publish_attempts + 1;
  const platform = platformName(job);
  const stage = job.publish_sent_at ? 'confirm' : job.publish_container_id ? 'process or publish' : 'upload';
  console.warn(`Studio ${platform} ${stage} attempt ${attempts} for ${job.id}: ${error.detail ?? 'provider_error'}`);
  if (error.transient && attempts < maxAttempts) {
    const delay = error.rateLimited ? Math.min(2 ** attempts, 15) * 60 : retrySeconds[attempts - 1];
    await save(db, job, `publish_attempts = $3, publish_error = $4,
      publish_next_at = clock_timestamp() + $5 * interval '1 second'`, [attempts, error.message, delay]);
    return;
  }
  const failureMessage = job.publish_sent_at && error.transient
    ? `Check ${platform} before posting again. Studio could not confirm whether the post went live.` : error.message;
  await save(db, job, `publish_state = 'failed', publish_attempts = $3, publish_error = $4, publish_next_at = NULL,
    updated_at = clock_timestamp()`, [attempts, failureMessage]);
  await notify(db, job.company_id, job.scheduled_by, `${platform} publishing needs attention`, `@${job.handle}: ${failureMessage}`);
}

export async function publishDue(db) {
  for (const job of await claim(db)) {
    try {
      try {
        await step(db, job);
      } catch (error) {
        await recordFailure(db, job, error);
      }
    } catch (error) {
      // The claim runs out after five minutes and the post is picked up again.
      console.error(`Studio publishing stopped for destination ${job.id}: ${error.message}`);
    }
  }
}

export function startStudioPublisher(db) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await publishDue(db);
    } catch (error) {
      console.error(`Studio publisher: ${error.message}`);
    } finally {
      running = false;
    }
  }, 10_000);
  return () => clearInterval(timer);
}
