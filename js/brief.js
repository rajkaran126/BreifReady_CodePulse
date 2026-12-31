/* Brief panel: progress steps, the editable brief, versions, approval, and copy, download and print.
   Loaded before app.js, which passes in the shared state and helpers as X. */
(window.BriefParts = window.BriefParts || {}).brief = function (X) {
  'use strict';
  const Word = window.BriefExport;
  const { M, $, el, btn, plural, toast, copy, download, calm, grow, record, snapshot, save, cur, name, questions, answered, render, renderSide, renderComposer } = X;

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

  const sections = () => M.sections(cur(), X.result);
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
    const text = M.briefText(p, X.result), stage = M.info(p, X.team).stage, open = questions().filter(q => !answered(q)).length;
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
  const fullBrief = () => M.briefText(cur(), X.result);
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

  /* ---------- events ---------- */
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
  const fileName = () => briefTitle().toLowerCase().replace(/[^\p{L}\d]+/gu, '-').replace(/^-|-$/g, '') || 'project-brief';
  $('download').addEventListener('click', () => { download(fileName() + '.txt', fullBrief()); shared('downloaded'); });
  $('word').addEventListener('click', () => { download(fileName() + '.docx', Word.docx(briefTitle(), sections()), Word.TYPE); shared('downloaded for Word'); });

  return { renderBrief, renderSteps, renderSignoff, celebrate, showBrief, setBook };
};
