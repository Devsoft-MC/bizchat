import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { sendPushNotifications } from '../lib/push-notifications.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const meetingIdSchema = z.object({ meetingId: z.string().uuid() });
const createMeetingSchema = z.object({
  title: z.string().trim().min(2).max(160),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(480),
  notes: z.string().trim().max(4000).optional().default(''),
  joinUrl: z.string().trim().max(2048).url().refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'Enter an HTTPS meeting link without credentials').nullable().optional(),
  participantIds: z.array(z.string().uuid()).min(1).max(100)
    .transform((ids) => [...new Set(ids)])
});

async function withTransaction(db, callback) {
  if (!db.connect) return callback(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const meetingSelect = `
  SELECT meeting.id, meeting.company_id, meeting.organizer_id, meeting.title,
         meeting.starts_at, meeting.duration_minutes, meeting.notes, meeting.join_url, meeting.status,
         meeting.created_at, meeting.updated_at,
         organizer.first_name AS organizer_first_name,
         organizer.last_name AS organizer_last_name,
         COALESCE(
           jsonb_agg(jsonb_build_object(
             'id', participant.id,
             'first_name', participant.first_name,
             'last_name', participant.last_name,
             'job_title', participant.job_title,
             'status', meeting_participant.status
           ) ORDER BY participant.first_name, participant.last_name)
           FILTER (WHERE participant.id IS NOT NULL),
           '[]'::jsonb
         ) AS participants
  FROM meetings meeting
  JOIN users organizer ON organizer.id = meeting.organizer_id AND organizer.company_id = meeting.company_id
  LEFT JOIN meeting_participants meeting_participant ON meeting_participant.meeting_id = meeting.id
  LEFT JOIN users participant ON participant.id = meeting_participant.user_id AND participant.company_id = meeting.company_id`;

async function getMeetingForUser(db, meetingId, companyId, userId) {
  const result = await db.query(
    `${meetingSelect}
     WHERE meeting.id = $1 AND meeting.company_id = $2
       AND (meeting.organizer_id = $3 OR EXISTS (
         SELECT 1 FROM meeting_participants viewer
         WHERE viewer.meeting_id = meeting.id AND viewer.user_id = $3
       ))
     GROUP BY meeting.id, organizer.id`,
    [meetingId, companyId, userId]
  );
  return result.rows[0] ?? null;
}

async function notifyMeetingParticipants(db, request, meeting, participantIds, updated = false) {
  try {
    const result = await db.query(
      `SELECT company.name AS company_name,
              organizer.first_name AS organizer_first_name,
              organizer.last_name AS organizer_last_name,
              recipient.id AS recipient_id,
              array_remove(array_agg(device.push_token), NULL) AS push_tokens
       FROM companies company
       JOIN users organizer ON organizer.id = $2 AND organizer.company_id = company.id
       JOIN users recipient ON recipient.id = ANY($3::uuid[])
         AND recipient.company_id = company.id AND recipient.status = 'active'
       LEFT JOIN user_devices device ON device.user_id = recipient.id
         AND device.company_id = company.id AND device.status = 'active'
         AND device.push_token IS NOT NULL
       WHERE company.id = $1
       GROUP BY company.id, organizer.id, recipient.id`,
      [meeting.company_id, meeting.organizer_id, participantIds]
    );
    const organizerName = [meeting.organizer_first_name, meeting.organizer_last_name].filter(Boolean).join(' ') || 'A colleague';
    const body = updated ? `${organizerName} updated ${meeting.title}` : `${organizerName} invited you to ${meeting.title}`;
    const deliveries = await Promise.all(result.rows.map((recipient) => sendPushNotifications(
      recipient.push_tokens || [],
      { title: recipient.company_name || 'Nexochat', body },
      {
        type: updated ? 'meeting_updated' : 'meeting_invitation',
        companyId: meeting.company_id,
        meetingId: meeting.id,
        organizerId: meeting.organizer_id,
        recipientId: recipient.recipient_id,
        startsAt: meeting.starts_at
      }
    )));
    const invalidTokens = [...new Set(deliveries.flatMap((delivery) => delivery.invalidTokens))];
    if (invalidTokens.length) {
      await db.query(
        `UPDATE user_devices SET status = 'revoked', updated_at = now()
         WHERE company_id = $1 AND push_token = ANY($2::text[])`,
        [meeting.company_id, invalidTokens]
      );
    }
    const io = request.app.get('io');
    if (io) participantIds.forEach((participantId) => io.to(`user:${participantId}`).emit(updated ? 'meeting:updated' : 'meeting:created', meeting));
  } catch (error) {
    console.warn('Meeting notification could not be sent', error);
  }
}

export function createMeetingsRouter(db) {
  const router = Router();
  router.use(authenticate(db));

  router.get('/', asyncHandler(async (request, response) => {
    const result = await db.query(
      `${meetingSelect}
       WHERE meeting.company_id = $1 AND meeting.status = 'scheduled'
         AND (meeting.organizer_id = $2 OR EXISTS (
           SELECT 1 FROM meeting_participants viewer
           WHERE viewer.meeting_id = meeting.id AND viewer.user_id = $2
         ))
       GROUP BY meeting.id, organizer.id
       ORDER BY meeting.starts_at ASC`,
      [request.auth.companyId, request.auth.sub]
    );
    response.json({ meetings: result.rows });
  }));

  router.post('/', validate(createMeetingSchema), asyncHandler(async (request, response) => {
    const { title, startsAt, durationMinutes, notes, joinUrl, participantIds } = request.body;
    if (participantIds.includes(request.auth.sub)) {
      throw new AppError(400, 'invalid_participants', 'You are already included as the meeting organizer');
    }
    if (new Date(startsAt).getTime() <= Date.now()) {
      throw new AppError(400, 'invalid_meeting_time', 'Choose a meeting time in the future');
    }

    const meetingId = randomUUID();
    const meeting = await withTransaction(db, async (client) => {
      const participants = await client.query(
        `SELECT id FROM users
         WHERE company_id = $1 AND status = 'active' AND id = ANY($2::uuid[])`,
        [request.auth.companyId, participantIds]
      );
      if (participants.rows.length !== participantIds.length) {
        throw new AppError(400, 'invalid_participants', 'One or more selected participants are unavailable');
      }
      await client.query(
        `INSERT INTO meetings
           (id, company_id, organizer_id, title, starts_at, duration_minutes, notes, join_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [meetingId, request.auth.companyId, request.auth.sub, title, startsAt, durationMinutes, notes, joinUrl ?? null]
      );
      await client.query(
        `INSERT INTO meeting_participants (meeting_id, user_id)
         SELECT $1, participant_id FROM unnest($2::uuid[]) AS participant_id`,
        [meetingId, participantIds]
      );
      return getMeetingForUser(client, meetingId, request.auth.companyId, request.auth.sub);
    });
    if (!meeting) throw notFound('Meeting could not be created');
    await notifyMeetingParticipants(db, request, meeting, participantIds);
    response.status(201).json({ meeting });
  }));

  router.put('/:meetingId', validate(meetingIdSchema, 'params'), validate(createMeetingSchema), asyncHandler(async (request, response) => {
    const { title, startsAt, durationMinutes, notes, joinUrl, participantIds } = request.body;
    if (participantIds.includes(request.auth.sub)) {
      throw new AppError(400, 'invalid_participants', 'You are already included as the meeting organizer');
    }
    if (new Date(startsAt).getTime() <= Date.now()) {
      throw new AppError(400, 'invalid_meeting_time', 'Choose a meeting time in the future');
    }

    const meeting = await withTransaction(db, async (client) => {
      const existing = await client.query(
        `SELECT id FROM meetings
         WHERE id = $1 AND company_id = $2 AND organizer_id = $3
         FOR UPDATE`,
        [request.params.meetingId, request.auth.companyId, request.auth.sub]
      );
      if (!existing.rows[0]) throw notFound('Meeting not found or you are not its organizer');
      const participants = await client.query(
        `SELECT id FROM users
         WHERE company_id = $1 AND status = 'active' AND id = ANY($2::uuid[])`,
        [request.auth.companyId, participantIds]
      );
      if (participants.rows.length !== participantIds.length) {
        throw new AppError(400, 'invalid_participants', 'One or more selected participants are unavailable');
      }
      await client.query(
        `UPDATE meetings
         SET title = $4, starts_at = $5, duration_minutes = $6, notes = $7,
             join_url = CASE WHEN $8::boolean THEN $9 ELSE join_url END, updated_at = now()
         WHERE id = $1 AND company_id = $2 AND organizer_id = $3`,
        [request.params.meetingId, request.auth.companyId, request.auth.sub, title, startsAt, durationMinutes, notes, joinUrl !== undefined, joinUrl ?? null]
      );
      await client.query('DELETE FROM meeting_participants WHERE meeting_id = $1', [request.params.meetingId]);
      await client.query(
        `INSERT INTO meeting_participants (meeting_id, user_id)
         SELECT $1, participant_id FROM unnest($2::uuid[]) AS participant_id`,
        [request.params.meetingId, participantIds]
      );
      return getMeetingForUser(client, request.params.meetingId, request.auth.companyId, request.auth.sub);
    });
    if (!meeting) throw notFound('Meeting could not be updated');
    await notifyMeetingParticipants(db, request, meeting, participantIds, true);
    response.json({ meeting });
  }));

  router.delete('/:meetingId', validate(meetingIdSchema, 'params'), asyncHandler(async (request, response) => {
    const result = await db.query(
      `DELETE FROM meetings
       WHERE id = $1 AND company_id = $2 AND organizer_id = $3
       RETURNING id`,
      [request.params.meetingId, request.auth.companyId, request.auth.sub]
    );
    if (!result.rows[0]) throw notFound('Meeting not found or you are not its organizer');
    response.json({ deleted: true });
  }));

  return router;
}
