import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL ??= 'postgresql://localhost:5432/bizchat_local';
process.env.JWT_SECRET ??= 'test_secret_at_least_16_chars';
process.env.CHAT_UPLOAD_DIR ??= '/tmp/bizchat-test-uploads';
process.env.PROFILE_PHOTO_DIR ??= '/tmp/bizchat-test-profile-photos';

const { createApp: createRealApp } = await import('../src/app.js');
const { env } = await import('../src/config/env.js');
const { createRoomToken } = await import('../src/lib/livekit.js');
const { normalizeMobileNumber } = await import('../src/lib/phone-number.js');

const sessionRoles = new Map();

function signToken(claims, ...options) {
  sessionRoles.set(claims.sub, claims.role);
  return jwt.sign(claims, ...options);
}

// Signed-in test users are active; account-security.test.js covers revoked sessions.
function createApp(db) {
  return createRealApp({
    ...db,
    query: (sql, values) => /^SELECT u\.role\s+FROM users u JOIN companies c/.test(sql)
      ? { rows: [{ role: sessionRoles.get(values[0]) }] }
      : db.query(sql, values)
  });
}

function fakeDb(query = async () => ({ rows: [] })) {
  return { query };
}

test('mobile numbers are normalized to international format', () => {
  assert.equal(normalizeMobileNumber('+966 53 654 7919'), '+966536547919');
  assert.equal(normalizeMobileNumber('0091-98765-43210'), '+919876543210');
});

test('GET /api/health reports service health', async () => {
  const response = await request(createApp(fakeDb())).get('/api/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'ok');
  assert.equal(response.body.service, 'bizchat-api');
});

test('GET /api/health/ready checks the database', async () => {
  const response = await request(createApp(fakeDb())).get('/api/health/ready');
  assert.equal(response.status, 200);
  assert.equal(response.body.database, 'connected');
});

test('POST /api/auth/login validates input', async () => {
  const response = await request(createApp(fakeDb())).post('/api/auth/login').send({});
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'validation_error');
});

test('login enters directly when credentials match one active company', async () => {
  const passwordHash = await bcrypt.hash('password123', 4);
  const user = {
    id: '6975b187-ad72-42df-bb73-85ea968c5722',
    company_id: '9ed485e6-054f-4c3f-8d98-0b0f55662d72',
    first_name: 'Manoj',
    last_name: 'Chendran',
    mobile_number: '+919995764088',
    role: 'super_admin',
    status: 'active',
    company_name: 'Jaab Family',
    company_slug: 'jaab',
    company_status: 'active',
    password_hash: passwordHash,
  };
  const db = fakeDb(async (sql) => ({ rows: sql.includes('SELECT u.*') ? [user] : [] }));
  const response = await request(createApp(db))
    .post('/api/auth/login')
    .send({ identifier: '+919995764088', password: 'password123' });

  assert.equal(response.status, 200);
  assert.equal(response.body.requiresCompanySelection, false);
  assert.equal(response.body.user.company_slug, 'jaab');
  assert.ok(response.body.token);
  assert.equal(response.body.user.password_hash, undefined);
});

test('login offers only password-matched companies and issues a scoped token after selection', async () => {
  const passwordHash = await bcrypt.hash('password123', 4);
  const users = [
    {
      id: '6975b187-ad72-42df-bb73-85ea968c5722', company_id: '9ed485e6-054f-4c3f-8d98-0b0f55662d72',
      first_name: 'Manoj', mobile_number: '+919995764088', role: 'super_admin', status: 'active',
      company_name: 'Jaab Family', company_slug: 'jaab', company_status: 'active', password_hash: passwordHash,
    },
    {
      id: '58206e63-d140-4d66-882f-e62d9ce3e450', company_id: '27a87832-8c4f-4971-843a-a92de1149263',
      first_name: 'Manoj', mobile_number: '+919995764088', role: 'user', status: 'active',
      company_name: 'Test Company', company_slug: 'test-company', company_status: 'active', password_hash: passwordHash,
    },
  ];
  const db = fakeDb(async (sql, values) => {
    if (sql.includes('ORDER BY c.name')) return { rows: users };
    if (sql.includes('WHERE u.id = $1')) return { rows: users.filter((user) => user.id === values[0] && user.company_id === values[1]) };
    return { rows: [] };
  });
  const app = createApp(db);
  const loginResponse = await request(app)
    .post('/api/auth/login')
    .send({ identifier: '+919995764088', password: 'password123' });

  assert.equal(loginResponse.status, 200);
  assert.equal(loginResponse.body.requiresCompanySelection, true);
  assert.deepEqual(loginResponse.body.companies.map((company) => company.name), ['Jaab Family', 'Test Company']);
  assert.ok(loginResponse.body.selectionToken);

  const selectionResponse = await request(app)
    .post('/api/auth/select-company')
    .send({ selectionToken: loginResponse.body.selectionToken, companyId: users[1].company_id });
  assert.equal(selectionResponse.status, 200);
  assert.equal(selectionResponse.body.user.company_slug, 'test-company');
  const claims = jwt.verify(selectionResponse.body.token, env.JWT_SECRET);
  assert.equal(claims.companyId, users[1].company_id);
  assert.equal(claims.role, 'user');
});

