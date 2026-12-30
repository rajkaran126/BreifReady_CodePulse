const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/metrics.js');
const E = require('../js/engine.js');
const G = require('../js/guard.js');
const BOOKS = require('../js/playbooks.js');
const TEAM = { words: [], questions: [] };
const NOW = new Date(2027, 0, 10);
const make = (text, o) => Object.assign(M.blank(text), o);

test('dates are read only when they are certain', () => {
  const d = v => M.iso(M.date(v));
  assert.equal(d('28 March 2027'), '2027-03-28'); assert.equal(d('March 3rd, 2027'), '2027-03-03'); assert.equal(d('2027-04-05'), '2027-04-05');
  assert.equal(d('25/04/2027'), '2027-04-25'); assert.equal(d('04/25/2027'), '2027-04-25');
  for (const v of ['03/04/2027', '28 March', 'soon', '31 February 2027', '', null]) assert.equal(M.date(v), null, String(v));
});

test('stages follow what has happened', () => {
  const p = make('We need a website by 28 March 2027'), s = () => M.info(p, TEAM).stage;
  assert.equal(s(), 'In review');
  p.asked = ['pages']; assert.equal(s(), 'Waiting for client');
  E.questions(M.review(p, TEAM)).forEach(q => { p.answers[q.id] = 'ok'; }); assert.equal(s(), 'Ready to agree');
  p.agreed = { by: 'Mrs Shah', at: 1, version: 1, text: M.briefText(p, M.review(p, TEAM)) }; assert.equal(s(), 'Agreed');
  p.answers.budget = 'more'; assert.equal(s(), 'Changed since approval');
});

test('overview figures add up', () => {
  const infos = [make('We need a website by 28 January 2027', { answers: { budget: '£5' } }), make('We need a website by 1 January 2027'), make('Make a logo by 03/04/2027')].map(p => M.info(p, TEAM));
  const o = M.overview(infos, NOW);
  assert.equal(o.projects, 3); assert.equal(o.open + o.done, o.total); assert.equal(o.done, 1);
  assert.equal(o.soon, 1); assert.equal(o.late, 1); assert.equal(o.upcoming.length, 2);
  assert.ok(o.gaps.every(g => g.n >= 1 && g.n <= 3)); assert.equal(o.gaps.find(g => g.topic === 'budget').n, 2);
  assert.deepEqual(M.overview([], NOW).gaps, []);
});

test('a deadline answered by the client replaces the one in the message', () => {
  const p = make('We need a website by 28 January 2027', { answers: { deadline: 'as late as possible' } });
  assert.equal(M.info(p, TEAM).due, null);
  p.answers.deadline = '5 May 2027'; assert.equal(M.iso(M.info(p, TEAM).due), '2027-05-05');
});

test('playbooks add questions, never facts', () => {
  assert.equal(new Set(BOOKS.map(b => b.id)).size, BOOKS.length);
  const plain = M.review(make('We need a website'), TEAM);
  for (const b of BOOKS) {
    assert.equal(b.questions.length, 5);
    const p = make('We need a website', { book: b.id }), r = M.review(p, TEAM);
    assert.equal(r.findings.filter(f => f.status === 'confirmed').length, plain.findings.filter(f => f.status === 'confirmed').length);
    const id = E.questions(r).find(q => q.text === b.questions[0]).id;
    p.answers[id] = 'ANSWER-X'; assert.match(M.briefText(p, r), /ANSWER-X/);
  }
});

