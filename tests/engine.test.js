/* Run with: node --test */
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../js/engine.js');

const of = (r, topic, status) => r.findings.filter(f => f.topic === topic && (!status || f.status === status));
const quotes = (r, topic, status) => of(r, topic, status).map(f => f.quote);
const body = (r, id, state) => E.brief(r, state || {}).find(s => s.id === id).body;

const BAKERY = `Hi Sam,

We run a small bakery in Leeds and need a new 5-page website: Home, About, Menu, Gallery and Contact. It must have a contact form and work on phones. We’ll send the text and photos by 3 March. Maybe a blog later. No online payments. It should look modern and be easy to use.

We need it live by 28 March 2027. Budget is around £1,200. My sister Priya will approve the final design.

Thanks,
Tom`;

const CORPUS = [
  'Build a modern website quickly', BAKERY,
  'I need an online store on Shopify or WooCommerce, ASAP. No blog, shop or login. Launch by 03/04/2027. Something like apple.com. Budget $500 but maybe $800.',
  'Need a mobile app for our gym.\nFeatures:\n- class booking\n- push notifications\n- progress photos shared with trainers\nCan you write the text? Content will be provided. Done when it is in the App Store.',
  'We need 3 logo concepts and a flyer by next Friday, PNG and SVG. We don’t have photos. Two rounds of changes.',
  'Our website needs a booking form. Please redesign our website. Do we need a blog?',
  'need site 4 my shop!!! asap pls… 😀 budget 500-800 dollars, 4-6 pages etc.',
  '   \n\n - \n * \n 1.\n', '', '????', '<img src=x onerror=alert(1)> need a website', 'Necesitamos una página web para nuestra tienda con cinco páginas y un formulario',
  'a'.repeat(30000)
];

test('the brief’s own example: nothing is invented', () => {
  const r = E.analyse('Build a modern website quickly');
  assert.deepEqual(r.findings.filter(f => f.status === 'confirmed').map(f => f.quote), ['website']);
  assert.deepEqual(r.findings.filter(f => f.status === 'unclear').map(f => f.quote), ['modern', 'quickly']);
  for (const t of ['pages', 'features', 'copy', 'done']) assert.equal(of(r, t, 'missing').length, 1, t);
  assert.match(body(r, 'dates'), /Deadline: To be confirmed/);
  assert.equal(body(r, 'checklist'), '- [ ] Website');
});

test('a detailed request is read correctly', () => {
  const r = E.analyse(BAKERY);
  assert.deepEqual(of(r, 'pages', 'confirmed').filter(f => f.named).map(f => f.value), ['Home', 'About', 'Menu', 'Gallery', 'Contact']);
  assert.equal(of(r, 'pageNames').length, 0);
  assert.deepEqual(quotes(r, 'features', 'confirmed'), ['contact form']);
  assert.deepEqual(quotes(r, 'exclusions'), ['No online payments']);
  assert.deepEqual(of(r, 'deadline').map(f => f.value), ['28 March 2027']);
  assert.deepEqual(quotes(r, 'budget', 'unclear'), ['around £1,200']);
  assert.deepEqual(quotes(r, 'client'), ['We run a small bakery in Leeds']);
  assert.equal(of(r, 'scope').length, 0);
  assert.equal(of(r, 'copy').length + of(r, 'images').length, 0, 'text and photos have an owner');
  assert.ok(!body(r, 'checklist').toLowerCase().includes('blog'));
});

test('every quote is an exact slice of the request; missing items have none', () => {
  for (const text of CORPUS) {
    const r = E.analyse(text);
    for (const f of r.findings) {
      if (f.status === 'missing') { assert.equal(f.quote, undefined); assert.ok(f.ask); continue; }
      assert.ok(f.quote.length > 0, text.slice(0, 30));
      assert.equal(r.text.slice(f.start, f.end), f.quote);
      if (f.status === 'unclear') assert.ok(f.reason, 'reason for ' + f.quote);
    }
    assert.equal(new Set(r.findings.map(f => f.id)).size, r.findings.length, 'ids are unique');
  }
});