test('signed-in users can switch only to an active company linked by mobile or email', async () => {
  const sourceCompanyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const targetCompanyId = '27a87832-8c4f-4971-843a-a92de1149263';
  const sourceUserId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const targetUser = {
    id: '58206e63-d140-4d66-882f-e62d9ce3e450',
    company_id: targetCompanyId,
    first_name: 'Manoj',
    last_name: 'Chendran',
    mobile_number: '+919995764088',
    email: 'manoj@example.com',
    role: 'company_admin',
    status: 'active',
    company_name: 'iCON Systems',
    company_slug: 'icon',
    company_status: 'active',
    password_hash: await bcrypt.hash('target-password', 4),
  };
  const token = signToken({ sub: sourceUserId, companyId: sourceCompanyId, role: 'user' }, env.JWT_SECRET);
  const db = fakeDb(async (sql) => {
    if (sql.includes('WITH source_user AS')) return { rows: [targetUser] };
    return { rows: [] };
  });

  const app = createApp(db);
  const switchCompany = (password) => request(app)
    .post('/api/auth/switch-company')
    .set('Authorization', `Bearer ${token}`)
    .send({ companyId: targetCompanyId, password });
  assert.equal((await switchCompany()).body.error.code, 'password_required');
  assert.equal((await switchCompany('wrong-password')).status, 403);
  const response = await switchCompany('target-password');

  assert.equal(response.status, 200);
  assert.equal(response.body.user.company_id, targetCompanyId);
  assert.equal(response.body.user.company_slug, 'icon');
  assert.equal(response.body.user.password_hash, undefined);
  const claims = jwt.verify(response.body.token, env.JWT_SECRET);
  assert.equal(claims.sub, targetUser.id);
  assert.equal(claims.companyId, targetCompanyId);
});

test('protected routes require a bearer token', async () => {
  const response = await request(createApp(fakeDb())).get('/api/companies/current');
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, 'authentication_required');
});

test('company data is scoped to the company in the token', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const token = signToken({ sub: 'user-id', companyId, role: 'user' }, env.JWT_SECRET);
  let queryValues;
  const db = fakeDb(async (_sql, values) => {
    queryValues = values;
    return { rows: [{ id: companyId, name: 'Test Company' }] };
  });
  const response = await request(createApp(db))
    .get('/api/companies/current')
    .set('Authorization', `Bearer ${token}`);

  assert.equal(response.status, 200);
  assert.deepEqual(queryValues, [companyId]);
});

test('only super admins can create another company', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const token = signToken({ sub: 'company-admin-id', companyId, role: 'company_admin' }, env.JWT_SECRET);
  const response = await request(createApp(fakeDb()))
    .post('/api/companies')
    .set('Authorization', `Bearer ${token}`)
    .send({});

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'forbidden');
});

