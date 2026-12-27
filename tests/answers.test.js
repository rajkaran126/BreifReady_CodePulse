const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../js/engine.js');
const { answer } = require('../js/answers.js');

const TEXT = 'We need a modern website by 28 March 2027. Launch by 10 April 2027. Budget is around £1,200. Maybe a blog. No payments.';
const r = E.analyse(TEXT);
const ask = (q, s = {}) => answer(q, r, { dismissed: [], answers: {}, ...s });

test('answers use only the review', () => {
  assert.match(ask('What did they say about the budget?'), /“around £1,200”.*unclear/);
  assert.match(ask('who writes the text?'), /nothing in the message about the text/);
  assert.match(ask('What is the budget?', { answers: { budget: '£900 max' } }), /They answered: “£900 max”/);
  assert.match(ask('what is out of scope'), /“No payments”/);
  assert.match(ask('What could go wrong?'), /more than one deadline/);
  assert.match(ask('What is missing?'), /Definition of done/);
  assert.match(ask('Are we ready to start?'), /^Not yet/);
  assert.match(ask('What should I ask first?'), /^Start with these:\n1\. /);
  assert.match(ask('Draft a message to the client'), /^Thanks for your message/);
});

test('it admits what it cannot answer', () => {
  for (const q of ['What is the capital of France?', 'Is the client rich?', '???']) assert.match(ask(q), /I can only answer from the review/);
});

test('it never states a number the client did not give', () => {
  for (const q of ['budget', 'deadline', 'pages', 'features', 'look', 'hosting', 'risk', 'unclear']) {
    const out = ask(q).replace(/^\d+\. /gm, '');
    for (const n of out.match(/\d[\d,]*/g) || []) assert.ok(TEXT.includes(n), q + ': ' + n);
  }
});

test('when everything is answered it says so', () => {
  const answers = Object.fromEntries(E.questions(r).map(q => [q.id, 'yes']));
  assert.match(ask('Are we ready?', { answers }), /Every open point has an answer/);
});

test('the page only loads files the server serves', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), server = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([\w/]+\.(?:js|css|svg))"/g)) { assert.ok(fs.existsSync(path.join(root, m[1])), m[1]); assert.ok(server.includes("'/" + m[1] + "'"), m[1]); }
});
