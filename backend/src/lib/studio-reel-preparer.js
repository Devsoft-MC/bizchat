import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import { inspectInstagramReel, instagramReelProblem, readReelSource, ReelPreparationError } from './instagram-reel.js';

const execute = promisify(execFile);
const outputLimit = 100_000_000;
const encodeTimeout = 240_000;

export async function normalizeStudioReel(media) {
  const { duration } = readReelSource(media);
  const dir = await mkdtemp(join(tmpdir(), 'nexochat-reel-'));
  const input = join(dir, 'original.mp4');
  const output = join(dir, 'prepared.mp4');
  const peakBitrate = Math.min(4_000_000, Math.floor(680_000_000 / duration) - 128_000);
  try {
    await writeFile(input, media, { mode: 0o600 });
    try {
      await execute(env.STUDIO_FFMPEG_PATH, [
        '-nostdin', '-hide_banner', '-loglevel', 'error', '-max_alloc', '268435456', '-threads', '2',
        '-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0', '-i', input,
        '-map', '0:V:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1', '-filter_threads', '2',
        '-vf', "scale=w='min(iw,1080)':h='min(ih,1920)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
        '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '23',
        '-maxrate', String(peakBitrate), '-bufsize', String(peakBitrate * 2), '-threads:v', '2',
        '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2',
        '-movflags', '+faststart', '-use_editlist', '0', '-fs', String(outputLimit), output,
      ], { env: { PATH: process.env.PATH }, timeout: encodeTimeout, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 });
    } catch (error) {
      if (error.code === 'ENOENT') throw new ReelPreparationError('Video preparation is unavailable on the server. Contact your Studio administrator.');
      if (error.killed) throw new ReelPreparationError('Preparing this video took too long. Upload a shorter clip.');
      throw new ReelPreparationError('Studio could not convert this MP4. Upload another copy of the video.');
    }
    if ((await stat(output)).size >= outputLimit) throw new ReelPreparationError('The prepared Reel is too large. Upload a shorter clip.');
    const prepared = await readFile(output);
    const problem = instagramReelProblem(prepared);
    if (problem || Math.abs(inspectInstagramReel(prepared).duration - duration) > 0.75) {
      throw new ReelPreparationError('Studio could not prepare the full video for Instagram. Upload another copy.');
    }
    return prepared;
  } finally {
    // Only this private directory was created for the job.
    await rm(dir, { recursive: true, force: true });
  }
}

export async function prepareNextStudioReel(db, normalize = normalizeStudioReel) {
  const { rows: [job] } = await db.query(`WITH candidate AS (
    SELECT p.company_id, p.id AS post_id
    FROM studio_posts p JOIN companies c ON c.id = p.company_id
    LEFT JOIN studio_reel_preparations r ON r.company_id = p.company_id AND r.post_id = p.id
    WHERE p.destination_mode AND p.media_type = 'video/mp4' AND c.status = 'active' AND c.settings->'studioEnabled' = 'true'::jsonb
      AND (r.post_id IS NULL OR (r.media IS NULL AND r.error IS NULL AND r.lease_until <= clock_timestamp()))
      AND EXISTS (
        SELECT 1 FROM studio_post_destinations d JOIN studio_social_accounts a ON a.company_id = d.company_id AND a.id = d.account_id
        WHERE d.company_id = p.company_id AND d.post_id = p.id AND a.platform = 'instagram' AND d.review_plan->>'storyId' IS NULL AND d.status IN ('in_review', 'approved')
      )
      AND NOT EXISTS (
        SELECT 1 FROM studio_post_destinations d WHERE d.company_id = p.company_id AND d.post_id = p.id AND d.status = 'approved'
          AND d.publish_state = 'processing' AND (d.publish_container_id IS NOT NULL OR d.publish_sent_at IS NOT NULL)
      )
    ORDER BY p.updated_at, p.id LIMIT 1 FOR UPDATE OF p SKIP LOCKED
  ), claimed AS (
    INSERT INTO studio_reel_preparations (company_id, post_id, claim_id, lease_until)
    SELECT company_id, post_id, gen_random_uuid(), clock_timestamp() + interval '6 minutes' FROM candidate
    ON CONFLICT (company_id, post_id) DO UPDATE SET claim_id = EXCLUDED.claim_id, lease_until = EXCLUDED.lease_until
      WHERE studio_reel_preparations.media IS NULL AND studio_reel_preparations.error IS NULL
        AND studio_reel_preparations.lease_until <= clock_timestamp()
    RETURNING company_id, post_id, claim_id
  ) SELECT claimed.*, p.media FROM claimed JOIN studio_posts p ON p.company_id = claimed.company_id AND p.id = claimed.post_id`);
  if (!job) return false;

  let media = null;
  let error = null;
  try {
    media = await normalize(job.media);
  } catch (cause) {
    error = cause instanceof ReelPreparationError ? cause.message : 'Studio could not prepare this Reel. Try another copy or contact your Studio administrator.';
  }
  await db.query(`UPDATE studio_reel_preparations SET media = $4, error = $5
    WHERE company_id = $1 AND post_id = $2 AND claim_id = $3`, [job.company_id, job.post_id, job.claim_id, media, error]);
  return true;
}

export function startStudioReelPreparer(db) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await prepareNextStudioReel(db);
    } catch {
      console.error('Studio could not process the Reel preparation queue');
    } finally {
      running = false;
    }
  }, 5000);
  return () => clearInterval(timer);
}