test('company administrators can assign a normal user as company admin', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const adminId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const userId = '58206e63-d140-4d66-882f-e62d9ce3e450';
  const token = signToken({ sub: adminId, companyId, role: 'company_admin' }, env.JWT_SECRET);
  const client = {
    async query(sql) {
      if (sql.includes('SELECT id, role FROM users')) return { rows: [{ id: userId, role: 'user' }] };
      if (sql.includes('UPDATE users SET')) return { rows: [{ id: userId, company_id: companyId, role: 'company_admin', status: 'active' }] };
      return { rows: [] };
    },
    release() {},
  };
  const db = { query: (...args) => client.query(...args), connect: async () => client };

  const response = await request(createApp(db))
    .patch(`/api/users/${userId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ role: 'company_admin' });

  assert.equal(response.status, 200);
  assert.equal(response.body.user.role, 'company_admin');
});

test('company administrators can delete another normal user but not themselves', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const adminId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const userId = '58206e63-d140-4d66-882f-e62d9ce3e450';
  const token = signToken({ sub: adminId, companyId, role: 'company_admin' }, env.JWT_SECRET);
  let deactivated = false;
  let devicesRevoked = false;
  const db = fakeDb(async (sql) => {
    if (sql.includes('SELECT id, role FROM users')) return { rows: [{ id: userId, role: 'user' }] };
    if (sql.includes("UPDATE users SET status = 'inactive'")) deactivated = true;
    if (sql.includes("UPDATE user_devices SET status = 'revoked'")) devicesRevoked = true;
    return { rows: [] };
  });

  const response = await request(createApp(db))
    .delete(`/api/users/${userId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(response.status, 200);
  assert.equal(response.body.deleted, true);
  assert.equal(deactivated, true);
  assert.equal(devicesRevoked, true);

  const selfResponse = await request(createApp(db))
    .delete(`/api/users/${adminId}`)
    .set('Authorization', `Bearer ${token}`);
  assert.equal(selfResponse.status, 400);
  assert.equal(selfResponse.body.error.code, 'self_delete');
});

test('users can upload only their own company-scoped profile photo', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let updatedValues;
  const db = fakeDb(async (sql, values) => {
    if (sql.includes('SELECT id, profile_photo_url')) return { rows: [{ id: userId, profile_photo_url: null }] };
    if (sql.includes('UPDATE users SET profile_photo_url')) {
      updatedValues = values;
      return { rows: [{ id: userId, profile_photo_url: values[0] }] };
    }
    return { rows: [] };
  });

  try {
    const response = await request(createApp(db))
      .post('/api/users/me/photo')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('profile-image'), { filename: 'profile.png', contentType: 'image/png' });

    assert.equal(response.status, 200);
    assert.match(response.body.user.profile_photo_url, new RegExp(`^/users/${userId}/photo/.+\\.png$`));
    assert.deepEqual(updatedValues.slice(1), [userId, companyId]);
  } finally {
    await rm(process.env.PROFILE_PHOTO_DIR, { recursive: true, force: true });
  }
});

test('direct-chat messages are hidden from users who are not recipients', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const outsiderId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const token = signToken({ sub: outsiderId, companyId, role: 'company_admin' }, env.JWT_SECRET);
  let messageQueryReached = false;
  const db = fakeDb(async (sql, values) => {
    if (sql.includes('FROM messages')) messageQueryReached = true;
    assert.deepEqual(values, [conversationId, companyId, outsiderId]);
    return { rows: [] };
  });

  const response = await request(createApp(db))
    .get(`/api/conversations/${conversationId}/messages`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'not_found');
  assert.equal(messageQueryReached, false);
});

test('conversation recipients can upload a private attachment', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const messageId = '004c8766-31f7-42bd-8c4a-5c7542019f0b';
  const attachmentId = '55ac614f-a519-4755-93d1-5d5e638c1d38';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let statusSql;
  const client = {
    async query(sql) {
      if (sql.includes('INSERT INTO messages')) return { rows: [{ id: messageId, conversation_id: conversationId, sender_id: userId, message_type: 'file', content: null, edited_at: null, created_at: new Date().toISOString() }] };
      if (sql.includes('INSERT INTO attachments')) return { rows: [{ id: attachmentId, file_name: 'hello.txt', mime_type: 'text/plain', file_size: 5 }] };
      if (sql.includes('INSERT INTO message_statuses')) statusSql = sql;
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async query() { return { rows: [{ id: conversationId }] }; },
    async connect() { return client; },
  };

  try {
    const response = await request(createApp(db))
      .post(`/api/conversations/${conversationId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('hello'), { filename: 'hello.txt', contentType: 'text/plain' });

    assert.equal(response.status, 201);
    assert.equal(response.body.message.attachments[0].file_name, 'hello.txt');
    assert.match(statusSql, /SELECT \$1, cm\.user_id, 'sent'/);
    assert.doesNotMatch(statusSql, /'delivered'/);
  } finally {
    await rm(process.env.CHAT_UPLOAD_DIR, { recursive: true, force: true });
  }
});

test('conversation recipients can send a private voice message', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const messageId = '004c8766-31f7-42bd-8c4a-5c7542019f0b';
  const attachmentId = '55ac614f-a519-4755-93d1-5d5e638c1d38';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let messageValues;
  let attachmentValues;
  const client = {
    async query(sql, values) {
      if (sql.includes('INSERT INTO messages')) {
        messageValues = values;
        return { rows: [{ id: messageId, conversation_id: conversationId, sender_id: userId, message_type: 'audio', content: null, edited_at: null, created_at: new Date().toISOString() }] };
      }
      if (sql.includes('INSERT INTO attachments')) {
        attachmentValues = values;
        return { rows: [{ id: attachmentId, file_name: 'voice-message.m4a', mime_type: 'audio/mp4', file_size: 5 }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async query() { return { rows: [{ id: conversationId }] }; },
    async connect() { return client; },
  };

  try {
    const response = await request(createApp(db))
      .post(`/api/conversations/${conversationId}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('voice'), { filename: 'voice-message.m4a', contentType: 'audio/mp4' });

    assert.equal(response.status, 201);
    assert.equal(response.body.message.message_type, 'audio');
    assert.equal(response.body.message.attachments[0].mime_type, 'audio/mp4');
    assert.equal(messageValues[3], 'audio');
    assert.equal(attachmentValues[4], 'audio');
  } finally {
    await rm(process.env.CHAT_UPLOAD_DIR, { recursive: true, force: true });
  }
});

