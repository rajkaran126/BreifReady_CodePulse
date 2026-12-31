/* Module 3: reading more, conflicts, free-form replies, labels set by hand, comparison and Word export. */
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');
const A = require('../js/answers.js');
const M = require('../js/metrics.js');
const { docx } = require('../js/export.js');

const read = t => E.analyse('We need a website. ' + t).findings.filter(f => f.quote && f.start > 18);
const one = (t, label) => read(t).filter(f => f.label === label).map(f => [f.status, f.quote]);

test('who does what is read, and only "can" or "will" makes it a request', () => {
  assert.deepEqual(one('Employees apply for leave, managers approve.', 'Who does what'), [['unclear', 'Employees apply for leave, managers approve']]);
  assert.deepEqual(one('Customers will track their orders.', 'Who does what'), [['confirmed', 'Customers will track their orders']]);
  assert.deepEqual(one('Maybe customers can rate the food.', 'Who does what'), [['unclear', 'Maybe customers can rate the food']]);
  assert.match(E.questions(E.analyse('We need an app. Employees apply for leave, managers approve.')).find(q => q.id === 'other').text, /Should this project handle this: yes, no or later\?/);
});

test('things to keep are read, in the client’s words', () => {
  for (const t of ['Keep the logo as is', 'Leave the footer unchanged', 'Don’t change the phone number', 'The colours should stay the same', 'Keep the old domain']) assert.deepEqual(one(t + '.', 'Keep as it is'), [['confirmed', t]], t);
  assert.equal(one('Maybe keep the logo as is.', 'Keep as it is')[0][0], 'unclear');
  assert.match(E.brief(E.analyse('We need a site. Keep the logo as is.')).find(s => s.id === 'scope').body, /- Keep the logo as is/);
});

test('similar sentences are left alone', () => {
  for (const t of ['Keep me posted.', 'Customers love our bread.', 'Our managers are busy.', 'Leave the rest to you.', 'We keep the shop open on Sundays.', 'Keep in mind the parking.', 'Keep the budget under £900.', 'Do customers pay online?'])
    assert.ok(!read(t).some(f => ['Keep as it is', 'Who does what'].includes(f.label)), t);
});

test('a launch before the content is due is a conflict', () => {
  const r = E.analyse('We need a website. We’ll send the text by 3 April 2027. Launch by 28 March 2027.');
  const d = r.findings.find(f => f.topic === 'deadline');
  assert.equal(d.status, 'unclear');
  assert.match(E.questions(r).find(q => q.id === 'deadline').text, /“by 28 March 2027”.*“We’ll send the text by 3 April 2027”.*Which date should change\?/);
  for (const t of ['We’ll send the text by 3 March 2027. Launch by 28 March 2027.', 'We’ll send the text by 20 December. Launch by 10 January 2027.', 'We’ll send the text by 03/04/2027. Launch by 28 March 2027.']) assert.equal(read(t).find(f => f.topic === 'deadline').status, 'confirmed', t);
  assert.equal(read('We’ll send the text by 10 January. Launch by 20 December 2026.').find(f => f.topic === 'deadline').status, 'unclear');
});

test('two people with the final say is a conflict; two different jobs are not', () => {
  const s = t => read(t).filter(f => f.topic === 'approval').map(f => f.status);
  for (const t of ['Priya will approve the design. My boss has the final say.', 'Mrs Shah must approve it, but my partner has the final say.', 'Priya and Tom will approve the design.']) assert.ok(s(t).length && s(t).every(x => x === 'unclear'), t);
  for (const t of ['My sister Priya will approve the design. Priya has the final say.', 'Priya will approve the design. Raj will approve the budget.', 'She will approve it. Priya has the final say.', 'Priya has the final say. Two rounds of changes.']) assert.ok(s(t).every(x => x === 'confirmed'), t);
  assert.match(E.questions(E.analyse('We need a site. Priya has the final say. Raj has the final say.')).find(q => q.id === 'approval').text, /“Priya has the final say” and “Raj has the final say”.*who has the final say\?/);
});

const R = E.analyse('We run a small bakery and need a new website with a contact form. Maybe a blog later. It should look modern.');
const QS = E.questions(R), ASKED = QS.map(q => q.id);
const match = (t, asked) => Object.fromEntries(A.matchReply(t, QS, asked || ASKED).map(m => [m.id, m.text]));

test('a free-form reply is matched without AI', () => {
  const reply = 'Hi Sam,\n\nBudget is £900 max, and we need it live by 28 March 2027. My sister Priya signs it off. We’ll send the text and photos by 3 March. No blog for now.\n\nThanks,\nTom';
  assert.deepEqual(match(reply), { features: 'No blog for now.', deadline: 'we need it live by 28 March 2027.', copy: 'We’ll send the text and photos by 3 March.', images: 'We’ll send the text and photos by 3 March.', budget: 'Budget is £900 max', approval: 'My sister Priya signs it off.' });
  for (const text of Object.values(match(reply))) assert.ok(reply.includes(text));
});

test('answers written one per line follow the order of the questions', () => {
  assert.deepEqual(match('£900\nPriya\nyes', ['budget', 'approval', 'features']), { budget: '£900', approval: 'Priya', features: 'yes' });
  assert.deepEqual(match('by 4 May 2027\n£900', ['budget', 'deadline']), { budget: '£900', deadline: 'by 4 May 2027' }, 'clear evidence beats the order');
});