test('confirmed values use only words and numbers found in the request', () => {
  const spelled = { two: '2', three: '3', four: '4', five: '5' };
  for (const text of CORPUS) {
    const r = E.analyse(text);
    const source = r.text.toLowerCase().replace(/two|three|four|five/g, w => w + ' ' + spelled[w]);
    for (const f of r.findings.filter(f => f.status === 'confirmed')) {
      for (const w of (f.value || f.quote).toLowerCase().match(/[\p{L}\d]+/gu) || []) assert.ok(source.includes(w.replace(/s$/, '')), w + ' in ' + text.slice(0, 40));
    }
  }
});

test('hedges, options, questions and later phases are never confirmed', () => {
  for (const t of ['We need a website, maybe with a blog', 'A website. A blog would be nice', 'A website with a blog if possible', 'We need a site. Do we need a blog?', 'We need a site. Add a blog in phase 2', 'We need a site with a blog or a gallery', 'We need a site. Not sure about a blog'])
    { const r = E.analyse(t); assert.equal(of(r, 'features', 'confirmed').length, 0, t); assert.ok(of(r, 'features', 'unclear').length, t); }
});

test('exclusions are recorded as exclusions', () => {
  for (const t of ['We need a site. No blog.', 'We need a site without a blog', "We need a site. We don't need a blog"])
    { const r = E.analyse(t); assert.equal(of(r, 'exclusions', 'confirmed').length, 1, t); assert.equal(of(r, 'features', 'confirmed').length, 0, t); }
  const r = E.analyse('We need a site. No blog, shop or login.');
  assert.equal(of(r, 'features', 'confirmed').length, 0);
});

test('polite requests count as requests', () => {
  assert.deepEqual(quotes(E.analyse('We need a site. Could you add a blog?'), 'features', 'confirmed'), ['blog']);
});

test('dates: exact, relative, ambiguous and unrelated', () => {
  const d = t => of(E.analyse('We need a website. ' + t), 'deadline').map(f => [f.status, f.quote]);
  assert.deepEqual(d('Deadline is 15 March 2027.'), [['confirmed', 'Deadline is 15 March 2027']]);
  assert.deepEqual(d('We need it by March 15th.'), [['confirmed', 'by March 15th']]);
  assert.equal(d('We need it by Friday.')[0][0], 'unclear');
  assert.equal(d('We need it in 3 weeks.')[0][0], 'unclear');
  assert.equal(d('Launch by 03/04/2027.')[0][0], 'unclear');
  assert.equal(d('Launch by 25/04/2027.')[0][0], 'confirmed');
  assert.equal(d('Our wedding is on 12 June 2027.')[0][0], 'unclear');
  assert.equal(d('There is no rush.')[0][0], 'unclear');
  assert.equal(d('It may 5 times fail.')[0][0], 'missing');
});

test('contradictions are flagged', () => {
  assert.equal(of(E.analyse('We need a 5 page website. The 7 pages must be blue.'), 'pages', 'confirmed').length, 0);
  assert.equal(of(E.analyse('Website by 3 May 2027. It must be live by 10 May 2027.'), 'deadline', 'confirmed').length, 0);
  const r = E.analyse('We need a site with a blog. No blog please.');
  assert.equal(of(r, 'features', 'confirmed').length, 0);
  assert.match(E.questions(r).find(q => q.id === 'features').text, /disagree/);
  assert.match(E.questions(E.analyse('Website by 3 May 2027, ASAP')).find(q => q.id === 'deadline').text, /3 May 2027 the deadline/);
});

test('a page count without enough names asks for the rest', () => {
  assert.equal(of(E.analyse('We need a 5 page website'), 'pageNames').length, 1);
  assert.match(of(E.analyse('We need 5 pages: Home, About and Contact'), 'pageNames')[0].ask, /Home, About, Contact/);
});

test('detail around a known feature is kept', () => {
  assert.deepEqual(quotes(E.analyse('We need an app.\nFeatures:\n- class booking'), 'features'), ['class booking']);
  assert.deepEqual(quotes(E.analyse('We need a site with a booking form that emails the manager.'), 'features'), ['booking form that emails the manager']);
});