test('mark-read updates only the signed-in recipient conversation state', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let updateValues;
  let queryNumber = 0;
  const db = fakeDb(async (_sql, values) => {
    queryNumber += 1;
    if (queryNumber === 1) return { rows: [{ id: conversationId }] };
    updateValues = values;
    return { rows: [{ id: 'status-1' }, { id: 'status-2' }] };
  });

  const response = await request(createApp(db))
    .post(`/api/conversations/${conversationId}/read`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(response.status, 200);
  assert.equal(response.body.readCount, 2);
  assert.deepEqual(updateValues, [conversationId, companyId, userId]);
});

test('mark-delivered advances only sent messages for the signed-in recipient', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const senderId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let updateSql;
  let updateValues;
  let queryNumber = 0;
  const db = fakeDb(async (sql, values) => {
    queryNumber += 1;
    if (queryNumber === 1) return { rows: [{ id: conversationId }] };
    updateSql = sql;
    updateValues = values;
    return { rows: [{ message_id: '004c8766-31f7-42bd-8c4a-5c7542019f0b', sender_id: senderId }] };
  });

  const response = await request(createApp(db))
    .post(`/api/conversations/${conversationId}/delivered`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(response.status, 200);
  assert.equal(response.body.deliveredCount, 1);
  assert.match(updateSql, /status\.status = 'sent'/);
  assert.deepEqual(updateValues, [conversationId, companyId, userId]);
});

test('conversation members can forward voice messages with their attachments', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const sourceConversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const targetConversationId = '6b99ca34-48b5-4bbf-8910-3948db41c991';
  const sourceMessageId = '004c8766-31f7-42bd-8c4a-5c7542019f0b';
  const forwardedMessageId = '94cff65f-8b07-4872-99c7-a42850621b1e';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let attachmentCopyValues;
  const client = {
    async query(sql, values) {
      if (sql.includes('SELECT id, message_type, content, metadata')) {
        return { rows: [{ id: sourceMessageId, message_type: 'audio', content: null, metadata: {} }] };
      }
      if (sql.includes('INSERT INTO messages')) {
        return { rows: [{ id: forwardedMessageId, conversation_id: targetConversationId, sender_id: userId, message_type: 'audio', content: null, metadata: { forwardedFromMessageId: sourceMessageId }, edited_at: null, created_at: new Date().toISOString() }] };
      }
      if (sql.includes('INSERT INTO attachments')) {
        attachmentCopyValues = values;
        return { rows: [{ id: '55ac614f-a519-4755-93d1-5d5e638c1d38', file_name: 'voice.m4a', mime_type: 'audio/mp4', file_size: 1200 }] };
      }
      if (sql.includes('INSERT INTO message_statuses')) return { rows: [{ user_id: userId }] };
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async query(sql) {
      if (sql.includes('FROM conversations c')) return { rows: [{ id: sourceConversationId }] };
      return { rows: [] };
    },
    async connect() { return client; },
  };

  const response = await request(createApp(db))
    .post(`/api/conversations/${sourceConversationId}/messages/${sourceMessageId}/forward`)
    .set('Authorization', `Bearer ${token}`)
    .send({ targetConversationId });

  assert.equal(response.status, 201);
  assert.equal(response.body.message.message_type, 'audio');
  assert.equal(response.body.message.attachments[0].file_name, 'voice.m4a');
  assert.deepEqual(attachmentCopyValues, [forwardedMessageId, userId, sourceMessageId, companyId]);
});

test('users cannot delete messages sent by another conversation member', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const otherUserId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const messageId = '004c8766-31f7-42bd-8c4a-5c7542019f0b';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  const db = fakeDb(async (sql) => {
    if (sql.includes('FROM conversations c')) return { rows: [{ id: conversationId }] };
    if (sql.includes('SELECT id, sender_id')) return { rows: [{ id: messageId, sender_id: otherUserId }] };
    return { rows: [] };
  });

  const response = await request(createApp(db))
    .delete(`/api/conversations/${conversationId}/messages/${messageId}`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'message_delete_forbidden');
});