test('CSV is escaped and cannot run formulas', () => {
  const out = M.csv([M.info(make('We need a site', { title: '=HYPERLINK("x")', client: 'A, B', owner: '@me' }), TEAM)]);
  assert.match(out, /"'=HYPERLINK\(""x""\)","A, B",'@me/);
});

test('a workspace file survives the round trip, and bad files do no harm', () => {
  const p = make('We need a website with a blog', { title: 'T', answers: { budget: '£5' }, book: 'website', events: [{ at: 5, text: 'x' }], agreed: { by: 'A', at: 1, text: 't', version: 1 }, versions: [{ at: 1, text: 't' }], log: [{ type: 'ask', text: 'q', answer: 'a' }, { type: 'update', text: 'n', diff: E.compare(E.analyse('We need a site'), E.analyse('We need a blog')) }] });
  const [q] = M.restore(JSON.parse(JSON.stringify({ app: 'briefready', projects: [p] })));
  for (const k of ['text', 'title', 'answers', 'book', 'events', 'agreed', 'versions']) assert.deepEqual(q[k], p[k], k);
  assert.notEqual(q.id, p.id); assert.equal(q.log.length, 2);
  for (const bad of [null, 5, {}, { app: 'x', projects: [] }]) assert.equal(M.restore(bad), null);
  const nasty = M.restore({ app: 'briefready', projects: [null, 7, { text: 5 }, { text: '' }, { text: 'We need a site', dismissed: 'x', answers: [1], accepted: [{ start: 0, end: 5, status: 'confirmed', topic: 'budget', quote: 'FAKE!' }, null], log: [{ type: 'update', text: 'x' }, { type: 'evil', text: 'x' }, null], events: [null], agreed: 'yes', book: 'constructor' }] });
  assert.equal(nasty.length, 1); assert.deepEqual(nasty[0].accepted, []); assert.equal(nasty[0].agreed, null); assert.equal(nasty[0].book, '');
  M.info(nasty[0], TEAM);
});

test('attention lists what is late, close, or waiting on a decision', () => {
  const link = o => ({ token: 'A'.repeat(32), made: 0, expires: NOW.getTime() + 10 * 86400000, from: 'A', sent: '', rev: 0, at: 0, okAt: 0, got: {}, clash: {}, off: false, ...o });
  const ps = [make('Site by 9 January 2027', { title: 'Late' }), make('Site by 11 January 2027', { title: 'Tomorrow' }), make('Site by 20 March 2027', { title: 'Far' }), make('We need a site', { title: 'Ending', links: { a: link({ expires: NOW.getTime() + 86400000 }) } }), make('We need a site', { title: 'Clash', links: { a: link({ clash: { budget: 'x' } }) } }), make('We need a site', { title: 'Ended', links: { a: link({ off: true, expires: NOW.getTime() + 1000 }) } })];
  assert.deepEqual(M.attention(ps.map(p => M.info(p, TEAM)), NOW).map(x => x.name), ['Late', 'Clash', 'Tomorrow', 'Ending']);
});

test('sorting puts empty values last and does not change the original list', () => {
  const i = [make('Site by 20 March 2027', { title: 'B', client: 'Zed' }), make('We need a site', { title: 'a' }), make('Site by 1 March 2027', { title: 'C', client: 'abc' })].map(p => M.info(p, TEAM)), names = l => l.map(x => x.name).join('');
  assert.equal(names(M.sortBy(i, 'name')), 'aBC'); assert.equal(names(M.sortBy(i, 'due')), 'CBa'); assert.equal(names(M.sortBy(i, 'client')), 'CBa'); assert.equal(names(M.sortBy(i, 'name', true)), 'CBa'); assert.equal(names(i), 'BaC');
});

test('a copied project starts clean', () => {
  const p = make('We need a site', { title: 'T', answers: { budget: '5' }, agreed: { by: 'A', at: 1, text: 't', version: 1 }, versions: [{ at: 1, text: 't' }], links: { x: {} }, archived: true });
  const c = M.duplicate(p);
  assert.notEqual(c.id, p.id); assert.deepEqual([c.title, c.answers, c.agreed, c.versions, c.links, c.archived], ['Copy of T', { budget: '5' }, null, [], {}, false]); assert.ok(p.agreed);
});

test('client links survive saving, and damaged ones are dropped', () => {
  const id = 'a'.repeat(64), l = { token: 'B'.repeat(32), made: 1, expires: 2, from: 'A', sent: 'h', rev: 1, at: 1, okAt: 0, got: { budget: 'x' }, clash: {}, off: false };
  const [q] = M.restore({ app: 'briefready', projects: [make('We need a site', { archived: true, links: { [id]: l, bad: l, ['c'.repeat(64)]: { token: '<script>' } } })] });
  assert.deepEqual(q.links, { [id]: l }); assert.equal(q.archived, true);
});

test('sample projects work and are marked', () => {
  const s = M.samples(NOW), infos = s.map(p => M.info(p, TEAM));
  assert.ok(s.every(p => p.sample) && infos.every(i => i.total > 0));
  assert.equal(infos[5].stage, 'Agreed'); assert.equal(infos[5].done, infos[5].total); assert.ok(new Set(infos.map(i => i.stage)).size >= 3); assert.ok(infos.filter(i => i.due).length >= 3);
});

test('translations that lose a quote, a number or an item are caught', () => {
  const src = ['You wrote “around 5 pages”. How many?', 'Who approves?'];
  assert.deepEqual(G.checkTranslation(src, ['Escribió “around 5 pages”. ¿Cuántas?', '¿Quién aprueba?']), []);
  assert.deepEqual(G.checkTranslation(src, ['Escribió “unas 5 páginas”.', '¿Quién aprueba en 3 días?']), [0, 1]);
  assert.equal(G.checkTranslation(src, ['solo uno']), null); assert.equal(G.checkTranslation(src, 'x'), null);
  assert.deepEqual(G.checkTranslation(['Is 40 right?'], ['क्या ४० सही है?']), []); assert.deepEqual(G.checkTranslation(['Is 40 right?'], ['هل ٤٠ صحيح؟']), []);
  assert.deepEqual(G.checkTranslation(['Is 40 right?'], ['೪೦ ಸರಿಯೇ?']), []);
});
