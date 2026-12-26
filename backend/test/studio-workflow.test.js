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
    return { ...actor, token: jwt.sign({ sub: actor.id, companyId: tenant.id, role }, process.env.JWT_SECRET) };
  }
  const admin = await user(company, 'admin', 'company_admin');
  const editor = await user(company, 'editor', 'user', ['editor']);
  const reviewer = await user(company, 'reviewer');
  const publisher = await user(company, 'publisher');
  const outsider = await user(otherCompany, 'outsider', 'company_admin');
  const app = request(createApp({ query: db.query.bind(db) }));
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

  const batch = {
    submit: true,
    destinations: [
      { accountId: account.id, caption: 'Caption for the first account' },
      { accountId: second.id, caption: 'Caption for the second account' }
    ]
  };
  const before = await db.query('SELECT count(*) FROM studio_posts WHERE company_id = $1', [company.id]);
  await upload(clip).field('destinationBatch', JSON.stringify(batch)).expect(403);
  assert.deepEqual((await db.query('SELECT count(*) FROM studio_posts WHERE company_id = $1', [company.id])).rows, before.rows);
  await upload(clip).field('destinationBatch', JSON.stringify({ ...batch, destinations: [batch.destinations[0], batch.destinations[0]] })).expect(400);
  const { body: { post: multi } } = await api(admin, 'post', '/posts').field('caption', 'Shared copy')
    .field('destinationBatch', JSON.stringify(batch))
    .attach('media', clip, { filename: 'multi.mp4', contentType: 'video/mp4' }).expect(201);
  assert.equal(multi.destination_mode, true);
  const multiDestinations = (await api(admin, 'get', '/post-destinations').expect(200)).body.destinations
    .filter((item) => item.post_id === multi.id);
  assert.equal(multiDestinations.length, 2);
  for (const { accountId, caption } of batch.destinations) {
    const item = multiDestinations.find(({ account_id }) => account_id === accountId);
    assert.equal(item.caption, caption);
    assert.equal(item.status, 'in_review');
  }
  const selection = multiDestinations.map(({ id, version }) => ({ id, version }));
  const updateBatch = (actor, action, items, extra) => api(actor, 'patch', '/post-destinations/batch')
    .send({ action, postId: multi.id, destinations: items, ...extra });
  await updateBatch(reviewer, 'approve', selection).expect(409);
  await updateBatch(admin, 'approve', [selection[0], { ...selection[1], version: 2 }]).expect(409);
  assert.equal((await updateBatch(admin, 'approve', selection).expect(200)).body.ids.length, 2);
  const approvedSelection = selection.map(({ id, version }) => ({ id, version: version + 1 }));
  await updateBatch(publisher, 'schedule', approvedSelection, { scheduledAt }).expect(409);
  assert.equal((await updateBatch(admin, 'schedule', approvedSelection, { scheduledAt }).expect(200)).body.ids.length, 2);
  const scheduled = (await api(admin, 'get', '/post-destinations').expect(200)).body.destinations
    .filter(({ post_id }) => post_id === multi.id);
  assert.ok(scheduled.every((item) => item.status === 'approved' && item.scheduled_at === scheduledAt && item.version === 3));
  const { body: { post: sharedDraft } } = await upload(clip).expect(201);
  assert.equal(sharedDraft.caption_align, 'left');
  await upload(clip).field('captionAlign', 'diagonal').expect(400);
  const { body: { post: aligned } } = await upload(clip).field('captionAlign', 'justify').expect(201);
  assert.equal(aligned.caption_align, 'justify');
  const realign = (align) => {
    const update = api(editor, 'put', `/posts/${aligned.id}`).field('caption', 'Aligned copy');
    return (align ? update.field('captionAlign', align) : update).expect(200);
  };
  assert.equal((await realign('center')).body.post.caption_align, 'center');
  const { body: { post: kept } } = await realign();
  assert.equal(kept.caption_align, 'center', 'older apps do not send an alignment and must not reset it');
  await api(editor, 'put', `/posts/${aligned.id}`).field('caption', 'Aligned copy').field('captionAlign', 'right')
    .field('destinationBatch', JSON.stringify({ ...batch, submit: false, destinations: [batch.destinations[0]], version: kept.cursor_time })).expect(200);
  const alignedVersion = (await api(editor, 'get', '/post-destinations').expect(200)).body.destinations.find(({ post_id }) => post_id === aligned.id);
  assert.equal(alignedVersion.caption_align, 'right');
  const adapt = (version) => api(editor, 'put', `/posts/${sharedDraft.id}`).field('caption', 'Updated shared copy')
    .field('destinationBatch', JSON.stringify({ ...batch, submit: false, destinations: [batch.destinations[0]], version }));
  await adapt('2020-01-01T00:00:00Z').expect(409);
  assert.equal((await adapt(sharedDraft.cursor_time).expect(200)).body.post.destination_mode, true);
  const adapted = (await api(editor, 'get', '/post-destinations').expect(200)).body.destinations
    .find(({ post_id }) => post_id === sharedDraft.id);
  assert.equal(adapted.status, 'draft');
  assert.equal(adapted.caption, batch.destinations[0].caption);

  const workspace = (actor, method, path) => app[method]('/api' + path).set('Authorization', 'Bearer ' + actor.token);
  const { body: { department } } = await workspace(admin, 'post', '/departments').send({ name: 'Creative' }).expect(201);
  const renameDepartment = (actor) => workspace(actor, 'patch', `/departments/${department.id}`)
    .send({ name: 'Content team', description: 'Studio staff', status: 'inactive' });
  await renameDepartment(editor).expect(403);
  await renameDepartment(outsider).expect(404);
  const { body: { department: renamed } } = await renameDepartment(admin).expect(200);
  assert.equal(renamed.name, 'Content team');
  assert.equal(renamed.status, 'inactive');

  const { rows: [conversation] } = await db.query(`INSERT INTO conversations (company_id, created_by, conversation_type, title)
    VALUES ($1, $2, 'group', 'Group test') RETURNING id`, [company.id, editor.id]);
  await db.query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3), ($1, $4)',
    [conversation.id, editor.id, reviewer.id, publisher.id]);
  const { rows: [message] } = await db.query(`INSERT INTO messages (company_id, conversation_id, sender_id, content)
    VALUES ($1, $2, $3, 'Group receipt test') RETURNING id`, [company.id, conversation.id, editor.id]);
  await db.query("INSERT INTO message_statuses (message_id, user_id, status) VALUES ($1, $2, 'read'), ($1, $3, 'delivered')",
    [message.id, reviewer.id, publisher.id]);
  const messages = (actor) => workspace(actor, 'get', `/conversations/${conversation.id}/messages`);
  const senderView = await messages(editor).expect(200);
  assert.deepEqual(senderView.body.messages[0].group_receipts, { total: 2, delivered: 2, readBy: ['reviewer'] });
  assert.equal((await messages(reviewer).expect(200)).body.messages[0].group_receipts, null);
  await messages(outsider).expect(404);

  const meetingInput = { startsAt: scheduledAt, durationMinutes: 30, title: 'Studio check-in', participantIds: [editor.id] };
  await workspace(admin, 'post', '/meetings').send({ ...meetingInput, joinUrl: 'https://user:pass@example.com/room' }).expect(400);
  const { body: { meeting } } = await workspace(admin, 'post', '/meetings')
    .send({ ...meetingInput, joinUrl: 'https://example.com/room' }).expect(201);
  assert.equal(meeting.join_url, 'https://example.com/room');
  assert.equal((await workspace(editor, 'get', '/meetings').expect(200)).body.meetings[0].id, meeting.id);
  assert.deepEqual((await workspace(outsider, 'get', '/meetings').expect(200)).body.meetings, []);
  const changedMeeting = await workspace(admin, 'put', `/meetings/${meeting.id}`).send({ ...meetingInput, joinUrl: null }).expect(200);
  assert.equal(changedMeeting.body.meeting.join_url, null);
});