test('message senders can soft-delete their own message and refresh the conversation preview', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const messageId = '004c8766-31f7-42bd-8c4a-5c7542019f0b';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let deleteValues;
  let conversationRefreshSql;
  const client = {
    async query(sql, values) {
      if (sql.includes('UPDATE messages')) deleteValues = values;
      if (sql.includes('UPDATE conversations')) conversationRefreshSql = sql;
      if (sql.includes('SELECT user_id FROM conversation_members')) return { rows: [{ user_id: userId }] };
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async query(sql) {
      if (sql.includes('FROM conversations c')) return { rows: [{ id: conversationId }] };
      if (sql.includes('SELECT id, sender_id')) return { rows: [{ id: messageId, sender_id: userId }] };
      return { rows: [] };
    },
    async connect() { return client; },
  };

  const response = await request(createApp(db))
    .delete(`/api/conversations/${conversationId}/messages/${messageId}`)
    .set('Authorization', `Bearer ${token}`);

  assert.equal(response.status, 200);
  assert.equal(response.body.deleted, true);
  assert.deepEqual(deleteValues, [userId, messageId, conversationId, companyId]);
  assert.match(conversationRefreshSql, /latest\.deleted_at IS NULL/);
});

test('users can create a private group conversation with active company colleagues', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const memberId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const groupId = '55ac614f-a519-4755-93d1-5d5e638c1d38';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  const client = {
    async query(sql) {
      if (sql.includes('SELECT id FROM users')) return { rows: [{ id: userId }, { id: memberId }] };
      if (sql.includes('INSERT INTO groups')) return { rows: [{ id: groupId, name: 'Operations', description: 'Daily coordination', created_at: new Date().toISOString() }] };
      if (sql.includes('INSERT INTO conversations')) return { rows: [{ id: conversationId, group_id: groupId, conversation_type: 'group', title: 'Operations', created_at: new Date().toISOString(), last_message_at: null }] };
      return { rows: [] };
    },
    release() {},
  };
  const db = { async query() { return { rows: [] }; }, async connect() { return client; } };

  const response = await request(createApp(db))
    .post('/api/conversations/groups')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Operations', description: 'Daily coordination', memberIds: [memberId] });

  assert.equal(response.status, 201);
  assert.equal(response.body.conversation.conversation_type, 'group');
  assert.equal(response.body.conversation.member_count, 2);
});

test('authenticated users can register a push token for their device', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let insertValues;
  const db = fakeDb(async (sql, values) => {
    if (sql.startsWith('UPDATE user_devices')) return { rows: [] };
    insertValues = values;
    return { rows: [{ id: 'device-1', device_type: 'android', device_name: 'Pixel', status: 'active', last_active_at: new Date().toISOString() }] };
  });

  const response = await request(createApp(db))
    .post('/api/devices/push-token')
    .set('Authorization', `Bearer ${token}`)
    .send({ pushToken: 'fcm-token-with-enough-characters', deviceType: 'android', deviceName: 'Pixel' });

  assert.equal(response.status, 201);
  assert.equal(response.body.device.device_type, 'android');
  assert.deepEqual(insertValues, [userId, companyId, 'android', 'Pixel', 'fcm-token-with-enough-characters']);
});

test('authenticated users can revoke their own device push token', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const pushToken = 'fcm-token-with-enough-characters';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let updateValues;
  const db = fakeDb(async (_sql, values) => {
    updateValues = values;
    return { rows: [{ id: 'device-1' }] };
  });

  const response = await request(createApp(db))
    .delete('/api/devices/push-token')
    .set('Authorization', `Bearer ${token}`)
    .send({ pushToken });

  assert.equal(response.status, 200);
  assert.equal(response.body.revoked, true);
  assert.deepEqual(updateValues, [pushToken]);
});

test('users can register public encryption keys only for their own active device', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const deviceId = '58206e63-d140-4d66-882f-e62d9ce3e450';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let bundleValues;
  let prekeyValues;
  const client = {
    async query(sql, values) {
      if (sql.includes('SELECT id FROM user_devices')) return { rows: [{ id: deviceId }] };
      if (sql.includes('INSERT INTO device_key_bundles')) {
        bundleValues = values;
        return { rows: [{ device_id: deviceId, protocol_version: 'devchat-e2ee-v1', signed_prekey_id: 7, updated_at: new Date().toISOString() }] };
      }
      if (sql.includes('INSERT INTO device_one_time_prekeys')) prekeyValues = values;
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async connect() { return client; },
  };

  const response = await request(createApp(db))
    .put(`/api/devices/${deviceId}/key-bundle`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      protocolVersion: 'devchat-e2ee-v1',
      identityPublicKey: 'identity-public-key-material-000001',
      signedPrekeyId: 7,
      signedPrekey: 'signed-prekey-public-material-0001',
      signedPrekeySignature: 'signed-prekey-signature-material-01',
      oneTimePrekeys: [{ keyId: 9, publicKey: 'one-time-prekey-public-material-0001' }],
    });

  assert.equal(response.status, 200);
  assert.equal(response.body.bundle.device_id, deviceId);
  assert.equal(response.body.bundle.one_time_prekey_count, 1);
  assert.deepEqual(bundleValues.slice(0, 3), [deviceId, companyId, userId]);
  assert.deepEqual(prekeyValues, [deviceId, 9, 'one-time-prekey-public-material-0001']);
});

