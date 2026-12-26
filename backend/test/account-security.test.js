import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import request from 'supertest';
import { WebSocket } from 'ws';

test('Account security against PostgreSQL', { skip: !process.env.STUDIO_TEST_DATABASE }, async (t) => {
  process.env.DATABASE_URL ??= 'postgresql://localhost/unused';
  process.env.JWT_SECRET ??= 'account_security_test_secret';
  const { createApp } = await import('../src/app.js');
  const { createRealtimeServer } = await import('../src/lib/realtime.js');
  const client = new pg.Client({
    database: process.env.STUDIO_TEST_DATABASE,
    host: process.env.PGHOST,
    port: process.env.PGPORT,
    user: process.env.PGUSER
  });
  await client.connect();
  t.after(async () => {
    try {
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  });
  await client.query('BEGIN');

  // Route transactions become savepoints so the whole test can be rolled back.
  const savepoints = { BEGIN: 'SAVEPOINT route', COMMIT: 'RELEASE SAVEPOINT route', ROLLBACK: 'ROLLBACK TO SAVEPOINT route' };
  const query = (sql, values) => client.query(savepoints[sql] ?? sql, values);
  const db = { query, connect: async () => ({ query, release() {} }) };
  const app = createApp(db);

  const { rows: [home, other] } = await query(`
    INSERT INTO companies (name, slug) VALUES ('Home', gen_random_uuid()::text), ('Other', gen_random_uuid()::text)
    RETURNING id`);
  async function user(company, username, role, { mobile = null, email = null } = {}) {
    const { rows: [row] } = await query(`
      INSERT INTO users (company_id, first_name, username, mobile_number, email, password_hash, role)
      VALUES ($1, $2, $2, $3, $4, $5, $6) RETURNING id`,
    [company.id, username, mobile, email, await bcrypt.hash(`${username}-password`, 4), role]);
    return { ...row, token: jwt.sign({ sub: row.id, companyId: company.id, role }, process.env.JWT_SECRET) };
  }
  const mobile = '+919000000001';
  const email = 'owner@example.com';
  const superAdmin = await user(home, 'super', 'super_admin', { mobile, email });
  const admin = await user(home, 'admin', 'company_admin');
  const member = await user(home, 'member', 'user');
  const lookalike = await user(other, 'lookalike', 'user', { mobile });
  const emailLookalike = await user(other, 'emaillookalike', 'user', { email });
  const api = (actor, method, path) => request(app)[method](`/api${path}`).set('Authorization', `Bearer ${actor.token}`);

  await t.test('a matching mobile number or email is not enough to switch company', async () => {
    const switchTo = (actor, company, password) => api(actor, 'post', '/auth/switch-company').send({ companyId: company.id, password });
    await switchTo(lookalike, home).expect(400);
    await switchTo(lookalike, home, 'lookalike-password').expect(403);
    await switchTo(emailLookalike, home, 'emaillookalike-password').expect(403);
    await switchTo(member, home).expect(200);
    const { body } = await switchTo(lookalike, home, 'super-password').expect(200);
    assert.equal(body.user.id, superAdmin.id);
    assert.equal(body.user.password_hash, undefined);
    assert.equal(body.user.account_link_id, undefined);
    const { rows: [{ linked }] } = await query('SELECT count(DISTINCT account_link_id)::int AS linked FROM users WHERE id = ANY($1::uuid[]) AND account_link_id IS NOT NULL HAVING count(*) = 2', [[lookalike.id, superAdmin.id]]);
    assert.equal(linked, 1);
  });

  await t.test('company administrators cannot take over a super administrator', async () => {
    const path = `/users/${superAdmin.id}`;
    const stored = async () => (await query('SELECT password_hash, role, status, mobile_number FROM users WHERE id = $1', [superAdmin.id])).rows[0];
    const before = await stored();
    await api(admin, 'patch', `${path}/password`).send({ newPassword: 'hijacked-password' }).expect(404);
    await api(admin, 'patch', path).send({ role: 'user', mobileNumber: '+919000000002' }).expect(403);
    await api(admin, 'patch', `${path}/status`).send({ status: 'suspended' }).expect(404);
    assert.deepEqual(await stored(), before);
    await api(admin, 'patch', `/users/${member.id}/password`).send({ newPassword: 'member-password-2' }).expect(200);
    await api(superAdmin, 'patch', `${path}/password`).send({ newPassword: 'super-password-2' }).expect(200);
  });

  await t.test('alerts and calls follow verified account links only', async () => {
    const owner = await user(home, 'owner', 'user', { mobile: '+919000000003' });
    const ownerElsewhere = await user(other, 'ownerelsewhere', 'user', { mobile: '+919000000003' });
    const impostor = await user(other, 'impostor', 'user', { email: 'victim@example.com' });
    const victim = await user(home, 'victim', 'user', { email: 'victim@example.com' });
    const register = (actor, pushToken) => api(actor, 'post', '/devices/push-token').send({ pushToken, deviceType: 'web' }).expect(201);
    const deviceOwners = async (pushToken) => (await query(
      "SELECT user_id FROM user_devices WHERE push_token = $1 AND status = 'active'", [pushToken])).rows.map((row) => row.user_id).sort();
    async function ring(callee) {
      const { rows: [conversation] } = await query("INSERT INTO conversations (company_id, created_by, conversation_type) VALUES ($1, $2, 'direct') RETURNING id", [home.id, member.id]);
      const { rows: [call] } = await query(`INSERT INTO calls (company_id, conversation_id, created_by, call_type, status, room_name)
        VALUES ($1, $2, $3, 'audio', 'ringing', gen_random_uuid()::text) RETURNING id`, [home.id, conversation.id, member.id]);
      await query("INSERT INTO call_participants (call_id, user_id, status) VALUES ($1, $2, 'invited')", [call.id, callee.id]);
      return call.id;
    }
    const incoming = async (actor) => (await api(actor, 'get', '/calls/incoming').expect(200)).body.call?.id ?? null;
    const decline = (actor, id) => api(actor, 'post', `/calls/${id}/respond`).send({ action: 'decline' });

    await register(impostor, 'impostor-device-token-0001');
    assert.deepEqual(await deviceOwners('impostor-device-token-0001'), [impostor.id]);
    const victimCall = await ring(victim);
    assert.equal(await incoming(impostor), null);
    await decline(impostor, victimCall).expect(404);
    assert.equal(await incoming(victim), victimCall);

    const link = (actor, otherToken) => api(actor, 'post', '/auth/link-account').send({ otherToken });
    await link(impostor, 'not-a-session').expect(401);
    assert.equal((await link(member, impostor.token).expect(200)).body.linked, false);
    assert.equal((await link(owner, ownerElsewhere.token).expect(200)).body.linked, true);
    await register(ownerElsewhere, 'owner-device-token-000001');
    assert.deepEqual(await deviceOwners('owner-device-token-000001'), [owner.id, ownerElsewhere.id].sort());
    const ownerCall = await ring(owner);
    assert.equal(await incoming(ownerElsewhere), ownerCall);
    await decline(ownerElsewhere, ownerCall).expect(200);
    await api(ownerElsewhere, 'delete', '/devices/push-token').send({ pushToken: 'owner-device-token-000001' }).expect(200);
    assert.deepEqual(await deviceOwners('owner-device-token-000001'), []);

    await api(admin, 'patch', `/users/${owner.id}/password`).send({ newPassword: 'reset-by-admin' }).expect(200);
    await register(owner, 'owner-device-token-000002');
    assert.deepEqual(await deviceOwners('owner-device-token-000002'), [owner.id]);

    await query('UPDATE users SET password_hash = $1 WHERE id = ANY($2::uuid[])', [await bcrypt.hash('same-password', 4), [owner.id, ownerElsewhere.id]]);
    const { body } = await request(app).post('/api/auth/login').send({ identifier: '+919000000003', password: 'same-password' }).expect(200);
    assert.equal(body.requiresCompanySelection, true);
    await register(owner, 'owner-device-token-000003');
    assert.deepEqual(await deviceOwners('owner-device-token-000003'), [owner.id, ownerElsewhere.id].sort());
  });

  await t.test('suspension ends sessions at once and can be reversed', async (st) => {
    const server = createServer(app);
    const io = createRealtimeServer(server, db);
    app.set('io', io);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    st.after(() => new Promise((resolve) => io.close(resolve)));
    const setStatus = (status) => api(admin, 'patch', `/users/${member.id}/status`).send({ status });

    // Minimal Socket.IO handshake: "0" opens the transport, "40" joins, "44" is a refusal.
    async function join() {
      const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}${io.path()}/?EIO=4&transport=websocket`);
      await once(socket, 'message');
      socket.send(`40${JSON.stringify({ token: member.token })}`);
      const [reply] = await once(socket, 'message');
      return { socket, accepted: String(reply).startsWith('40') };
    }
    const live = await join();
    assert.equal(live.accepted, true);
    await api(member, 'get', '/conversations').expect(200);
    const disconnected = once(live.socket, 'close', { signal: AbortSignal.timeout(5000) });
    const { body } = await setStatus('suspended').expect(200);
    assert.equal(body.user.status, 'suspended');
    const { rows: [saved] } = await query('SELECT deactivated_by FROM users WHERE id = $1', [member.id]);
    assert.equal(saved.deactivated_by, admin.id);
    await disconnected;
    for (const path of ['/auth/me', '/conversations', '/calls/incoming', '/meetings', '/departments', '/companies/current', '/users/directory', '/devices/web-push-config', '/studio']) {
      const response = await api(member, 'get', path).expect(401);
      assert.equal(response.body.error.code, 'session_revoked', path);
    }
    const refused = await join();
    assert.equal(refused.accepted, false);
    refused.socket.terminate();
    await setStatus('active').expect(200);
    await api(member, 'get', '/conversations').expect(200);
  });

  await t.test('only a super administrator can suspend a customer organization', async () => {
    const setStatus = (actor, company, status) => api(actor, 'patch', `/studio/companies/${company.id}/status`).send({ status });
    await setStatus(admin, other, 'suspended').expect(403);
    await setStatus(superAdmin, home, 'suspended').expect(404);
    await setStatus(superAdmin, other, 'deleted').expect(400);
    await api(emailLookalike, 'get', '/conversations').expect(200);
    await setStatus(superAdmin, other, 'suspended').expect(200);
    await api(emailLookalike, 'get', '/conversations').expect(401);
    const { body } = await api(superAdmin, 'get', '/studio/companies').expect(200);
    const listed = body.companies.find(({ id }) => id === other.id);
    assert.equal(listed.status, 'suspended');
    assert.equal(listed.is_platform, false);
    assert.equal(body.companies.find(({ id }) => id === home.id).is_platform, true);
    await setStatus(superAdmin, other, 'active').expect(200);
    await api(emailLookalike, 'get', '/conversations').expect(200);
  });

  await t.test('role changes and suspended companies apply to existing sessions', async () => {
    await api(admin, 'get', '/users').expect(200);
    await query("UPDATE users SET role = 'user' WHERE id = $1", [admin.id]);
    await api(admin, 'get', '/users').expect(403);
    await query("UPDATE companies SET status = 'suspended' WHERE id = $1", [other.id]);
    await api(lookalike, 'get', '/conversations').expect(401);
  });
});
