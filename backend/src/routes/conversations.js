import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { sendPushNotifications } from '../lib/push-notifications.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const idParamsSchema = z.object({ id: z.string().uuid() });
const messageParamsSchema = z.object({ id: z.string().uuid(), messageId: z.string().uuid() });
const forwardMessageSchema = z.object({ targetConversationId: z.string().uuid() });
const directSchema = z.object({ participantId: z.string().uuid() });
const groupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().default(''),
  memberIds: z.array(z.string().uuid()).min(1).max(99)
});
const messageSchema = z.object({ content: z.string().trim().min(1).max(4000) });
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const uploadDirectory = process.env.CHAT_UPLOAD_DIR || path.resolve(process.cwd(), 'uploads/chat');
const allowedMimeTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/csv'
]);
const audioMimeTypesByExtension = new Map([
  ['.aac', 'audio/aac'],
  ['.m4a', 'audio/mp4'],
  ['.mp3', 'audio/mpeg'],
  ['.ogg', 'audio/ogg'],
  ['.wav', 'audio/wav'],
  ['.webm', 'audio/webm'],
  ['.3gp', 'audio/3gpp']
]);

function safeFileName(value) {
  return path.basename(value || 'attachment').replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 180) || 'attachment';
}

function isAllowedMimeType(mimeType) {
  return mimeType.startsWith('image/') || mimeType.startsWith('audio/') || allowedMimeTypes.has(mimeType);
}

async function parseMultipartFile(request) {
  const contentType = request.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) throw new AppError(400, 'invalid_upload', 'A multipart file upload is required');
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_FILE_BYTES + 64 * 1024) throw new AppError(413, 'file_too_large', 'Files must be 10 MB or smaller');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'));
  if (headerEnd < 0) throw new AppError(400, 'invalid_upload', 'The uploaded file could not be read');
  const headers = body.subarray(0, headerEnd).toString('utf8');
  const fileNameMatch = headers.match(/filename="([^"]*)"/i);
  const mimeTypeMatch = headers.match(/content-type:\s*([^\r\n]+)/i);
  const endMarker = Buffer.from(`\r\n--${boundary}`);
  const fileStart = headerEnd + 4;
  const fileEnd = body.indexOf(endMarker, fileStart);
  if (!fileNameMatch || fileEnd < fileStart) throw new AppError(400, 'invalid_upload', 'Choose one file to upload');
  const data = body.subarray(fileStart, fileEnd);
  const fileName = safeFileName(fileNameMatch?.[1]);
  const suppliedMimeType = (mimeTypeMatch?.[1] || 'application/octet-stream').trim().toLowerCase();
  const mimeType = suppliedMimeType === 'application/octet-stream'
    ? audioMimeTypesByExtension.get(path.extname(fileName).toLowerCase()) || suppliedMimeType
    : suppliedMimeType;
  if (!data.length) throw new AppError(400, 'empty_file', 'The selected file is empty');
  if (data.length > MAX_FILE_BYTES) throw new AppError(413, 'file_too_large', 'Files must be 10 MB or smaller');
  if (!isAllowedMimeType(mimeType)) throw new AppError(400, 'unsupported_file_type', 'Upload an image, audio message, PDF, text, Word, or Excel file');
  return { data, fileName, mimeType };
}

async function requireMembership(db, conversationId, auth) {
  const result = await db.query(
    `SELECT c.id, c.conversation_type
     FROM conversations c
     JOIN conversation_members requester
       ON requester.conversation_id = c.id
      AND requester.user_id = $3
      AND requester.left_at IS NULL
     WHERE c.id = $1 AND c.company_id = $2
       AND c.is_archived = false
       AND (c.conversation_type = 'group' OR
            (c.conversation_type = 'direct' AND
             (SELECT count(*)
              FROM conversation_members recipient_scope
              WHERE recipient_scope.conversation_id = c.id
                AND recipient_scope.left_at IS NULL) = 2))`,
    [conversationId, auth.companyId, auth.sub]
  );
  if (!result.rows[0]) throw notFound('Conversation not found');
  return result.rows[0];
}

