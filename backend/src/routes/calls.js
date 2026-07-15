import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { createRoomToken } from '../lib/livekit.js';
import { sendPushNotifications } from '../lib/push-notifications.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const createCallSchema = z.object({
  conversationId: z.string().uuid(),
  participantId: z.string().uuid().optional(),
  callType: z.enum(['audio', 'video'])
});

const callIdSchema = z.object({ callId: z.string().uuid() });
const respondSchema = z.object({ action: z.enum(['accept', 'decline', 'busy']) });
const endSchema = z.object({ reason: z.enum(['completed', 'cancelled', 'failed', 'unanswered']).default('completed') });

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

function emitCallUpdate(request, userIds, event, call) {
  const io = request.app.get('io');
  if (!io) return;
  userIds.forEach((userId) => io.to(`user:${userId}`).emit(event, call));
}

async function getCallForUser(db, callId, companyId, userId) {
  const result = await db.query(
    `SELECT c.id, c.company_id, c.conversation_id, c.group_id, c.created_by, c.call_type, c.status,
            c.room_name, c.started_at, c.ended_at, c.end_reason, c.created_at,
            cp.status AS participant_status,
            creator.first_name AS caller_first_name, creator.last_name AS caller_last_name,
            creator.profile_photo_url AS caller_profile_photo_url,
            company.name AS company_name, company.slug AS company_slug,
            COALESCE(g.name, conversation.title) AS group_name,
            ARRAY_AGG(all_cp.user_id) AS participant_ids
     FROM calls c
     JOIN call_participants cp ON cp.call_id = c.id AND cp.user_id = $3
     JOIN call_participants all_cp ON all_cp.call_id = c.id
     JOIN users creator ON creator.id = c.created_by
     JOIN companies company ON company.id = c.company_id
     LEFT JOIN groups g ON g.id = c.group_id
     LEFT JOIN conversations conversation ON conversation.id = c.conversation_id
     WHERE c.id = $1 AND c.company_id = $2
     GROUP BY c.id, cp.status, creator.first_name, creator.last_name, creator.profile_photo_url, company.name, company.slug, g.name, conversation.title`,
    [callId, companyId, userId]
  );
  return result.rows[0] ?? null;
}

