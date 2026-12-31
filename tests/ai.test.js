/* Module 1: limits, remembering, two models, long text, live chat, voice notes and key health. Groq is always a stand-in here. */
const test = require('node:test');
const assert = require('node:assert/strict');

const KEY = 'gsk_test_only', BIG = 'openai/gpt-oss-120b', SMALL = 'openai/gpt-oss-20b', VOICE = 'whisper-large-v3-turbo';
const limits = (left, more = {}) => ({ 'x-ratelimit-limit-requests': '100', 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-remaining-requests': String(left), 'x-ratelimit-remaining-tokens': '8000', 'x-ratelimit-reset-requests': '14m24s', 'x-ratelimit-reset-tokens': '0s', ...more });
const said = (content, headers) => () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }, { headers });
const fail = (status, code = 'x', headers) => () => Response.json({ error: { code, message: 'secret detail ' + KEY } }, { status, headers });
const FOUND = said({ findings: [] });
const find = message => ({ message, found: [] });
const CHAT = { message: 'We need a shop', found: [], questions: [], turns: ['What first?'] };

/* answer(model, body, n) returns the stand-in's reply. The clock is ours, so waiting takes no time. */
async function start(answer, options = {}) {
  const { createApp } = await import('../server.mjs');
  const calls = [], waits = [], clock = { t: Date.now() };
  const settings = { key: KEY, model: BIG, small: SMALL, voice: VOICE };
  const fetchAI = async (url, o) => {
    if (url.endsWith('/models')) return options.models ? options.models() : Response.json({ data: [BIG, SMALL, VOICE].map(id => ({ id })) });
    const form = o.body instanceof FormData, body = form ? Object.fromEntries(o.body) : JSON.parse(o.body);
    calls.push({ url, model: body.model, body, headers: o.headers });
    const r = answer(body.model, body, calls.length);
    return typeof r === 'function' ? r() : r;
  };
  const app = createApp({ settings: () => ({ ...settings }), fetchAI, perMinute: 1000, now: () => clock.t, pause: async s => { waits.push(s); clock.t += s * 1000; }, ...options.app });
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.address().port;
  const post = (path, body, type = 'application/json') => fetch(base + path, { method: 'POST', headers: { 'Content-Type': type, Origin: base }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) });
  const health = async () => (await fetch(base + '/api/health?fresh')).json();
  return { base, post, health, calls, waits, clock, settings, stop: () => { app.closeAllConnections(); app.close(); } };
}
async function using(answer, options, fn) { const s = await start(answer, options); try { await fn(s); } finally { s.stop(); } }

test('Groq’s times are read', async () => {
  const { duration, tokens } = await import('../server/quota.mjs');
  assert.deepEqual(['14m24s', '2.047s', '120ms', '1h2m', '0s', '', null].map(duration), [864000, 2047, 120, 3720000, 0, null, null]);
  assert.equal(tokens('a'.repeat(400)), 100);
  assert.ok(tokens('ನಮಗೆ ಒಂದು ವೆಬ್‌ಸೈಟ್ ಬೇಕು') > 15);
});

test('checks left come from Groq, and come back with time', () => using(() => said({ findings: [] }, limits(41, { 'x-ratelimit-reset-requests': '14h9m36s' })), {}, async s => {
  const r = await s.post('/api/find', find('one'));
  assert.equal(r.headers.get('x-ai-left'), '41');
  s.clock.t += 2 * 864_000 + 1000;
  assert.equal((await s.health()).left, 43);
}));

test('the same message is remembered, also when it is asked twice at once', () => using(FOUND, {}, async s => {
  await Promise.all([s.post('/api/find', find('one')), s.post('/api/find', find('one'))]);
  await s.post('/api/find', find('one'));
  assert.equal(s.calls.length, 1);
  await s.post('/api/find', find('two')); assert.equal(s.calls.length, 2);
  s.clock.t += 25 * 3_600_000;
  await s.post('/api/find', find('one')); assert.equal(s.calls.length, 3);
}));

