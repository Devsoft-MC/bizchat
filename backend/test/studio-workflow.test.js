import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import request from 'supertest';
import sharp from 'sharp';

function mp4Box(type, ...body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(head.length + body.reduce((total, buffer) => total + buffer.length, 0));
  head.write(type, 4);
  return Buffer.concat([head, ...body]);
}

function reelFixture(fastStart = true, durationMs = 5000) {
  const timing = Buffer.alloc(20);
  timing.writeUInt32BE(1000, 12);
  timing.writeUInt32BE(durationMs, 16);
  const handler = Buffer.alloc(12);
  handler.write('vide', 8);
  const sample = Buffer.alloc(28);
  sample.writeUInt16BE(1080, 24);
  const description = mp4Box('stsd', Buffer.alloc(8), mp4Box('avc1', sample));
  const movie = mp4Box('moov', mp4Box('mvhd', timing),
    mp4Box('trak', mp4Box('mdia', mp4Box('hdlr', handler), mp4Box('minf', mp4Box('stbl', description)))));
  const data = mp4Box('mdat', Buffer.from([1]));
  return Buffer.concat([mp4Box('ftyp', Buffer.from('isom')), ...(fastStart ? [movie, data] : [data, movie])]);
}

test('Studio workflow against PostgreSQL', { skip: !process.env.STUDIO_TEST_DATABASE }, async (t) => {
  process.env.DATABASE_URL ??= 'postgresql://localhost/unused';
  process.env.JWT_SECRET ??= 'studio_workflow_test_secret';
  process.env.STUDIO_OPENAI_API_KEY = 'test-only';
  process.env.STUDIO_META_APP_ID = '123';
  process.env.STUDIO_META_APP_SECRET = 'test-only';
  process.env.STUDIO_INSTAGRAM_CONFIG_ID = '456';
  process.env.STUDIO_FACEBOOK_CONFIG_ID = '457';
  process.env.STUDIO_SOCIAL_TOKEN_KEY = '12'.repeat(32);
  const { createApp } = await import('../src/app.js');
  const { publishDue } = await import('../src/lib/studio-publisher.js');
  const { prepareNextStudioReel } = await import('../src/lib/studio-reel-preparer.js');
  const { inspectInstagramReel, readReelSource } = await import('../src/lib/instagram-reel.js');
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
  const app = request(createApp({
    query: db.query.bind(db),
    // Keep route transactions inside this test's fixture transaction.
    connect: async () => ({
      query: (sql, params) => db.query({
        BEGIN: 'SAVEPOINT route_transaction', COMMIT: 'RELEASE SAVEPOINT route_transaction',
        ROLLBACK: 'ROLLBACK TO SAVEPOINT route_transaction',
      }[sql] ?? sql, params),
      release() {},
    }),
  }));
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
  const { body: { post: removableDraft } } = await upload(clip).expect(201);
  const draftPath = `/posts/${removableDraft.id}`;
  const removeDraft = (actor, post, version = post.cursor_time) => api(actor, 'delete', `/posts/${post.id}`).send({ version });
  await removeDraft(publisher, removableDraft).expect(403);
  await removeDraft(outsider, removableDraft).expect(404);
  await removeDraft(editor, removableDraft, '2000-01-01T00:00:00Z').expect(409);
  const { body: { id: removableVersion } } = await api(editor, 'post', '/post-destinations')
    .send({ postId: removableDraft.id, accountId: account.id, caption: 'Draft version' }).expect(201);
  await removeDraft(editor, removableDraft).expect(204);
  await api(editor, 'get', `${draftPath}/media`).expect(404);
  assert.equal((await db.query('SELECT id FROM studio_post_destinations WHERE id = $1', [removableVersion])).rowCount, 0);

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
  await removeDraft(editor, post).expect(409);
  const { body: { posts } } = await api(editor, 'get', '/posts').expect(200);
  assert.equal(posts.find(({ id: postId }) => postId === post.id).draft_destinations_only, false);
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

  const connectPath = `/social-accounts/${account.id}/instagram/connect`;
  await api(editor, 'post', connectPath).expect(403);
  const { body: authorization } = await api(admin, 'post', connectPath).expect(200);
  const login = new URL(authorization.url);
  assert.equal(login.origin + login.pathname, 'https://www.facebook.com/dialog/oauth');
  assert.equal(login.searchParams.get('config_id'), '456');
  const state = login.searchParams.get('state');
  const complete = (actor, code) => api(actor, 'post', '/instagram/complete').send({ code, state });
  await complete(outsider, 'code').expect(400);

  let handle = 'another.account';
  let publishCalls = 0;
  let providerPublished = false;
  const reel = reelFixture();
  const meta = t.mock.method(globalThis, 'fetch', async (resource, options) => {
    const url = new URL(resource);
    assert.equal(url.origin, 'https://graph.facebook.com');
    switch (url.pathname) {
      case '/v27.0/oauth/access_token':
        assert.equal(url.searchParams.get('redirect_uri'), login.searchParams.get('redirect_uri'));
        return Response.json({ access_token: 'mock-system-token' });
      case '/v27.0/me':
        assert.equal(options.headers.Authorization, 'Bearer mock-system-token');
        return Response.json({ client_business_id: '200' });
      case '/v27.0/me/assigned_instagram_accounts':
        return Response.json({ data: [{ id: '201', username: handle }] });
      case '/v27.0/201/media': {
        if (options.method !== 'POST') {
          return Response.json({ data: [{ id: '203', permalink: 'https://www.instagram.com/reel/test/', caption: 'Automatic caption', timestamp: new Date().toISOString() }] });
        }
        const media = new URL(JSON.parse(options.body).video_url);
        const path = '/api/' + media.pathname.split('/api/').at(-1);
        await app.head(path).expect('Accept-Ranges', 'bytes').expect('Content-Length', String(reel.length)).expect(200);
        const partial = await app.get(path).set('Range', 'bytes=0-7').expect('Content-Range', `bytes 0-7/${reel.length}`).expect(206);
        assert.deepEqual(partial.body, reel.subarray(0, 8));
        await app.get(path).set('Range', 'bytes=100000-').expect('Content-Range', `bytes */${reel.length}`).expect(416);
        const response = await app.get(path).expect(200);
        assert.deepEqual(response.body, reel);
        return Response.json({ id: '202' });
      }
      case '/v27.0/202':
        return Response.json({ status_code: providerPublished ? 'PUBLISHED' : 'FINISHED' });
      case '/v27.0/201/media_publish':
        publishCalls++;
        throw new Error('Connection lost after sending publish');
      default:
        throw new Error(`Unexpected Meta path ${url.pathname}`);
    }
  });
  await complete(admin, 'wrong-account').expect(409);
  handle = account.handle;
  await complete(admin, 'approved-account').expect(200);
  const { rows: [connection] } = await db.query('SELECT * FROM studio_social_connections WHERE account_id = $1', [account.id]);
  assert.equal(connection.provider_business_id, '200');
  assert.equal(connection.expires_at, null);
  assert.notEqual(connection.token_encrypted, 'mock-system-token');

  const { body: { post: rejectedReel } } = await upload(reelFixture(false, 1500)).expect(201);
  const { body: { id: rejectedReelId } } = await api(editor, 'post', '/post-destinations')
    .send({ postId: rejectedReel.id, accountId: account.id, caption: 'Not optimized' }).expect(201);
  const rejectedPath = `/post-destinations/${rejectedReelId}`;
  await api(editor, 'patch', rejectedPath).send({ action: 'submit', version: 1 }).expect(200);
  await api(reviewer, 'patch', rejectedPath).send({ action: 'approve', version: 2 }).expect(200);
  const rejected = await api(publisher, 'patch', rejectedPath).send({ action: 'schedule', version: 3, scheduledAt, autoPublish: true }).expect(400);
  assert.match(rejected.body.error.message, /between 3 seconds and 15 minutes/);

  const originalReel = reelFixture(false);
  const { body: { post: automaticPost } } = await upload(originalReel).expect(201);
  const { body: { id: automaticId } } = await api(editor, 'post', '/post-destinations')
    .send({ postId: automaticPost.id, accountId: account.id, caption: 'Automatic caption' }).expect(201);
  const auto = (actor, action, version, extra) => api(actor, 'patch', `/post-destinations/${automaticId}`).send({ action, version, ...extra });
  await auto(editor, 'submit', 1).expect(200);
  await auto(reviewer, 'approve', 2).expect(200);
  await auto(publisher, 'schedule', 3, { scheduledAt, autoPublish: true }).expect(200);
  await auto(publisher, 'publish_now', 4).expect(200);
  await publishDue(db);
  const { rows: [waiting] } = await db.query('SELECT publish_state, publish_attempts FROM studio_post_destinations WHERE id = $1', [automaticId]);
  assert.deepEqual(waiting, { publish_state: null, publish_attempts: 0 });
  const getAutomatic = async () => (await api(publisher, 'get', '/post-destinations').expect(200)).body.destinations.find(({ id }) => id === automaticId);
  assert.equal((await getAutomatic()).reel_preparation, 'queued');
  let converted = 0;
  for (let step = 0; step < 20 && (await getAutomatic()).reel_preparation === 'queued'; step++) {
    await prepareNextStudioReel(db, async (bytes) => {
      readReelSource(bytes);
      if (bytes.equals(originalReel)) converted++;
      return reel;
    });
  }
  assert.equal(converted, 1);
  assert.equal((await getAutomatic()).reel_preparation, 'ready');
  const { rows: [original] } = await db.query('SELECT media FROM studio_posts WHERE id = $1', [automaticPost.id]);
  assert.equal(inspectInstagramReel(original.media).fastStart, false);
  assert.deepEqual(original.media, originalReel);
  await publishDue(db);
  await db.query('UPDATE studio_post_destinations SET publish_next_at = now() WHERE id = $1', [automaticId]);
  await publishDue(db);
  await db.query('UPDATE studio_post_destinations SET publish_next_at = now() WHERE id = $1', [automaticId]);
  await publishDue(db);
  providerPublished = true;
  await db.query('UPDATE studio_post_destinations SET publish_next_at = now() WHERE id = $1', [automaticId]);
  await publishDue(db);
  const { body: history } = await api(publisher, 'get', '/post-destinations').expect(200);
  const automatic = history.destinations.find((item) => item.id === automaticId);
  assert.equal(automatic.status, 'published');
  assert.equal(automatic.live_url, 'https://www.instagram.com/reel/test/');
  assert.equal(publishCalls, 1);
  meta.mock.restore();
  const removePath = `/social-accounts/${account.id}`;
  await api(publisher, 'delete', removePath).expect(403);
  await api(outsider, 'delete', removePath).expect(404);
  await db.query("UPDATE studio_post_destinations SET publish_state = 'processing' WHERE id = $1", [automaticId]);
  await api(admin, 'delete', removePath).expect(409);
  await db.query('UPDATE studio_post_destinations SET publish_state = NULL WHERE id = $1', [automaticId]);
  await api(admin, 'delete', `/social-accounts/${account.id}/instagram`).expect(204);
  await api(admin, 'delete', removePath).expect(204);
  assert.equal((await db.query('SELECT id FROM studio_post_destinations WHERE account_id = $1', [account.id])).rowCount, 0);
  assert.equal((await db.query('SELECT id FROM studio_posts WHERE id = $1', [automaticPost.id])).rowCount, 1);
  assert.deepEqual((await api(admin, 'get', '/social-accounts').expect(200)).body.accounts.map(({ id }) => id), [second.id]);

  const { body: { account: facebook } } = await api(admin, 'post', '/social-accounts')
    .send({ platform: 'facebook', displayName: 'Facebook pilot', handle: '301' }).expect(201);
  const { body: facebookAuthorization } = await api(admin, 'post', `/social-accounts/${facebook.id}/facebook/connect`).expect(200);
  const facebookLogin = new URL(facebookAuthorization.url);
  assert.equal(facebookLogin.searchParams.get('config_id'), '457');
  await api(admin, 'post', '/facebook/complete').send({ code: 'code', state }).expect(400);
  let facebookPublishCalls = 0;
  const facebookMeta = t.mock.method(globalThis, 'fetch', async (resource, options) => {
    const url = new URL(resource);
    if (url.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'mock-facebook-user-token' });
    if (url.pathname.endsWith('/me/accounts')) return Response.json({ data: [{ id: '301', access_token: 'mock-page-token', tasks: ['CREATE_CONTENT'] }] });
    if (url.pathname.endsWith('/301/photos')) {
      assert.equal(options.headers.Authorization, 'Bearer mock-page-token');
      assert.equal(options.body.get('caption'), 'Facebook photo');
      facebookPublishCalls++;
      return Response.json({ id: '302', post_id: '301_303' });
    }
    throw new Error(`Unexpected Facebook path ${url.pathname}`);
  });
  await api(admin, 'post', '/facebook/complete').send({ code: 'code', state: facebookLogin.searchParams.get('state') }).expect(200);
  const photo = await sharp({ create: { width: 600, height: 600, channels: 3, background: 'blue' } }).png().toBuffer();
  const { body: { post: facebookPost } } = await api(admin, 'post', '/posts')
    .field('caption', 'Facebook photo').attach('media', photo, { filename: 'photo.png', contentType: 'image/png' }).expect(201);
  const { body: { id: photoId } } = await api(admin, 'post', '/post-destinations')
    .send({ postId: facebookPost.id, accountId: facebook.id, caption: 'Facebook photo' }).expect(201);
  const facebookPath = `/post-destinations/${photoId}`;
  await api(admin, 'patch', facebookPath).send({ action: 'submit', version: 1 }).expect(200);
  await api(admin, 'patch', facebookPath).send({ action: 'approve', version: 2 }).expect(200);
  await api(admin, 'patch', facebookPath).send({ action: 'schedule', version: 3, scheduledAt, autoPublish: true }).expect(200);
  await db.query("UPDATE studio_post_destinations SET scheduled_at = now() - interval '1 second' WHERE id = $1", [photoId]);
  await publishDue(db);
  await publishDue(db);
  const { rows: [publishedPhoto] } = await db.query('SELECT status, live_url FROM studio_post_destinations WHERE id = $1', [photoId]);
  assert.deepEqual(publishedPhoto, { status: 'published', live_url: 'https://www.facebook.com/photo/?fbid=302' });
  assert.equal(facebookPublishCalls, 1);
  facebookMeta.mock.restore();
});
