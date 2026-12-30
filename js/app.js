/* BriefReady interface. Client and AI text goes in through textContent or .value, never as HTML. */
(function () {
  'use strict';
  const E = window.BriefEngine, G = window.BriefGuard, Local = window.BriefAnswers, M = window.BriefMetrics;
  const $ = id => document.getElementById(id);
  const SAMPLES = [
    ['One-line request', 'Build a modern website quickly'],
    ['Bakery website', 'Hi Sam,\n\nWe run a small bakery in Leeds and need a new 5-page website: Home, About, Menu, Gallery and Contact. It must have a contact form and work on phones. We’ll send the text and photos by 3 March 2027. Maybe a blog later. No online payments. It should look modern and be easy to use.\n\nWe need it live by 28 March 2027. Budget is around £1,200. My sister Priya will approve the final design.\n\nThanks,\nTom'],
    ['Messy shop request', 'hey, can you make us an online store on Shopify or WooCommerce? needed ASAP. about 40 products, card payments, and customers must get an email confirmation. Our current site has a gallery. No blog. Something like example.com, clean and premium etc. Budget 60k. Launch by 03/04/2027. The logo will be provided. Nobody here has done this before.']
  ];
  const ASKS = ['What should I ask first?', 'What could go wrong?', 'Are we ready to start?', 'Draft a message to the client'];
  const NAMES = { confirmed: 'Confirmed', unclear: 'Unclear', excluded: 'Ruled out', missing: 'Missing' };

  /* ---------- state ---------- */
  const STORE = 'briefready-projects', TEAM = 'briefready-team';
  const load = (box, key) => { try { return JSON.parse(box().getItem(key)); } catch (e) { return null; } };
  const session = () => sessionStorage, local = () => localStorage;
  const cleanTeam = t => ({ words: [].concat((t && t.words) || []).map(String), questions: [].concat((t && t.questions) || []).map(String) });
  let team = cleanTeam(load(local, TEAM));
  const kept = load(local, STORE);
  let keep = !!kept;
  let store = [kept, load(session, STORE)].find(s => s && Array.isArray(s.projects)) || { projects: [], current: null };
  store.projects = store.projects.map(p => Object.assign(M.blank(p.text), p));   // projects saved by an earlier version
  let result = null, tab = 'unclear', aiReady = false, pending = null, toastTimer, freshTimer;

  /* Animations follow the device unless the user has chosen here. */
  const MOTION = 'briefready-motion', device = matchMedia('(prefers-reduced-motion: reduce)');
  let chosen = load(local, MOTION);
  const calm = () => typeof chosen === 'boolean' ? !chosen : device.matches;
  function applyMotion() { document.documentElement.dataset.motion = calm() ? 'off' : 'on'; }
  applyMotion();
  device.addEventListener('change', applyMotion);

  /* AI: undefined until the user has chosen, then remembered in this browser. */
  const AI = 'briefready-ai';
  let aiChoice = load(local, AI), aiOn = aiChoice === true;
  function setAI(on) {
    aiChoice = aiOn = on;
    try { localStorage.setItem(AI, JSON.stringify(on)); } catch (e) { /* applies until the page closes */ }
    renderComposer();
    if (cur()) { if (document.activeElement.closest('#review')) document.activeElement.blur(); renderReview(); }
    App.hooks.forEach(fn => fn());
  }
  const usingAI = () => aiReady && aiOn;

  const cur = () => store.projects.find(p => p.id === store.current) || null;
  const project = M.blank;
  function save() {
    try {
      if (keep) { localStorage.setItem(STORE, JSON.stringify(store)); sessionStorage.removeItem(STORE); }
      else { sessionStorage.setItem(STORE, JSON.stringify(store)); localStorage.removeItem(STORE); }
    } catch (e) { say('This browser could not save your projects. Copy the brief before you close the tab.'); }
    App.saved.forEach(fn => fn());
  }
  const snapshot = () => JSON.stringify(store);

  /* ---------- helpers ---------- */
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null) continue;
      if (k === 'click') n.addEventListener('click', v);
      else if (k === 'input') n.addEventListener('input', v);
      else if (k in n) n[k] = v;
      else n.setAttribute(k, v);
    }
    n.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
    return n;
  }
  const btn = (text, className, click, label) => el('button', { type: 'button', textContent: text, className, click, 'aria-label': label });
  /* Restart a one-off CSS animation. */
  function play(node, name) {
    if (!node) return;
    node.classList.remove(name); void node.offsetWidth; node.classList.add(name);
    node.addEventListener('animationend', e => { if (e.target === node) node.classList.remove(name); }, { once: true });
  }
  /* The BriefReady character: the logo's three lines, which read along while it works. */
  const face = busy => el('span', { className: 'face' + (busy ? ' busy' : ''), 'aria-hidden': 'true' }, el('i'), el('i'), el('i'));
  const talk = (...content) => el('div', { className: 'talk' }, face(), el('div', {}, ...content));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
  const quoted = q => el('p', { className: 'client', textContent: '“' + q + '”' });
  const say = t => { $('status').textContent = t; };
  function toast(message, undoTo) {
    clearTimeout(toastTimer);
    $('toast').replaceChildren(el('span', { textContent: message }));
    if (undoTo) $('toast').append(btn('Undo', '', () => { store = JSON.parse(undoTo); $('toast').replaceChildren(); render(); }));
    toastTimer = setTimeout(() => $('toast').replaceChildren(), undoTo ? 9000 : 3000);
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); return; } catch (e) { /* fall through */ }
    const t = el('textarea', { value: text, className: 'hide' });
    document.body.append(t); t.select();
    const ok = document.execCommand('copy');
    t.remove();
    toast(ok ? done : 'Your browser blocked copying. Use Download instead.');
  }

  const live = () => result.findings.filter(f => !cur().dismissed.includes(f.id));
  const questions = () => E.questions(result, cur().dismissed);
  const answered = q => (cur().answers[q.id] || '').trim();
  const shownQuestions = () => { const all = questions(); return cur().all ? all : all.slice(0, E.SHORT_LIST); };
  const name = M.name;
  /* One line in the project's history. */
  function record(text, p) { p = p || cur(); p.events.push({ at: Date.now(), text }); if (p.events.length > 200) p.events.shift(); }

  /* ---------- rendering ---------- */
  function render() {
    const p = cur();
    save();
    result = p && M.review(p, team);
    $('app').classList.toggle('empty', !p);
    $('welcome').hidden = !!p;
    $('thread').hidden = $('modes').hidden = $('brief-toggle').hidden = $('steps').hidden = !p;
    if (!p) showBrief(false);
    $('title').textContent = p ? name(p) : 'New project';
    renderSide(); renderComposer();
    if (!p) { App.hooks.forEach(fn => fn()); return; }
    $('brief-title').value = p.title;
    $('brief-title').placeholder = 'Project brief';
    $('p-client').value = p.client; $('p-owner').value = p.owner; $('p-book').value = p.book;
    $('owners').replaceChildren(...[...new Set(store.projects.map(x => x.owner).filter(Boolean))].map(o => el('option', { value: o })));
    renderReview(); renderLog(); renderBrief();
    App.hooks.forEach(fn => fn());
  }

  function renderSide() {
    $('no-projects').hidden = store.projects.length > 0;
    $('projects').replaceChildren(...store.projects.filter(p => !p.archived).slice(0, 12).map(p => {
      const now = p.id === store.current;
      const open = btn(name(p), 'open', () => openProject(p.id));
      if (now) open.setAttribute('aria-current', 'page');
      return el('li', { className: now ? 'now' : '' }, open, btn('×', 'del', () => {
        const before = snapshot();
        store.projects = store.projects.filter(x => x.id !== p.id);
        if (now) store.current = null;
        render(); toast('Project deleted.', before); $('new').focus();
      }, 'Delete ' + name(p)));
    }));
  }

  function openProject(id) {
    store.current = id; tab = '';
    closeSide(); render(); App.show('review'); showBrief(innerWidth > 1180);
    $('scroll').scrollTop = 0; play($('thread'), 'rise');
  }

  /* The client's message with every cited phrase marked; unclear wins where citations overlap. */
  function marked(list) {
    const p = cur();
    const cited = list.filter(f => f.quote).concat(p.suggestions.map((s, i) => Object.assign({}, s, { id: 'sug-' + i, status: 'suggested' })));
    const cuts = [...new Set([0, result.text.length, ...cited.flatMap(f => [f.start, f.end])])].sort((a, b) => a - b);
    const box = el('div', { className: 'client', id: 'source', tabIndex: 0, role: 'region', 'aria-label': 'Client’s message with highlights' });
    for (let i = 0; i < cuts.length - 1; i++) {
      const piece = result.text.slice(cuts[i], cuts[i + 1]);
      const here = cited.filter(f => f.start <= cuts[i] && f.end >= cuts[i + 1]);
      if (!here.length) { box.append(piece); continue; }
      const top = here.find(f => f.status === 'unclear') || here.find(f => f.status === 'confirmed') || here[0];
      box.append(el('span', { className: 'mk ' + top.status, textContent: piece, 'data-ids': here.map(f => f.id).join(' '), title: here.map(f => (NAMES[f.status] || 'AI suggestion') + ': ' + f.label).join('\n'),
        click: () => { tab = top.status; renderReview(); const row = $('f-' + top.id); if (row) row.scrollIntoView({ block: 'nearest' }); showInSource(top.id, true); } }));
    }
    box.querySelectorAll('.mk').forEach((m, i) => m.style.setProperty('--i', i));
    return box;
  }
  function showInSource(id, still) {
    document.querySelectorAll('.mk.on').forEach(n => n.classList.remove('on'));
    const marks = [...document.querySelectorAll('#source .mk')].filter(m => m.dataset.ids.split(' ').includes(id));
    marks.forEach(m => m.classList.add('on'));
    if (marks[0] && !still) marks[0].scrollIntoView({ block: 'center' });
  }

  function summary(list) {
    const n = s => list.filter(f => f.status === s).length;
    if (!result.english) return 'This does not look like English, and the rules only read English. ' + (aiReady ? (aiOn ? 'AI can read other languages, so check its suggestions below.' : 'Turn AI on to read other languages.') : 'Most of it will have been missed.');
    if (!n('confirmed')) return 'I could not confirm anything in this message. Send the questions below before you write a brief.';
    const open = questions().filter(q => !answered(q)).length;
    return open ? plural(open, 'question') + (open === 1 ? ' needs' : ' need') + ' the client’s answer before you start.' : 'Every question has an answer. Read the brief through, then agree it with your client.';
  }

  function renderReview() {
    const p = cur(), list = live(), at = $('source') ? $('source').scrollTop : 0;
    const src = marked(list);
    const tabs = [['unclear', 'Unclear'], ['missing', 'Missing'], ['confirmed', 'Confirmed']].map(([k, l]) => [k, l, list.filter(f => f.status === k)]);
    if (p.suggestions.length) tabs.unshift(['suggested', 'AI suggestions', p.suggestions]);
    if (result.unused.length) tabs.push(['unused', 'Not used', result.unused]);
    if (!tabs.some(t => t[0] === tab)) tab = (tabs.find(t => ['unclear', 'missing', 'confirmed'].includes(t[0]) && t[2].length) || tabs[0])[0];
    const items = tabs.find(t => t[0] === tab)[2];
    const row = { suggested: suggestionRow, unused: u => el('li', {}, el('div', {}, quoted(u.quote))) }[tab] || findingRow;
    const points = el('section', { className: 'box', id: 'points', 'aria-label': 'Points found' },
      el('div', { className: 'tabs', role: 'group', 'aria-label': 'Show' }, tabs.map(([k, l, x]) => el('button', { type: 'button', id: 'tab-' + k, className: k, 'aria-pressed': String(k === tab), click: () => { tab = k; renderReview(); play($('points').querySelector('.items'), 'rise'); $('tab-' + k).focus({ preventScroll: true }); } }, el('strong', { textContent: String(x.length) }), el('span', { textContent: l })))),
      tab === 'suggested' ? el('p', { className: 'sub', textContent: 'These are not in the brief until you accept them.' }) : null,
      tab === 'unused' ? el('p', { className: 'sub', textContent: 'I found no requirement in these sentences. Check that nothing important was missed.' }) : null,
      items.length ? el('ul', { className: 'items' }, items.map(row)) : el('p', { className: 'none', textContent: 'None.' }),
      usingAI() ? el('footer', {}, btn('Check again with AI', '', () => aiCheck()), el('span', { className: 'small', textContent: 'Sends the message to Groq.' })) : null);
    const old = $('questions-box');
    const keepBox = old && old.contains(document.activeElement);          // do not rebuild a field someone is typing in
    const parts = [
      el('div', { className: 'bubble' + (p.text.length > 380 ? ' long' : '') }, el('p', { className: 'small', textContent: 'Client’s message' }), src,
        el('p', { className: 'small key' }, el('span', { className: 'mk confirmed', textContent: 'Confirmed' }), el('span', { className: 'mk unclear', textContent: 'Unclear' }), 'Plain text: nothing found')),
      Object.assign(talk(el('p', { className: 'lead', id: 'lead', textContent: summary(list), tabIndex: -1 }), aiReady && aiChoice === null ? askAI() : null), { id: 'lead-row' }), points];
    if (keepBox) { $('review').querySelector('.bubble').replaceWith(parts[0]); $('lead-row').replaceWith(parts[1]); $('points').replaceWith(parts[2]); }
    else $('review').replaceChildren(...parts, questionBox());
    $('source').scrollTop = at;
  }

  function askAI() {
    return el('section', { className: 'consent', 'aria-label': 'Use AI?' },
      el('h3', { textContent: 'Let AI double-check every message?' }),
      el('p', { textContent: 'It finds points the rules miss, matches replies and answers questions. To do that, client messages and your questions are sent to Groq, the company that runs the AI. You approve anything it suggests.' }),
      el('div', { className: 'row' }, btn('Use AI', 'solid', () => { setAI(true); aiCheck(true); }), btn('Not now', '', () => { setAI(false); toast('AI is off. You can turn it on by the message box or in Settings.'); })));
  }

  function findingRow(f) {
    const q = f.status !== 'confirmed' && questions().find(x => x.findings.includes(f.id));
    return el('li', { id: 'f-' + f.id }, el('div', {},
      el('strong', { textContent: f.label }),
      f.quote ? el('button', { type: 'button', className: 'cite', textContent: '“' + f.quote + '”', title: 'Show in the message', click: () => showInSource(f.id) }) : null,
      [f.reason, f.note, f.ai && 'Found by AI, accepted by you.', q && answered(q) && 'Answered: “' + answered(q) + '”'].filter(Boolean).map(t => el('p', { textContent: t }))),
    btn('Remove', 'text', () => {
      const p = cur(), before = snapshot();
      if (f.ai) p.accepted = p.accepted.filter(a => !(a.start === f.start && a.topic === f.topic)); else p.dismissed.push(f.id);
      render(); toast('Removed from the review and brief.', before); $('tab-' + tab).focus({ preventScroll: true });
    }, 'Remove ' + f.label + (f.quote ? ' “' + f.quote + '”' : '')));
  }
  function suggestionRow(s, i) {
    const settle = accept => {
      const p = cur(), before = snapshot();
      p.suggestions.splice(i, 1);
      if (accept) { p.accepted.push(s); p.dismissed.push(...s.replaces); }
      render(); toast(accept ? 'Added to the review and brief.' : 'Suggestion ignored.', before); $('tab-' + tab).focus({ preventScroll: true });
    };
    return el('li', {}, el('div', {}, el('strong', { textContent: s.label + ': ' + s.status }),
      el('button', { type: 'button', className: 'cite', textContent: '“' + s.quote + '”', click: () => showInSource('sug-' + i) }),
      s.reason ? el('p', { textContent: s.reason }) : null, s.replaces.length ? el('p', { textContent: 'Accepting this changes it from Confirmed to Unclear.' }) : null),
    el('div', { className: 'row' }, btn('Accept', '', () => settle(true), 'Accept “' + s.quote + '”'), btn('Ignore', 'text', () => settle(false), 'Ignore “' + s.quote + '”')));
  }

  function questionBox() {
    const p = cur(), all = questions(), rest = all.length - E.SHORT_LIST;
    return el('section', { className: 'box', id: 'questions-box', 'aria-labelledby': 'questions-h' },
      el('header', {}, el('h3', { id: 'questions-h', textContent: 'Questions for the client' }), all.length ? el('div', { className: 'row' }, usingAI() ? btn('Translate', '', openLang) : null, btn('Copy questions', 'solid', copyQuestions)) : null),
      el('p', { className: 'small', textContent: all.length ? 'Most important first. Paste the client’s reply in the box below, or type answers here.' : 'There is nothing left to ask.' }),
      el('ol', { id: 'questions' }, shownQuestions().map(q => {
        const why = [...new Set(result.findings.filter(f => q.findings.includes(f.id) && f.reason).map(f => f.reason))].join(' ');
        const li = el('li', { className: 'q' + (answered(q) ? ' done' : '') }, el('div', {},
          el('p', { textContent: q.text }), el('p', { className: 'small', textContent: why }),
          el('textarea', { id: 'a-' + q.id, rows: 1, maxLength: 1000, value: p.answers[q.id] || '', placeholder: 'Client’s answer', 'aria-label': 'Client’s answer to: ' + q.text,
            input: e => { p.answers[q.id] = e.target.value; const has = !!e.target.value.trim(); if (has && !li.classList.contains('done')) play(li, 'just'); li.classList.toggle('done', has); save(); renderReview(); renderBrief(); } })));
        li.querySelector('textarea').addEventListener('change', celebrate);
        return li;
      })),
      rest > 0 ? el('footer', {}, btn(p.all ? 'Show the first ' + E.SHORT_LIST + ' only' : 'Show ' + plural(rest, 'more question'), '', () => { p.all = !p.all; save(); document.activeElement.blur(); renderReview(); })) : null);
  }
  function copyQuestions() {
    const list = shownQuestions().filter(q => !answered(q));
    if (!list.length) { toast('All of these questions have answers.'); return; }
    cur().asked = list.map(q => q.id);                    // so a numbered reply can be matched later
    record(plural(list.length, 'question') + ' copied for the client');
    save(); renderSteps(); renderSignoff();
    copy(E.questionText(list), plural(list.length, 'question') + ' copied.');
  }

  /* ---------- conversation ---------- */
  const bubble = (who, text, client) => el('div', { className: 'bubble' + (text.length > 380 ? ' long' : '') }, el('p', { className: 'small', textContent: who }), el('div', { className: client ? 'client' : 'said', textContent: text }));
  function renderLog() {
    const p = cur();
    $('log').replaceChildren(...p.log.map((entry, i) => el('article', { className: 'turn' }, views[entry.type](entry, i))));
    if (pending && !pending.quiet && pending.id === p.id) $('log').append(el('article', { className: 'turn' }, pending.text ? bubble(pending.who, pending.text, pending.client) : null, el('p', { className: 'wait' }, face(true), pending.label)));
  }
  const views = {
    ask(e) {
      const p = cur();
      const sources = [p.text, ...Object.values(p.answers), ...questions().map(q => q.text), ...live().flatMap(f => [f.label, f.reason || '']), ...p.log.filter(x => x.type === 'ask').map(x => x.text)];
      const odd = e.ai ? G.checkChat(e.answer, sources) : [];
      return [bubble('You', e.text), talk(el('p', { className: 'said', textContent: e.answer }),
        odd.length ? el('p', { className: 'flag', textContent: 'Check this: ' + odd.map(o => '“' + o + '”').join(', ') + (odd.length > 1 ? ' do' : ' does') + ' not appear in the client’s message.' }) : null,
        el('div', { className: 'by' }, e.ai ? 'Written by AI. It does not change your brief.' : 'Answered from the review, without AI.', btn('Copy', 'text', () => copy(e.answer, 'Copied.'), 'Copy this answer')))];
    },
    reply(e) {
      const p = cur(), qs = questions();
      const open = e.matches.filter(m => !m.used && qs.some(q => q.id === m.id));
      const used = e.matches.filter(m => m.used).length;
      const use = list => { const before = snapshot(); list.forEach(m => { p.answers[m.id] = m.text; m.used = true; }); record(plural(list.length, 'answer') + ' added from the client’s reply'); render(); toast(plural(list.length, 'answer') + ' added to the brief.', before); play($('ready-box'), 'bump'); celebrate(); };
      const lead = !e.matches.length ? 'I could not match this to your questions. ' + (e.ai ? 'Type the answers next to the questions instead.' : 'I can match replies numbered like the questions you copied. Otherwise, type the answers next to the questions.')
        : open.length ? 'I matched ' + plural(open.length, 'answer') + '. Check each one before you use it.' : plural(used, 'answer') + ' added to the brief.';
      return [bubble('Client’s reply', e.text, true), talk(el('p', { className: 'lead', textContent: lead + (e.rejected ? ' ' + plural(e.rejected, 'AI match was', 'AI matches were') + ' thrown away because the words are not in the reply.' : '') })),
        open.length ? el('section', { className: 'box', 'aria-label': 'Matched answers' }, el('ul', { className: 'items' }, open.map(m => el('li', {},
          el('div', {}, el('p', { textContent: qs.find(q => q.id === m.id).text }), quoted(m.text), (p.answers[m.id] || '').trim() ? el('p', { textContent: 'This replaces the answer you have now.' }) : null),
          btn('Use answer', '', () => use([m]), 'Use “' + m.text + '”')))),
        open.length > 1 ? el('footer', {}, btn('Use all answers', 'solid', () => use(open))) : null) : null];
    },
    update(e) {
      const d = e.diff, n = d.changed.length + d.added.length + d.gone.length;
      const side = (word, s) => el('p', {}, word + ', ' + NAMES[s.status].toLowerCase() + ': ', el('span', { className: 'client', textContent: s.quotes.map(q => '“' + q + '”').join(', ') }));
      const part = (title, hint, list) => list.length ? el('section', { className: 'box' }, el('header', {}, el('h3', { textContent: title + ' (' + list.length + ')' })), hint ? el('p', { className: 'small', textContent: hint }) : null,
        el('ul', { className: 'items' }, list.map(c => el('li', {}, el('div', {}, el('strong', { textContent: c.label }), c.before ? side('Before', c.before) : null, c.after ? side('Now', c.after) : null))))) : null;
      return [bubble('Updated request', e.text, true),
        talk(el('p', { className: 'lead', textContent: n ? 'Compared with the first message, ' + d.changed.length + ' changed, ' + d.added.length + (d.added.length === 1 ? ' is new and ' : ' are new and ') + d.gone.length + (d.gone.length === 1 ? ' is' : ' are') + ' not mentioned.' : 'I found no differences in the points I recognise.' })),
        part('Changed', '', d.changed), part('New', '', d.added), part('Not in the new message', 'This may not mean it was dropped. Ask the client if it matters.', d.gone),
        e.used ? el('p', { className: 'by', textContent: 'Both messages are now reviewed together.' }) : el('div', { className: 'row by' },
          btn('Review both together', '', () => {
            const p = cur(), text = p.text + '\n\n' + e.text, before = snapshot();
            if (text.length > E.MAX_CHARS) { toast('Together the messages are over the 20,000 character limit.'); return; }
            p.text = text; p.suggestions = []; e.used = true; record('Updated request merged in');      // the old text is still at the start, so answers stay valid
            render(); toast('Both messages are reviewed together.', before); $('review').scrollIntoView(); $('lead').focus({ preventScroll: true });
          }), btn('Start a new project from this', '', () => start(e.text)))];
    }
  };
  function push(entry) {
    cur().log.push(entry);
    render();
    const last = $('log').lastElementChild;
    if (last) { last.scrollIntoView({ block: 'start' }); play(last, 'rise'); }
  }

  /* ---------- brief ---------- */
  /* Where the project stands, worked out from what has happened. Each step jumps to its place. */
  function renderSteps() {
    const p = cur(), all = questions(), done = all.filter(answered).length;
    const to = (id, then) => () => { const n = $(id); if (n) n.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }); if (then) then(); };
    const steps = [
      ['Review', true, to('review')],
      ['Send questions', p.asked.length > 0 || done > 0 || !all.length, to('questions-box')],
      ['Add answers', done === all.length, () => { document.querySelector('[name=mode][value=reply]').checked = true; renderComposer(); $('text').focus(); }],
      ['Share brief', !!p.shared, () => { showBrief(true); $('copy-brief').focus(); }]
    ];
    const now = steps.findIndex(s => !s[1]);
    $('steps').replaceChildren(...steps.map(([label, ok, go], i) => {
      const b = el('button', { type: 'button', click: go }, el('span', { className: 'dot', textContent: ok ? '✓' : String(i + 1), 'aria-hidden': 'true' }), el('span', { textContent: label }), ok ? el('span', { className: 'hide', textContent: ' (done)' }) : null);
      if (i === now) b.setAttribute('aria-current', 'step');
      return el('li', { className: ok ? 'ok' : i === now ? 'now' : '' }, b);
    }));
  }
  function celebrate() {
    const p = cur(), all = questions();
    if (p.cheered || !all.length || !all.every(answered)) return;
    p.cheered = true; save();
    toast('Every question has an answer. Read the brief through, then agree it with your client.');
    if (calm()) return;
    const burst = el('div', { className: 'burst', 'aria-hidden': 'true' }, Array.from({ length: 18 }, (_, i) => { const s = el('i'); s.style.setProperty('--a', i * 20 + 'deg'); s.style.setProperty('--d', 90 + (i * 37) % 110 + 'px'); return s; }));
    document.body.append(burst);
    setTimeout(() => burst.remove(), 1500);
  }
  function shared(how) { cur().shared = true; record('Brief ' + how); save(); renderSteps(); renderSignoff(); }

  const grow = t => { if (!CSS.supports('field-sizing', 'content')) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; } };
  const sections = () => M.sections(cur(), result);
  function renderBrief() {
    const p = cur(), all = questions(), done = all.filter(answered).length;
    $('ready-text').textContent = !all.length ? 'No open points' : done === all.length ? 'All open points answered' : done + ' of ' + plural(all.length, 'open point') + ' answered';
    $('ready').max = Math.max(all.length, 1);
    $('ready').value = all.length ? done : 1;
    renderSteps();
    $('brief').replaceChildren(...sections().map(s => {
      const note = el('div', { className: 'by', hidden: !s.edited }, 'You edited this, so new answers are not added here.', btn('Undo my edits', 'text', () => {
        const before = snapshot();
        delete p.edits[s.id]; save(); renderBrief(); $('b-' + s.id).focus(); toast('Section restored.', before);
      }, 'Undo my edits to ' + s.title));
      return el('div', {}, el('label', { htmlFor: 'b-' + s.id, textContent: s.title }),
        el('textarea', { id: 'b-' + s.id, rows: 1, value: s.body, input: e => { p.edits[s.id] = e.target.value; note.hidden = false; grow(e.target); save(); renderSignoff(); } }), note);
    }));
    document.querySelectorAll('#brief textarea').forEach(grow);
    renderSignoff();
  }
  /* Versions and approval. An approval belongs to one exact text; any later change is shown. */
  function renderSignoff() {
    const p = cur(), box = $('signoff');
    if (box.contains(document.activeElement) && document.activeElement.id === 'approver') return;
    const text = M.briefText(p, result), stage = M.info(p, team).stage, open = questions().filter(q => !answered(q)).length;
    const time = t => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const by = el('input', { id: 'approver', type: 'text', maxLength: 120, autocomplete: 'off', placeholder: 'Name of the person who approved' });
    const keepVersion = () => { const last = p.versions[p.versions.length - 1]; if (!last || last.text !== text) { p.versions.push({ at: Date.now(), text }); if (p.versions.length > 50) p.versions.shift(); return true; } return false; };
    const approve = () => {
      const who = by.value.trim();
      if (!who) { toast('Type who approved it first.'); by.focus(); return; }
      const before = snapshot();
      keepVersion();
      p.agreed = { by: who, at: Date.now(), text, version: p.versions.length };
      record('Approved by ' + who + ' (version ' + p.versions.length + ')');
      by.blur(); render(); toast('Approval recorded.', before);
    };
    box.replaceChildren(...[
      el('div', { className: 'signoff-head' }, el('h3', { id: 'signoff-h', textContent: 'Approval' }), el('span', { className: 'stage s' + M.STAGES.indexOf(stage), textContent: stage })),
      p.agreed ? el('p', { textContent: 'Approved by ' + p.agreed.by + ' on ' + time(p.agreed.at) + ', version ' + p.agreed.version + '.' + (p.agreed.text !== text ? ' The brief has changed since then, so ask for approval again.' : '') }) : null,
      !p.agreed || p.agreed.text !== text ? el('div', {}, el('label', { htmlFor: 'approver', className: 'small', textContent: 'Record the client’s approval' + (open ? ' (' + plural(open, 'point') + ' still open)' : '') }), el('div', { className: 'approve' }, by, btn('Record approval', 'solid', approve))) : null,
      el('p', { className: 'small', textContent: 'This is your own record. It is not an electronic signature.' }),
      el('div', { className: 'row' }, btn('Save this version', '', () => { if (keepVersion()) { record('Version ' + p.versions.length + ' saved'); render(); toast('Version ' + p.versions.length + ' saved.'); } else toast('Nothing has changed since version ' + p.versions.length + '.'); })),
      p.versions.length ? el('details', { className: 'more' }, el('summary', { textContent: plural(p.versions.length, 'saved version') }), el('ul', { className: 'plain-list' }, p.versions.map((v, i) => el('li', {}, el('div', {}, 'Version ' + (i + 1), el('small', { textContent: time(v.at) })), btn('Download', 'text', () => download('brief-version-' + (i + 1) + '.txt', v.text), 'Download version ' + (i + 1)))).reverse())) : null,
      p.events.length ? el('details', { className: 'more' }, el('summary', { textContent: 'History (' + p.events.length + ')' }), el('ul', { className: 'plain-list' }, p.events.slice().reverse().map(e => el('li', {}, el('div', { textContent: e.text }), el('small', { textContent: time(e.at) }))))) : null
    ].filter(Boolean));
  }
  const briefTitle = () => M.title(cur());
  const fullBrief = () => M.briefText(cur(), result);
  function showBrief(on) {
    $('panel').hidden = !on;
    $('app').classList.toggle('with-brief', on);
    $('brief-toggle').setAttribute('aria-expanded', String(on));
    $('brief-toggle').textContent = on ? 'Hide brief' : 'Show brief';
    if (on) document.querySelectorAll('#brief textarea').forEach(grow);
  }
  function fillPaper() {
    if (!cur()) return;
    $('paper').replaceChildren(el('h1', { textContent: briefTitle() }), ...sections().filter(s => s.body.trim()).flatMap(s => [el('h2', { textContent: s.title }), el('p', { textContent: s.body })]));
  }

  /* ---------- composer ---------- */
  const mode = () => cur() ? document.querySelector('[name=mode]:checked').value : 'new';
  const HINTS = {
    new: ['Client’s message', 'Paste the client’s email or chat message', 'Review'],
    ask: ['Your question', 'Ask about this project', 'Ask'],
    reply: ['Client’s reply', 'Paste the client’s reply to your questions', 'Match answers'],
    update: ['Updated request', 'Paste the client’s new version', 'Compare']
  };
  function renderComposer() {
    const m = mode(), [label, hint, action] = HINTS[m];
    $('text-label').textContent = label; $('text').placeholder = hint; $('send-label').textContent = action;
    $('composer').classList.toggle('client-text', m !== 'ask');
    $('ai').checked = aiOn;
    $('ai-label').textContent = !aiReady ? 'AI not connected' : aiOn ? 'AI on, using Groq' : 'AI off';
    $('ai').disabled = !aiReady;
    $('chips').replaceChildren(...(m === 'new' ? SAMPLES.map(([l, t]) => btn(l, '', () => start(t))) : m === 'ask' ? ASKS.map(a => btn(a, '', () => submit(a))) : []));
    $('note').textContent = m === 'new' ? (usingAI() ? 'AI is on, so this message will be sent to Groq. Turn it off for confidential text.' : 'The review runs in your browser. ' + (window.BriefSync && window.BriefSync.on ? 'Projects are saved on your BriefReady server.' : 'Nothing is sent anywhere.')) : 'BriefReady can miss or misread things, so read the client’s message too.';
  }
  function start(text) {
    const p = project(text);
    p.events.push({ at: Date.now(), text: 'Request reviewed' });
    store.projects.unshift(p);
    store.current = p.id;
    tab = '';
    document.querySelector('[name=mode][value=ask]').checked = true;
    $('text').value = '';
    say('');
    render();
    App.show('review');
    showBrief(innerWidth > 1180);
    $('scroll').scrollTop = 0;
    $('app').classList.add('fresh');                      // plays the highlighter once, then stays still
    clearTimeout(freshTimer);
    freshTimer = setTimeout(() => $('app').classList.remove('fresh'), 3200);
    $('lead').focus({ preventScroll: true });
    if (usingAI()) aiCheck(true);
  }
  function submit(preset) {
    const text = preset || $('text').value, m = mode();
    if (pending) { say('Wait for the current answer to finish.'); return; }
    if (!/[\p{L}\d]/u.test(text)) { say(m === 'ask' ? 'Type a question first.' : 'Paste a message first.'); $('text').focus(); return; }
    say('');
    if (m === 'new') { start(text); return; }
    const p = cur(), clear = () => { if (!preset) { $('text').value = ''; grow($('text')); } };
    if (m === 'update') { clear(); push({ type: 'update', text, diff: E.compare(E.analyse(p.text), E.analyse(text)) }); return; }
    if (m === 'reply') {
      const qs = questions();
      if (!usingAI()) { clear(); push({ type: 'reply', text, matches: G.numberedAnswers(text, p.asked.length ? p.asked : shownQuestions().map(q => q.id)) }); return; }
      clear();
      withAI({ who: 'Client’s reply', text, client: true, label: 'Matching the reply to your questions' }, 'reply', { reply: text, questions: qs.map(q => ({ id: q.id, text: q.text })) }, d => {
        const r = G.checkAnswers(text, qs, d.answers);
        push({ type: 'reply', text, matches: r.answers, rejected: r.rejected, ai: true });
      });
      return;
    }
    if (text.length > 4000) { say('Keep questions under 4,000 characters. To add a client message, choose “Client’s reply” or “Updated request”.'); return; }
    clear();
    if (!usingAI()) { push({ type: 'ask', text, answer: Local.answer(text, result, p) }); return; }
    const turns = p.log.filter(e => e.type === 'ask').flatMap(e => [e.text, e.answer.slice(0, 4000)]).concat(text).slice(-19);
    withAI({ who: 'You', text, label: 'Thinking' }, 'chat', { message: p.text, found: found(), questions: questions().map(q => ({ text: q.text, answer: p.answers[q.id] || '' })), turns },
      d => push({ type: 'ask', text, answer: String(d.reply || '').trim().slice(0, 4000) || 'I have no answer to that.', ai: true }));
  }

  /* ---------- AI: optional, and checked by guard.js ---------- */
  const found = () => live().filter(f => f.quote).map(f => ({ label: f.label, status: f.status, quote: f.quote, reason: f.reason }));
  async function withAI(wait, task, body, done) {
    if (pending) return;
    const id = store.current, text = cur().text;
    pending = Object.assign({ id }, wait);
    renderLog();
    if (wait.quiet) $('lead-row').classList.add('reading'); else $('log').lastElementChild.scrollIntoView({ block: 'nearest' });
    let data, error;
    try {
      const r = await fetch('/api/' + task, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      data = await r.json().catch(() => ({}));
      if (!r.ok) error = data.error || 'Something went wrong. Try again.';
    } catch (e) { error = 'The BriefReady server could not be reached.'; }
    pending = null;
    if ($('lead-row')) $('lead-row').classList.remove('reading');
    if (store.current !== id || !cur() || cur().text !== text) { if (cur()) renderLog(); if (!wait.quiet) toast('The project changed, so the AI answer was dropped.'); return; }
    if (!error) { done(data); return; }
    renderLog();
    say(error);
    if (wait.text && !$('text').value) $('text').value = wait.text;       // give the typed text back
  }
  /* quiet: started by itself after a review, so it must not move the page or the focus. */
  function aiCheck(quiet) {
    withAI({ quiet, label: 'Reading the message for anything missed' }, 'find', { message: cur().text, found: found() }, d => {
      const r = G.checkFindings(result, d.findings);
      cur().suggestions = r.suggestions;
      if (r.suggestions.length && !quiet) tab = 'suggested';
      render();
      if (r.suggestions.length) play($('tab-suggested'), 'bump');
      toast((r.suggestions.length ? plural(r.suggestions.length, 'AI suggestion') + ' to check.' : 'AI found nothing to add.') + (r.rejected ? ' ' + plural(r.rejected, 'more was', 'more were') + ' thrown away for a quote that is not in the message.' : ''));
      if (!quiet) $('points').scrollIntoView({ block: 'center' });
    });
  }

  function download(file, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type: (type || 'text/plain') + ';charset=utf-8' }));
    const a = el('a', { href: url, download: file });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------- questions in another language ---------- */
  const LANGS = ['Arabic', 'Bengali', 'Chinese (Simplified)', 'Dutch', 'French', 'German', 'Hindi', 'Indonesian', 'Italian', 'Japanese', 'Kannada', 'Korean', 'Marathi', 'Polish', 'Portuguese', 'Russian', 'Spanish', 'Swahili', 'Tamil', 'Telugu', 'Turkish', 'Urdu', 'Vietnamese'];
  let translated = '', translating = false, langList = [];
  function openLang() {
    langList = shownQuestions().filter(q => !answered(q)).slice(0, 11);
    if (!langList.length) { toast('All of these questions have answers.'); return; }
    translated = ''; $('lang-out').hidden = $('lang-copy').hidden = true;
    $('lang-status').textContent = plural(langList.length, 'question') + ' will be sent to Groq.';
    $('lang').showModal();
  }
  async function translate() {
    if (translating) return;
    const items = ['Thanks for your message. Before work starts, please could you answer these questions?', ...langList.map(q => q.text)], language = $('lang-pick').value;
    translating = true; $('lang-go').setAttribute('aria-disabled', 'true'); $('lang-status').textContent = 'Translating…';
    $('lang-out').hidden = $('lang-copy').hidden = true;
    try {
      const r = await fetch('/api/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language, items }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Something went wrong. Try again.');
      const check = G.checkTranslation(items, d.items);
      if (!check) throw new Error('The translation came back incomplete. Try again.');
      translated = d.items[0] + '\n\n' + d.items.slice(1).map((t, i) => (i + 1) + '. ' + t).join('\n') + '\n';
      $('lang-out').replaceChildren(...d.items.map((t, i) => el('p', { dir: 'auto', className: check.includes(i) ? 'flag' : '', textContent: (i ? i + '. ' : '') + t })));
      $('lang-out').hidden = $('lang-copy').hidden = false;
      $('lang-status').textContent = (check.length ? 'Check the marked lines: a number or a quote changed. ' : '') + 'AI translation. Ask someone who speaks ' + language + ' to read it before you send it.';
    } catch (e) { $('lang-status').textContent = e instanceof TypeError ? 'The BriefReady server could not be reached.' : e.message; }
    translating = false; $('lang-go').removeAttribute('aria-disabled');
  }
  $('lang-pick').replaceChildren(...LANGS.map(l => el('option', { value: l, textContent: l })));
  $('lang-go').addEventListener('click', translate);
  $('lang-close').addEventListener('click', () => $('lang').close());
  $('lang-copy').addEventListener('click', () => { const p = cur(); p.asked = langList.map(q => q.id); record(plural(langList.length, 'question') + ' copied in ' + $('lang-pick').value); save(); copy(translated, 'Translation copied.'); $('lang').close(); render(); });

  /* ---------- events ---------- */
  const closeSide = () => $('side').classList.remove('open');
  $('composer').addEventListener('submit', e => { e.preventDefault(); submit(); });
  $('text').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); submit(); }
  });
  $('text').addEventListener('input', () => { grow($('text')); say($('text').value.length >= E.MAX_CHARS ? 'That is the 20,000 character limit. Anything after it was cut off.' : ''); });
  document.addEventListener('input', () => $('toast').replaceChildren());  // an old Undo must not erase new typing
  $('modes').addEventListener('change', () => { say(''); renderComposer(); });
  $('ai').addEventListener('change', e => { setAI(e.target.checked); });
  const openSide = () => { $('side').classList.add('open'); $('side-close').focus(); };
  const fresh = () => { store.current = null; closeSide(); say(''); render(); App.show('review'); $('text').focus(); };
  $('new').addEventListener('click', fresh);
  $('side-open').addEventListener('click', openSide);
  $('hub').addEventListener('click', e => { if (e.target.id !== 'hub-menu') closeSide(); });
  $('side-close').addEventListener('click', () => { closeSide(); (App.current && $('app').dataset.view === 'review' ? $('side-open') : $('hub-menu')).focus(); });
  $('main').addEventListener('click', e => { if (e.target.id !== 'side-open') closeSide(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || $('team').open) return;
    if ($('side').classList.contains('open')) { closeSide(); $('side-open').focus(); }
    else if (!$('panel').hidden && innerWidth <= 1180) { showBrief(false); $('brief-toggle').focus(); }
  });
  [['p-client', 'client', 'Client'], ['p-owner', 'owner', 'Owner']].forEach(([id, key, label]) => $(id).addEventListener('change', e => { cur()[key] = e.target.value.trim(); record(label + ' set to ' + (cur()[key] || 'nobody')); render(); }));
  function setBook(id) { const p = cur(), before = snapshot(), b = M.book(id); p.book = id; record(b ? b.name + ' playbook applied' : 'Playbook removed'); render(); toast(b ? b.questions.length + ' questions added from the ' + b.name + ' playbook.' : 'Playbook removed.', before); }
  $('p-book').replaceChildren(el('option', { value: '', textContent: 'None' }), ...window.BriefPlaybooks.map(b => el('option', { value: b.id, textContent: b.name })));
  $('p-book').addEventListener('change', e => setBook(e.target.value));
  $('brief-toggle').addEventListener('click', () => showBrief($('panel').hidden));
  $('panel-close').addEventListener('click', () => { showBrief(false); $('brief-toggle').focus(); });
  $('brief-title').addEventListener('input', e => { cur().title = e.target.value; save(); $('title').textContent = name(cur()); renderSide(); });
  $('copy-brief').addEventListener('click', () => { copy(fullBrief(), 'Brief copied.'); shared('copied'); });
  $('print').addEventListener('click', () => { fillPaper(); shared('printed'); window.print(); });
  window.addEventListener('beforeprint', fillPaper);
  $('download').addEventListener('click', () => {
    const file = briefTitle().toLowerCase().replace(/[^\p{L}\d]+/gu, '-').replace(/^-|-$/g, '') || 'project-brief';
    download(file + '.txt', fullBrief()); shared('downloaded');
  });
  const editTeam = () => { $('team-words').value = team.words.join('\n'); $('team-questions').value = team.questions.join('\n'); $('team').showModal(); };
  $('team-cancel').addEventListener('click', () => $('team').close());
  $('team-save').addEventListener('click', () => {
    const lines = id => $(id).value.split('\n').map(x => x.trim()).filter(Boolean);
    const words = lines('team-words'), qs = lines('team-questions');
    team = cleanTeam({ words: words.slice(0, E.MAX_WORDS), questions: qs.slice(0, E.MAX_OWN) });
    let saved = true;
    try { localStorage.setItem(TEAM, JSON.stringify(team)); } catch (e) { saved = false; }
    $('team').close(); render();
    toast(words.length > E.MAX_WORDS || qs.length > E.MAX_OWN ? 'Saved the first ' + E.MAX_WORDS + ' words and ' + E.MAX_OWN + ' questions.' : saved ? 'Team checks saved.' : 'Used for now, but this browser would not save them.');
  });

  const App = window.BriefApp = {
    el, btn, $, plural, toast, play, download, start, fresh, openSide, closeSide, editTeam, setBook, copy, record, render, snapshot, hooks: [], saved: [], show() {},
    open: openProject,
    get store() { return store; }, get team() { return team; }, get current() { return cur(); }, get aiReady() { return aiReady; }, get aiOn() { return usingAI(); }, setAI, get keep() { return keep; }, get motion() { return !calm(); },
    setMotion(on) { chosen = on; try { localStorage.setItem(MOTION, JSON.stringify(on)); } catch (e) { /* applies until the page closes */ } applyMotion(); },
    setKeep(on) { keep = on; save(); toast(on ? 'Projects will stay in this browser until you delete them.' : 'Projects will be removed when you close this tab.'); },
    setTeam(t) { team = cleanTeam(t); try { localStorage.setItem(TEAM, JSON.stringify(team)); } catch (e) { /* used until the page closes */ } render(); },
    trySample() { start(SAMPLES[1][1]); },
    add(list, message) { const before = snapshot(); store.projects = list.concat(store.projects); render(); toast(message, before); },
    drop(test, message) { const before = snapshot(); store.projects = store.projects.filter(p => !test(p)); render(); toast(message, before); }
  };
  render();
  if (cur()) showBrief(innerWidth > 1180);
  if (location.protocol !== 'file:') fetch('/api/status').then(r => r.ok ? r.json() : {}).then(d => { aiReady = d.ai === true; renderComposer(); if (cur()) renderReview(); App.hooks.forEach(fn => fn()); }).catch(() => {});
})();
