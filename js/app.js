/* BriefReady interface: state, saving, shared helpers, side menu and message box.
   The three parts of the screen live in review.js, conversation.js and brief.js.
   Client and AI text goes in through textContent or .value, never as HTML. */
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
  let taking = false;                                     // showing what another tab saved, so there is nothing to write back
  function save() {
    if (!taking) try {
      if (keep) { localStorage.setItem(STORE, JSON.stringify(store)); sessionStorage.removeItem(STORE); }
      else { sessionStorage.setItem(STORE, JSON.stringify(store)); localStorage.removeItem(STORE); }
    } catch (e) { say('This browser could not save your projects. Copy the brief before you close the tab.'); }
    App.saved.forEach(fn => fn());
  }
  /* Kept projects are shared by every tab of this browser. Without this, the last tab to save would erase what the others added. */
  window.addEventListener('storage', e => {
    if (!keep || e.key !== STORE || !e.newValue) return;
    const now = load(local, STORE);
    if (!now || !Array.isArray(now.projects)) return;
    store = { projects: now.projects.map(p => Object.assign(M.blank(p.text), p)), current: now.projects.some(p => p.id === store.current) ? store.current : null };
    taking = true;
    try { render(); } finally { taking = false; }
  });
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
    const dock = document.querySelector('.dock').getBoundingClientRect(), covered = !$('panel').hidden && innerWidth <= 1180;
    $('toast').style.bottom = dock.height && cur() && !covered ? innerHeight - dock.top + 8 + 'px' : '';      // never on top of the message box and its buttons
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
  const grow = t => { if (!CSS.supports('field-sizing', 'content')) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; } };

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

  function download(file, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type: (type || 'text/plain') + (typeof text === 'string' ? ';charset=utf-8' : '') }));
    const a = el('a', { href: url, download: file });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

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

  /* ---------- the parts of the screen ----------
     review.js, conversation.js and brief.js each get X: the state, live, plus the helpers above.
     They call each other through X too, so none of them depends on the order they load in. */
  const X = {
    E, G, Local, M, NAMES, $, el, btn, play, face, talk, plural, quoted, say, toast, copy, download, calm, grow,
    record, snapshot, save, cur, name, live, questions, answered, shownQuestions, usingAI, setAI, render, renderSide, renderComposer, mode, start,
    get store() { return store; }, set store(v) { store = v; }, get result() { return result; }, get team() { return team; },
    get tab() { return tab; }, set tab(v) { tab = v; }, get pending() { return pending; }, set pending(v) { pending = v; },
    get aiReady() { return aiReady; }, get aiOn() { return aiOn; }, get aiChoice() { return aiChoice; }
  };
  for (const part of ['review', 'conversation', 'brief']) Object.assign(X, window.BriefParts[part](X));
  const { renderReview, aiCheck, renderLog, submit, renderBrief, showBrief, setBook } = X;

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
