const test = require('node:test');
const assert = require('node:assert/strict');

async function start(options = {}) {
  const { createApp } = await import('../server.mjs');
  const { openStore } = await import('../server/store.mjs');
  const clock = { t: Date.now() };
  const store = openStore(':memory:', () => clock.t);
  const app = createApp({ store, settings: () => ({ key: '', model: 'x' }), ...options });
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.address().port;
  const call = async (method, path, code, body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(code && { Authorization: 'Bearer ' + code }), ...(body !== undefined && { 'Content-Type': 'application/json', Origin: base }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json(), headers: r.headers };
  };
  const ws = async () => (await call('POST', '/api/ws', null, {})).body.code;
  return { store, clock, call, ws, base, stop: () => { app.closeAllConnections(); app.close(); store.close(); } };
}
const P = (id, text = 'We need a site') => ({ id, text });
const PAGE = { title: 'Site', from: 'Asha', brief: 'The brief', questions: [{ id: 'budget', text: 'What is the budget?' }, { id: 'pages', text: 'Which pages?' }] };
const run = (name, fn, options) => test(name, async () => { const s = await start(options); try { await fn(s); } finally { s.stop(); } });

run('a project saved on one device opens on another', async s => {
  const code = await s.ws();
  const saved = await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a'), base: 0 });
  assert.equal(saved.status, 200);
  const other = (await s.call('GET', '/api/ws/changes?since=0', code)).body;
  assert.deepEqual(other.projects, [{ id: 'a', rev: saved.body.rev, data: P('a') }]);
  assert.deepEqual((await s.call('GET', '/api/ws/changes?since=' + other.seq, code)).body.projects, []);
});