test('a failure is not remembered', () => using((m, b, n) => n <= 2 ? fail(500) : FOUND, {}, async s => {
  assert.equal((await s.post('/api/find', find('one'))).status, 502);
  assert.equal((await s.post('/api/find', find('one'))).status, 200);
}));

test('the big model finds points, the small one does simple jobs, and the instructions come first', () => using((m, b) => b.response_format ? said({ findings: [], answers: [], items: ['x'] }) : said('Hello'), {}, async s => {
  await s.post('/api/find', find('one'));
  await s.post('/api/reply', { reply: 'yes', questions: [{ id: 'a', text: 'Q?' }] });
  await s.post('/api/translate', { language: 'French', items: ['Hi'] });
  await s.post('/api/chat', CHAT);
  assert.deepEqual(s.calls.map(c => c.model), [BIG, SMALL, SMALL, SMALL]);
  assert.ok(s.calls.every(c => c.body.messages[0].role === 'system'));
}));

test('when one model is busy or fails, the other is tried', async () => {
  for (const bad of [fail(429, 'x', { 'retry-after': '600' }), fail(500), fail(503), fail(404)]) await using(m => m === BIG ? bad : FOUND, {}, async s => {
    assert.equal((await s.post('/api/find', find('one'))).status, 200);
    assert.deepEqual(s.calls.map(c => c.model), [BIG, SMALL]);
  });
  await using(fail(429, 'x', { 'retry-after': '600' }), {}, async s => {
    const first = await s.post('/api/find', find('one')), d = await first.json();
    assert.equal(first.status, 429); assert.equal(d.code, 'limit'); assert.equal(d.retryAfter, 600); assert.match(d.error, /back in about 10 minutes/);
    await s.post('/api/find', find('two'));
    assert.equal(s.calls.length, 2, 'Groq is left alone until the time it gave');
  });
  await using(fail(401), {}, async s => { await s.post('/api/find', find('one')); assert.equal(s.calls.length, 1, 'a wrong key is wrong for both'); });
});

test('requests queue for the minute limit instead of failing', () => using((m, b, n) => said({ findings: [] }, limits(99 - n, { 'x-ratelimit-remaining-tokens': '2000', 'x-ratelimit-reset-tokens': '45s' })), {}, async s => {
  for (const t of ['one', 'two', 'three']) assert.equal((await s.post('/api/find', find(t))).status, 200);
  assert.equal(s.waits.length, 2);
  assert.ok(s.waits.every(w => w > 5 && w < 25), String(s.waits));
}));

test('our own daily ceiling holds, whatever the account allows', () => using((m, b) => said({ findings: [] }, limits(9999, { 'x-ratelimit-limit-requests': '10000' })), { app: { perDay: 3 } }, async s => {
  const codes = []; for (let i = 0; i < 7; i++) codes.push((await s.post('/api/find', find('m' + i))).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429]);              // three for each model
}));

test('long messages are split, every part fits, and no quote is lost', () => {
  const line = i => 'Point ' + i + ' is that the shop needs a page about product number ' + i + '. ', message = Array.from({ length: 290 }, (_, i) => line(i)).join('').slice(0, 20000);
  return using((m, b) => said({ findings: [{ topic: 'pages', status: 'confirmed', quote: JSON.parse(b.messages[1].content).message.slice(0, 20), reason: 'none' }] }), {}, async s => {
    const d = await (await s.post('/api/find', { message, found: [{ label: 'Pages', status: 'confirmed', quote: 'product number 3.' }] })).json();
    assert.ok(s.calls.length >= 2); assert.equal(d.findings.length, s.calls.length);
    const sent = s.calls.map(c => JSON.parse(c.body.messages[1].content));
    assert.equal(sent.map(x => x.message).join(''), message);
    assert.deepEqual(sent.map(x => x.already_found.length), [1, ...Array(sent.length - 1).fill(0)]);
    for (const c of s.calls) assert.ok(JSON.stringify(c.body).length / 4 + c.body.max_completion_tokens < 8000);
  });
});

