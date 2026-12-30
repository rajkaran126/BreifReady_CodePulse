/* Saving on the server, and sharing one workspace between devices and teammates.
   Off until the user turns it on. Never overwrites: if two people change one project, both versions are kept. */
(function () {
  'use strict';
  const A = window.BriefApp, M = window.BriefMetrics;
  const { el, btn, $, plural } = A;
  const KEY = 'briefready-server', META = 'briefready-sync', EVERY = 20000;
  const read = (box, k) => { try { return JSON.parse(box.getItem(k)); } catch (e) { return null; } };
  const write = (box, k, v) => { try { if (v) box.setItem(k, JSON.stringify(v)); else box.removeItem(k); } catch (e) { /* storage blocked: works until the tab closes */ } };
  let conn = read(localStorage, KEY);                                  // { code, sync }
  if (conn && !/^[\w-]{20,100}$/.test(conn.code || '')) conn = null;
  const fresh = () => ({ seq: 0, projects: {}, teamRev: 0, teamHash: '' });
  let meta = fresh();
  { const m = read(A.keep ? localStorage : sessionStorage, META); if (conn && m && m.code === conn.code) meta = Object.assign(fresh(), m); }
  let available = false, busy = false, again = false, timer, status = '';

  function saveMeta() { const m = conn && Object.assign({ code: conn.code }, meta); write(A.keep ? localStorage : sessionStorage, META, m); write(A.keep ? sessionStorage : localStorage, META, null); }
  function hash(v) { let a = 0xdeadbeef, b = 0x41c6ce57; for (const c of JSON.stringify(v)) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
  const print = p => hash(Object.assign({}, p, { suggestions: [] }));
  const clean = (data, id) => { const list = M.restore({ app: 'briefready', projects: [data] }); return list && list[0] ? Object.assign(list[0], { id }) : null; };

  async function call(path, body, code) {
    let r;
    try { r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + (code || (conn && conn.code) || '') }, body && { 'Content-Type': 'application/json' }), body: body && JSON.stringify(body) }); }
    catch (e) { throw Object.assign(new Error('The BriefReady server could not be reached.'), { offline: true }); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Try again.'), { status: r.status, current: d.current });
    return d;
  }

  /* ---------- pull: bring in what others changed ---------- */
  function takeProjects(list) {
    const store = A.store;
    let changed = false;
    for (const item of list) {
      const known = meta.projects[item.id];
      if (known && known.rev === item.rev) continue;                   // our own save, coming back
      const i = store.projects.findIndex(p => p.id === item.id), mine = store.projects[i];
      const untouched = mine && known && print(mine) === known.h;
      if (!item.data) {
        if (untouched) { store.projects.splice(i, 1); if (store.current === item.id) store.current = null; changed = true; }
        meta.projects[item.id] = { rev: item.rev, h: '' };             // changed here meanwhile: it will be saved again
        continue;
      }
      const theirs = clean(item.data, item.id);
      if (!theirs) continue;
      meta.projects[item.id] = { rev: item.rev, h: print(theirs) };
      if (!mine) { store.projects.push(theirs); changed = true; continue; }
      if (print(clean(mine, item.id) || mine) === print(theirs)) { meta.projects[item.id].h = print(mine); continue; }   // same result reached on both sides
      store.projects[i] = theirs; changed = true;
      if (!untouched) {
        const copy = Object.assign({}, mine, { id: M.blank('x').id, title: (M.name(mine) + ' (your copy)').slice(0, 120), links: {} });
        store.projects.splice(i + 1, 0, copy);
        A.toast('Someone else changed “' + M.name(theirs) + '” too. Your version was kept as a copy.');
      }
    }
    return changed;
  }
  function takeTeam(d) {
    if (d.teamRev <= meta.teamRev || !d.team) return;
    const mine = A.team, same = hash(mine) === meta.teamHash || (!mine.words.length && !mine.questions.length);
    const join = k => [...new Set(d.team[k].concat(same ? [] : mine[k]))].slice(0, k === 'words' ? 50 : 5);
    meta.teamRev = d.teamRev; meta.teamHash = hash(d.team);
    A.setTeam({ words: join('words'), questions: join('questions') });
  }

  /* ---------- push: save what changed here ---------- */
  async function push() {
    for (const p of A.store.projects.slice()) {
      const h = print(p), known = meta.projects[p.id];
      if (p.sample || (known && known.h === h)) continue;
      const r = await call('ws/project', { id: p.id, data: Object.assign({}, p, { suggestions: [] }), base: known ? known.rev : 0 }).catch(clash);
      if (r) meta.projects[p.id] = { rev: r.rev, h };
    }
    const here = new Set(A.store.projects.map(p => p.id));
    for (const [id, known] of Object.entries(meta.projects)) {
      if (here.has(id) || !known.h) continue;
      const r = await call('ws/project', { id, data: null, base: known.rev }).catch(clash);
      if (r) meta.projects[id] = { rev: r.rev, h: '' };
    }
    const t = hash(A.team);
    if (t !== meta.teamHash && (meta.teamRev || A.team.words.length || A.team.questions.length)) {
      const r = await call('ws/team', { words: A.team.words, questions: A.team.questions, base: meta.teamRev }).catch(clash);
      if (r) { meta.teamRev = r.rev; meta.teamHash = t; }
    }
  }
  function clash(e) { if (e.status !== 409) throw e; again = true; return null; }     // the next pull sorts it out

  /* Redrawing the page would interrupt someone who is typing in it. The message box is safe. */
  const typing = () => { const a = document.activeElement; return !!a && a.id !== 'text' && /^(?:TEXTAREA|INPUT|SELECT)$/.test(a.tagName) && !/^(?:checkbox|radio)$/.test(a.type) || !!document.querySelector('dialog[open]'); };

  async function tick() {
    if (!conn || !available) return;
    if (busy) { again = true; return; }
    busy = true; clearTimeout(timer); again = false;
    try {
      if (!typing()) {
        const d = await call('ws/changes?since=' + meta.seq);
        if (!typing()) {
          let changed = false;
          if (conn.sync) { takeTeam(d); changed = takeProjects(d.projects); meta.seq = d.seq; }
          if (window.BriefLinks) changed = window.BriefLinks.receive(d.links) || changed;
          saveMeta();
          if (changed) A.render();
        }
      }
      if (conn.sync) { await push(); saveMeta(); }
      status = conn.sync ? 'Saved on the server at ' + new Date().toLocaleTimeString(undefined, { timeStyle: 'short' }) : '';
    } catch (e) {
      saveMeta();
      if (e.status === 401) { leave(); A.toast('This shared workspace no longer exists on the server. Your projects are still here.'); }
      else status = e.offline ? 'Not saved: the server cannot be reached. Trying again soon.' : 'Not saved: ' + e.message;
    }
    busy = false; showStatus();
    timer = setTimeout(tick, again ? 400 : EVERY);
  }
  const soon = () => { if (!conn) return; clearTimeout(timer); timer = setTimeout(tick, 1000); };

  /* ---------- turning it on and off ---------- */
  function leave() { conn = null; meta = fresh(); status = ''; write(localStorage, KEY, null); saveMeta(); clearTimeout(timer); showStatus(); A.render(); }
  function connect(code, sync) { conn = { code, sync }; meta = fresh(); write(localStorage, KEY, conn); saveMeta(); A.render(); return tick(); }
  /* A client link needs a place on the server, but not the user's whole workspace. */
  async function ensure() { if (!conn) await connect((await call('ws', {})).code, false); return conn; }

  function ask(title, lines, action) {
    return new Promise(done => {
      const d = el('dialog', { 'aria-label': title }, el('h2', { textContent: title }), ...lines.map(t => el('p', { textContent: t })), el('div', { className: 'row' }, btn(action, 'solid', () => { d.returnValue = 'yes'; d.close('yes'); }), btn('Cancel', 'ghost', () => d.close(''))));
      d.addEventListener('close', () => { d.remove(); done(d.returnValue === 'yes'); });
      document.body.append(d); d.showModal();
    });
  }
  async function turnOn() {
    if (!await ask('Save projects on the server?', ['Your projects, including client messages, will be stored on this BriefReady server. You can then open them on another device and share them with your team.', 'Anyone with your team link can read and change them. Sample projects are not saved. You can delete everything from the server at any time.'], 'Save on the server')) return;
    try { if (conn) { conn.sync = true; write(localStorage, KEY, conn); A.render(); await tick(); } else await connect((await call('ws', {})).code, true); A.toast('Your projects are now saved on the server.'); }
    catch (e) { A.toast(e.message); }
  }
  async function removeAll() {
    if (!await ask('Delete everything from the server?', ['This erases the saved projects, the shared team checks and all client links for everyone in this workspace. It cannot be undone.', 'The projects on this device stay here.'], 'Delete from the server')) return;
    try { await call('ws/delete', {}); leave(); A.store.projects.forEach(p => { p.links = {}; }); A.render(); A.toast('Everything was deleted from the server.'); } catch (e) { A.toast(e.message); }
  }
  const invite = () => location.origin + '/#join=' + conn.code;

  /* The Settings card. */
  function tile() {
    const on = conn && conn.sync;
    return el('section', { className: 'tile' }, el('h2', { textContent: 'Save and share' }),
      !available ? el('p', { textContent: 'This copy of BriefReady cannot save on a server. Projects stay in this browser.' })
        : on ? [el('p', { textContent: 'Projects and team checks are saved on the server. Anyone who opens your team link sees the same workspace.' }), el('p', { className: 'small', id: 'sync-tile', textContent: status || 'Saving…' }),
          el('div', { className: 'row' }, btn('Copy team link', 'solid', () => A.copy(invite(), 'Team link copied. Only share it with people you trust.')), btn('Stop on this device', '', () => { leave(); A.toast('This device no longer saves to the server. The saved copy stays there.'); }), btn('Delete from the server', '', removeAll))]
          : [el('p', { textContent: 'Open your projects on another device, and work on them with your team. It is off, so projects stay in this browser.' }), btn('Save on the server', 'solid', turnOn)]);
  }
  const side = el('p', { className: 'small sync-side', role: 'status' });
  $('side').append(side);
  function showStatus() { side.textContent = status; if ($('sync-tile')) $('sync-tile').textContent = status; }

  window.BriefSync = { call, ensure, tile, tick, soon, hash, ask, get available() { return available; }, get on() { return !!(conn && conn.sync); } };

  /* ---------- wiring ---------- */
  const join = /^#join=([\w-]{20,100})$/.exec(location.hash);
  if (join) history.replaceState(null, '', location.pathname);         // keep the code out of the address bar and history
  A.saved.push(soon);
  document.addEventListener('visibilitychange', () => { if (conn) tick(); });
  if (location.protocol !== 'file:') fetch('/api/ws').then(r => { available = r.ok; }).catch(() => {}).then(async () => {
    A.render();
    if (join && available && (!conn || conn.code !== join[1] || !conn.sync)) {
      const n = A.store.projects.filter(p => !p.sample).length;
      const yes = await ask('Join this shared workspace?', ['You will see its projects and team checks, and your changes will be saved for everyone in it.'].concat(n ? 'The ' + plural(n, 'project') + ' already on this device will be shared with it too.' : [], conn && conn.sync ? 'This device will leave the workspace it uses now.' : []), 'Join workspace');
      if (yes) { await connect(join[1], true); if (conn) A.toast('You joined the shared workspace.'); return; }
    }
    tick();
  });
})();