test('users cannot register encryption keys for another device', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const deviceId = '58206e63-d140-4d66-882f-e62d9ce3e450';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  const client = {
    async query(sql) {
      if (sql.includes('SELECT id FROM user_devices')) return { rows: [] };
      return { rows: [] };
    },
    release() {},
  };

  const response = await request(createApp({ async connect() { return client; } }))
    .put(`/api/devices/${deviceId}/key-bundle`)
    .set('Authorization', `Bearer ${token}`)
    .send({
      protocolVersion: 'devchat-e2ee-v1',
      identityPublicKey: 'identity-public-key-material-000001',
      signedPrekeyId: 7,
      signedPrekey: 'signed-prekey-public-material-0001',
      signedPrekeySignature: 'signed-prekey-signature-material-01',
      oneTimePrekeys: [],
    });

  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'not_found');
});

test('users cannot start a call outside their direct conversation', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const participantId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const token = signToken({ sub: userId, companyId, role: 'company_admin' }, env.JWT_SECRET);
  let membershipValues;
  const db = fakeDb(async (_sql, values) => {
    membershipValues = values;
    return { rows: [] };
  });

  const response = await request(createApp(db))
    .post('/api/calls')
    .set('Authorization', `Bearer ${token}`)
    .send({ conversationId, participantId, callType: 'video' });

  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'not_found');
  assert.deepEqual(membershipValues, [conversationId, companyId, userId]);
});

test('users can start a call without an ambiguous PostgreSQL call-type parameter', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const participantId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const callId = 'f60b14a4-a95f-46bb-95cf-8ec0f385ea9b';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let eventQuery;
  const client = {
    async query(sql) {
      if (sql.includes('ARRAY_AGG(member.user_id')) return { rows: [{ id: conversationId, conversation_type: 'direct', group_id: null, participant_ids: [userId, participantId] }] };
      if (sql.includes('SELECT c.id\n         FROM calls')) return { rows: [] };
      if (sql.includes('INSERT INTO calls')) {
        return { rows: [{ id: callId, company_id: companyId, conversation_id: conversationId, created_by: userId, call_type: 'audio', status: 'ringing' }] };
      }
      if (sql.includes('INSERT INTO call_events') && sql.includes('jsonb_build_object')) eventQuery = sql;
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async query() { return { rows: [] }; },
    async connect() { return client; },
  };

  const response = await request(createApp(db))
    .post('/api/calls')
    .set('Authorization', `Bearer ${token}`)
    .send({ conversationId, participantId, callType: 'audio' });

  assert.equal(response.status, 201);
  assert.equal(response.body.call.id, callId);
  assert.match(eventQuery, /\$3::text/);
});

test('group calls invite every active group conversation member', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const firstMemberId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const secondMemberId = '55ac614f-a519-4755-93d1-5d5e638c1d38';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const groupId = '004c8766-31f7-42bd-8c4a-5c7542019f0b';
  const callId = 'f60b14a4-a95f-46bb-95cf-8ec0f385ea9b';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let participantValues;
  const client = {
    async query(sql, values) {
      if (sql.includes('ARRAY_AGG(member.user_id')) return { rows: [{ id: conversationId, conversation_type: 'group', group_id: groupId, participant_ids: [userId, firstMemberId, secondMemberId] }] };
      if (sql.includes('WHERE company_id = $1 AND conversation_id = $2')) return { rows: [] };
      if (sql.includes('INSERT INTO calls')) return { rows: [{ id: callId, company_id: companyId, conversation_id: conversationId, group_id: groupId, created_by: userId, call_type: 'video', status: 'ringing' }] };
      if (sql.includes('INSERT INTO call_participants')) participantValues = values;
      return { rows: [] };
    },
    release() {},
  };
  const db = { async query() { return { rows: [] }; }, async connect() { return client; } };

  const response = await request(createApp(db))
    .post('/api/calls')
    .set('Authorization', `Bearer ${token}`)
    .send({ conversationId, callType: 'video' });

  assert.equal(response.status, 201);
  assert.deepEqual(response.body.call.participant_ids, [userId, firstMemberId, secondMemberId]);
  assert.deepEqual(participantValues[2], [userId, firstMemberId, secondMemberId]);
});