test('after a failure in the middle, only the missing part is asked again', () => {
  let down = true;
  return using((m, b) => down && JSON.parse(b.messages[1].content).message.includes('END') ? fail(500) : FOUND, {}, async s => {
    const body = find('Some words here. '.repeat(1100) + 'END');
    assert.equal((await s.post('/api/find', body)).status, 502);
    const before = s.calls.length; down = false;
    assert.equal((await s.post('/api/find', body)).status, 200);
    assert.equal(s.calls.length, before + 1);
  });
});

test('a text Groq calls too long is split further, and then explained', async () => {
  await using((m, b) => JSON.parse(b.messages[1].content).message.length > 3000 ? fail(413) : FOUND, {}, async s => assert.equal((await s.post('/api/find', find('Some words here. '.repeat(300)))).status, 200));
  await using(fail(413), {}, async s => { const r = await s.post('/api/find', find('Short')); assert.equal(r.status, 413); assert.equal((await r.json()).code, 'long'); });
});

test('a long chat keeps the newest question and says when part was left out', () => using(said('Fine.'), {}, async s => {
  const d = await (await s.post('/api/chat', { ...CHAT, message: 'Some words here. '.repeat(1170), found: Array(40).fill({ label: 'Pages', status: 'unclear', quote: 'Some words here. '.repeat(8), reason: 'Vague' }), turns: ['old', 'x'.repeat(4000), 'newest'] })).json();
  assert.equal(d.cut, true);
  const m = s.calls[0].body.messages;
  assert.equal(m.at(-1).content, 'newest'); assert.ok(m[1].content.includes('left out because it is long'));
  assert.equal((await (await s.post('/api/chat', CHAT)).json()).cut, undefined);
}));

const sse = (...events) => () => new Response(new ReadableStream({ start(c) { const all = new TextEncoder().encode(events.map(e => 'data: ' + (typeof e === 'string' ? e : JSON.stringify(e)) + '\n\n').join('')); for (let i = 0; i < all.length; i += 7) c.enqueue(all.slice(i, i + 7)); c.close(); } }));
const word = (content, finish_reason = null) => ({ choices: [{ delta: { content }, finish_reason }] });
const lines = async r => (await r.text()).trim().split('\n').map(JSON.parse);

test('chat replies arrive word by word, without the model’s thinking', () => using((m, b) => { assert.equal(b.stream, true); return sse({ choices: [{ delta: { reasoning: 'secret thought' } }] }, word('Ask '), word('about €, 日本.'), word('', 'stop'), '[DONE]'); }, {}, async s => {
  const r = await s.post('/api/chat', { ...CHAT, stream: true });
  assert.match(r.headers.get('content-type'), /ndjson/);
  assert.deepEqual(await lines(r), [{ text: 'Ask ' }, { text: 'about €, 日本.' }, { done: true, reply: 'Ask about €, 日本.' }]);
  assert.deepEqual(await lines(await s.post('/api/chat', { ...CHAT, stream: true })), [{ done: true, reply: 'Ask about €, 日本.' }]);
  assert.equal(s.calls.length, 1);
}));

test('a live reply that breaks off is an error, not an answer', async () => {
  await using(() => sse(word('Half '), { x_groq: { error: 'secret detail' } }), {}, async s => {
    const got = await lines(await s.post('/api/chat', { ...CHAT, stream: true }));
    assert.equal(got[0].text, 'Half '); assert.match(got[1].error, /stopped/); assert.ok(!JSON.stringify(got).includes('secret'));
    assert.equal(s.calls.length, 1);
  });
  await using(() => sse(word('Half ')), {}, async s => assert.match((await lines(await s.post('/api/chat', { ...CHAT, stream: true }))).at(-1).error, /did not finish/));
  await using(fail(500), {}, async s => { const r = await s.post('/api/chat', { ...CHAT, stream: true }); assert.equal(r.status, 502); assert.equal((await r.json()).code, 'down'); });
});

const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200, 1)]);
test('a voice note becomes text, and its file name is not passed on', () => using(() => Response.json({ text: ' We need a shop by 4 May. ' }), {}, async s => {
  const r = await s.post('/api/voice', OGG, 'application/octet-stream');
  assert.deepEqual(await r.json(), { text: 'We need a shop by 4 May.' });
  const c = s.calls[0];
  assert.equal(c.model, VOICE); assert.equal(c.body.file.name, 'voice.ogg'); assert.equal(c.body.file.size, OGG.length); assert.equal(c.headers['Content-Type'], undefined);
  await s.post('/api/voice', OGG, 'audio/ogg'); assert.equal(s.calls.length, 1);
}));

