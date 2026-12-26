import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import request from 'supertest';

test('Studio workflow against PostgreSQL', { skip: !process.env.STUDIO_TEST_DATABASE }, async (t) => {
  process.env.DATABASE_URL ??= 'postgresql://localhost/unused';
  process.env.JWT_SECRET ??= 'studio_workflow_test_secret';
  process.env.STUDIO_OPENAI_API_KEY = 'test-only';
  const { createApp } = await import('../src/app.js');
  const db = new pg.Client({
    database: process.env.STUDIO_TEST_DATABASE,
    host: process.env.PGHOST,
    port: process.env.PGPORT,
    user: process.env.PGUSER
  });
  await db.connect();
  t.after(async () => {
    try {
      await db.query('ROLLBACK');
    } finally {
      await db.end();
    }
  });
  await db.query('BEGIN');
  const { rows: [company, otherCompany] } = await db.query(`
    INSERT INTO companies (name, slug, settings)
    VALUES ('Studio test', gen_random_uuid()::text, '{"studioEnabled":true}'),
           ('Other Studio test', gen_random_uuid()::text, '{"studioEnabled":true}')
    RETURNING id`);
  async function user(tenant, username, role = 'user', roles = []) {
    const { rows: [actor] } = await db.query(`
      INSERT INTO users (company_id, first_name, username, password_hash, role, studio_roles)
      VALUES ($1, $2, $2, 'unused', $3, $4) RETURNING id`,
    [tenant.id, username, role, roles]);
    return { ...actor, token: jwt.sign({ sub: actor.id, companyId: tenant.id }, process.env.JWT_SECRET) };
  }
  const admin = await user(company, 'admin', 'company_admin');
  const editor = await user(company, 'editor', 'user', ['editor']);
  const reviewer = await user(company, 'reviewer');
  const publisher = await user(company, 'publisher');
  const outsider = await user(otherCompany, 'outsider', 'company_admin');
  const app = request(createApp(db));
  const api = (actor, method, path) => app[method]('/api/studio' + path).set('Authorization', 'Bearer ' + actor.token);
  const accountInput = { platform: 'instagram', displayName: 'Studio test', handle: '@studio.test' };
  await api(editor, 'post', '/social-accounts').send(accountInput).expect(403);
  const { body: { account } } = await api(admin, 'post', '/social-accounts').send(accountInput).expect(201);
  const { body: { account: second } } = await api(admin, 'post', '/social-accounts')
    .send({ ...accountInput, handle: '@studio.second' }).expect(201);
  const grant = (actor, role) => api(admin, 'put', `/social-accounts/${account.id}/members/${actor.id}`)
    .send({ role, granted: true });
  await grant(outsider, 'publisher').expect(404);
  await grant(editor, 'editor').expect(200);
  await grant(reviewer, 'approver').expect(200);
  await grant(publisher, 'publisher').expect(200);
  assert.equal((await api(editor, 'get', '/social-accounts').expect(200)).body.accounts.length, 1);

  const upload = (bytes) => api(editor, 'post', '/posts').field('caption', 'Original caption')
    .attach('media', bytes, { filename: 'clip.mp4', contentType: 'video/mp4' });
  await upload(Buffer.from('invalid')).expect(400);
  const clip = Buffer.from('000000146674797069736f6d', 'hex');
  const { body: { post } } = await upload(clip).expect(201);
  await api(outsider, 'get', `/posts/${post.id}/media`).expect(404);
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.deepEqual(Buffer.from(await options.body.get('file').arrayBuffer()), clip);
    return Response.json({ text: 'Test transcript' });
  });
  await api(publisher, 'post', `/posts/${post.id}/transcribe`).expect(403);
  await api(editor, 'post', `/posts/${post.id}/transcribe`).expect(200, { text: 'Test transcript' });
  assert.equal(fetchMock.mock.callCount(), 1);
  fetchMock.mock.restore();

  const destination = (actor, accountId) => api(actor, 'post', '/post-destinations')
    .send({ postId: post.id, accountId, caption: 'Account caption' });
  await destination(editor, second.id).expect(404);
  const { body: { id } } = await destination(editor, account.id).expect(201);
  const { body: { id: secondId } } = await destination(admin, second.id).expect(201);
  await destination(editor, account.id).expect(409);
  const path = `/post-destinations/${id}`;
  const change = (actor, action, version, extra) => api(actor, 'patch', path).send({ action, version, ...extra });
  await api(reviewer, 'get', path + '/media').expect(404);
  await change(editor, 'submit', 1).expect(200);
  await change(reviewer, 'approve', 2).expect(200);
  await api(publisher, 'get', path + '/media').expect('Content-Type', /video\/mp4/).expect(200);
  const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
  await change(outsider, 'schedule', 3, { scheduledAt }).expect(404);
  await change(editor, 'schedule', 3, { scheduledAt }).expect(404);
  await change(publisher, 'schedule', 3, { scheduledAt: '2020-01-01T00:00:00Z' }).expect(400);
  await change(publisher, 'schedule', 3, { scheduledAt }).expect(200);
  await change(publisher, 'cancel_schedule', 3).expect(409);
  await change(publisher, 'cancel_schedule', 4).expect(200);
  await change(publisher, 'schedule', 5, { scheduledAt }).expect(200);
  const rescheduledAt = new Date(Date.parse(scheduledAt) + 86_400_000).toISOString();
  await change(publisher, 'schedule', 6, { scheduledAt: rescheduledAt }).expect(200);
  await change(publisher, 'publish_manually', 7, { liveUrl: 'https://example.com/post' }).expect(200);
  await change(publisher, 'schedule', 8, { scheduledAt }).expect(409);
  const { body: { destinations } } = await api(admin, 'get', '/post-destinations').expect(200);
  const published = destinations.find((item) => item.id === id);
  assert.equal(published.scheduled_at, rescheduledAt);
  assert.ok(published.published_at);
  assert.equal(published.status, 'published_manually');
  assert.equal(published.live_url, 'https://example.com/post');
  const untouched = destinations.find((item) => item.id === secondId);
  assert.equal(untouched.status, 'draft');
  assert.equal(untouched.scheduled_at, null);
});