async function notifyConversationRecipients(db, { companyId, conversationId, senderId, message }) {
  try {
    const result = await db.query(
      `SELECT sender.first_name AS sender_first_name, sender.last_name AS sender_last_name,
              company.name AS company_name,
              recipient.id AS recipient_id,
              (SELECT count(*)::int
               FROM messages unread_message
               JOIN message_statuses unread_status
                 ON unread_status.message_id = unread_message.id
                AND unread_status.user_id = recipient.id
               WHERE unread_message.conversation_id = $2
                 AND unread_message.sender_id <> recipient.id
                 AND unread_message.deleted_at IS NULL
                 AND unread_status.status <> 'read') AS unread_count,
              array_remove(array_agg(device.push_token), NULL) AS push_tokens
       FROM users sender
       JOIN companies company ON company.id = $1
       JOIN conversation_members recipient_member
         ON recipient_member.conversation_id = $2
        AND recipient_member.user_id <> $3
        AND recipient_member.left_at IS NULL
       JOIN users recipient
         ON recipient.id = recipient_member.user_id
        AND recipient.company_id = $1
        AND recipient.status = 'active'
       LEFT JOIN user_devices device
         ON device.user_id = recipient.id
        AND device.company_id = $1
        AND device.status = 'active'
        AND device.push_token IS NOT NULL
       WHERE sender.id = $3 AND sender.company_id = $1
       GROUP BY sender.id, company.id, recipient.id`,
      [companyId, conversationId, senderId]
    );
    const sender = result.rows[0];
    if (!sender) return;

    const senderName = [sender.sender_first_name, sender.sender_last_name].filter(Boolean).join(' ') || 'Nexochat';
    const body = message.message_type === 'audio' ? `${senderName} sent a voice message` : message.message_type === 'text' ? `New message from ${senderName}` : `${senderName} sent an attachment`;
    const deliveries = await Promise.all(result.rows.map((row) => sendPushNotifications(row.push_tokens || [], { title: sender.company_name || 'Nexochat', body }, {
      type: 'direct_message',
      companyId,
      companyName: sender.company_name || '',
      conversationId,
      messageId: message.id,
      senderId,
      recipientId: row.recipient_id,
      unreadCount: row.unread_count || 1
    })));
    const invalidTokens = [...new Set(deliveries.flatMap((delivery) => delivery.invalidTokens))];
    if (invalidTokens.length) {
      await db.query(
        `UPDATE user_devices
         SET status = 'revoked', updated_at = now()
         WHERE company_id = $1 AND push_token = ANY($2::text[])`,
        [companyId, invalidTokens]
      );
    }
  } catch (error) {
    console.warn('Push notification could not be sent', error);
  }
}

function emitConversationUpdate(request, userIds, event, payload) {
  const io = request.app.get('io');
  if (!io) return;
  [...new Set(userIds)].forEach((userId) => io.to(`user:${userId}`).emit(event, payload));
}

