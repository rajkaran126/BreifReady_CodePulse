const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const G = require('../js/guard.js');

const TEXT = 'We need a website for our clinic. Patients keep ringing to move their slots, which eats the morning. Maybe a blog. Nurse Obi has the final word. We’d want it before the inspection.';
const R = E.analyse(TEXT);
const ai = (topic, status, quote, reason = 'none') => ({ topic, status, quote, reason });

test('made-up quotes are rejected', () => {
  const r = G.checkFindings(R, [
    ai('budget', 'confirmed', 'budget of £5,000'), ai('features', 'confirmed', 'online booking'),
    ai('features', 'confirmed', 'Patients keep phoning to move their slots'), ai('features', 'confirmed', 'atients keep ring'),
    ai('features', 'confirmed', ''), ai('features', 'confirmed', '...'), ai('features', 'confirmed', null), ai('constructor', 'confirmed', 'final word'),
    ai('features', 'definite', 'final word'), null, 'x']);
  assert.equal(r.suggestions.length, 0);
  assert.equal(r.rejected, 11);
});

test('a real quote becomes a suggestion with our words, not the model’s', () => {
  const r = G.checkFindings(R, [{ ...ai('approval', 'confirmed', 'Nurse Obi has the final word'), label: 'EVIL', note: 'EVIL' }, ai('deadline', 'unclear', "We'd want it before the inspection", 'made up reason')]);
  assert.equal(r.suggestions.length, 2);
  assert.ok(!JSON.stringify(r).includes('EVIL') && !JSON.stringify(r).includes('made up'));
  for (const s of r.suggestions) assert.equal(TEXT.slice(s.start, s.end), s.quote);
});

test('the AI can lower confidence but never raise it', () => {
  assert.equal(G.checkFindings(R, [ai('features', 'confirmed', 'a blog')]).suggestions.length, 0, 'rules already say Unclear');
  const t = E.analyse('We need a website. Perhaps people could swap shifts there.');
  assert.ok(G.checkFindings(t, [ai('features', 'confirmed', 'swap shifts')]).suggestions.every(s => s.status === 'unclear'));
  const down = G.checkFindings(R, [ai('deliverable', 'unclear', 'website', 'conflict')]).suggestions[0];
  assert.equal(G.checkFindings(R, [ai('deliverable', 'unclear', 'website', 'vague')]).suggestions.length, 0);
  assert.equal(down.status, 'unclear');
  assert.equal(down.replaces.length, 1);
});

test('nothing enters the brief until accepted, then only as an exact quote', () => {
  const { suggestions } = G.checkFindings(R, [ai('approval', 'confirmed', 'Nurse Obi has the final word')]);
  assert.ok(!E.briefText('x', E.brief(R, {})).includes('final word'));
  const m = E.merge(R, suggestions);
  assert.match(E.brief(m, {}).find(s => s.id === 'done').body, /Nurse Obi has the final word/);
  assert.ok(!m.findings.some(f => f.topic === 'approval' && f.status === 'missing'));
  assert.equal(E.merge(R, [{ ...suggestions[0], quote: 'tampered' }]).findings.length, R.findings.length);
});

test('every topic the AI can use reaches the brief', () => {
  for (const topic of Object.keys(G.TOPICS)) {
    const at = G.locate(TEXT, 'eats the morning');
    const m = E.merge(R, [{ ...at, topic, status: 'confirmed', quote: 'eats the morning', label: G.TOPICS[topic], reason: '' }]);
    assert.match(E.briefText('x', E.brief(m, {})), /eats the morning/i, topic);
  }
});

test('reply answers must be copied from the reply and belong to a real question', () => {
  const qs = [{ id: 'budget' }, { id: 'deadline' }, { id: 'features' }];
  const r = G.checkAnswers('Budget is £900 max. No, skip the blog.', qs, [
    { question_id: 'budget', quote: '£900 max' }, { question_id: 'features', quote: 'No' }, { question_id: 'deadline', quote: '4 May' }, { question_id: 'hack', quote: '£900 max' }]);
  assert.deepEqual(r.answers, [{ id: 'budget', text: '£900 max' }, { id: 'features', text: 'No' }]);
  assert.equal(r.rejected, 2);
});

test('numbered replies are matched without AI', () => {
  assert.deepEqual(G.numberedAnswers('Hi!\n1. Five pages\n2) by 4 May 2027\n9. nope\n\nThanks', ['pages', 'deadline']), [{ id: 'pages', text: 'Five pages' }, { id: 'deadline', text: 'by 4 May 2027' }]);
  assert.deepEqual(G.numberedAnswers('We need 5 pages', ['pages']), []);
});

test('chat replies are flagged when they quote or count something not in the project', () => {
  assert.deepEqual(G.checkChat('They said "Nurse Obi has the final word".', [TEXT]), []);
  assert.deepEqual(G.checkChat('They said "we have plenty of money", about £5,000.', [TEXT]), ['we have plenty of money', '5,000']);
});

test('look-alike hyphens and spaces still match, and the client’s own characters are kept', () => {
  const r = E.analyse('We need a site. Our drop-in sessions fill up.');
  const s = G.checkFindings(r, [ai('other', 'confirmed', 'drop\u2011in\u202Fsessions fill up')]).suggestions[0];
  assert.equal(s.quote, 'drop-in sessions fill up');
});