run('two people changing the same project never overwrite each other', async s => {
  const code = await s.ws(), { rev } = (await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a'), base: 0 })).body;
  assert.equal((await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a', 'mine'), base: rev })).status, 200);
  const late = await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a', 'yours'), base: rev });
  assert.equal(late.status, 409); assert.equal(late.body.current.data.text, 'mine');
});

run('deleting removes the text, tells other devices, and ends its client links', async s => {
  const code = await s.ws(), { rev } = (await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a'), base: 0 })).body;
  const { token } = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body;
  const del = await s.call('POST', '/api/ws/project', code, { id: 'a', data: null, base: rev });
  assert.deepEqual((await s.call('GET', '/api/ws/changes?since=0', code)).body.projects, [{ id: 'a', rev: del.body.rev, data: null }]);
  assert.equal((await s.call('GET', '/api/client', token)).status, 404);
  assert.equal((await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a'), base: del.body.rev })).status, 200, 'undo works');
});

run('one workspace can never see or change another', async s => {
  const a = await s.ws(), b = await s.ws();
  await s.call('POST', '/api/ws/project', a, { id: 'a', data: P('a'), base: 0 });
  const link = (await s.call('POST', '/api/ws/link', a, { project: 'a', ...PAGE })).body;
  const seen = (await s.call('GET', '/api/ws/changes?since=0', b)).body;
  assert.deepEqual([seen.projects, seen.links], [[], []]);
  assert.deepEqual((await s.call('POST', '/api/ws/unlink', b, { id: link.id })).body, { off: false });
  assert.equal((await s.call('POST', '/api/ws/publish', b, { id: link.id, ...PAGE })).status, 404);
  assert.equal((await s.call('GET', '/api/client', link.token)).status, 200);
});

run('wrong, missing and swapped codes are refused', async s => {
  const code = await s.ws(), { token, id } = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body;
  for (const c of [null, 'x', 'A'.repeat(32), token, id]) assert.equal((await s.call('GET', '/api/ws/changes?since=0', c)).status, 401, String(c));
  for (const c of [null, 'A'.repeat(32), code, id]) assert.equal((await s.call('GET', '/api/client', c)).status, 404, String(c));
  assert.match(token, /^[\w-]{32}$/); assert.notEqual(token, id);
});

run('the database holds no usable code or token', async s => {
  const code = await s.ws(), { token } = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body;
  assert.ok(!JSON.stringify([s.store.workspace(code), s.store.links(s.store.workspace(code))]).includes(token));
  assert.notEqual(s.store.workspace(code), code);
});

run('client flow: answer, update, approve', async s => {
  const code = await s.ws(), link = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body, t = link.token;
  assert.equal((await s.call('POST', '/api/client/approve', t, { name: 'Tom', pub: 1 })).status, 409, 'questions are open');
  const sent = await s.call('POST', '/api/client/answers', t, { pub: 1, answers: [{ id: 'budget', text: ' £900 ' }, { id: 'pages', text: '' }] });
  assert.deepEqual([sent.body.answers, sent.body.waiting], [{ budget: '£900' }, true]);
  const got = (await s.call('GET', '/api/ws/changes?since=0', code)).body.links[0];
  assert.deepEqual([got.answers, got.answersRev, got.project], [{ budget: '£900' }, 1, 'a']); assert.ok(!('token' in got));
  await s.call('POST', '/api/ws/publish', code, { id: link.id, ...PAGE, brief: 'Brief 2', questions: [] });
  assert.equal((await s.call('POST', '/api/client/approve', t, { name: 'Tom', pub: 1 })).status, 409, 'read an old version');
  const ok = await s.call('POST', '/api/client/approve', t, { name: ' Tom ', pub: 2 });
  assert.deepEqual([ok.body.approved.by, ok.body.approved.current], ['Tom', true]);
  assert.equal((await s.call('GET', '/api/ws/changes?since=0', code)).body.links[0].approved.text, 'Brief 2');
  await s.call('POST', '/api/ws/publish', code, { id: link.id, ...PAGE, brief: 'Brief 3', questions: [] });
  assert.equal((await s.call('GET', '/api/client', t)).body.approved.current, false, 'approval belongs to one version');
});

run('client input is checked', async s => {
  const code = await s.ws(), { token: t } = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body;
  for (const answers of [[], [{ id: 'budget', text: ' ' }], [{ id: 'other', text: 'x' }], [{ id: 'budget', text: 'x'.repeat(1001) }], 'x', [null]]) assert.equal((await s.call('POST', '/api/client/answers', t, { pub: 1, answers })).status, 400);
  assert.equal((await s.call('POST', '/api/client/answers', t, { pub: 9, answers: [{ id: 'budget', text: 'x' }] })).status, 409);
  assert.equal((await s.call('POST', '/api/client/approve', t, { name: ' ', pub: 1 })).status, 400);
});

run('links end after 14 days, or at once when switched off', async s => {
  const code = await s.ws(), a = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body, b = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body;
  await s.call('POST', '/api/ws/unlink', code, { id: a.id });
  assert.equal((await s.call('GET', '/api/client', a.token)).status, 404);
  s.clock.t += 14 * 86400000 - 1000; assert.equal((await s.call('GET', '/api/client', b.token)).status, 200);
  s.clock.t += 2000; assert.equal((await s.call('GET', '/api/client', b.token)).status, 404);
  assert.equal(s.store.cleanUp(), 1, 'expired text is erased');
});

run('team checks are shared, and a clash is reported', async s => {
  const code = await s.ws(), put = (words, base) => s.call('POST', '/api/ws/team', code, { words, questions: ['Who pays?'], base });
  const one = await put(['phase one'], 0); assert.equal(one.status, 200);
  assert.deepEqual((await s.call('GET', '/api/ws/changes?since=0', code)).body.team, { words: ['phase one'], questions: ['Who pays?'] });
  const clash = await put(['other'], 0); assert.equal(clash.status, 409); assert.equal(clash.body.current.teamRev, one.body.rev);
});

run('deleting a workspace erases everything', async s => {
  const code = await s.ws(), { token } = (await s.call('POST', '/api/ws/link', code, { project: 'a', ...PAGE })).body;
  await s.call('POST', '/api/ws/delete', code, {});
  assert.equal((await s.call('GET', '/api/ws/changes?since=0', code)).status, 401); assert.equal((await s.call('GET', '/api/client', token)).status, 404);
});

run('other websites and bad data are refused', async s => {
  const code = await s.ws();
  assert.equal((await s.call('POST', '/api/ws', null, {}, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await s.call('POST', '/api/client/approve', code, { name: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  for (const b of [{ id: '../x', data: P('../x'), base: 0 }, { id: 'a', data: P('b'), base: 0 }, { id: 'a', data: [], base: 0 }, { id: 'a', data: P('a'), base: -1 }, { id: 'a', data: P('a') }]) assert.equal((await s.call('POST', '/api/ws/project', code, b)).status, 400);
  assert.equal((await s.call('POST', '/api/ws/project', code, { id: 'a', data: P('a', 'x'.repeat(500000)), base: 0 })).status, 413);
  assert.equal((await s.call('GET', '/api/ws/changes?since=0', code)).headers.get('cache-control'), 'no-store');
});

run('guessing is slowed down', async s => {
  const codes = []; for (let i = 0; i < 4; i++) codes.push((await s.call('GET', '/api/client', 'A'.repeat(32))).status);
  assert.deepEqual(codes, [404, 404, 404, 429]);
}, { shareLimits: { ws: 9, create: 9, client: 3 } });

test('saved work survives a restart', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { openStore } = await import('../server/store.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefready-')), file = path.join(dir, 'x', 'b.db');
  let s = openStore(file); const code = s.createWorkspace(); s.putProject(s.workspace(code), 'a', P('a'), 0); s.close();
  s = openStore(file); assert.equal(s.changes(s.workspace(code), 0).projects[0].data.text, 'We need a site'); s.close();
  fs.rmSync(dir, { recursive: true });
});

test('without storage the rest of the site still works', async () => {
  const { createApp } = await import('../server.mjs');
  const app = createApp({ settings: () => ({ key: '', model: 'x' }) }); await new Promise(r => app.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + app.address().port;
  try { assert.equal((await fetch(base + '/api/ws')).status, 503); assert.equal((await fetch(base + '/')).status, 200); } finally { app.closeAllConnections(); app.close(); }
});