export function createConversationsRouter(db) {
  const router = Router();
  router.use(authenticate(db));

  router.get('/', asyncHandler(async (request, response) => {
    const result = await db.query(
      `SELECT c.id, c.conversation_type, c.group_id, c.title,
              c.last_message_at, c.created_at,
              g.name AS group_name, g.description AS group_description,
              (SELECT count(*)::int FROM conversation_members member_count
               WHERE member_count.conversation_id = c.id AND member_count.left_at IS NULL) AS member_count,
              other_user.id AS participant_id,
              other_user.first_name AS participant_first_name,
              other_user.last_name AS participant_last_name,
              other_user.job_title AS participant_job_title,
              other_user.profile_photo_url AS participant_profile_photo_url,
              other_user.is_online AS participant_is_online,
              COALESCE(other_user.last_seen_at, other_user.last_login_at) AS participant_last_seen_at,
              last_message.id AS last_message_id,
              last_message.sender_id AS last_message_sender_id,
              last_message.message_type AS last_message_type,
              last_message.content AS last_message_content,
              (SELECT count(*)::int
               FROM messages unread_message
               JOIN message_statuses unread_status
                 ON unread_status.message_id = unread_message.id
                AND unread_status.user_id = $2
               WHERE unread_message.conversation_id = c.id
                 AND unread_message.sender_id <> $2
                 AND unread_message.deleted_at IS NULL
                 AND unread_status.status <> 'read') AS unread_count
       FROM conversations c
       JOIN conversation_members requester
         ON requester.conversation_id = c.id AND requester.user_id = $2 AND requester.left_at IS NULL
       LEFT JOIN groups g ON g.id = c.group_id AND g.company_id = c.company_id AND g.status = 'active'
       LEFT JOIN conversation_members other_member
         ON other_member.conversation_id = c.id AND other_member.user_id <> $2 AND other_member.left_at IS NULL
        AND c.conversation_type = 'direct'
       LEFT JOIN users other_user ON other_user.id = other_member.user_id AND other_user.company_id = $1
       LEFT JOIN messages last_message ON last_message.id = c.last_message_id AND last_message.deleted_at IS NULL
       WHERE c.company_id = $1 AND c.is_archived = false
         AND (c.conversation_type = 'group' OR
              (c.conversation_type = 'direct' AND
               (SELECT count(*) FROM conversation_members recipient_scope
                WHERE recipient_scope.conversation_id = c.id AND recipient_scope.left_at IS NULL) = 2))
       ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC`,
      [request.auth.companyId, request.auth.sub]
    );
    response.json({ conversations: result.rows });
  }));

  router.post('/groups', validate(groupSchema), asyncHandler(async (request, response) => {
    const memberIds = [...new Set([request.auth.sub, ...request.body.memberIds])];
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const members = await client.query(
        `SELECT id FROM users
         WHERE company_id = $1 AND status = 'active' AND id = ANY($2::uuid[])`,
        [request.auth.companyId, memberIds]
      );
      if (members.rows.length !== memberIds.length) {
        throw new AppError(400, 'invalid_group_members', 'Every group member must be an active colleague in your company');
      }
      const groupResult = await client.query(
        `INSERT INTO groups
          (company_id, name, description, group_type, scope_type, privacy_type, created_by)
         VALUES ($1, $2, NULLIF($3, ''), 'custom', 'custom', 'private', $4)
         RETURNING id, name, description, created_at`,
        [request.auth.companyId, request.body.name, request.body.description, request.auth.sub]
      );
      const group = groupResult.rows[0];
      const conversationResult = await client.query(
        `INSERT INTO conversations (company_id, group_id, conversation_type, title, created_by)
         VALUES ($1, $2, 'group', $3, $4)
         RETURNING id, group_id, conversation_type, title, created_at, last_message_at`,
        [request.auth.companyId, group.id, group.name, request.auth.sub]
      );
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role)
         SELECT $1, member_id, CASE WHEN member_id = $2 THEN 'admin' ELSE 'member' END
         FROM unnest($3::uuid[]) AS member_id`,
        [group.id, request.auth.sub, memberIds]
      );
      await client.query(
        `INSERT INTO conversation_members (conversation_id, user_id, role)
         SELECT $1, member_id, CASE WHEN member_id = $2 THEN 'admin' ELSE 'member' END
         FROM unnest($3::uuid[]) AS member_id`,
        [conversationResult.rows[0].id, request.auth.sub, memberIds]
      );
      await client.query('COMMIT');
      response.status(201).json({
        conversation: {
          ...conversationResult.rows[0],
          group_name: group.name,
          group_description: group.description,
          member_count: memberIds.length,
        }
      });
    } catch (error) {
      await client.query('ROLLBACK');
      if (error?.code === '23505') throw new AppError(409, 'group_name_exists', 'A group with this name already exists');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.post('/direct', validate(directSchema), asyncHandler(async (request, response) => {
    if (request.body.participantId === request.auth.sub) {
      throw new AppError(400, 'self_conversation', 'You cannot start a direct chat with yourself');
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const participant = await client.query(
        `SELECT id, first_name, last_name, job_title, profile_photo_url
         FROM users WHERE id = $1 AND company_id = $2 AND status = 'active'`,
        [request.body.participantId, request.auth.companyId]
      );
      if (!participant.rows[0]) throw notFound('Colleague not found');

      const pair = [request.auth.sub, request.body.participantId].sort();
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${request.auth.companyId}:${pair.join(':')}`]);
      let conversation = await client.query(
        `SELECT c.id, c.created_at, c.last_message_at
         FROM conversations c
         JOIN conversation_members first_member ON first_member.conversation_id = c.id AND first_member.user_id = $1 AND first_member.left_at IS NULL
         JOIN conversation_members second_member ON second_member.conversation_id = c.id AND second_member.user_id = $2 AND second_member.left_at IS NULL
         WHERE c.company_id = $3 AND c.conversation_type = 'direct' AND c.is_archived = false
           AND (SELECT count(*) FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.left_at IS NULL) = 2
         LIMIT 1`,
        [pair[0], pair[1], request.auth.companyId]
      );

      if (!conversation.rows[0]) {
        conversation = await client.query(
          `INSERT INTO conversations (company_id, conversation_type, created_by)
           VALUES ($1, 'direct', $2)
           RETURNING id, created_at, last_message_at`,
          [request.auth.companyId, request.auth.sub]
        );
        await client.query(
          `INSERT INTO conversation_members (conversation_id, user_id)
           VALUES ($1, $2), ($1, $3)`,
          [conversation.rows[0].id, pair[0], pair[1]]
        );
      }

      await client.query('COMMIT');
      response.json({ conversation: { ...conversation.rows[0], participant: participant.rows[0] } });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.get('/:id/messages', validate(idParamsSchema, 'params'), asyncHandler(async (request, response) => {
    const membership = await requireMembership(db, request.params.id, request.auth);
    const result = await db.query(
      `SELECT m.id, m.conversation_id, m.sender_id, m.message_type, m.content, m.metadata,
              m.edited_at, m.created_at,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name,
              CASE WHEN m.sender_id = $3 THEN COALESCE((
                SELECT CASE
                  WHEN bool_and(recipient_status.status = 'read') THEN 'read'
                  WHEN bool_and(recipient_status.status IN ('delivered', 'read')) THEN 'delivered'
                  ELSE 'sent'
                END
                FROM message_statuses recipient_status
                WHERE recipient_status.message_id = m.id
                  AND recipient_status.user_id <> m.sender_id
              ), 'sent') ELSE NULL END AS delivery_status,
              CASE WHEN $4::boolean AND m.sender_id = $3 THEN (
                SELECT jsonb_build_object(
                  'total', count(*),
                  'delivered', count(*) FILTER (WHERE receipt.status IN ('delivered', 'read')),
                  'readBy', COALESCE(jsonb_agg(concat_ws(' ', recipient.first_name, recipient.last_name)
                    ORDER BY recipient.first_name, recipient.last_name, recipient.id)
                    FILTER (WHERE receipt.status = 'read'), '[]'::jsonb)
                )
                FROM message_statuses receipt
                JOIN users recipient ON recipient.id = receipt.user_id AND recipient.company_id = m.company_id
                WHERE receipt.message_id = m.id AND receipt.user_id <> m.sender_id
              ) END AS group_receipts,
              COALESCE(jsonb_agg(jsonb_build_object(
                'id', a.id, 'file_name', a.file_name, 'mime_type', a.mime_type, 'file_size', a.file_size
              )) FILTER (WHERE a.id IS NOT NULL), '[]'::jsonb) AS attachments
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN attachments a ON a.message_id = m.id
       WHERE m.conversation_id = $1 AND m.company_id = $2 AND m.deleted_at IS NULL
       GROUP BY m.id, u.id
       ORDER BY m.created_at ASC
       LIMIT 200`,
      [request.params.id, request.auth.companyId, request.auth.sub, membership.conversation_type === 'group']
    );
    response.json({ messages: result.rows });
  }));

  router.post('/:id/delivered', validate(idParamsSchema, 'params'), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    const result = await db.query(
      `UPDATE message_statuses status
       SET status = 'delivered', updated_at = now()
       FROM messages message
       WHERE status.message_id = message.id
         AND message.conversation_id = $1
         AND message.company_id = $2
         AND status.user_id = $3
         AND message.sender_id <> $3
         AND status.status = 'sent'
       RETURNING message.id AS message_id, message.sender_id`,
      [request.params.id, request.auth.companyId, request.auth.sub]
    );
    emitConversationUpdate(request, result.rows.map((row) => row.sender_id), 'message:status', {
      conversationId: request.params.id
    });
    response.json({ deliveredCount: result.rows.length });
  }));

  router.post('/:id/read', validate(idParamsSchema, 'params'), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    const result = await db.query(
      `UPDATE message_statuses status
       SET status = 'read', updated_at = now()
       FROM messages message
       WHERE status.message_id = message.id
         AND message.conversation_id = $1
         AND message.company_id = $2
         AND status.user_id = $3
         AND message.sender_id <> $3
         AND status.status <> 'read'
       RETURNING status.id, message.sender_id`,
      [request.params.id, request.auth.companyId, request.auth.sub]
    );
    emitConversationUpdate(request, result.rows.map((row) => row.sender_id), 'message:status', {
      conversationId: request.params.id
    });
    response.json({ readCount: result.rows.length });
  }));

  router.post('/:id/attachments', validate(idParamsSchema, 'params'), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    const upload = await parseMultipartFile(request);
    await mkdir(uploadDirectory, { recursive: true });
    const extension = path.extname(upload.fileName).slice(0, 12);
    const storedName = `${randomUUID()}${extension}`;
    const storedPath = path.join(uploadDirectory, storedName);
    await writeFile(storedPath, upload.data, { flag: 'wx' });

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const messageResult = await client.query(
        `INSERT INTO messages (company_id, conversation_id, sender_id, message_type)
         VALUES ($1, $2, $3, $4)
         RETURNING id, conversation_id, sender_id, message_type, content, edited_at, created_at`,
        [request.auth.companyId, request.params.id, request.auth.sub,
          upload.mimeType.startsWith('image/') ? 'image' : upload.mimeType.startsWith('audio/') ? 'audio' : 'file']
      );
      const message = messageResult.rows[0];
      const attachmentResult = await client.query(
        `INSERT INTO attachments
          (company_id, message_id, file_name, file_path, file_type, mime_type, file_size, checksum, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, file_name, mime_type, file_size`,
        [request.auth.companyId, message.id, upload.fileName, storedName,
          upload.mimeType.startsWith('image/') ? 'image' : upload.mimeType.startsWith('audio/') ? 'audio' : 'file', upload.mimeType,
          upload.data.length, createHash('sha256').update(upload.data).digest('hex'), request.auth.sub]
      );
      await client.query(
        `UPDATE conversations SET last_message_id = $1, last_message_at = $2, updated_at = now()
         WHERE id = $3 AND company_id = $4`,
        [message.id, message.created_at, request.params.id, request.auth.companyId]
      );
      const statusResult = await client.query(
        `INSERT INTO message_statuses (message_id, user_id, status)
         SELECT $1, cm.user_id, 'sent'
         FROM conversation_members cm
         WHERE cm.conversation_id = $2 AND cm.left_at IS NULL
         RETURNING user_id`,
        [message.id, request.params.id]
      );
      await client.query('COMMIT');
      const responseMessage = { ...message, attachments: attachmentResult.rows, delivery_status: 'sent' };
      emitConversationUpdate(request, statusResult.rows.map((row) => row.user_id), 'message:new', {
        conversationId: request.params.id,
        messageId: message.id
      });
      await notifyConversationRecipients(db, {
        companyId: request.auth.companyId,
        conversationId: request.params.id,
        senderId: request.auth.sub,
        message
      });
      response.status(201).json({ message: responseMessage });
    } catch (error) {
      await client.query('ROLLBACK');
      await unlink(storedPath).catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }));

  router.get('/:id/attachments/:attachmentId', validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), 'params'), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    const result = await db.query(
      `SELECT a.id, a.file_name, a.file_path, a.mime_type
       FROM attachments a
       JOIN messages m ON m.id = a.message_id
       WHERE a.id = $1 AND m.conversation_id = $2 AND a.company_id = $3 AND m.deleted_at IS NULL`,
      [request.params.attachmentId, request.params.id, request.auth.companyId]
    );
    const attachment = result.rows[0];
    if (!attachment) throw notFound('Attachment not found');
    const filePath = path.join(uploadDirectory, path.basename(attachment.file_path));
    const file = await readFile(filePath).catch(() => null);
    if (!file) throw notFound('Attachment file not found');
    await db.query('UPDATE attachments SET download_count = download_count + 1 WHERE id = $1', [attachment.id]);
    response.setHeader('Content-Type', attachment.mime_type || 'application/octet-stream');
    response.setHeader('Content-Disposition', `attachment; filename="${safeFileName(attachment.file_name)}"`);
    response.send(file);
  }));

  router.post('/:id/messages', validate(idParamsSchema, 'params'), validate(messageSchema), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `INSERT INTO messages (company_id, conversation_id, sender_id, content)
         VALUES ($1, $2, $3, $4)
         RETURNING id, conversation_id, sender_id, message_type, content, edited_at, created_at`,
        [request.auth.companyId, request.params.id, request.auth.sub, request.body.content]
      );
      const message = result.rows[0];
      await client.query(
        `UPDATE conversations SET last_message_id = $1, last_message_at = $2, updated_at = now()
         WHERE id = $3 AND company_id = $4`,
        [message.id, message.created_at, request.params.id, request.auth.companyId]
      );
      const statusResult = await client.query(
        `INSERT INTO message_statuses (message_id, user_id, status)
         SELECT $1, cm.user_id, 'sent'
         FROM conversation_members cm
         WHERE cm.conversation_id = $2 AND cm.left_at IS NULL
         RETURNING user_id`,
        [message.id, request.params.id]
      );
      await client.query('COMMIT');
      emitConversationUpdate(request, statusResult.rows.map((row) => row.user_id), 'message:new', {
        conversationId: request.params.id,
        messageId: message.id
      });
      await notifyConversationRecipients(db, {
        companyId: request.auth.companyId,
        conversationId: request.params.id,
        senderId: request.auth.sub,
        message
      });
      response.status(201).json({ message: { ...message, delivery_status: 'sent' } });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.post('/:id/messages/:messageId/forward', validate(messageParamsSchema, 'params'), validate(forwardMessageSchema), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    await requireMembership(db, request.body.targetConversationId, request.auth);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const sourceResult = await client.query(
        `SELECT id, message_type, content, metadata
         FROM messages
         WHERE id = $1 AND conversation_id = $2 AND company_id = $3 AND deleted_at IS NULL`,
        [request.params.messageId, request.params.id, request.auth.companyId]
      );
      const source = sourceResult.rows[0];
      if (!source) throw notFound('Message not found');

      const result = await client.query(
        `INSERT INTO messages (company_id, conversation_id, sender_id, message_type, content, metadata)
         VALUES ($1, $2, $3, $4, $5,
           COALESCE($6::jsonb, '{}'::jsonb) || jsonb_build_object(
             'forwardedFromMessageId', $7::text,
             'forwardedBy', $3::text,
             'forwardedAt', now()
           ))
         RETURNING id, conversation_id, sender_id, message_type, content, metadata, edited_at, created_at`,
        [request.auth.companyId, request.body.targetConversationId, request.auth.sub,
          source.message_type, source.content, JSON.stringify(source.metadata || {}), source.id]
      );
      const message = result.rows[0];
      const attachmentResult = await client.query(
        `INSERT INTO attachments
          (company_id, message_id, file_name, file_path, file_type, mime_type, file_size, checksum, uploaded_by)
         SELECT company_id, $1, file_name, file_path, file_type, mime_type, file_size, checksum, $2
         FROM attachments
         WHERE message_id = $3 AND company_id = $4
         RETURNING id, file_name, mime_type, file_size`,
        [message.id, request.auth.sub, source.id, request.auth.companyId]
      );
      await client.query(
        `UPDATE conversations SET last_message_id = $1, last_message_at = $2, updated_at = now()
         WHERE id = $3 AND company_id = $4`,
        [message.id, message.created_at, request.body.targetConversationId, request.auth.companyId]
      );
      const statusResult = await client.query(
        `INSERT INTO message_statuses (message_id, user_id, status)
         SELECT $1, cm.user_id, 'sent'
         FROM conversation_members cm
         WHERE cm.conversation_id = $2 AND cm.left_at IS NULL
         RETURNING user_id`,
        [message.id, request.body.targetConversationId]
      );
      await client.query('COMMIT');
      const responseMessage = { ...message, attachments: attachmentResult.rows, delivery_status: 'sent' };
      emitConversationUpdate(request, statusResult.rows.map((row) => row.user_id), 'message:new', {
        conversationId: request.body.targetConversationId,
        messageId: message.id
      });
      await notifyConversationRecipients(db, {
        companyId: request.auth.companyId,
        conversationId: request.body.targetConversationId,
        senderId: request.auth.sub,
        message
      });
      response.status(201).json({ message: responseMessage });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.delete('/:id/messages/:messageId', validate(messageParamsSchema, 'params'), asyncHandler(async (request, response) => {
    await requireMembership(db, request.params.id, request.auth);
    const messageResult = await db.query(
      `SELECT id, sender_id
       FROM messages
       WHERE id = $1 AND conversation_id = $2 AND company_id = $3 AND deleted_at IS NULL`,
      [request.params.messageId, request.params.id, request.auth.companyId]
    );
    const message = messageResult.rows[0];
    if (!message) throw notFound('Message not found');
    if (message.sender_id !== request.auth.sub) {
      throw new AppError(403, 'message_delete_forbidden', 'You can delete only messages that you sent');
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE messages
         SET deleted_at = now(), deleted_by = $1, content = NULL
         WHERE id = $2 AND conversation_id = $3 AND company_id = $4 AND deleted_at IS NULL`,
        [request.auth.sub, request.params.messageId, request.params.id, request.auth.companyId]
      );
      await client.query(
        `UPDATE conversations
         SET last_message_id = (
               SELECT latest.id FROM messages latest
               WHERE latest.conversation_id = $1 AND latest.company_id = $2 AND latest.deleted_at IS NULL
               ORDER BY latest.created_at DESC LIMIT 1
             ),
             last_message_at = (
               SELECT latest.created_at FROM messages latest
               WHERE latest.conversation_id = $1 AND latest.company_id = $2 AND latest.deleted_at IS NULL
               ORDER BY latest.created_at DESC LIMIT 1
             ),
             updated_at = now()
         WHERE id = $1 AND company_id = $2`,
        [request.params.id, request.auth.companyId]
      );
      const members = await client.query(
        `SELECT user_id FROM conversation_members
         WHERE conversation_id = $1 AND left_at IS NULL`,
        [request.params.id]
      );
      await client.query('COMMIT');
      emitConversationUpdate(request, members.rows.map((row) => row.user_id), 'message:deleted', {
        conversationId: request.params.id,
        messageId: request.params.messageId
      });
      response.json({ deleted: true, messageId: request.params.messageId });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  return router;
}