test('recordings that cannot be read are refused in plain words, before Groq when possible', async () => {
  await using(() => Response.json({ text: ' ... ' }), {}, async s => {
    assert.equal((await s.post('/api/voice', Buffer.from('%PDF-1.7 not audio'), 'audio/ogg')).status, 415);
    assert.equal((await s.post('/api/voice', Buffer.alloc(0), 'audio/ogg')).status, 415);
    assert.equal((await s.post('/api/voice', OGG, 'text/plain')).status, 403);
    assert.equal((await fetch(s.base + '/api/voice', { method: 'POST', headers: { 'Content-Type': 'audio/ogg', Origin: 'https://evil.example' }, body: OGG })).status, 403);
    assert.equal(s.calls.length, 0);
    const r = await s.post('/api/voice', OGG, 'audio/ogg'); assert.equal(r.status, 422); assert.match((await r.json()).error, /no words/);
  });
  const { audioType, MAX_AUDIO } = await import('../server/ai.mjs');
  assert.equal(MAX_AUDIO, 26214400);
  const b = (...x) => Buffer.concat([Buffer.from(x), Buffer.alloc(20)]);
  assert.deepEqual([b(0xff, 0xfb), b(0xff, 0xf1), Buffer.from('ID3....'), Buffer.from('....ftypM4A '), Buffer.from('RIFF....WAVE'), Buffer.from('fLaC...'), b(0x1a, 0x45, 0xdf, 0xa3)].map(audioType), ['mp3', null, 'mp3', 'm4a', 'wav', 'flac', 'webm']);
});

test('the health page tells the whole story and never the key', async () => {
  await using(FOUND, {}, async s => {
    const h = await s.health();
    assert.equal(h.ai, true); assert.equal(h.key, 'accepted'); assert.deepEqual(h.models.map(m => [m.name, m.available]), [[BIG, true], [SMALL, true], [VOICE, true]]); assert.equal(h.lastError, null);
    assert.equal(s.calls.length, 0);
    s.settings.key = ''; assert.equal((await s.health()).key, 'none');
    assert.equal((await (await s.post('/api/find', find('x'))).json()).code, 'nokey');
  });
  await using(FOUND, { models: () => Response.json({ data: [{ id: SMALL }] }) }, async s => {
    const h = await s.health(); assert.equal(h.ai, true); assert.equal(h.models[0].available, false);
    await s.post('/api/find', find('one')); assert.deepEqual(s.calls.map(c => c.model), [SMALL]);
  });
  await using(FOUND, { models: () => fail(401)() }, async s => { const h = await s.health(); assert.equal(h.ai, false); assert.equal(h.key, 'refused'); assert.match(h.lastError.message, /did not accept/); assert.ok(!JSON.stringify(h).includes('gsk_') && !JSON.stringify(h).includes('secret')); });
  await using(FOUND, { models: () => { throw new TypeError('secret'); } }, async s => { const h = await s.health(); assert.equal(h.key, 'unknown'); assert.equal(h.lastError.code, 'offline'); });
});

test('a request nobody is waiting for any more is not sent', () => using(() => FOUND, { app: { pause: s => new Promise(r => setTimeout(r, 150)) } }, async s => {
  const big = 'Some words here. '.repeat(700), c = new AbortController();
  await s.post('/api/find', find(big + '1')); await s.post('/api/find', find(big + '2'));
  const n = s.calls.length;
  const lost = fetch(s.base + '/api/find', { method: 'POST', signal: c.signal, headers: { 'Content-Type': 'application/json', Origin: s.base }, body: JSON.stringify(find(big + '3')) }).catch(() => {});
  setTimeout(() => c.abort(), 50); await lost; await new Promise(r => setTimeout(r, 300));
  assert.equal(s.calls.length, n);
}));