test('starting a new call replaces an abandoned active call between the same users', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const participantId = '93fced7f-83eb-4bb9-90c6-1095f0761fb8';
  const conversationId = '27a87832-8c4f-4971-843a-a92de1149263';
  const abandonedCallId = '190c2c72-dc3b-4f47-a761-08cfec1d55c8';
  const nextCallId = 'f60b14a4-a95f-46bb-95cf-8ec0f385ea9b';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let replacementValues;
  const client = {
    async query(sql, values) {
      if (sql.includes('ARRAY_AGG(member.user_id')) return { rows: [{ id: conversationId, conversation_type: 'direct', group_id: null, participant_ids: [userId, participantId] }] };
      if (sql.includes('FOR UPDATE OF c')) return { rows: [{ id: abandonedCallId }] };
      if (sql.includes("SET status = 'ended'")) {
        replacementValues = values;
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO calls')) {
        return { rows: [{ id: nextCallId, company_id: companyId, conversation_id: conversationId, created_by: userId, call_type: 'audio', status: 'ringing' }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const db = {
    async query() { return { rows: [] }; },
    async connect() { return client; },
  };

  const response = await request(createApp(db))
    .post('/api/calls')
    .set('Authorization', `Bearer ${token}`)
    .send({ conversationId, participantId, callType: 'audio' });

  assert.equal(response.status, 201);
  assert.equal(response.body.call.id, nextCallId);
  assert.deepEqual(replacementValues, [abandonedCallId, userId]);
});

test('users can end a call without ambiguous PostgreSQL status or reason values', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const callId = 'f60b14a4-a95f-46bb-95cf-8ec0f385ea9b';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let updateQuery;
  let eventQuery;
  let ended = false;
  const db = fakeDb(async (sql) => {
    if (sql.includes('UPDATE calls c')) {
      updateQuery = sql;
      ended = true;
      return { rows: [{ id: callId }] };
    }
    if (sql.includes('INSERT INTO call_events')) {
      eventQuery = sql;
      return { rows: [] };
    }
    return { rows: [{ id: callId, status: ended ? 'ended' : 'ongoing', created_by: userId, group_id: null, participant_ids: [userId] }] };
  });

  const response = await request(createApp(db))
    .post(`/api/calls/${callId}/end`)
    .set('Authorization', `Bearer ${token}`)
    .send({ reason: 'completed' });

  assert.equal(response.status, 200);
  assert.equal(response.body.call.status, 'ended');
  assert.match(updateQuery, /CASE WHEN c\.status/);
  assert.match(eventQuery, /\$3::text/);
});

test('users can create a company-scoped meeting with active participants', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const organizerId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const participantId = '58206e63-d140-4d66-882f-e62d9ce3e450';
  const meetingId = '68206e63-d140-4d66-882f-e62d9ce3e451';
  const token = signToken({ sub: organizerId, companyId, role: 'user' }, env.JWT_SECRET);
  const startsAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const meeting = {
    id: meetingId,
    company_id: companyId,
    organizer_id: organizerId,
    title: 'Product review',
    starts_at: startsAt,
    duration_minutes: 30,
    notes: 'Review milestone',
    status: 'scheduled',
    organizer_first_name: 'Manoj',
    organizer_last_name: 'Chendran',
    participants: [{ id: participantId, first_name: 'Arun', last_name: 'Kumar', job_title: 'Coordinator', status: 'invited' }],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const insertValues = [];
  const db = fakeDb(async (sql, values) => {
    if (sql.includes('SELECT id FROM users')) return { rows: [{ id: participantId }] };
    if (sql.includes('INSERT INTO meetings')) { insertValues.push(values); return { rows: [] }; }
    if (sql.includes('INSERT INTO meeting_participants')) return { rows: [] };
    if (sql.includes('WHERE meeting.id = $1')) return { rows: [meeting] };
    if (sql.includes('SELECT company.name AS company_name')) return { rows: [] };
    return { rows: [] };
  });

  const response = await request(createApp(db))
    .post('/api/meetings')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Product review', startsAt, durationMinutes: 30, notes: 'Review milestone', joinUrl: 'https://example.com/meeting', participantIds: [participantId] });

  assert.equal(response.status, 201);
  assert.equal(response.body.meeting.title, 'Product review');
  assert.equal(response.body.meeting.participants[0].id, participantId);
  assert.equal(insertValues[0][1], companyId);
  assert.equal(insertValues[0][2], organizerId);
  assert.equal(insertValues[0][7], 'https://example.com/meeting');
});

test('meeting creation rejects the organizer as a participant', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const organizerId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const token = signToken({ sub: organizerId, companyId, role: 'user' }, env.JWT_SECRET);
  const response = await request(createApp(fakeDb()))
    .post('/api/meetings')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Product review', startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(), durationMinutes: 30, participantIds: [organizerId] });
  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, 'invalid_participants');
});

test('meeting organizers can update meeting details and participants', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const organizerId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const participantId = '58206e63-d140-4d66-882f-e62d9ce3e450';
  const meetingId = '68206e63-d140-4d66-882f-e62d9ce3e451';
  const token = signToken({ sub: organizerId, companyId, role: 'user' }, env.JWT_SECRET);
  const startsAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  let updateValues;
  const updatedMeeting = {
    id: meetingId,
    company_id: companyId,
    organizer_id: organizerId,
    title: 'Updated product review',
    starts_at: startsAt,
    duration_minutes: 45,
    notes: 'Updated agenda',
    status: 'scheduled',
    organizer_first_name: 'Manoj',
    organizer_last_name: 'Chendran',
    participants: [{ id: participantId, first_name: 'Arun', last_name: 'Kumar', job_title: 'Coordinator', status: 'invited' }],
  };
  const db = fakeDb(async (sql, values) => {
    if (sql.includes('SELECT id FROM meetings')) return { rows: [{ id: meetingId }] };
    if (sql.includes('SELECT id FROM users')) return { rows: [{ id: participantId }] };
    if (sql.includes('UPDATE meetings')) { updateValues = values; return { rows: [] }; }
    if (sql.includes('DELETE FROM meeting_participants') || sql.includes('INSERT INTO meeting_participants')) return { rows: [] };
    if (sql.includes('WHERE meeting.id = $1')) return { rows: [updatedMeeting] };
    if (sql.includes('SELECT company.name AS company_name')) return { rows: [] };
    return { rows: [] };
  });

  const response = await request(createApp(db))
    .put(`/api/meetings/${meetingId}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Updated product review', startsAt, durationMinutes: 45, notes: 'Updated agenda', participantIds: [participantId] });

  assert.equal(response.status, 200);
  assert.equal(response.body.meeting.title, 'Updated product review');
  assert.deepEqual(updateValues.slice(0, 3), [meetingId, companyId, organizerId]);
  assert.deepEqual(updateValues.slice(3), ['Updated product review', startsAt, 45, 'Updated agenda', false, null]);
});

test('meeting lists are scoped to the signed-in organizer or participant', async () => {
  const companyId = '9ed485e6-054f-4c3f-8d98-0b0f55662d72';
  const userId = '6975b187-ad72-42df-bb73-85ea968c5722';
  const token = signToken({ sub: userId, companyId, role: 'user' }, env.JWT_SECRET);
  let queryValues;
  const db = fakeDb(async (sql, values) => {
    if (sql.includes('ORDER BY meeting.starts_at ASC')) {
      queryValues = values;
      return { rows: [{ id: '68206e63-d140-4d66-882f-e62d9ce3e451', title: 'Product review', participants: [] }] };
    }
    return { rows: [] };
  });
  const response = await request(createApp(db))
    .get('/api/meetings')
    .set('Authorization', `Bearer ${token}`);
  assert.equal(response.status, 200);
  assert.equal(response.body.meetings[0].title, 'Product review');
  assert.deepEqual(queryValues, [companyId, userId]);
});

test('LiveKit tokens are short-lived and scoped to one room', async () => {
  const previous = {
    url: env.LIVEKIT_URL,
    key: env.LIVEKIT_API_KEY,
    secret: env.LIVEKIT_API_SECRET,
  };
  env.LIVEKIT_URL = 'wss://rtc.example.com';
  env.LIVEKIT_API_KEY = 'test-key';
  env.LIVEKIT_API_SECRET = 'test-secret-with-enough-entropy';
  try {
    const result = await createRoomToken({ roomName: 'company-call-room', userId: 'user-id', displayName: 'Test User' });
    const claims = jwt.verify(result.token, env.LIVEKIT_API_SECRET, { algorithms: ['HS256'] });
    assert.equal(result.url, env.LIVEKIT_URL);
    assert.equal(claims.iss, env.LIVEKIT_API_KEY);
    assert.equal(claims.sub, 'user-id');
    assert.equal(claims.video.room, 'company-call-room');
    assert.equal(claims.video.roomJoin, true);
    assert.equal(claims.video.canPublish, true);
    assert.ok(claims.exp - claims.nbf <= 15 * 60);
  } finally {
    env.LIVEKIT_URL = previous.url;
    env.LIVEKIT_API_KEY = previous.key;
    env.LIVEKIT_API_SECRET = previous.secret;
  }
});

test('unknown API routes return a structured 404', async () => {
  const response = await request(createApp(fakeDb())).get('/api/missing');
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, 'route_not_found');
});
