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
  process.env.STUDIO_META_ADS_CONFIG_ID = '458';
  process.env.STUDIO_META_ADS_TEST_ACCOUNT_ID = '501';
  process.env.STUDIO_META_ADS_TEST_BUDGET_MINOR = '300000';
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
  const { body: mixedCreate } = await api(admin, 'get', '/posts?view=create').expect(200);
  assert.ok(mixedCreate.posts.some(({ id: postId }) => postId === post.id));
  const secondPath = `/post-destinations/${secondId}`;
  const secondAction = (actor, action, version, extra = {}) => api(actor, 'patch', secondPath).send({ action, version, ...extra });
  await secondAction(admin, 'submit', 1).expect(200);
  await secondAction(admin, 'approve', 2).expect(200);
  await secondAction(editor, 'set_promotion_mode', 3, { promotionMode: 'paid' }).expect(404);
  await secondAction(admin, 'set_promotion_mode', 2, { promotionMode: 'paid' }).expect(409);
  await secondAction(admin, 'set_promotion_mode', 3, { promotionMode: 'paid' }).expect(200);
  const paidDestination = (await api(admin, 'get', '/post-destinations').expect(200)).body.destinations
    .find(({ id: destinationId }) => destinationId === secondId);
  assert.equal(paidDestination.promotion_mode, 'paid');
  const campaignStart = new Date(Date.now() + 86_400_000).toISOString();
  const campaignEnd = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const briefPath = `${secondPath}/paid-promotion`;
  const brief = {
    version: 4, objective: 'awareness', countryCode: 'IN', areaName: 'Bengaluru', radiusKm: 15,
    budgetMinor: 250000, currency: 'INR', callToAction: 'learn_more', startsAt: campaignStart, endsAt: campaignEnd,
  };
  await api(editor, 'put', briefPath).send(brief).expect(404);
  const { body: savedBrief } = await api(admin, 'put', briefPath).send(brief).expect(200);
  assert.equal(savedBrief.status, 'draft');
  assert.equal(savedBrief.version, 5);
  assert.equal(savedBrief.brief.area_name, 'Bengaluru');
  assert.equal(savedBrief.brief.budget_minor, '250000');
  await api(admin, 'put', briefPath).send(brief).expect(409);
  const { body: loadedBrief } = await api(admin, 'get', briefPath).expect(200);
  assert.equal(loadedBrief.brief.country_code, 'IN');
  assert.equal(loadedBrief.version, 5);
  await secondAction(admin, 'schedule', 5, { scheduledAt }).expect(409);
  await secondAction(admin, 'publish_manually', 5, { liveUrl: 'https://example.com/paid-post' }).expect(409);
  await secondAction(admin, 'set_promotion_mode', 5, { promotionMode: 'organic' }).expect(200);
  await secondAction(admin, 'schedule', 6, { scheduledAt }).expect(200);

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
  const { body: createList } = await api(admin, 'get', '/posts?view=create').expect(200);
  assert.ok(!createList.posts.some(({ id: postId }) => postId === automaticPost.id));
  const { body: allPosts } = await api(admin, 'get', '/posts').expect(200);
  assert.ok(allPosts.posts.some(({ id: postId }) => postId === automaticPost.id));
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
  assert.equal(facebookLogin.searchParams.get('scope'), 'pages_show_list,pages_read_engagement,pages_manage_posts');
  assert.equal(facebookLogin.searchParams.get('auth_type'), 'rerequest');
  await api(admin, 'post', '/facebook/complete').send({ code: 'code', state }).expect(400);
  let facebookPublishCalls = 0;
  let pageVisible = false;
  let pagePermissionsGranted = false;
  let directPageResponse = { id: '301', name: 'Facebook pilot' };
  let directPageRequests = 0;
  const facebookMeta = t.mock.method(globalThis, 'fetch', async (resource, options) => {
    const url = new URL(resource);
    if (url.pathname.endsWith('/oauth/access_token')) return Response.json({ access_token: 'mock-facebook-user-token' });
    if (url.pathname.endsWith('/me/accounts')) return Response.json({
      data: pageVisible ? [{ id: '301', access_token: 'mock-page-token', tasks: ['CREATE_CONTENT'] }] : [],
    });
    if (url.pathname.endsWith('/me/permissions')) {
      assert.equal(options.headers.Authorization, 'Bearer mock-facebook-user-token');
      return Response.json({ data: [
        { permission: 'pages_show_list', status: 'granted' },
        { permission: 'pages_read_engagement', status: 'granted' },
        { permission: 'pages_manage_posts', status: pagePermissionsGranted ? 'granted' : 'declined' },
      ] });
    }
    if (url.pathname.endsWith('/301')) {
      assert.equal(options.headers.Authorization, 'Bearer mock-facebook-user-token');
      assert.equal(url.searchParams.get('fields'), 'id,name,access_token');
      directPageRequests++;
      return Response.json(directPageResponse);
    }
    if (url.pathname.endsWith('/301/photos')) {
      assert.equal(options.headers.Authorization, 'Bearer mock-page-token');
      assert.equal(options.body.get('caption'), 'Facebook photo');
      facebookPublishCalls++;
      return Response.json({ id: '302', post_id: '301_303' });
    }
    throw new Error(`Unexpected Facebook path ${url.pathname}`);
  });
  const completeFacebook = (code) => api(admin, 'post', '/facebook/complete').send({ code, state: facebookLogin.searchParams.get('state') });
  const missingPagePermission = await completeFacebook('permission-declined').expect(502);
  assert.match(missingPagePermission.body.error.message, /did not grant pages_manage_posts/);
  assert.equal(directPageRequests, 0);
  pagePermissionsGranted = true;
  const pageNotShared = await completeFacebook('page-not-shared').expect(409);
  assert.equal(pageNotShared.body.error.code, 'facebook_wrong_account');
  directPageResponse = { id: '999', name: 'Wrong Page', access_token: 'wrong-page-token' };
  await completeFacebook('wrong-direct-page').expect(409);
  directPageResponse = { id: '301', name: 'Facebook pilot', access_token: 'mock-page-token' };
  await completeFacebook('page-shared-directly').expect(200);
  assert.equal(directPageRequests, 3);
  pageVisible = true;
  await completeFacebook('page-shared').expect(200);
  assert.equal(directPageRequests, 3);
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

  await api(editor, 'get', '/meta-ads').expect(403);
  await api(outsider, 'get', '/meta-ads').expect(200, {
    configured: true,
    connection: { connected: false, expired: false, permissions: [], expiresAt: null, connectedAt: null },
    accounts: [],
  });
  const { body: adsAuthorization } = await api(admin, 'post', '/meta-ads/connect').expect(200);
  const adsLogin = new URL(adsAuthorization.url);
  assert.equal(adsLogin.searchParams.get('config_id'), '458');
  assert.match(adsLogin.searchParams.get('scope'), /ads_management/);
  assert.match(adsLogin.searchParams.get('scope'), /ads_read/);
  await api(outsider, 'post', '/meta-ads/complete')
    .send({ code: 'code', state: adsLogin.searchParams.get('state') }).expect(400);
  let grantAds = false;
  let refreshed = false;
  let rejectAdSet = false;
  let instagramPilot = false;
  let reviewing = false;
  const activationOrder = [];
  let videoReady = false;
  let uploads = 0;
  let minimumBudget = 4000;
  let adPreview = 'https://fb.me/ad-preview-test';
  const adsMeta = t.mock.method(globalThis, 'fetch', async (resource, options) => {
    const url = new URL(resource);
    assert.equal(url.origin, 'https://graph.facebook.com');
    switch (url.pathname) {
      case '/v27.0/oauth/access_token':
        return Response.json({ access_token: url.searchParams.has('code') ? 'mock-short-token' : 'mock-long-token', expires_in: 3600 });
      case '/v27.0/me/permissions':
        return Response.json({ data: [
          { permission: 'ads_management', status: grantAds ? 'granted' : 'declined' },
          { permission: 'ads_read', status: 'granted' },
        ] });
      case '/v27.0/me/adaccounts':
        assert.equal(url.searchParams.get('fields'), 'id,name,account_status,currency,timezone_name');
        return Response.json({ data: refreshed ? [
          { id: 'act_503', name: 'New account', account_status: 1, currency: 'CAD', timezone_name: 'America/Toronto' },
        ] : [
          { id: 'act_501', name: 'Active account', account_status: 1, currency: 'INR', timezone_name: 'America/New_York' },
          { id: 'act_502', name: 'Restricted account', account_status: 2, currency: 'USD' },
        ] });
      case '/v27.0/search':
        assert.equal(options.method ?? 'GET', 'GET');
        assert.equal(url.searchParams.get('type'), 'adgeolocation');
        assert.equal(url.searchParams.get('country_code'), 'IN');
        assert.deepEqual(JSON.parse(url.searchParams.get('location_types')), ['city', 'region']);
        assert.equal(url.searchParams.get('q'), 'Bengaluru');
        assert.equal(url.searchParams.has('access_token'), false);
        assert.equal(options.headers.Authorization, 'Bearer mock-long-token');
        return Response.json({ data: [
          { key: '12345', name: 'Bengaluru', type: 'city', country_code: 'IN', country_name: 'India', region: 'Karnataka' },
          { key: '777', name: 'Bengaluru', type: 'city', country_code: 'US', country_name: 'United States', region: 'California' },
          { key: 'zip', name: 'Bengaluru', type: 'zip', country_code: 'IN', country_name: 'India' },
        ] });
      case '/v27.0/me':
        return Response.json({ id: '401' });
      case '/v27.0/act_501/insights': {
        assert.equal(options.method ?? 'GET', 'GET');
        assert.equal(options.headers.Authorization, 'Bearer mock-long-token');
        assert.equal(url.searchParams.get('level'), 'campaign');
        assert.equal(url.searchParams.get('date_preset'), 'last_7d');
        const after = url.searchParams.get('after');
        return Response.json(after ? { data: [] } : {
          data: [{ campaign_id: '701', campaign_name: 'Example', account_currency: 'INR', reach: '200', spend: '30.25' }],
          paging: { next: 'https://graph.facebook.com/ignored', cursors: { after: 'cursor+/=' } },
        });
      }
      case '/v27.0/act_501/delivery_estimate':
        assert.equal(options.method ?? 'GET', 'GET');
        assert.equal(options.headers.Authorization, 'Bearer mock-long-token');
        assert.equal(url.searchParams.get('optimization_goal'), 'REACH');
        assert.deepEqual(JSON.parse(url.searchParams.get('targeting_spec')), {
          geo_locations: { cities: [{ key: '12345', radius: 15, distance_unit: 'kilometer' }] },
          publisher_platforms: ['instagram'],
        });
        return Response.json({ data: [{ estimate_ready: true, estimate_mau_lower_bound: 500, estimate_mau_upper_bound: 1000 }] });
      case '/v27.0/act_501':
        assert.equal(options.method ?? 'GET', 'GET');
        return Response.json({ account_status: 1, currency: 'INR' });
      case '/v27.0/act_501/minimum_budgets':
        assert.equal(options.method ?? 'GET', 'GET');
        return Response.json({ data: [{ currency: 'INR', min_daily_budget_imp: minimumBudget }] });
      case '/v27.0/301':
        assert.equal(options.headers.Authorization, 'Bearer mock-page-token');
        assert.equal(url.searchParams.get('fields'), 'id,instagram_business_account{id,username}');
        return Response.json({ id: '301', instagram_business_account: { id: '202', username: 'studio.second' } });
      case '/v27.0/act_501/advideos':
        assert.equal(options.method, 'POST');
        assert.equal(options.headers.Authorization, 'Bearer mock-long-token');
        assert.equal(options.body.get('source').type, 'video/mp4');
        assert.deepEqual(Buffer.from(await options.body.get('source').arrayBuffer()), reel);
        uploads++;
        return Response.json({ id: '721' });
      case '/v27.0/721':
        return Response.json({ status: { video_status: videoReady ? 'ready' : 'processing' } });
      case '/v27.0/721/thumbnails':
        return Response.json({ data: [{ uri: 'https://example.com/thumbnail.jpg', is_preferred: true }] });
      case '/v27.0/711/adsets':
        return Response.json({data:[{id:'712',status:'PAUSED',lifetime_budget:'4000',end_time:new Date(Date.parse(campaignStart)+86400000).toISOString()}]});
      case '/v27.0/711/ads':
        return Response.json({data:[{id:'714',status:'PAUSED',adset_id:'712'}]});
      case '/v27.0/714/insights':
        assert.equal(url.searchParams.get('date_preset'), 'maximum');
        assert.equal(options.method ?? 'GET', 'GET');
        if (url.searchParams.has('time_increment')) return Response.json({data:[{date_start:'2026-12-29',impressions:'350',reach:'280'}]});
        if (url.searchParams.has('breakdowns')) return Response.json({data:[{region:'Kerala',impressions:'120',reach:'bad'}],paging:{next:'private'}});
        return Response.json({ data: reviewing ? [{ account_currency:'INR', impressions:'350', reach:'280', spend:'11.09',
          clicks:'0',actions:[{action_type:'post_reaction',value:'3'}] }] : [] });
      case '/v27.0/711':
      case '/v27.0/712':
      case '/v27.0/714':
        if (options.method==='POST') {
          assert.equal(options.body.get('status'),'ACTIVE');
          activationOrder.push(url.pathname.split('/').pop());
          return Response.json({success:true});
        }
        assert.equal(options.method ?? 'GET', 'GET');
        assert.equal(options.headers.Authorization, 'Bearer mock-long-token');
        if (url.pathname.endsWith('/712')) return Response.json({ id:'712', account_id:'501',
          lifetime_budget:'4000', budget_remaining:'2891', start_time:campaignStart, end_time:campaignEnd });
        return Response.json({ id: '714', account_id: '501', adset_id:'712', campaign_id:'711', configured_status: 'PAUSED',
          effective_status: reviewing ? 'ACTIVE' : 'PENDING_REVIEW', preview_shareable_link: adPreview });
      case '/v27.0/301_303':
        assert.equal(options.method ?? 'GET', 'GET');
        return Response.json({ id: '301_303', is_published: true });
      case '/v27.0/act_501/campaigns':
        assert.equal(options.method, 'POST');
        assert.equal(options.body.get('objective'), 'OUTCOME_AWARENESS');
        assert.equal(options.body.get('status'), 'PAUSED');
        assert.equal(options.body.get('special_ad_categories'), '[]');
        assert.equal(options.headers.Authorization, 'Bearer mock-long-token');
        return Response.json({ id: '711' });
      case '/v27.0/act_501/adsets':
        assert.equal(options.body.get('status'), 'PAUSED');
        assert.equal(options.body.get('lifetime_budget'), instagramPilot ? '4000' : '250000');
        assert.equal(options.body.get('start_time'), campaignStart);
        assert.equal(options.body.get('end_time'), instagramPilot ? new Date(Date.parse(campaignStart) + 86_400_000).toISOString() : campaignEnd);
        assert.deepEqual(JSON.parse(options.body.get('targeting')), {
          geo_locations: { cities: reviewing ? [{key:'12345'}] : [{ key: '12345', radius: 15, distance_unit: 'kilometer' }] },
          publisher_platforms: [instagramPilot ? 'instagram' : 'facebook'],
          ...(instagramPilot ? { instagram_positions: ['reels'] } : {}),
        });
        return rejectAdSet ? Response.json({ error: { code: 100 } }, { status: 400 }) : Response.json({ id: '712' });
      case '/v27.0/act_501/adcreatives':
        if (instagramPilot) {
          assert.deepEqual(JSON.parse(options.body.get('object_story_spec')), {
            page_id: '301', instagram_user_id: '202',
            video_data: { video_id: '721', image_url: 'https://example.com/thumbnail.jpg', message: 'Paused Instagram video' },
          });
        } else {
          assert.equal(options.body.get('object_story_id'), '301_303');
        }
        return Response.json({ id: '713' });
      case '/v27.0/act_501/ads':
        assert.equal(options.body.get('status'), 'PAUSED');
        assert.deepEqual(JSON.parse(options.body.get('creative')), { creative_id: '713' });
        return Response.json({ id: '714' });
      default:
        throw new Error(`Unexpected Meta Ads path ${url.pathname}`);
    }
  });
  const completeAds = (code) => api(admin, 'post', '/meta-ads/complete')
    .send({ code, state: adsLogin.searchParams.get('state') });
  const denied = await completeAds('denied').expect(502);
  assert.match(denied.body.error.message, /ads_management/);
  grantAds = true;
  await completeAds('approved').expect(200, { connected: true, accountsFound: 2, permissions: ['ads_management', 'ads_read'] });
  assert.equal(adsMeta.mock.callCount(), 8);
  const { rows: [adsConnection] } = await db.query(
    'SELECT company_id, token_encrypted, permissions FROM studio_meta_ads_connections WHERE company_id = $1', [company.id]);
  assert.notEqual(adsConnection.token_encrypted, 'mock-long-token');
  assert.deepEqual(adsConnection.permissions.sort(), ['ads_management', 'ads_read']);
  const { decryptToken, encryptToken } = await import('../src/lib/instagram.js');
  assert.equal(decryptToken(adsConnection.token_encrypted, company.id), 'mock-long-token');
  assert.throws(() => decryptToken(adsConnection.token_encrypted, otherCompany.id));
  const adsState = (await api(admin, 'get', '/meta-ads').expect(200)).body;
  assert.equal(adsState.accounts.length, 2);
  assert.equal(adsState.accounts.find(({ ad_account_id }) => ad_account_id === '501').business_name, null);
  await api(admin, 'put', '/meta-ads/accounts/502').send({ selected: true }).expect(404);
  await api(outsider, 'put', '/meta-ads/accounts/501').send({ selected: true }).expect(404);
  await api(admin, 'put', '/meta-ads/accounts/501').send({ selected: true }).expect(200, { ad_account_id: '501', selected: true });
  const reportPath = '/meta-ads/accounts/501/insights?period=last_7d';
  await api(editor, 'get', reportPath).expect(403);
  await api(outsider, 'get', reportPath).expect(404);
  await api(admin, 'get', '/meta-ads/accounts/501/insights?period=invalid').expect(400);
  await api(admin, 'get', reportPath).expect(200, {
    campaigns: [{ id: '701', name: 'Example', currency: 'INR', impressions: null, reach: '200', clicks: null, spend: '30.25' }],
    next: 'cursor+/=',
  });
  await api(admin, 'get', `${reportPath}&after=cursor%2B%2F%3D`).expect(200, { campaigns: [], next: null });
  const { body: { post: targetingPost } } = await upload(clip).expect(201);
  const { body: { id: targetingDestinationId } } = await api(admin, 'post', '/post-destinations')
    .send({ postId: targetingPost.id, accountId: second.id, caption: 'Area-targeted draft' }).expect(201);
  const targetingPath = `/post-destinations/${targetingDestinationId}`;
  await api(admin, 'patch', targetingPath).send({ action: 'submit', version: 1 }).expect(200);
  await api(admin, 'patch', targetingPath).send({ action: 'approve', version: 2 }).expect(200);
  await api(admin, 'patch', targetingPath).send({ action: 'set_promotion_mode', promotionMode: 'paid', version: 3 }).expect(200);
  const locationPath = `${targetingPath}/paid-promotion/locations`;
  await api(outsider, 'post', locationPath).send({ adAccountId: '501', countryCode: 'IN', query: 'Bengaluru' }).expect(404);
  await api(admin, 'post', locationPath).send({ adAccountId: '502', countryCode: 'IN', query: 'Bengaluru' }).expect(404);
  const eligibleAccounts = await api(admin, 'get', `${targetingPath}/paid-promotion/accounts`).expect(200);
  assert.deepEqual(eligibleAccounts.body.accounts.map(({ ad_account_id }) => ad_account_id), ['501']);
  const locations = await api(admin, 'post', locationPath)
    .send({ adAccountId: '501', countryCode: 'IN', query: 'Bengaluru' }).expect(200);
  assert.deepEqual(locations.body.locations, [{ key: '12345', type: 'city', name: 'Bengaluru', countryCode: 'IN', countryName: 'India', region: 'Karnataka' }]);
  const locationBrief = {
    version: 4, objective: 'awareness', countryCode: 'IN', areaName: 'Bengaluru', radiusKm: 15,
    budgetMinor: 250000, currency: 'INR', callToAction: 'learn_more', startsAt: campaignStart, endsAt: campaignEnd,
    adAccountId: '501', locationKey: 'fake-key', locationType: 'city', locationName: 'Bengaluru',
    locationCountryCode: 'IN', locationCountryName: 'India', locationRegion: 'Karnataka',
  };
  await api(editor, 'put', `${targetingPath}/paid-promotion`).send(locationBrief).expect(404);
  await api(admin, 'put', `${targetingPath}/paid-promotion`).send(locationBrief).expect(409);
  locationBrief.locationKey = '12345';
  const savedTarget = await api(admin, 'put', `${targetingPath}/paid-promotion`).send(locationBrief).expect(200);
  assert.equal(savedTarget.body.brief.ad_account_id, '501');
  assert.equal(savedTarget.body.brief.location_key, '12345');
  assert.equal(savedTarget.body.brief.location_region, 'Karnataka');
  const audiencePath = `${targetingPath}/paid-promotion/audience`;
  await api(outsider, 'post', audiencePath).send({ version: 5 }).expect(404);
  await api(admin, 'post', audiencePath).send({ version: 4 }).expect(404);
  await api(admin, 'post', audiencePath).send({ version: 5 }).expect(200, { estimate: { lower: 500, upper: 1000 } });
  const approvalPath = `${targetingPath}/paid-promotion/approve`;
  await api(editor, 'post', approvalPath).send({ version: 5, confirm: true }).expect(403);
  const { body: firstApproval } = await api(admin, 'post', approvalPath).send({ version: 5, confirm: true }).expect(201);
  assert.equal(firstApproval.approval.approved_version, 5);
  assert.equal(firstApproval.approval.snapshot.budgetMinor, '250000');
  assert.equal(firstApproval.approval.snapshot.adAccountId, '501');
  assert.equal(firstApproval.approval.snapshot.locationKey, '12345');
  const { body: repeatedApproval } = await api(admin, 'post', approvalPath).send({ version: 5, confirm: true }).expect(200);
  assert.equal(repeatedApproval.approval.id, firstApproval.approval.id);
  locationBrief.version = 5;
  const editedAfterApproval = await api(admin, 'put', `${targetingPath}/paid-promotion`).send(locationBrief).expect(200);
  assert.equal(editedAfterApproval.body.version, 6);
  assert.equal((await api(admin, 'get', `${targetingPath}/paid-promotion`).expect(200)).body.approval, null);
  const { body: secondApproval } = await api(admin, 'post', approvalPath).send({ version: 6, confirm: true }).expect(201);
  assert.notEqual(secondApproval.approval.id, firstApproval.approval.id);
  await api(admin, 'post', `${targetingPath}/paid-promotion/revoke-approval`)
    .send({ reason: 'Budget plan changed before review.' }).expect(200);
  await api(editor, 'post', `${targetingPath}/paid-promotion/revoke-approval`)
    .send({ reason: 'Unauthorized revoke test.' }).expect(403);
  await api(admin, 'post', approvalPath).send({ version: 6, confirm: true }).expect(409);
  const { rows: approvalRows } = await db.query(
    'SELECT approved_version, approved_snapshot, revoked_at FROM studio_paid_promotion_approvals WHERE company_id = $1 AND destination_id = $2 ORDER BY approved_version',
    [company.id, targetingDestinationId]);
  assert.equal(approvalRows.length, 2);
  assert.equal(approvalRows[0].approved_version, 5);
  assert.equal(approvalRows[1].approved_version, 6);
  assert.ok(approvalRows[1].revoked_at);
  await db.query('SAVEPOINT approval_snapshot_immutability');
  await assert.rejects(db.query(
    `UPDATE studio_paid_promotion_approvals SET approved_snapshot = '{"budgetMinor":"1"}'::jsonb
     WHERE company_id = $1 AND destination_id = $2 AND approved_version = 5`,
    [company.id, targetingDestinationId]
  ), /Paid promotion approval snapshot is immutable/);
  await db.query('ROLLBACK TO SAVEPOINT approval_snapshot_immutability');
  await db.query('RELEASE SAVEPOINT approval_snapshot_immutability');
  assert.equal(adsMeta.mock.callCount(), 15);
  async function approvedFacebookBrief() {
    const { body: { post: boostPost } } = await upload(clip).expect(201);
    const { body: { id: destinationId } } = await api(admin, 'post', '/post-destinations')
      .send({ postId: boostPost.id, accountId: facebook.id, caption: 'Paused boost brief' }).expect(201);
    const path = `/post-destinations/${destinationId}`;
    await api(admin, 'patch', path).send({ action: 'submit', version: 1 }).expect(200);
    await api(admin, 'patch', path).send({ action: 'approve', version: 2 }).expect(200);
    await api(admin, 'patch', path).send({ action: 'set_promotion_mode', promotionMode: 'paid', version: 3 }).expect(200);
    await api(admin, 'put', `${path}/paid-promotion`).send({ ...locationBrief, version: 4 }).expect(200);
    await api(admin, 'post', `${path}/paid-promotion/approve`).send({ version: 5, confirm: true }).expect(201);
    return `${path}/paid-promotion/paused-boost`;
  }
  const boostPath = await approvedFacebookBrief();
  const boostInput = { version: 5, storyId: '301_303', confirmPaused: true, outsideSpecialAdCategories: true };
  await api(editor, 'post', boostPath).send(boostInput).expect(403);
  await api(outsider, 'post', boostPath).send(boostInput).expect(409);
  await api(admin, 'post', boostPath).send({ ...boostInput, version: 4 }).expect(409);
  await api(admin, 'post', boostPath).send({ ...boostInput, storyId: '999_303' }).expect(409);
  await api(admin, 'post', boostPath).send({ ...boostInput, confirmPaused: false }).expect(400);
  const { body: { boost } } = await api(admin, 'post', boostPath).send(boostInput).expect(201);
  assert.equal(boost.state, 'created_paused');
  assert.equal(boost.ad_id, '714');
  await api(admin, 'get', boostPath).expect(200, { boost, testAccountId: '501' });
  await api(admin, 'post', boostPath).send(boostInput).expect(200, { boost });
  await api(outsider, 'get', boostPath).expect(200, { boost: null, testAccountId: null });
  assert.equal(adsMeta.mock.callCount(), 22);

  const failedBoostPath = await approvedFacebookBrief();
  rejectAdSet = true;
  await api(admin, 'post', failedBoostPath).send(boostInput).expect(502);
  const { body: { boost: partial } } = await api(admin, 'get', failedBoostPath).expect(200);
  assert.equal(partial.state, 'needs_review');
  assert.equal(partial.campaign_id, '711');
  assert.equal(partial.ad_id, null);
  await api(admin, 'post', failedBoostPath).send(boostInput).expect(200, { boost: partial });
  assert.equal(adsMeta.mock.callCount(), 27);
  instagramPilot = true;
  rejectAdSet = false;
  await db.query(`INSERT INTO studio_social_connections (company_id, account_id, provider_user_id, username, token_encrypted)
    VALUES ($1, $2, '202', 'studio.second', $3)`, [company.id, second.id, encryptToken('mock-instagram-token', second.id)]);
  const { body: { post: instagramAdPost } } = await upload(reel).expect(201);
  const { body: { id: instagramAdDestination } } = await api(admin, 'post', '/post-destinations')
    .send({ postId: instagramAdPost.id, accountId: second.id, caption: 'Paused Instagram video' }).expect(201);
  const instagramPath = `/post-destinations/${instagramAdDestination}`;
  const videoAdPath = `${instagramPath}/paid-promotion/instagram-video-ad`;
  await api(admin, 'patch', instagramPath).send({ action: 'submit', version: 1 }).expect(200);
  await api(admin, 'patch', instagramPath).send({ action: 'approve', version: 2 }).expect(200);
  await api(admin, 'patch', instagramPath).send({ action: 'set_promotion_mode', promotionMode: 'paid', version: 3 }).expect(200);
  await api(admin, 'post', `${videoAdPath}/minimum-budget`).send({ adAccountId: '501' }).expect(200, { budgetMinor: 4000, currency: 'INR' });
  await api(outsider, 'post', `${videoAdPath}/minimum-budget`).send({ adAccountId: '501' }).expect(404);
  await api(admin, 'put', `${instagramPath}/paid-promotion`).send({ ...locationBrief, version: 4, budgetMinor: 4000,
    endsAt: new Date(Date.parse(campaignStart) + 86_400_000).toISOString() }).expect(200);
  await api(admin, 'post', `${instagramPath}/paid-promotion/approve`).send({ version: 5, confirm: true }).expect(201);
  const videoInput = { version: 5, confirmPaused: true, outsideSpecialAdCategories: true };
  await api(editor, 'post', videoAdPath).send({ ...videoInput, pageAccountId: facebook.id }).expect(403);
  minimumBudget = 4500;
  await api(admin, 'post', videoAdPath).send({ ...videoInput, pageAccountId: facebook.id }).expect(409);
  assert.equal(uploads, 0);
  minimumBudget = 4000;
  const { body: { boost: uploaded } } = await api(admin, 'post', videoAdPath)
    .send({ ...videoInput, pageAccountId: facebook.id }).expect(202);
  assert.equal(uploaded.state, 'processing_video');
  assert.equal(uploaded.video_id, '721');
  assert.equal(uploaded.campaign_id, null);
  await api(admin, 'post', videoAdPath).send(videoInput).expect(202);
  assert.equal(uploads, 1);
  videoReady = true;
  const { body: { boost: instagramAd } } = await api(admin, 'post', videoAdPath).send(videoInput).expect(201);
  assert.equal(instagramAd.state, 'created_paused');
  assert.equal(instagramAd.platform, 'instagram');
  assert.equal(instagramAd.ad_id, '714');
  await api(admin, 'post', videoAdPath).send(videoInput).expect(200, { boost: instagramAd });
  assert.equal(uploads, 1);
  const adReviewPath = `${instagramPath}/paid-promotion/ad-review`;
  await api(outsider, 'get', adReviewPath).expect(404);
  const {body:{review}} = await api(admin, 'get', adReviewPath).expect(200);
  assert.equal(review.previewUrl, adPreview);
  assert.equal(review.effectiveStatus, 'PENDING_REVIEW');
  assert.equal(review.configuredStatus, 'PAUSED');
  assert.equal(review.spend, null);
  assert.equal(review.endsAt, new Date(campaignEnd).toISOString());
  assert.equal(review.remainingMinor, 2891);
  assert.ok((await api(admin,'get','/post-destinations')).body.destinations.some(d=>d.has_meta_ad));
  adPreview = 'https://www.facebook.com.example.com/ad-preview-test';
  assert.equal((await api(admin, 'get', adReviewPath).expect(200)).body.review.previewUrl, null);
  await api(outsider,'get',adReviewPath+'?dimension=age').expect(404);
  await api(admin,'get',adReviewPath+'?dimension=other').expect(400);
  await api(admin,'get',adReviewPath+'?dimension=region').expect(200,{report:{
    dimension:'region',rows:[{label:'Kerala',impressions:120,reach:null}],partial:true,
  }});
  await api(admin,'get',adReviewPath+'?dimension=daily').expect(200,{report:{
    dimension:'daily',rows:[{label:'2026-12-29',impressions:350,reach:280}],partial:false,
  }});
  reviewing = true;
  const { deliverNextAd } = await import('../src/lib/studio-ad-delivery.js');
  const {body:options}=await api(admin,'post','/post-destinations/promotion-options')
    .send({accountId:second.id, countryCode:'IN',query:'Bengaluru'}).expect(200);
  const plan={mode:'paid',scheduledAt:campaignStart,location:options.locations[0],query:'Bengaluru',
    page:facebook.id,account:options.account,currency:options.currency,budgetMinor:options.budgetMinor};
  const {body:{post:paidSource}}=await upload(reel).expect(201);
  const {body:{id:paidId}}=await api(admin,'post','/post-destinations')
    .send({postId:paidSource.id,accountId:second.id,caption:'Draft'}).expect(201);
  const submitPlan={action:'submit',caption:'Paused Instagram video',plan,version:1};
  const decide=(who,body)=>api(who,'post',`/post-destinations/${paidId}/review`).send(body);
  await decide(admin,submitPlan).expect(200);
  const approvePlan={...submitPlan,action:'approve',version:2,outsideSpecialCategories:true,authorizeMinor:4000};
  await decide(admin,{...approvePlan,authorizeMinor:3999}).expect(403);
  await decide(admin,approvePlan).expect(200);
  await decide(admin,approvePlan).expect(409);
  await deliverNextAd(db);
  assert.equal(uploads,2);
  await db.query('UPDATE studio_post_destinations SET ad_next_at=now() WHERE id=$1',[paidId]);
  await deliverNextAd(db);
  await deliverNextAd(db);
  assert.deepEqual(activationOrder,['714','712','711']);
  const {rows:[paidResult]}=await db.query('SELECT auto_publish,ad_delivery FROM studio_post_destinations WHERE id=$1',[paidId]);
  assert.equal(paidResult.auto_publish,false);
  assert.equal(paidResult.ad_delivery.state,'activated');
  for (const path of [adReviewPath, '/post-destinations/'+paidId+'/paid-promotion/ad-review']) {
    const {body:{review: live}} = await api(admin,'get',path).expect(200);
    assert.deepEqual([live.clicks,live.reactions,live.comments],[0,3,null]);
    assert.deepEqual([live.effectiveStatus,live.spend,live.currency,live.impressions,live.reach],['ACTIVE',11.09,'INR',350,280]);
  }
  assert.deepEqual(activationOrder,['714','712','711']);

  for (const [actor,role] of [[editor,'editor'],[reviewer,'approver']]) {
    await api(admin,'put',`/social-accounts/${second.id}/members/${actor.id}`).send({role,granted:true}).expect(200);
  }
  await db.query("UPDATE studio_social_connections SET provider_config_id='456' WHERE account_id=$1",[second.id]);
  const {body:{post:organicSource}}=await upload(reel).expect(201);
  const {body:{id:organicId}}=await api(editor,'post','/post-destinations')
    .send({postId:organicSource.id,accountId:second.id,caption:'Draft'}).expect(201);
  const organicDecision=(who,body)=>api(who,'post',`/post-destinations/${organicId}/review`).send(body);
  const organicPlan={mode:'organic',scheduledAt:campaignStart};
  await organicDecision(editor,{...submitPlan,plan:organicPlan}).expect(200);
  await organicDecision(reviewer,approvePlan).expect(403);
  await organicDecision(reviewer,{action:'approve',version:2,plan:organicPlan,caption:'Revised'}).expect(200);
  const {rows:[scheduledPost]}=await db.query('SELECT * FROM studio_post_destinations WHERE id=$1',[organicId]);
  assert.equal(scheduledPost.auto_publish,true);
  assert.equal(scheduledPost.caption,'Revised');
  assert.equal(scheduledPost.scheduled_at.toISOString(),campaignStart);
  assert.equal(scheduledPost.ad_delivery,null);
  const bothPlan = {...plan, mode:'both'};
  const {body:{post:combined}} = await api(editor,'post','/posts').field('caption','Combined')
    .field('destinationBatch', JSON.stringify({submit:true,destinations:[{accountId:second.id,caption:'Combined',plan:bothPlan}]}))
    .attach('media',reel,{filename:'combined.mp4',contentType:'video/mp4'}).expect(201);
  const {rows:[both]} = await db.query('SELECT * FROM studio_post_destinations WHERE post_id=$1',[combined.id]);
  assert.deepEqual(both.review_plan,bothPlan);
  assert.equal(both.ad_delivery,null);
  const bothPath = `/post-destinations/${both.id}`;
  await api(admin,'patch',bothPath).send({action:'approve',version:1}).expect(409);
  await api(admin,'post',bothPath+'/review').send({...approvePlan,plan:bothPlan,version:1}).expect(200);
  await deliverNextAd(db);
  assert.equal(uploads,2);
  const {rows:[waitingForOrganic]} = await db.query('SELECT * FROM studio_post_destinations WHERE id=$1',[both.id]);
  assert.equal(waitingForOrganic.auto_publish,true);
  assert.equal(waitingForOrganic.ad_delivery.state,'queued');
  await db.query("UPDATE studio_post_destinations SET status='published', published_at=now(),provider_media_id='703',live_url='https://www.instagram.com/reel/example/' WHERE id=$1",[both.id]);
  await deliverNextAd(db);
  assert.equal(uploads,3);
  const storyPlan = {accounts:[second.id,facebook.id],times:[null,null],draft:false};
  const storyUpload = plan => api(admin,'post','/stories').field('plan',JSON.stringify(plan))
    .attach('media',photo,'first.png').attach('media',reel,'second.mp4');
  await storyUpload({...storyPlan,times:[new Date(Date.now()+3600000).toISOString(),null]}).expect(400);
  const createdStories = await storyUpload(storyPlan);
  assert.equal(createdStories.status,201,JSON.stringify(createdStories.body));
  const storyPath = account => '/stories/'+createdStories.body.groups.find(g=>g.account===account.id).id;
  const approval = {action:'approve',times:[null,null],versions:[1,1]};
  await api(admin,'post',storyPath(second)).send(approval).expect(200);
  await api(admin,'post',storyPath(second)).send(approval).expect(409);
  const storyRows = async account => (await db.query("SELECT status,publish_error FROM studio_post_destinations WHERE review_plan->>'storyId'=$1 ORDER BY caption",[storyPath(account).split('/').pop()])).rows;
  assert.deepEqual((await storyRows(facebook)).map(r=>r.status),['in_review','in_review']);
  await api(admin,'post',storyPath(facebook)).send(approval).expect(200);
  const prevFetch = globalThis.fetch;
  const storyCalls = [];
  globalThis.fetch = async (url,options={})=>{
    const edge = new URL(url).pathname.split('/').pop();
    const body = options.body;
    if(edge==='media'){
      const payload=JSON.parse(body);
      assert.equal(payload.media_type,'STORIES');
      assert.equal(payload.caption,undefined);
      storyCalls.push(payload.image_url?'image':'video');
      return Response.json({id:'901'});
    }
    if(edge==='901') return Response.json({status_code:'FINISHED'});
    if(edge==='media_publish') return Response.json({id:'902'});
    if(edge==='photos'){
      assert.equal(body.get('published'),'false');
      return Response.json({id:'903'});
    }
    if(edge==='photo_stories'){
      assert.equal(body.get('photo_id'),'903');
      storyCalls.push('photo_stories');
      return Response.json({success:true,post_id:'904'});
    }
    if(edge==='905'){
      assert.ok(options.headers.file_url);
      return Response.json({success:true});
    }
    if(edge==='video_stories'){
      if(body.get('upload_phase')==='start') return Response.json({video_id:'905',upload_url:'https://rupload.facebook.com/video-upload/905'});
      assert.equal(body.get('video_id'),'905');
      storyCalls.push('video_stories');
      return Response.json({success:true,post_id:'906'});
    }
    throw Error('Unexpected edge '+edge);
  };
  try {
    for(let i=0;i<4;i++){
      await db.query("UPDATE studio_post_destinations SET publish_next_at=now() WHERE review_plan ? 'storyId'");
      await publishDue(db);
    }
    for(const account of [second,facebook]){
      const rows=await storyRows(account);
      assert.deepEqual(rows.map(r=>r.status),['published','published'],JSON.stringify(rows));
    }
    assert.deepEqual(storyCalls.filter(c=>!c.endsWith('_stories')),['image','video']);
    assert.deepEqual(storyCalls.filter(c=>c.endsWith('_stories')),['photo_stories','video_stories']);
  } finally { globalThis.fetch=prevFetch; }
  const callsBeforeRefresh = adsMeta.mock.callCount();
  refreshed = true;
  await api(admin, 'post', '/meta-ads/refresh').expect(200, { accountsFound: 1 });
  const refreshedState = (await api(admin, 'get', '/meta-ads').expect(200)).body;
  assert.equal(refreshedState.accounts.find(({ ad_account_id }) => ad_account_id === '501').selected, false);
  assert.equal(refreshedState.accounts.find(({ ad_account_id }) => ad_account_id === '501').last_seen_at, null);
  assert.equal(refreshedState.accounts.find(({ ad_account_id }) => ad_account_id === '503').currency, 'CAD');
  await api(admin, 'delete', '/meta-ads').expect(204);
  assert.equal((await db.query('SELECT company_id FROM studio_meta_ads_connections WHERE company_id = $1', [company.id])).rowCount, 0);
  assert.equal((await api(admin, 'get', '/meta-ads').expect(200)).body.accounts.length, 0);
  await api(admin, 'get', reportPath).expect(404);
  assert.equal(adsMeta.mock.callCount(), callsBeforeRefresh + 1);
  adsMeta.mock.restore();
});