test('quantities, colours, approvals and named helpers', () => {
  const y = E.analyse("I'm a yoga teacher and I'd like a website where students can see my timetable. The colours should be teal and white. My friend Asha is doing the photos. Do not use my old logo.");
  assert.deepEqual(quotes(y, 'client'), ["I'm a yoga teacher"]);
  assert.deepEqual(quotes(y, 'style'), ['colours should be teal and white']);
  assert.deepEqual(quotes(y, 'other'), ['students can see my timetable']);
  assert.deepEqual(quotes(y, 'responsibilities', 'confirmed'), ['My friend Asha is doing the photos']);
  assert.deepEqual(quotes(y, 'exclusions'), ['Do not use my old logo']);
  const s = E.analyse('We need a shop site with 50 products. Total cost should not exceed Rs 60,000. Mrs Shah must approve it before 20 January 2027.');
  assert.deepEqual(quotes(s, 'features'), ['50 products']);
  assert.equal(of(s, 'budget')[0].status, 'confirmed');
  assert.match(quotes(s, 'approval')[0], /^Mrs Shah/);
  assert.equal(of(s, 'deadline')[0].status, 'unclear', 'an approval date is not the deadline');
});

test('approximate numbers are never confirmed as exact', () => {
  for (const t of ['We need a shop site with about 40 products', 'We need around 3 logo concepts', 'We need a site with roughly 6 pages']) {
    const r = E.analyse(t);
    assert.ok(!r.findings.some(f => f.status === 'confirmed' && /\d/.test(f.quote)), t);
    assert.ok(r.findings.some(f => f.status === 'unclear' && /^(about|around|roughly) \d/.test(f.quote)), t);
  }
});

test('things the client rejects or takes back are never confirmed', () => {
  for (const t of ['We need a site. Remove the blog, nobody reads it.', 'We need a site. Get rid of the blog.', 'We need a site. I hate blogs.']) assert.equal(of(E.analyse(t), 'features', 'confirmed').length, 0, t);
  assert.equal(of(E.analyse('I hate cluttered sites'), 'deliverable', 'confirmed').length, 0);
  const r = E.analyse('We need a site. It should have a gallery. Actually no, make it a slideshow.');
  assert.equal(of(r, 'features')[0].status, 'unclear');
});

test('a content date is not the launch date', () => {
  const r = E.analyse('We need a website. Content for it will come from our office by 10 January 2027. The site has to go live on 26 January 2027.');
  assert.deepEqual(of(r, 'deadline').map(f => [f.status, f.value]), [['confirmed', '26 January 2027']]);
  assert.match(quotes(r, 'responsibilities')[0], /10 January 2027/);
});

test('short lists, payments and local dates', () => {
  const r = E.analyse('need menu card design + google listing + insta page setup. 2 days.');
  assert.deepEqual(quotes(r, 'other'), ['google listing', 'insta page setup']);
  assert.equal(quotes(r, 'deadline', 'unclear')[0], '2 days');
  const g = E.analyse('I want an app. I can pay 1.5 lakh. Can it be done by Ugadi?');
  assert.equal(of(g, 'responsibilities').length, 0);
  assert.equal(quotes(g, 'budget')[0], '1.5 lakh');
  assert.equal(quotes(g, 'deadline')[0], 'by Ugadi');
});

test('how things are today is not a request', () => {
  assert.equal(of(E.analyse('People order on WhatsApp now. We need a site.'), 'features', 'confirmed').length, 0);
  assert.equal(of(E.analyse('Our shop is slow and the checkout keeps failing.'), 'features', 'confirmed').length, 0);
  assert.equal(of(E.analyse('I teach class 10 students. I need a site.'), 'features', 'confirmed').length, 0);
  assert.deepEqual(of(E.analyse('Need a poster. We’ll give you the sponsor logos later.'), 'deliverable').map(f => f.quote), ['poster']);
  const l = E.analyse('We need a five-page brochure site: Home, Practice Areas, Our People, Insights and Contact.');
  assert.equal(of(l, 'pages', 'confirmed').filter(f => f.named).length, 5);
  assert.deepEqual(quotes(l, 'deliverable'), ['brochure site']);
});

test('informal wording', () => {
  const r = E.analyse('hey, can u make me a site for my cafe? want ppl to see the menu and book tables. budget 20k. my nephew has some pics');
  assert.deepEqual(quotes(r, 'deliverable', 'confirmed'), ['site']);
  assert.match(of(r, 'budget', 'unclear')[0].reason, /currency/);
  assert.equal(of(r, 'images').length, 0);
});

