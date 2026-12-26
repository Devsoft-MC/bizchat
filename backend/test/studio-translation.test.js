import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import request from 'supertest';

process.env.DATABASE_URL ??= 'postgresql://localhost:5432/bizchat_local';
process.env.JWT_SECRET ??= 'studio_test_secret_at_least_16_chars';
process.env.STUDIO_OPENAI_API_KEY = 'test-openai';
process.env.STUDIO_OPENAI_MODEL = 'test-model';
process.env.STUDIO_SARVAM_API_KEY = 'test-sarvam';

const { createApp } = await import('../src/app.js');
const caption = 'ഗുരുവായൂരപ്പന്റെ അനുഗ്രഹം എല്ലാവർക്കും ഉണ്ടാകട്ടെ.';

test('Studio compares the same caption and retains a result when the other provider fails', async (t) => {
  const actors = {
    editor: { id: 'enabled-company', enabled: true, role: 'user', roles: ['editor'] },
    disabled: { id: 'disabled-company', enabled: false, role: 'user', roles: ['editor'] },
    unassigned: { id: 'enabled-company', enabled: true, role: 'user', roles: [] }
  };
  const db = {
    query: async (_sql, [id, companyId]) => {
      const actor = actors[id];
      return { rows: actor?.id === companyId ? [actor] : [] };
    }
  };
  let failMayura = false;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { headers, body }) => {
    const input = JSON.parse(body);
    calls.push({ url, input });
    if (url === 'https://api.openai.com/v1/responses') {
      assert.equal(headers.Authorization, 'Bearer test-openai');
      assert.equal(input.store, false);
      assert.equal(input.input, caption);
      return Response.json({
        status: 'completed',
        output: [
          { type: 'reasoning' },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'May Guruvayurappan bless everyone.' }] }
        ]
      });
    }
    assert.equal(url, 'https://api.sarvam.ai/translate');
    assert.equal(headers['api-subscription-key'], 'test-sarvam');
    assert.equal(input.source_language_code, 'auto');
    assert.equal(input.target_language_code, 'en-IN');
    assert.equal(input.model, 'mayura:v1');
    assert.equal(input.input, caption);
    return failMayura
      ? Response.json({ error: 'provider detail' }, { status: 429 })
      : Response.json({ translated_text: 'May everyone receive Guruvayurappan’s blessings.' });
  });

  const app = request(createApp(db));
  function preview(actor, text = caption) {
    const token = jwt.sign({ sub: actor, companyId: actors[actor].id }, process.env.JWT_SECRET);
    return app.post('/api/studio/translation-preview').set('Authorization', `Bearer ${token}`).send({ caption: text });
  }
  await preview('disabled').expect(403);
  await preview('unassigned').expect(403);
  await preview('editor', '  ').expect(400);
  await preview('editor', 'മ'.repeat(4001)).expect(400);
  assert.equal(calls.length, 0);

  const success = await preview('editor').expect('Cache-Control', 'no-store').expect(200);
  assert.deepEqual(success.body.results.map(({ provider, status }) => [provider, status]), [['openai', 'ok'], ['mayura', 'ok']]);
  assert.equal(calls.length, 2);

  failMayura = true;
  const partial = await preview('editor').expect(200);
  assert.equal(partial.body.results[0].translation, 'May Guruvayurappan bless everyone.');
  assert.deepEqual(partial.body.results[1], { provider: 'mayura', status: 'unavailable' });
});

test('Studio accepts multilingual captions and routes the selected target language', async (t) => {
  const actor = { id: 'enabled-company', enabled: true, role: 'user', roles: ['editor'] };
  const token = jwt.sign({ sub: 'editor', companyId: actor.id }, process.env.JWT_SECRET);
  const app = request(createApp({ query: async () => ({ rows: [actor] }) }));
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const input = JSON.parse(body);
    seen.push({ url, input });
    if (url.endsWith('/responses')) {
      assert.match(input.instructions, /respectful (Tamil|Arabic)/);
      assert.equal(input.input, 'सभी को शुभकामनाएँ।');
      return Response.json({ status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Translation' }] }] });
    }
    assert.equal(input.source_language_code, 'auto');
    assert.equal(input.target_language_code, 'ta-IN');
    return Response.json({ translated_text: 'மொழிபெயர்ப்பு' });
  });
  const translate = (targetLanguage) => app.post('/api/studio/translation-preview').set('Authorization', `Bearer ${token}`).send({ caption: 'सभी को शुभकामनाएँ।', targetLanguage });
  await translate('unknown').expect(400);
  const tamil = await translate('ta').expect(200);
  assert.deepEqual(tamil.body.results.map(({ status }) => status), ['ok', 'ok']);
  const arabic = await translate('ar').expect(200);
  assert.deepEqual(arabic.body.results.map(({ status }) => status), ['ok', 'unsupported']);
  assert.equal(seen.length, 3);
});
