/* Workspace screens: overview, projects, playbooks and settings. Everything shown is worked out by metrics.js. */
(function () {
  'use strict';
  const A = window.BriefApp, M = window.BriefMetrics, BOOKS = window.BriefPlaybooks;
  const { el, btn, $, plural } = A;
  const VIEWS = { home: 'Overview', projects: 'Projects', playbooks: 'Playbooks', settings: 'Settings', ai: 'AI health', review: 'Review' };
  let view = 'home', search = '', stage = '', owner = '', place = 'active', sort = null, down = false;

  const infos = () => A.store.projects.map(p => M.info(p, A.team));
  const when = d => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const inDays = n => n < 0 ? plural(-n, 'day') + ' overdue' : n === 0 ? 'today' : 'in ' + plural(n, 'day');
  const chip = s => el('span', { className: 'stage s' + M.STAGES.indexOf(s), textContent: s });
  const sample = i => i.sample ? el('span', { className: 'tag', textContent: 'Sample' }) : null;
  const opener = (i, className) => btn(i.name, className || 'plain', () => A.open(i.id));
  const save = (name, text, type) => A.download(name, text, type);

  /* ---------- views ---------- */
  function show(v, focus) {
    view = Object.hasOwn(VIEWS, v) ? v : 'home';
    $('app').dataset.view = view;
    document.querySelectorAll('[data-go]').forEach(b => { if (b.dataset.go === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
    document.title = VIEWS[view] + ' · BriefReady';
    render();
    if (view !== 'review') { $('hub').scrollTop = 0; A.play($('hub-in'), 'rise'); if (focus) $('hub-h').focus({ preventScroll: true }); }
  }
  function render() {
    if (view === 'review') return;
    $('hub-h').textContent = VIEWS[view];
    $('hub-in').replaceChildren(...[].concat({ home, projects, playbooks, settings, ai: () => window.BriefAI.page() }[view]()).filter(Boolean));
  }

  /* ---------- overview ---------- */
  function bars(rows, max, unit) {
    return el('ul', { className: 'bars' }, rows.map(r => {
      const fill = el('span', { className: 'fill' });
      fill.style.setProperty('--w', (max ? r.n / max * 100 : 0) + '%');
      return el('li', { title: r.label + ': ' + unit(r) }, el('div', { className: 'bar-label' }, r.click ? btn(r.label, 'plain', r.click) : el('span', { textContent: r.label }), el('span', { textContent: unit(r) })), el('span', { className: 'track', 'aria-hidden': 'true' }, fill));
    }));
  }
  function home() {
    const list = infos().filter(i => !i.project.archived), now = new Date(), o = M.overview(list, now), todo = M.attention(list, now), typed = $('home-text') ? $('home-text').value : '';
    const box = el('textarea', { id: 'home-text', rows: 3, maxLength: 20000, placeholder: 'Paste the client’s email or chat message', 'aria-label': 'Client’s message', value: typed });
    const go = () => { if (/[\p{L}\d]/u.test(box.value)) A.start(box.value); else { box.focus(); A.toast('Paste a message first.'); } };
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
    const banner = el('section', { className: 'banner' },
      el('div', {}, el('h2', { textContent: 'Every client request, turned into a brief you can both agree on' }), el('p', { textContent: 'One workspace for every request: what is confirmed, what is missing, who owns it and who approved it.' })),
      el('div', { className: 'intake' }, box, el('div', { className: 'row' }, btn('Review request', 'send', go), btn('Try a sample request', 'ghost', A.trySample)),
      A.aiReady ? el('p', { className: 'small ai-line' }, A.aiOn ? 'AI is on, so the message is sent to Groq.' : 'AI is off.' + (window.BriefSync && window.BriefSync.on ? '' : ' Nothing is sent.'), btn(A.aiOn ? 'Turn off' : 'Turn on', 'text', () => { const typed = $('home-text').value; A.setAI(!A.aiOn); $('home-text').value = typed; }, A.aiOn ? 'Turn AI off' : 'Turn AI on. Messages will be sent to Groq')) : null));
    if (!A.store.projects.length) return [banner, el('section', { className: 'tile start' },
      el('h2', { textContent: 'See it with a full portfolio' }),
      el('p', { textContent: 'Load six made-up projects from different kinds of company. They are marked as samples, and you can remove them in one click.' }),
      btn('Load sample workspace', 'solid', () => A.add(M.samples(new Date()), 'Sample workspace loaded.')))];

    const pct = o.total ? Math.round(o.done / o.total * 100) : 100;
    const kpi = (n, label, note) => el('li', {}, el('strong', { textContent: String(n) }), el('span', { textContent: label }), el('small', { textContent: note }));
    const near = list.slice().sort((a, b) => b.done / (b.total || 1) - a.done / (a.total || 1)).slice(0, 8);
    const acts = A.store.projects.filter(p => !p.archived).flatMap(p => p.events.map(e => ({ at: e.at, text: e.text, p }))).sort((a, b) => b.at - a.at).slice(0, 6);
    return [banner,
      list.some(i => i.sample) ? el('p', { className: 'note-bar' }, 'These figures include made-up sample projects.', btn('Remove samples', 'text', () => A.drop(p => p.sample, 'Samples removed.'))) : null,
      todo.length ? el('section', { className: 'attention', 'aria-labelledby': 'todo-h' }, el('h2', { id: 'todo-h', textContent: 'Needs attention' }), el('ul', {}, todo.slice(0, 6).map(x => el('li', {}, btn(x.name, 'plain', () => A.open(x.id)), el('span', { textContent: x.text }))), todo.length > 6 ? el('li', { textContent: 'and ' + (todo.length - 6) + ' more' }) : null)) : null,
      el('ul', { className: 'kpis' },
        kpi(o.projects, o.projects === 1 ? 'project' : 'projects', o.agreed + ' agreed'),
        kpi(o.open, 'open points', 'across all projects'),
        kpi(pct + '%', 'points answered', o.done + ' of ' + o.total),
        kpi(o.soon, 'due in 30 days', o.late ? o.late + ' overdue' : 'none overdue')),
      el('div', { className: 'tiles' },
        el('section', { className: 'tile' }, el('h2', { textContent: 'Closest to agreement' }), el('p', { className: 'small', textContent: 'Points answered in each project' }),
          bars(near.map(i => ({ label: i.name, n: i.total ? i.done / i.total : 1, i, click: () => A.open(i.id) })), 1, r => r.i.done + ' of ' + r.i.total)),
        el('section', { className: 'tile' }, el('h2', { textContent: 'What clients leave open most' }), el('p', { className: 'small', textContent: 'Projects where the point is still unanswered' }),
          o.gaps.length ? bars(o.gaps.slice(0, 8).map(g => ({ label: g.label, n: g.n })), o.projects, r => r.n + ' of ' + o.projects) : el('p', { textContent: 'Nothing is open.' })),
        el('section', { className: 'tile' }, el('h2', { textContent: 'Next deadlines' }), el('p', { className: 'small', textContent: 'Only dates the client confirmed in full' }),
          o.upcoming.length ? el('ul', { className: 'plain-list' }, o.upcoming.slice(0, 6).map(i => el('li', {}, el('div', {}, opener(i), el('small', { textContent: i.client || 'No client set' })), el('div', { className: i.days < 0 ? 'late' : '' }, when(i.due), el('small', { textContent: inDays(i.days) }))))) : el('p', { textContent: 'No confirmed dates yet.' })),
        el('section', { className: 'tile' }, el('h2', { textContent: 'Recent activity' }), el('p', { className: 'small', textContent: 'From each project’s history' }),
          acts.length ? el('ul', { className: 'plain-list' }, acts.map(a => el('li', {}, el('div', {}, btn(M.name(a.p), 'plain', () => A.open(a.p.id)), el('small', { textContent: a.text })), el('small', { textContent: when(new Date(a.at)) })))) : el('p', { textContent: 'Nothing yet.' })))];
  }

  /* ---------- projects ---------- */
  function projects() {
    const all = infos();
    if (!all.length) return el('section', { className: 'tile start' }, el('h2', { textContent: 'No projects yet' }), el('p', { textContent: 'Review a client request and it appears here.' }), el('div', { className: 'row' }, btn('New project', 'solid', A.fresh), btn('Load sample workspace', '', () => A.add(M.samples(new Date()), 'Sample workspace loaded.'))));
    const body = el('tbody'), count = el('p', { className: 'small', role: 'status' });
    const match = i => (place === 'all' || !!i.project.archived === (place === 'archived')) && (!stage || i.stage === stage) && (!owner || (owner === '-' ? !i.owner : i.owner === owner)) && (!search || [i.name, i.client, i.owner, i.project.text].join(' ').toLowerCase().includes(search.toLowerCase()));
    const heads = [['name', 'Project'], ['client', 'Client'], ['owner', 'Owner'], ['stage', 'Stage'], ['done', 'Answered'], ['due', 'Deadline']].map(([k, t]) => [k, el('th', { scope: 'col' }, el('button', { type: 'button', className: 'th', click: () => { if (sort === k) { if (down) sort = null; down = !down; } else { sort = k; down = false; } fill(); } }, t, el('span', { 'aria-hidden': 'true' })))]);
    const fill = () => {
      const rows = sort ? M.sortBy(all.filter(match), sort, down) : all.filter(match);
      count.textContent = rows.length === all.length ? plural(all.length, 'project') : rows.length + ' of ' + plural(all.length, 'project');
      heads.forEach(([k, th]) => th.setAttribute('aria-sort', sort !== k ? 'none' : down ? 'descending' : 'ascending'));
      heads.forEach(([k, th]) => { th.firstChild.lastChild.textContent = sort !== k ? '' : down ? ' ↓' : ' ↑'; });
      body.replaceChildren(...rows.map(i => el('tr', {}, el('td', { 'data-l': 'Project' }, opener(i), sample(i)), el('td', { 'data-l': 'Client', textContent: i.client || '–' }), el('td', { 'data-l': 'Owner', textContent: i.owner || '–' }), el('td', { 'data-l': 'Stage' }, chip(i.stage)), el('td', { 'data-l': 'Answered', className: 'num', textContent: i.done + ' of ' + i.total }), el('td', { 'data-l': 'Deadline', textContent: i.due ? when(i.due) : 'Not confirmed' }), el('td', { 'data-l': 'Actions', className: 'acts' }, el('span', {}, btn('Copy', 'text', () => A.add([M.duplicate(i.project)], 'Project copied.'), 'Copy ' + i.name), btn(i.project.archived ? 'Restore' : 'Archive', 'text', () => { const b = A.snapshot(); i.project.archived = !i.project.archived; A.record(i.project.archived ? 'Archived' : 'Restored from archive', i.project); A.render(); A.toast(i.project.archived ? 'Project archived.' : 'Project restored.', b); }, (i.project.archived ? 'Restore ' : 'Archive ') + i.name))))));
      if (!rows.length) body.append(el('tr', {}, el('td', { colSpan: 7, textContent: 'No projects match.' })));
    };
    const pick = (label, value, options, set) => { const s = el('select', { 'aria-label': label }, options.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = options.some(o => o[0] === value) ? value : ''; if (s.value !== value) set(''); s.addEventListener('change', () => { set(s.value); fill(); }); return s; };
    const find = el('input', { type: 'search', value: search, placeholder: 'Search projects', 'aria-label': 'Search projects' });
    find.addEventListener('input', () => { search = find.value; fill(); });
    const owners = [...new Set(all.map(i => i.owner).filter(Boolean))].sort();
    const bar = el('div', { className: 'filters' }, find,
      pick('Show', place, [['active', 'Active'], ['archived', 'Archived'], ['all', 'All projects']], v => { place = v || 'active'; }),
      pick('Stage', stage, [['', 'Every stage'], ...M.STAGES.map(s => [s, s])], v => { stage = v; }),
      pick('Owner', owner, [['', 'Every owner'], ...owners.map(o => [o, o]), ['-', 'No owner']], v => { owner = v; }),
      btn('Export list (CSV)', '', () => save('briefready-projects.csv', '\uFEFF' + M.csv(all.filter(match)), 'text/csv')));
    fill();
    return [bar, count, el('div', { className: 'tile table' }, el('table', {}, el('thead', {}, el('tr', {}, heads.map(h => h[1]), el('th', { scope: 'col' }, el('span', { className: 'hide', textContent: 'Actions' })))), body))];
  }

  /* ---------- playbooks ---------- */
  function playbooks() {
    const p = A.current;
    return [el('p', { className: 'intro', textContent: 'Standard questions for ten kinds of project, so every team asks the same things. A playbook adds questions to a project. It never adds facts.' }),
      p ? el('p', { className: 'note-bar', textContent: 'Applying to: ' + M.name(p) }) : el('p', { className: 'note-bar', textContent: 'Open a project first to apply a playbook to it.' }),
      el('div', { className: 'books' }, BOOKS.map(b => {
        const on = p && p.book === b.id;
        return el('section', { className: 'tile' + (on ? ' on' : '') }, el('h2', { textContent: b.name }), el('p', { className: 'small', textContent: b.use }), el('ol', {}, b.questions.map(q => el('li', { textContent: q }))),
          p ? btn(on ? 'Remove from project' : 'Use in project', on ? '' : 'solid', () => A.setBook(on ? '' : b.id), (on ? 'Remove ' : 'Use ') + b.name) : null);
      }))];
  }

  /* ---------- settings ---------- */
  function settings() {
    const check = (id, title, note, value, set) => { const c = el('input', { type: 'checkbox', id, checked: value }); c.addEventListener('change', () => set(c.checked)); return el('label', { className: 'opt', htmlFor: id }, c, el('span', {}, el('strong', { textContent: title }), el('small', { textContent: note }))); };
    const file = el('input', { type: 'file', accept: '.json,application/json', className: 'hide', tabIndex: -1, 'aria-label': 'Workspace file' });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      let list = null;
      if (f.size <= 20e6) try { list = M.restore(JSON.parse(await f.text())); } catch (e) { /* reported below */ }
      if (!list || !list.length) { A.toast('That file is not a BriefReady workspace.'); file.value = ''; return; }
      A.add(list, plural(list.length, 'project') + ' imported.');
    });
    return el('div', { className: 'tiles' },
      window.BriefSync ? window.BriefSync.tile() : null,
      el('section', { className: 'tile' }, el('h2', { textContent: 'This browser' }),
        check('motion', 'Animations', 'Follows your device until you choose.', A.motion, A.setMotion),
        check('keep', 'Keep projects after I close this tab', 'Saved in this browser without encryption. Leave it off on a shared computer.', A.keep, A.setKeep)),
      el('section', { className: 'tile' }, el('h2', { textContent: 'Team checks' }), el('p', { textContent: 'Words to flag and questions to ask in every project.' }), el('p', { className: 'small', textContent: plural(A.team.words.length, 'word') + ' and ' + plural(A.team.questions.length, 'question') + ' set.' }), btn('Edit team checks', '', A.editTeam)),
      el('section', { className: 'tile' }, el('h2', { textContent: 'Move or back up' }), el('p', { textContent: 'Save the whole workspace as a file, or bring one in from a colleague. The file contains client text, so share it with care.' }),
        el('div', { className: 'row' }, btn('Export workspace', '', () => { if (!A.store.projects.length) { A.toast('There is nothing to export yet.'); return; } save('briefready-workspace.json', JSON.stringify({ app: 'briefready', version: 1, projects: A.store.projects }), 'application/json'); }), btn('Import workspace', '', () => file.click()), file)),
      el('section', { className: 'tile' }, el('h2', { textContent: 'AI' }), el('p', { textContent: A.aiReady ? 'When it is on, every message you review is checked by AI. Messages, replies and questions are sent to Groq.' : 'Not connected on this copy. Everything except AI works.' }),
        A.aiReady ? check('ai-default', 'Use AI', 'Turn it off before you paste confidential text.', A.aiOn, A.setAI) : null, el('p', { className: 'small', textContent: 'AI can suggest. It cannot add anything to a brief by itself.' }), btn('AI health', '', () => show('ai', true))));
  }

  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { A.closeSide(); if (b.dataset.go === 'review' && !A.current) A.fresh(); else show(b.dataset.go, true); }));
  $('hub-menu').addEventListener('click', A.openSide);
  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (Object.hasOwn(VIEWS, v) && v !== view) show(v); });
  A.hooks.push(render);
  A.show = show;
  show(location.hash.slice(1) || (A.current ? 'review' : 'home'));
})();
