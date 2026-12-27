const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const diff = (a, b) => { const d = E.compare(E.analyse(a), E.analyse(b)); return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.map(x => x.label)])); };
const OLD = 'We need a 5 page website with a gallery. Maybe a blog. Launch by 28 March 2027. Budget is £900.';

test('the same message has no differences', () => {
  assert.deepEqual(diff(OLD, OLD), { changed: [], added: [], gone: [] });
  assert.deepEqual(diff('We need a website by 28 March 2027', 'We need a website. Deadline is 28 March 2027.'), { changed: [], added: [], gone: [] });
});

test('changes, additions and omissions are separated', () => {
  const d = diff(OLD, 'We need a 7 page website with a blog. No gallery. Launch by 10 April 2027. Add a contact form.');
  assert.deepEqual(d.changed.sort(), ['Blog', 'Deadline', 'Gallery', 'Page count']);
  assert.deepEqual(d.added, ['Contact form']);
  assert.deepEqual(d.gone, ['Budget']);
  const g = E.compare(E.analyse(OLD), E.analyse('We need a website. No gallery.')).changed.find(c => c.label === 'Gallery');
  assert.deepEqual([g.before.status, g.after.status], ['confirmed', 'excluded']);
});

test('reviewing both messages together exposes the contradiction', () => {
  const r = E.analyse(OLD + '\n\nLaunch by 10 April 2027.');
  assert.ok(r.findings.filter(f => f.topic === 'deadline').every(f => f.status === 'unclear'));
});

test('team words and questions join the review and the brief', () => {
  const r = E.applyTeam(E.analyse('We need a website for phase one (C++). Modern look.'), { words: ['Phase One', 'c++', 'modern', '', '('], questions: ['Who is our main contact?', ''] });
  assert.deepEqual(r.findings.filter(f => f.topic === 'watch').map(f => f.quote), ['phase one', 'C++']);
  assert.equal(E.questions(r)[0].text, 'Who is our main contact?');
  for (const q of E.questions(r)) assert.ok(E.briefText('x', E.brief(r, { answers: { [q.id]: 'ANSWER-X' } })).includes('ANSWER-X'), q.id);
  assert.match(E.briefText('x', E.brief(r, {})), /Who is our main contact\? To be confirmed/);
  assert.equal(new Set(r.findings.map(f => f.id)).size, r.findings.length);
});

test('no team checks means no change', () => {
  const r = E.analyse(OLD);
  assert.equal(E.applyTeam(r, { words: [], questions: [] }), r);
  assert.ok(!E.brief(r, {}).some(s => s.id === 'own'));
});