export function createCallsRouter(db) {
  const router = Router();
  router.use(authenticate);

  router.get('/incoming', asyncHandler(async (request, response) => {
    const result = await db.query(
      `WITH source AS (
         SELECT mobile_number, email
         FROM users
         WHERE id = $1 AND company_id = $2 AND status = 'active'
       ), linked_users AS (
         SELECT target.id AS user_id, target.company_id
         FROM source
         JOIN users target
           ON target.status = 'active'
          AND (
            (target.id = $1 AND target.company_id = $2)
            OR
            (source.mobile_number IS NOT NULL AND target.mobile_number = source.mobile_number)
            OR (source.email IS NOT NULL AND target.email = source.email)
          )
         JOIN companies linked_company ON linked_company.id = target.company_id AND linked_company.status = 'active'
       )
       SELECT c.id, c.company_id, company.name AS company_name, company.slug AS company_slug,
              c.conversation_id, c.group_id, c.created_by, c.call_type, c.status, c.created_at,
              creator.first_name AS caller_first_name, creator.last_name AS caller_last_name,
              creator.profile_photo_url AS caller_profile_photo_url,
              COALESCE(g.name, conversation.title) AS group_name
       FROM calls c
       JOIN call_participants cp ON cp.call_id = c.id
       JOIN linked_users linked ON linked.user_id = cp.user_id AND linked.company_id = c.company_id
       JOIN users creator ON creator.id = c.created_by
       JOIN companies company ON company.id = c.company_id
       LEFT JOIN groups g ON g.id = c.group_id
       LEFT JOIN conversations conversation ON conversation.id = c.conversation_id
       WHERE cp.status = 'invited'
         AND (c.status = 'ringing' OR (c.group_id IS NOT NULL AND c.status = 'ongoing'))
       ORDER BY c.created_at DESC
       LIMIT 1`,
      [request.auth.sub, request.auth.companyId]
    );
    response.json({ call: result.rows[0] ?? null });
  }));

  router.get('/history', asyncHandler(async (request, response) => {
    const result = await db.query(
      `SELECT c.id, c.conversation_id, c.created_by, c.call_type, c.status,
              c.started_at, c.ended_at, c.end_reason, c.created_at,
              cp.status AS participant_status,
              creator.first_name AS caller_first_name, creator.last_name AS caller_last_name,
              creator.profile_photo_url AS caller_profile_photo_url
       FROM calls c
       JOIN call_participants cp ON cp.call_id = c.id AND cp.user_id = $2
       JOIN users creator ON creator.id = c.created_by
       WHERE c.company_id = $1
       ORDER BY c.created_at DESC
       LIMIT 50`,
      [request.auth.companyId, request.auth.sub]
    );
    response.json({ calls: result.rows });
  }));

  router.get('/:callId', validate(callIdSchema, 'params'), asyncHandler(async (request, response) => {
    const call = await getCallForUser(db, request.params.callId, request.auth.companyId, request.auth.sub);
    if (!call) throw notFound('Call not found');
    response.json({ call });
  }));

  router.post('/', validate(createCallSchema), asyncHandler(async (request, response) => {
    const { conversationId, participantId, callType } = request.body;
    if (participantId === request.auth.sub) throw new AppError(400, 'invalid_participant', 'You cannot call yourself');

    const { call, replacedCallId } = await withTransaction(db, async (client) => {
      const membership = await client.query(
        `SELECT c.id, c.conversation_type, c.group_id,
                ARRAY_AGG(member.user_id ORDER BY member.user_id) AS participant_ids
         FROM conversations c
         JOIN conversation_members caller_member ON caller_member.conversation_id = c.id
           AND caller_member.user_id = $3 AND caller_member.left_at IS NULL
         JOIN conversation_members member ON member.conversation_id = c.id AND member.left_at IS NULL
         JOIN users active_member ON active_member.id = member.user_id
           AND active_member.company_id = c.company_id AND active_member.status = 'active'
         WHERE c.id = $1 AND c.company_id = $2 AND c.is_archived = false
         GROUP BY c.id`,
        [conversationId, request.auth.companyId, request.auth.sub]
      );
      const conversation = membership.rows[0];
      if (!conversation) throw notFound('Conversation not found');
      const participantIds = conversation.participant_ids;
      const inviteeIds = participantIds.filter((id) => id !== request.auth.sub);
      if (!inviteeIds.length) throw new AppError(400, 'invalid_participants', 'Add another member before starting a call');
      if (conversation.conversation_type === 'direct' && (!participantId || !inviteeIds.includes(participantId))) {
        throw notFound('Direct conversation not found');
      }

      const existing = conversation.conversation_type === 'group'
        ? await client.query(
          `SELECT id FROM calls
           WHERE company_id = $1 AND conversation_id = $2 AND status IN ('ringing', 'ongoing')
           LIMIT 1 FOR UPDATE`,
          [request.auth.companyId, conversationId]
        )
        : await client.query(
          `SELECT c.id
           FROM calls c
           JOIN call_participants caller_cp ON caller_cp.call_id = c.id AND caller_cp.user_id = $2
           JOIN call_participants target_cp ON target_cp.call_id = c.id AND target_cp.user_id = $3
           WHERE c.company_id = $1 AND c.status IN ('ringing', 'ongoing')
           LIMIT 1 FOR UPDATE OF c`,
          [request.auth.companyId, request.auth.sub, participantId]
        );
      const replacedCallId = existing.rows[0]?.id ?? null;
      if (replacedCallId && conversation.conversation_type === 'group') {
        throw new AppError(409, 'group_call_active', 'A group call is already active in this conversation');
      }
      if (replacedCallId) {
        await client.query(
          `UPDATE calls
           SET status = 'ended', ended_at = now(), ended_by = $2,
               end_reason = 'replaced', updated_at = now()
           WHERE id = $1`,
          [replacedCallId, request.auth.sub]
        );
        await client.query(
          `INSERT INTO call_events (call_id, user_id, event_type, metadata)
           VALUES ($1, $2, 'ended', jsonb_build_object('reason', 'replaced'))`,
          [replacedCallId, request.auth.sub]
        );
      }

      const roomName = `bizchat-${request.auth.companyId}-${randomUUID()}`;
      const created = await client.query(
        `INSERT INTO calls (company_id, conversation_id, group_id, created_by, call_type, status, room_name)
         VALUES ($1, $2, $3, $4, $5, 'ringing', $6)
         RETURNING id, company_id, conversation_id, created_by, call_type, status, room_name, started_at, ended_at, end_reason, created_at`,
        [request.auth.companyId, conversationId, conversation.group_id, request.auth.sub, callType, roomName]
      );
      const nextCall = created.rows[0];
      await client.query(
        `INSERT INTO call_participants (call_id, user_id, status, joined_at, is_camera_on)
         SELECT $1, member_id,
                CASE WHEN member_id = $2 THEN 'accepted' ELSE 'invited' END,
                CASE WHEN member_id = $2 THEN now() ELSE NULL END,
                CASE WHEN member_id = $2 THEN $4 ELSE false END
         FROM unnest($3::uuid[]) AS member_id`,
        [nextCall.id, request.auth.sub, participantIds, callType === 'video']
      );
      await client.query(
        `INSERT INTO call_events (call_id, user_id, event_type, metadata)
         VALUES ($1, $2, 'created', jsonb_build_object('call_type', $3::text))`,
        [nextCall.id, request.auth.sub, callType]
      );
      await client.query(
        `INSERT INTO call_events (call_id, user_id, event_type)
         SELECT $1, invitee_id, 'ringing' FROM unnest($2::uuid[]) AS invitee_id`,
        [nextCall.id, inviteeIds]
      );
      return {
        call: { ...nextCall, participant_ids: participantIds },
        replacedCallId,
      };
    });

    if (replacedCallId) {
      emitCallUpdate(request, call.participant_ids, 'call:updated', { id: replacedCallId, status: 'ended', end_reason: 'replaced' });
    }
    emitCallUpdate(request, call.participant_ids, 'call:incoming', call);
    const inviteeIds = call.participant_ids.filter((id) => id !== request.auth.sub);
    db.query(
      `SELECT caller.first_name, caller.last_name, company.name AS company_name,
              COALESCE(ARRAY_AGG(d.push_token) FILTER (WHERE d.push_token IS NOT NULL AND d.status = 'active'), '{}') AS push_tokens
       FROM users caller
       JOIN companies company ON company.id = $1
       LEFT JOIN user_devices d ON d.user_id = ANY($2::uuid[]) AND d.company_id = $1
       WHERE caller.id = $3 AND caller.company_id = $1
       GROUP BY caller.id, company.id`,
      [request.auth.companyId, inviteeIds, request.auth.sub]
    ).then(({ rows }) => {
      const caller = rows[0];
      if (!caller) return;
      const callerName = [caller.first_name, caller.last_name].filter(Boolean).join(' ');
      return sendPushNotifications(caller.push_tokens || [], {
        title: caller.company_name || `Incoming ${callType} call`, body: `Incoming ${callType} call from ${callerName || 'a colleague'}`
      }, {
        type: 'incoming_call',
        companyId: request.auth.companyId,
        companyName: caller.company_name || '',
        callId: call.id,
        callType
      });
    }).catch((error) => console.error('Call push notification failed', error));

    response.status(201).json({ call });
  }));

  router.post('/:callId/respond', validate(callIdSchema, 'params'), validate(respondSchema), asyncHandler(async (request, response) => {
    const { callId } = request.params;
    const { action } = request.body;
    const participantStatus = action === 'accept' ? 'accepted' : action === 'busy' ? 'busy' : 'declined';
    const callStatus = action === 'accept' ? 'ongoing' : action === 'busy' ? 'cancelled' : 'declined';

    const updated = await db.query(
      `WITH source AS (
         SELECT mobile_number, email
         FROM users
         WHERE id = $2 AND company_id = $3 AND status = 'active'
       ), linked_users AS (
         SELECT target.id AS user_id, target.company_id
         FROM source
         JOIN users target
           ON target.status = 'active'
          AND (
            (target.id = $2 AND target.company_id = $3)
            OR
            (source.mobile_number IS NOT NULL AND target.mobile_number = source.mobile_number)
            OR (source.email IS NOT NULL AND target.email = source.email)
          )
         JOIN companies linked_company ON linked_company.id = target.company_id AND linked_company.status = 'active'
       ), participant AS (
         UPDATE call_participants cp
         SET status = $4, joined_at = CASE WHEN $4 = 'accepted' THEN now() ELSE joined_at END
         FROM calls c, linked_users linked
         WHERE cp.call_id = c.id AND c.id = $1
           AND linked.user_id = cp.user_id AND linked.company_id = c.company_id
           AND cp.status = 'invited'
           AND (c.status = 'ringing' OR (c.group_id IS NOT NULL AND c.status = 'ongoing'))
         RETURNING cp.call_id, cp.user_id, c.company_id
       )
       UPDATE calls c
       SET status = CASE WHEN c.group_id IS NOT NULL AND $5 <> 'ongoing' THEN c.status ELSE $5 END,
           started_at = CASE WHEN $5 = 'ongoing' THEN COALESCE(started_at, now()) ELSE started_at END,
           ended_at = CASE WHEN c.group_id IS NULL AND $5 <> 'ongoing' THEN now() ELSE ended_at END,
           end_reason = CASE WHEN c.group_id IS NOT NULL THEN end_reason WHEN $5 = 'declined' THEN 'declined' WHEN $4 = 'busy' THEN 'busy' ELSE end_reason END,
           updated_at = now()
       FROM participant p
       WHERE c.id = p.call_id
       RETURNING c.id, p.company_id, p.user_id`,
      [callId, request.auth.sub, request.auth.companyId, participantStatus, callStatus]
    );
    if (!updated.rows[0]) throw notFound('Ringing call not found');
    const respondent = updated.rows[0];

    await db.query(
      `INSERT INTO call_events (call_id, user_id, event_type) VALUES ($1, $2, $3)`,
      [callId, respondent.user_id, action === 'accept' ? 'accepted' : action === 'busy' ? 'busy' : 'declined']
    );
    const call = await getCallForUser(db, callId, respondent.company_id, respondent.user_id);
    emitCallUpdate(request, call.participant_ids, 'call:updated', call);
    response.json({ call });
  }));

  router.post('/:callId/token', validate(callIdSchema, 'params'), asyncHandler(async (request, response) => {
    const call = await getCallForUser(db, request.params.callId, request.auth.companyId, request.auth.sub);
    if (!call || !['ringing', 'ongoing'].includes(call.status) || call.participant_status !== 'accepted') {
      throw notFound('Active call not found');
    }
    const user = await db.query(
      `SELECT first_name, last_name FROM users WHERE id = $1 AND company_id = $2 AND status = 'active'`,
      [request.auth.sub, request.auth.companyId]
    );
    if (!user.rows[0]) throw notFound('Active user not found');
    const displayName = [user.rows[0].first_name, user.rows[0].last_name].filter(Boolean).join(' ');
    const credentials = await createRoomToken({ roomName: call.room_name, userId: request.auth.sub, displayName });
    response.json({ call, livekit: credentials });
  }));

  router.post('/:callId/end', validate(callIdSchema, 'params'), validate(endSchema), asyncHandler(async (request, response) => {
    const activeCall = await getCallForUser(db, request.params.callId, request.auth.companyId, request.auth.sub);
    if (!activeCall || !['ringing', 'ongoing'].includes(activeCall.status)) throw notFound('Active call not found');
    if (activeCall.group_id && activeCall.created_by !== request.auth.sub) {
      await db.query(
        `UPDATE call_participants
         SET status = 'left', left_at = now()
         WHERE call_id = $1 AND user_id = $2 AND status IN ('accepted', 'joined')`,
        [request.params.callId, request.auth.sub]
      );
      await db.query(
        `INSERT INTO call_events (call_id, user_id, event_type, metadata)
         VALUES ($1, $2, 'left', jsonb_build_object('reason', $3::text))`,
        [request.params.callId, request.auth.sub, request.body.reason]
      );
      const call = await getCallForUser(db, request.params.callId, request.auth.companyId, request.auth.sub);
      emitCallUpdate(request, call.participant_ids, 'call:updated', call);
      response.json({ call });
      return;
    }
    const result = await db.query(
      `UPDATE calls c
       SET status = CASE WHEN c.status = 'ringing' THEN 'cancelled' ELSE 'ended' END,
           ended_at = now(), ended_by = $3, end_reason = $4, updated_at = now()
       FROM call_participants cp
       WHERE c.id = $1 AND c.company_id = $2 AND cp.call_id = c.id AND cp.user_id = $3
         AND c.status IN ('ringing', 'ongoing')
       RETURNING c.id`,
      [request.params.callId, request.auth.companyId, request.auth.sub, request.body.reason]
    );
    if (!result.rows[0]) throw notFound('Active call not found');
    await db.query(
      `INSERT INTO call_events (call_id, user_id, event_type, metadata)
       VALUES ($1, $2, 'ended', jsonb_build_object('reason', $3::text))`,
      [request.params.callId, request.auth.sub, request.body.reason]
    );
    const call = await getCallForUser(db, request.params.callId, request.auth.companyId, request.auth.sub);
    emitCallUpdate(request, call.participant_ids, 'call:updated', call);
    response.json({ call });
  }));

  return router;
}