test('regressions found with unseen requests', () => {
  const c = E.analyse("We're a charity looking for a landing page for our winter appeal. The copy is written. We can't go over £900. Go-live must be no later than 1 November 2027. It is finished when our treasurer signs it off.");
  assert.equal(of(c, 'deadline')[0].status, 'confirmed');
  assert.match(quotes(c, 'budget', 'confirmed')[0], /£900/);
  assert.equal(of(c, 'copy').length, 0);
  assert.equal(of(c, 'approval')[0].status, 'confirmed');
  const p = E.analyse('I want a portfolio website with Home, Work and Contact pages. Dark background.');
  assert.deepEqual(of(p, 'pages').map(f => f.value), ['Home', 'Work', 'Contact']);
  assert.deepEqual(quotes(p, 'style'), ['Dark background']);
  assert.deepEqual(quotes(E.analyse('Need a promo video. Must include subtitles.'), 'other'), ['Must include subtitles']);
  const w = E.analyse('We need the website to load in under 2 seconds.');
  assert.equal(of(w, 'length').length, 0);
  assert.equal(of(w, 'existingSite').length, 1);
  assert.match(quotes(w, 'other')[0], /under 2 seconds/);
});

test('no sentence disappears: it is cited, listed as unused, or a greeting', () => {
  for (const text of ['We need a site. Lovely weather. Purple elephants.', 'Website please. Plain words here.']) {
    const r = E.analyse(text);
    for (const part of text.split('. ')) {
      const at = text.indexOf(part);
      const cited = r.findings.some(f => f.quote && f.start < at + part.length && f.end > at) || r.unused.some(u => u.start >= at && u.start < at + part.length);
      assert.ok(cited, part);
    }
  }
});

test('unknown requirements are kept in the client’s words', () => {
  const r = E.analyse('We need a website. Parents must be able to report absences before 9am.');
  assert.deepEqual(quotes(r, 'other', 'confirmed'), ['Parents must be able to report absences before 9am']);
});

test('sentences that produced nothing are listed, not hidden', () => {
  assert.deepEqual(E.analyse('We need a website. The weather was lovely on our trip.').unused.map(u => u.quote), ['The weather was lovely on our trip.']);
});

test('every question can be answered, and the answer reaches the brief', () => {
  for (const text of CORPUS) {
    const r = E.analyse(text);
    for (const q of E.questions(r)) {
      const sections = E.brief(r, { answers: { [q.id]: 'ANSWER-X' } });
      const out = E.briefText('Brief', sections);
      assert.ok(out.includes('ANSWER-X'), q.id + ' answer missing');
      assert.ok(!sections.find(s => s.id === 'open').body.includes(q.text), q.id + ' still open');
    }
  }
});

test('unclear and missing items never enter the checklist', () => {
  for (const text of CORPUS) {
    const r = E.analyse(text);
    const ok = new Set(r.findings.filter(f => f.status === 'confirmed').flatMap(f => [f.value || f.quote, (f.value || '') + ' page']).map(x => x.toLowerCase()));
    for (const line of body(r, 'checklist').split('\n')) { const v = line.replace('- [ ] ', '').toLowerCase(); assert.ok(v === 'to be confirmed' || ok.has(v) || ok.has(v.charAt(0).toLowerCase() + v.slice(1)), v); }
  }
});

test('dismissing a finding removes it from the brief and the questions', () => {
  const r = E.analyse('We need a modern website with a blog');
  const blog = of(r, 'features')[0], modern = of(r, 'style')[0];
  assert.ok(!E.briefText('x', E.brief(r, { dismissed: [blog.id] })).includes('Blog'));
  assert.ok(!E.questions(r, [modern.id]).some(q => q.id === 'style'));
});

test('non-English text is noticed', () => {
  assert.equal(E.analyse(CORPUS[11]).english, false);
  assert.equal(E.analyse(BAKERY).english, true);
});

test('the largest allowed request is analysed in under a second', () => {
  const t = Date.now();
  E.analyse(BAKERY.repeat(50));
  assert.ok(Date.now() - t < 1000, (Date.now() - t) + 'ms');
});
