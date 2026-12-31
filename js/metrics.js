/* Portfolio logic: where each project stands, and what the whole workspace shows. Pure functions, no DOM.
   Every figure is worked out from the projects themselves. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), require('./playbooks.js'));
  else root.BriefMetrics = factory(root.BriefEngine, root.BriefPlaybooks);
})(typeof self !== 'undefined' ? self : this, function (E, BOOKS) {
  'use strict';
  const STAGES = ['In review', 'Waiting for client', 'Ready to agree', 'Changed since approval', 'Agreed'];
  const TOPICS = { deliverable: 'What is being made', existingSite: 'New site or changes', pages: 'Pages', pageNames: 'Page names', platforms: 'Devices', features: 'Features', length: 'Length and format', files: 'Sizes and files', deadline: 'Deadline', done: 'Definition of done', copy: 'Who writes the text', images: 'Who supplies images', budget: 'Budget', purpose: 'Purpose and audience', approval: 'Who approves', hosting: 'Domain and hosting', style: 'Look and brand', support: 'Support after launch', scope: 'Scope', responsibilities: 'Responsibilities', payments: 'Payment provider', platform: 'Platform', reference: 'Example to follow' };

  const blank = text => ({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), text, dismissed: [], answers: {}, edits: {}, title: '', all: false, accepted: [], suggestions: [], asked: [], log: [], client: '', owner: '', book: '', versions: [], events: [], agreed: null, sample: false, shared: false, cheered: false, archived: false, links: {} });
  const book = id => BOOKS.find(b => b.id === id) || null;

  function review(p, team) {
    const b = book(p.book);
    return E.relabel(E.applyTeam(E.merge(E.analyse(p.text), p.accepted), { words: team.words, questions: team.questions, playbook: b && { name: b.name, questions: b.questions } }), p.marks);
  }
  function name(p) {
    if (p.title) return p.title;
    const line = p.text.split(/\n|(?<=[.!?])\s/).map(x => x.trim()).find(x => x.length > 12 && !/^(?:hi|hello|hey|dear)\b.{0,25}[,!.]?$/i.test(x)) || p.text.trim();
    return line.length > 48 ? line.slice(0, 46).trim() + '…' : line;
  }
  const sections = (p, result) => E.brief(result, p).map(s => Object.assign({}, s, { edited: Object.hasOwn(p.edits, s.id), body: Object.hasOwn(p.edits, s.id) ? p.edits[s.id] : s.body }));
  const title = p => p.title.trim() || 'Project brief';
  const briefText = (p, result) => E.briefText(title(p), sections(p, result).filter(s => s.body.trim()));

  /* A full, unambiguous date, or null. "3/4/2027" and "28 March" are not guessed. */
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function date(value) {
    const v = String(value || '').toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1').trim();
    const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
    let m, y, mo, d;
    if ((m = new RegExp('\\b(\\d{1,2}) (?:of )?' + mon + ',? (20\\d\\d)\\b').exec(v))) [d, mo, y] = [+m[1], MONTHS.indexOf(m[2]), +m[3]];
    else if ((m = new RegExp('\\b' + mon + ' (\\d{1,2}),? (20\\d\\d)\\b').exec(v))) [mo, d, y] = [MONTHS.indexOf(m[1]), +m[2], +m[3]];
    else if ((m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(v))) [y, mo, d] = [+m[1], m[2] - 1, +m[3]];
    else if ((m = /\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b/.exec(v)) && (+m[1] > 12 || +m[2] > 12 || m[1] === m[2])) [d, mo, y] = +m[1] > 12 || m[1] === m[2] ? [+m[1], m[2] - 1, +m[3]] : [+m[2], m[1] - 1, +m[3]];
    else return null;
    const out = new Date(y, mo, d);
    return out.getMonth() === mo && out.getDate() === d ? out : null;
  }

  function info(p, team) {
    const result = review(p, team), qs = E.questions(result, p.dismissed);
    const said = q => (p.answers[q.id] || '').trim();
    const open = qs.filter(q => !said(q));
    const firm = result.findings.filter(f => f.topic === 'deadline' && f.status === 'confirmed' && !p.dismissed.includes(f.id));
    const due = date(p.answers.deadline) || (firm.length === 1 && !(p.answers.deadline || '').trim() ? date(firm[0].value || firm[0].quote) : null);
    const changed = p.agreed && p.agreed.text !== briefText(p, result);
    const stage = p.agreed ? (changed ? STAGES[3] : STAGES[4]) : !open.length ? STAGES[2] : p.asked.length || open.length < qs.length ? STAGES[1] : STAGES[0];
    return { id: p.id, project: p, name: name(p), client: p.client, owner: p.owner, stage, total: qs.length, done: qs.length - open.length, open: open.map(q => q.id), due, sample: p.sample };
  }

  const DAY = 86400000;
  const days = (due, now) => Math.round((new Date(due.getFullYear(), due.getMonth(), due.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
  function overview(infos, now) {
    const total = infos.reduce((n, i) => n + i.total, 0), done = infos.reduce((n, i) => n + i.done, 0);
    const count = {};
    infos.forEach(i => i.open.forEach(t => { if (TOPICS[t]) count[t] = (count[t] || 0) + 1; }));
    const upcoming = infos.filter(i => i.due && i.stage !== 'Agreed').map(i => Object.assign({ days: days(i.due, now) }, i)).sort((a, b) => a.due - b.due);
    return {
      projects: infos.length, open: total - done, total, done, agreed: infos.filter(i => i.stage === 'Agreed').length,
      soon: upcoming.filter(i => i.days >= 0 && i.days <= 30).length, late: upcoming.filter(i => i.days < 0).length, upcoming,
      gaps: Object.entries(count).map(([t, n]) => ({ topic: t, label: TOPICS[t], n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
    };
  }

  /* What needs someone today. Uses confirmed dates and live client links only. */
  function attention(infos, now) {
    const out = [], t = now.getTime();
    for (const i of infos) {
      if (i.due && i.stage !== 'Agreed') { const n = days(i.due, now); if (n < 0) out.push({ id: i.id, name: i.name, rank: 0, text: 'is ' + -n + (n === -1 ? ' day' : ' days') + ' past its deadline' }); else if (n <= 7) out.push({ id: i.id, name: i.name, rank: 1, text: n === 0 ? 'is due today' : n === 1 ? 'is due tomorrow' : 'is due in ' + n + ' days' }); }
      for (const l of Object.values(i.project.links || {})) if (!l.off && !l.okAt && l.expires > t) {
        if (Object.keys(l.clash).length) out.push({ id: i.id, name: i.name, rank: 1, text: 'has a client answer that differs from yours' });
        else if (l.expires - t <= 3 * DAY) out.push({ id: i.id, name: i.name, rank: 2, text: 'has a client link that ends soon' });
      }
    }
    return out.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  }
  /* A clean start from an existing project: same request and choices, no approval, links or history. */
  const duplicate = p => { const c = JSON.parse(JSON.stringify(p)); return Object.assign(c, { id: blank('x').id, title: ('Copy of ' + name(p)).slice(0, 120), versions: [], agreed: null, links: {}, log: [], shared: false, cheered: false, archived: false, events: [{ at: Date.now(), text: 'Copied from “' + name(p) + '”' }] }); };
  const SORT = { name: i => i.name.toLowerCase(), client: i => i.client.toLowerCase() || '\uffff', owner: i => i.owner.toLowerCase() || '\uffff', stage: i => STAGES.indexOf(i.stage), done: i => i.total ? i.done / i.total : 1, due: i => i.due ? i.due.getTime() : Infinity };
  const sortBy = (infos, key, down) => infos.slice().sort((a, b) => { const x = SORT[key](a), y = SORT[key](b); return (x < y ? -1 : x > y ? 1 : 0) * (down ? -1 : 1) || a.name.localeCompare(b.name); });

  const iso = d => d ? d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') : '';
  function csv(infos) {
    // A leading = + - @ would run as a formula in a spreadsheet, so it is quoted off.
    const cell = v => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [['Project', 'Client', 'Owner', 'Stage', 'Points answered', 'Points in total', 'Deadline', 'Sample data']].concat(infos.map(i => [i.name, i.client, i.owner, i.stage, i.done, i.total, iso(i.due), i.sample ? 'yes' : 'no'])).map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  /* Rebuild projects from a file field by field, so a damaged or hostile file cannot break the workspace. */
  function restore(data) {
    if (!data || data.app !== 'briefready' || !Array.isArray(data.projects)) return null;
    const S = (v, max) => typeof v === 'string' ? v.slice(0, max || 1000) : '';
    const A = (v, fn, max) => Array.isArray(v) ? v.slice(0, max || 200).map(fn).filter(Boolean) : [];
    const O = v => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k, x]) => /^[\w-]{1,60}$/.test(k) && k !== '__proto__' && typeof x === 'string').map(([k, x]) => [k, x.slice(0, 20000)]));
    const side = s => s && ['confirmed', 'unclear', 'excluded'].includes(s.status) ? { status: s.status, quotes: A(s.quotes, q => S(q, 2000)) } : null;
    const diff = l => A(l, c => c && typeof c === 'object' && { label: S(c.label), before: side(c.before), after: side(c.after) });
    const links = v => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).slice(0, 50).filter(([k, l]) => /^[a-f0-9]{64}$/.test(k) && l && /^[\w-]{32}$/.test(l.token)).map(([k, l]) => [k, { token: l.token, made: time(l.made), expires: time(l.expires), from: S(l.from, 120), sent: S(l.sent, 40), rev: time(l.rev), at: time(l.at), okAt: time(l.okAt), got: O(l.got), clash: O(l.clash), off: l.off === true }]));
    const time = v => Number.isFinite(v) ? v : 0;
    const entry = e => {
      if (!e || typeof e.text !== 'string') return null;
      const text = S(e.text, 20000);
      if (e.type === 'ask') return { type: 'ask', text, answer: S(e.answer, 4000), ai: e.ai === true };
      if (e.type === 'reply') return { type: 'reply', text, ai: e.ai === true, rejected: time(e.rejected), matches: A(e.matches, m => m && { id: S(m.id, 60), text: S(m.text), used: m.used === true }) };
      if (e.type === 'update') return { type: 'update', text, base: time(e.base), used: e.used === true, diff: { changed: diff(e.diff && e.diff.changed).filter(c => c.before && c.after), added: diff(e.diff && e.diff.added).filter(c => c.after), gone: diff(e.diff && e.diff.gone).filter(c => c.before) } };
      return null;
    };
    return A(data.projects, p => {
      if (!p || typeof p.text !== 'string' || !p.text.trim()) return null;
      const text = p.text.slice(0, E.MAX_CHARS);
      return Object.assign(blank(text), {
        title: S(p.title, 120), client: S(p.client, 120), owner: S(p.owner, 80), book: book(p.book) ? p.book : '',
        dismissed: A(p.dismissed, x => S(x, 80)), marks: O(p.marks), asked: A(p.asked, x => S(x, 60)), answers: O(p.answers), edits: O(p.edits),
        accepted: A(p.accepted, a => a && Number.isInteger(a.start) && Number.isInteger(a.end) && ['confirmed', 'unclear'].includes(a.status) && Object.hasOwn(TOPICS_AI, a.topic) && text.slice(a.start, a.end) === a.quote && a.quote ? { topic: a.topic, status: a.status, start: a.start, end: a.end, quote: a.quote, reason: S(a.reason), label: TOPICS_AI[a.topic], replaces: [] } : null),
        log: A(p.log, entry), events: A(p.events, e => e && { at: time(e.at), text: S(e.text, 300) }), versions: A(p.versions, v => v && { at: time(v.at), text: S(v.text, 60000) }, 50),
        agreed: p.agreed && typeof p.agreed.by === 'string' ? { by: S(p.agreed.by, 120), at: time(p.agreed.at), text: S(p.agreed.text, 60000), version: time(p.agreed.version) } : null,
        sample: p.sample === true, shared: p.shared === true, cheered: p.cheered === true, all: p.all === true, archived: p.archived === true, links: links(p.links)
      });
    }, 500);
  }
  const TOPICS_AI = { deliverable: 'What is being made', pages: 'Pages', features: 'Feature', deadline: 'Timing', budget: 'Budget', purpose: 'Purpose and audience', approval: 'Approval', done: 'Definition of done', copy: 'Text', images: 'Photos and images', style: 'Look and brand', platform: 'Platform', hosting: 'Domain and hosting', support: 'Support after launch', responsibilities: 'Stated responsibility', exclusions: 'Not included', other: 'Stated requirement' };

  /* Made-up projects for trying the workspace. Dates move with today, so the page never looks stale. */
  function samples(now) {
    const on = n => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n); return d.getDate() + ' ' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()] + ' ' + d.getFullYear(); };
    const make = (o, i) => Object.assign(blank(o.text), o, { sample: true, events: [{ at: now.getTime() - (i + 1) * DAY, text: 'Sample project added' }] });
    return [
      { title: 'Clinic booking site', client: 'Lakeside Clinic', owner: 'Asha', book: 'website', text: 'We are a clinic with three branches. We need a new website where patients can book appointments, with pages: Home, Services, Doctors and Contact. It must work on phones and be in English and Hindi. Our office will send the text. Deadline is ' + on(24) + '. Budget is ₹300,000. Dr Rao will approve the design.', asked: ['done'], answers: { done: 'When patients can book at all three branches' } },
      { title: 'Export store', client: 'Harbour Ceramics', owner: 'Tom', book: 'store', text: 'We sell ceramics and want an online store on Shopify for buyers in Europe and the Gulf. About 120 products, card payments and email confirmations. It should look premium. We need it live by ' + on(58) + '. Budget is around €15,000.', asked: ['deadline'] },
      { title: 'Leave tracker', client: 'Northline Logistics', owner: 'Asha', book: 'internal', text: 'We need an internal tool for our warehouse staff. Staff should be able to request leave and managers must approve it. It must work with our Microsoft logins. We need it ASAP. Nice to have: SMS alerts.' },
      { title: 'Rebrand', client: 'Meridian Foods', owner: 'Lina', book: 'brand', text: 'Please design a new logo and brand guidelines for our food company. Modern but not childish. We do not want a new name. Files in SVG and PDF. Two rounds of changes. We need everything by ' + on(12) + '. The budget is $6,000.' },
      { title: 'Product launch film', client: 'Voltra Bikes', owner: 'Tom', book: 'video', text: 'We need a 60 second promo video for our new electric bike. We have a logo and photos ready. Must include subtitles in English and Arabic. Something like example.com. Launch is soon.' },
      { title: 'Sales dashboard', client: 'Cedar Retail Group', owner: 'Lina', book: 'data', text: 'Build a dashboard for our regional managers. It should show sales by store and week. Managers must only see their own region. Budget is £9,000 and the deadline is ' + on(80) + '. It is done when all 40 stores report the same totals as finance.', asked: ['purpose'], answers: { purpose: 'Regional managers, to spot falling sales early', approval: 'The finance director' } }
    ].map(make).map((p, i) => {
      // Answers are matched to questions by their wording, so they stay right if the questions change order.
      const r = review(p, { words: [], questions: [] });
      for (const q of E.questions(r)) for (const [re, a] of REPLIES[i] || []) if (!p.answers[q.id] && re.test(q.text)) p.answers[q.id] = a;
      const at = now.getTime() - (i + 1) * DAY / 2;
      if (Object.keys(p.answers).length) p.events.push({ at: at - 7200000, text: 'Client’s reply added' });
      if (i === 5) {
        const text = briefText(p, r);
        p.versions = [{ at, text }]; p.agreed = { by: 'Finance director', at, text, version: 1 };
        p.events.push({ at, text: 'Approved by Finance director (version 1)' });
      }
      return p;
    });
  }
  const REPLIES = {
    0: [[/photos/, 'Each branch will send its own photos'], [/mainly for/, 'Patients and their families, to book without phoning'], [/existing pages/, 'The old contact page address'], [/update the site/, 'The front desk, about once a month'], [/connect to/, 'The appointment calendar we use now'], [/logo, brand/, 'Yes, the logo and our green'], [/domain name/, 'We own the domain and need hosting']],
    1: [[/which currencies/i, 'Germany, France and the UAE, in euros and dirhams'], [/Who gives final/, 'Our export manager, two rounds']],
    3: [[/How will we both/, 'When the logo and guidelines are handed over'], [/write the text/, 'You will, for the guidelines only'], [/markets and languages/, 'India and Singapore, in English and Tamil'], [/trademarks/, 'Our lawyer'], [/must stay/, 'The leaf symbol'], [/used first/, 'On packaging'], [/final files/, 'We will'], [/mainly for/, 'Families who shop in supermarkets'], [/photos/, 'No photos are needed']],
    5: [[/Where should it run/, 'A web browser'], [/write the text/, 'No text is needed beyond labels'], [/Which decisions/, 'Staffing and stock orders for each store'], [/each figure/, 'The till system, owned by finance'], [/up to date/, 'Every morning by 7'], [/may see/, 'Managers see their region, head office sees all'], [/figures are right/, 'Compare with the finance report for one month'], [/logo, brand/, 'Use our group colours'], [/fix problems/, 'Our IT team']]
  };

  return { STAGES, TOPICS, blank, book, review, name, title, sections, briefText, date, info, overview, attention, duplicate, sortBy, days, iso, csv, restore, samples };
});
