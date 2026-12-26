import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { createStudioVoiceTrack, transcribeStudioClip } from '../lib/studio-audio.js';
import { studioLanguages } from '../lib/studio-translation.js';
import { validate } from '../middleware/validate.js';

const maxBytes = 25_000_000;
const formats = new Map([
  ['mp4', 'video/mp4'], ['m4a', 'audio/mp4'], ['mp3', 'audio/mpeg'], ['wav', 'audio/wav'],
  ['webm', 'audio/webm'], ['ogg', 'audio/ogg'], ['flac', 'audio/flac'], ['mpeg', 'audio/mpeg'], ['mpga', 'audio/mpeg']
]);
const parseClip = express.raw({ type: 'multipart/form-data', limit: maxBytes + 64 * 1024, inflate: false });
const voiceInput = z.object({ text: z.string().trim().min(1).max(2200), targetLanguage: z.enum(Object.keys(studioLanguages)) });
const postParams = z.object({ postId: z.string().uuid() });

function receiveClip(request, response, next) {
  parseClip(request, response, (error) => {
    if (error?.type === 'entity.too.large') return next(new AppError(413, 'clip_too_large', 'Choose an audio or video file up to 25 MB'));
    if (error?.status && error.status < 500) return next(new AppError(400, 'invalid_clip', 'The clip could not be read'));
    next(error);
  });
}

async function readClip(request) {
  let form;
  try {
    form = await new Response(request.body, { headers: { 'Content-Type': request.get('Content-Type') || '' } }).formData();
  } catch {
    throw new AppError(400, 'invalid_clip', 'Choose an audio or video file first');
  }
  const files = form.getAll('clip');
  const file = files[0];
  if (files.length !== 1 || !file || typeof file === 'string' || !file.size) {
    throw new AppError(400, 'invalid_clip', 'Choose one audio or video file');
  }
  const extension = file.name.split('.').pop()?.toLowerCase();
  const type = formats.get(extension);
  if (!type) throw new AppError(400, 'unsupported_clip', 'Choose MP4, MP3, M4A, WAV, WebM, OGG, FLAC, MPEG or MPGA');
  if (file.size > maxBytes) throw new AppError(413, 'clip_too_large', 'Choose an audio or video file up to 25 MB');
  return { bytes: Buffer.from(await file.arrayBuffer()), name: `studio-clip.${extension}`, type };
}

export function addStudioAudioRoutes(router, db, canTranslate) {
  const limit = rateLimit({
    windowMs: 60_000, limit: 4, keyGenerator: (request) => request.studio.id,
    standardHeaders: 'draft-7', legacyHeaders: false,
    message: { error: { code: 'studio_audio_limit', message: 'Studio has reached its audio limit. Try again in a minute.' } }
  });
  function checkAccess(request, response, next) {
    response.setHeader('Cache-Control', 'no-store');
    if (!canTranslate(request.studio)) return next(new AppError(403, 'forbidden', 'Audio tools require Studio access'));
    if (!env.STUDIO_OPENAI_API_KEY) return next(new AppError(503, 'audio_unconfigured', 'Ask your administrator to configure OpenAI for Studio audio'));
    next();
  }

  async function sendTranscript(response, { bytes, name, type }) {
    let text;
    try {
      text = await transcribeStudioClip(bytes, name, type);
    } catch {
      throw new AppError(502, 'transcription_unavailable', 'Transcription is temporarily unavailable. Try again or use a shorter clip.');
    }
    if (!text) throw new AppError(422, 'no_transcript', 'No transcript was returned. Check that the file has clear speech and try again.');
    response.json({ text });
  }

  router.post('/audio/transcribe', checkAccess, limit, receiveClip, asyncHandler(async (request, response) => {
    await sendTranscript(response, await readClip(request));
  }));

  router.post('/posts/:postId/transcribe', checkAccess, limit, validate(postParams, 'params'), asyncHandler(async (request, response) => {
    const { rows: [post] } = await db.query(
      `SELECT media_type,
              CASE WHEN media_type = 'video/mp4' AND octet_length(media) <= $3 THEN media END AS media
       FROM studio_posts WHERE company_id = $1 AND id = $2
         AND (NOT destination_mode OR created_by = $4 OR $5::boolean)`,
      [request.studio.id, request.params.postId, maxBytes, request.auth.sub, request.studio.role === 'company_admin']
    );
    if (!post) throw notFound('Studio post not found');
    if (post.media_type !== 'video/mp4') throw new AppError(400, 'invalid_clip', 'Choose an audio file or an MP4 video');
    if (!post.media) throw new AppError(413, 'clip_too_large', 'Choose an audio or video file up to 25 MB');
    await sendTranscript(response, { bytes: post.media, name: 'studio-clip.mp4', type: post.media_type });
  }));

  router.post('/audio/voice', checkAccess, limit, validate(voiceInput), asyncHandler(async (request, response) => {
    const { text, targetLanguage } = request.body;
    const controller = new AbortController();
    response.once('close', () => controller.abort());
    let wave;
    try {
      wave = await createStudioVoiceTrack(text, studioLanguages[targetLanguage], controller.signal);
    } catch {
      if (controller.signal.aborted) return;
      throw new AppError(502, 'voice_unavailable', 'The voice track could not be generated. Try again or shorten the script.');
    }
    response.type('audio/wav').send(wave);
  }));
}