test('what cannot be matched is said, not guessed', () => {
  for (const t of ['ok sounds good', 'Call me on Friday.', '', '???', '😀']) assert.deepEqual(match(t), {}, t);
  const reply = 'Budget is £900. My dog is called Rex.';
  assert.deepEqual(A.unplaced(reply, A.matchReply(reply, QS, ASKED)), ['My dog is called Rex.']);
});

test('a label set by hand changes the brief, never the quote', () => {
  const p = Object.assign(M.blank('We need a website with a gallery. Maybe a blog.'), {});
  const none = { words: [], questions: [] }, id = q => M.review(p, none).findings.find(f => f.quote === q).id;
  p.marks = { [id('Maybe a blog')]: 'confirmed', [id('gallery')]: 'excluded' };
  const r = M.review(p, none), text = M.briefText(p, r);
  assert.ok(!r.findings.some(f => f.status === 'unclear' && f.topic === 'features'));
  assert.match(text, /## Not included\n- Gallery/);
  assert.match(text, /Features and requirements:\n- Blog/);
  assert.deepEqual(M.restore({ app: 'briefready', projects: [p] })[0].marks, p.marks, 'kept by export and import');
  p.marks = { [id('website')]: 'nonsense', gone: 'confirmed' };
  assert.deepEqual(M.review(p, none).findings, E.analyse(p.text).findings);
  const d = E.analyse('We need a site by Friday.'), soon = d.findings.find(f => f.topic === 'deadline').id;
  assert.ok(!E.briefText('x', E.brief(E.relabel(d, { [soon]: 'confirmed' }), {})).includes('undefined'));
});

test('the comparison marks changed words and loses nothing', () => {
  const a = 'We need a 5 page website.\nLaunch by 28 March 2027.', b = 'We need a 7 page website.\nLaunch by 10 April 2027. Thanks!';
  const d = E.wordDiff(a, b), join = l => l.map(x => x.text).join(''), diff = l => l.filter(x => !x.same).map(x => x.text.trim());
  assert.equal(join(d.before), a); assert.equal(join(d.after), b);
  assert.deepEqual(diff(d.before), ['5', '28 March']); assert.deepEqual(diff(d.after), ['7', '10 April', 'Thanks!']);
  assert.ok(E.wordDiff(a, a).before.every(x => x.same));
  for (const [x, y] of [['', b], ['a '.repeat(10000), 'b '.repeat(10000)], ['😀 हिंदी', '😀 ಕನ್ನಡ']]) { const t = Date.now(), r = E.wordDiff(x, y); assert.equal(join(r.before), x); assert.equal(join(r.after), y); assert.ok(Date.now() - t < 1500); }
});

test('the Word file holds the brief, with unsafe characters made safe', () => {
  const file = Buffer.from(docx('Tom & <Co>', [{ title: 'Scope', body: '- Gallery\n- [ ] Website\n1. Which date?\nA\u0000B \uD800 “ok” 😀' }, { title: 'Empty', body: ' ' }], new Date(0)));
  const text = file.toString('utf8');
  assert.equal(file.readUInt32LE(0), 0x04034b50);
  assert.ok(text.includes('Tom &amp; &lt;Co&gt;') && text.includes('“ok” 😀') && text.includes('AB '));
  assert.ok(!text.includes('Empty') && !text.includes('<Co>'));
});

test('a sentence repeated in the updated message is not read as something else', () => {
  const t = 'We need a site. Priya will approve the design. Keep the logo as is. It is done when it is live.', r = E.analyse(t + '\n\n' + t);
  assert.deepEqual(r.findings.filter(f => f.topic === 'other').map(f => f.quote), ['Keep the logo as is']);
});

test('what people do with videos and posts is not mistaken for our work or an exclusion', () => {
  assert.deepEqual(one('Admins should be able to delete posts.', 'Stated requirement'), [['confirmed', 'Admins should be able to delete posts']]);
  assert.ok(!read('Students can watch videos. Users can upload photos and videos.').some(f => f.topic === 'deliverable'));
  assert.deepEqual(one('Users can upload photos and videos.', 'File upload'), [['confirmed', 'upload photos and videos']]);
  assert.equal(E.analyse('We need a promo video. Remove the blog.').findings.find(f => f.topic === 'deliverable').label, 'Video');
  for (const t of ['We need a site. You can remove the blog.', 'We need a site. Can you remove the blog?']) assert.ok(!E.analyse(t).findings.some(f => f.topic === 'features' && f.status === 'confirmed') || t.startsWith('We need a site. You can'), t);
});

test('more ways to state a conflict', () => {
  const d = t => read(t).find(f => f.topic === 'deadline').status;
  assert.equal(d('Launch by 1 May 2027. Content will be provided by us by 1 June 2027.'), 'unclear');
  assert.equal(d('Launch by 1 May 2027. Photos will be provided by 1 June 2027.'), 'unclear');
  assert.ok(read('Final approval is with Priya. Raj must approve everything.').filter(f => f.topic === 'approval').every(f => f.status === 'unclear'));
});

test('a question back or "I don’t know" is not taken as an answer', () => {
  for (const t of ['Can you suggest a budget?', 'I don’t know who will write the text.', 'Not sure about the budget.']) assert.deepEqual(match(t), {}, t);
  assert.deepEqual(match('We can spend about 50000 rupees but the deadline is flexible'), { deadline: 'the deadline is flexible', budget: 'We can spend about 50000 rupees' });
});
