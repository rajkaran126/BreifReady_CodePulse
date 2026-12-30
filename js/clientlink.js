/* "Send to client": a private page where the client answers and approves.
   Answers land in the project marked as the client's. An approval counts for one exact text. */
(function () {
  'use strict';
  const A = window.BriefApp, M = window.BriefMetrics, E = window.BriefEngine, S = window.BriefSync;
  const { el, btn, $, plural } = A;
  const NAME = 'briefready-name';
  const when = t => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  function pageOf(p, from) {
    const result = M.review(p, A.team);
    const open = E.questions(result, p.dismissed).filter(q => !(p.answers[q.id] || '').trim());
    return { title: M.title(p) === 'Project brief' ? M.name(p) : M.title(p), from, brief: M.briefText(p, result), questions: open.map(q => ({ id: q.id, text: q.text })) };
  }
  const live = p => Object.entries(p.links).filter(([, l]) => !l.off).sort((a, b) => b[1].made - a[1].made)[0];
  const address = l => location.origin + '/client#' + l.token;

  /* Called with every refresh. Uses the server's times, so two open devices reach exactly the same result. */
  function receive(links) {
    let changed = false;
    const here = new Map(links.map(l => [l.id, l]));
    for (const p of A.store.projects) for (const [id, l] of Object.entries(p.links)) {
      const now = here.get(id);
      if (!now) { if (!l.off) { l.off = true; changed = true; } continue; }
      if (now.answersRev > l.rev) {
        let n = 0;
        for (const [q, text] of Object.entries(now.answers)) {
          const mine = (p.answers[q] || '').trim();
          if (mine === text) { l.got[q] = text; continue; }
          if (!mine || mine === l.got[q]) { p.answers[q] = text; l.got[q] = text; delete l.clash[q]; n++; } else l.clash[q] = text;
        }
        l.rev = now.answersRev; l.at = now.answeredAt; changed = true;
        p.events.push({ at: now.answeredAt, text: 'Client answered on their page' + (n ? ' (' + plural(n, 'answer') + ' added)' : '') });
        A.toast('The client of “' + M.name(p) + '” sent answers.');
      }
      if (now.approved && now.approved.at > l.okAt) {
        const a = now.approved;
        l.okAt = a.at; changed = true;
        if (!p.versions.length || p.versions[p.versions.length - 1].text !== a.text) p.versions.push({ at: a.at, text: a.text });
        p.agreed = { by: a.by, at: a.at, text: a.text, version: p.versions.length };
        p.events.push({ at: a.at, text: 'Approved by ' + a.by + ' on the client page (version ' + p.versions.length + ')' });
        A.toast(a.by + ' approved “' + M.name(p) + '”.');
      }
    }
    return changed;
  }

  async function send() {
    const p = A.current;
    const name = el('input', { type: 'text', maxLength: 120, autocomplete: 'name', id: 'send-name' });
    try { name.value = localStorage.getItem(NAME) || ''; } catch (e) { /* not remembered */ }
    const n = pageOf(p, 'x').questions.length, note = el('p', { className: 'small', role: 'status' });
    const go = async () => {
      const from = name.value.trim();
      if (!from) { note.textContent = 'Type your name first, so the client knows who sent it.'; name.focus(); return; }
      try { localStorage.setItem(NAME, from); } catch (e) { /* not remembered */ }
      note.textContent = 'Creating the page…';
      try {
        await S.ensure();
        const page = pageOf(p, from), r = await S.call('ws/link', Object.assign({ project: p.id }, page));
        p.links[r.id] = { token: r.token, made: r.expires, expires: r.expires, from, sent: S.hash(page), rev: 0, at: 0, okAt: 0, got: {}, clash: {}, off: false };
        p.asked = page.questions.map(q => q.id); A.record('Client page created');
        d.close(); A.render();
        A.copy(address(p.links[r.id]), 'Client page ready. The link is copied: paste it into your message to the client.');
      } catch (e) { note.textContent = e.message; }
    };
    const d = el('dialog', { 'aria-label': 'Send to client' }, el('h2', { textContent: 'Send to client' }),
      el('p', { textContent: 'This creates a private page with the draft brief' + (n ? ' and ' + plural(n, 'question') : '') + '. Your client can answer and approve it without an account.' }),
      el('p', { textContent: 'The brief and questions are stored on this server for 14 days. Anyone with the link can open the page.' }),
      el('label', { htmlFor: 'send-name', textContent: 'Your name, shown to the client' }), name, note,
      el('div', { className: 'row' }, btn('Create client page', 'solid', go), btn('Cancel', 'ghost', () => d.close())));
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal(); name.focus();
  }
  async function update(id, l) {
    const p = A.current, page = pageOf(p, l.from);
    try { await S.call('ws/publish', Object.assign({ id }, page)); l.sent = S.hash(page); p.asked = page.questions.map(q => q.id); A.record('Client page updated'); A.render(); A.toast(page.questions.length ? 'Client page updated.' : 'Client page updated. The client can approve it now.'); }
    catch (e) { A.toast(e.message); S.tick(); }
  }
  async function end(id) {
    if (!await S.ask('End this client link?', ['The client will no longer be able to open the page. Answers you already have stay in the project.'], 'End link')) return;
    const p = A.current;
    try { await S.call('ws/unlink', { id }); p.links[id].off = true; A.record('Client link ended'); A.render(); A.toast('The client link has ended.'); } catch (e) { A.toast(e.message); }
  }

  const box = el('section', { id: 'clientpage', className: 'signoff', 'aria-labelledby': 'clientpage-h' });
  $('signoff').before(box);
  function draw() {
    const p = A.current;
    box.hidden = !p || !S.available;
    if (box.hidden) return;
    const found = live(p), [id, l] = found || [];
    const stale = l && l.sent !== S.hash(pageOf(p, l.from));
    const clash = l ? Object.entries(l.clash) : [];
    const pick = (q, use) => { if (use) p.answers[q] = l.clash[q]; l.got[q] = p.answers[q]; delete l.clash[q]; A.record(use ? 'Client’s answer used' : 'Own answer kept'); A.render(); };
    const state = !l ? '' : l.okAt && !stale ? 'Approved' : l.rev && stale ? 'Answers received' : 'Waiting for client';
    box.replaceChildren(el('div', { className: 'signoff-head' }, el('h3', { id: 'clientpage-h', textContent: 'Client page' }), ...(l ? [el('span', { className: 'stage ' + (state === 'Approved' ? 's4' : state === 'Answers received' ? 's2' : 's1'), textContent: state })] : [])),
      ...(!l ? [el('p', { textContent: 'Send your client a private page to answer the questions and approve the brief, on a phone or computer.' }), el('div', { className: 'row' }, btn('Send to client', 'solid', send))]
        : [el('p', { textContent: (l.rev ? 'The client last answered on ' + when(l.at) + '. ' : 'No answers yet. ') + 'The link ends on ' + when(l.expires) + '.' }),
          ...(stale ? [el('p', { className: 'flag', textContent: 'The client still sees an older brief. Check the changes here, then update their page' + (l.rev ? ' so they can approve it.' : '.') })] : []),
          ...clash.map(([q, text]) => el('div', { className: 'flag' }, el('p', { textContent: 'You wrote “' + (p.answers[q] || '') + '”. The client wrote “' + text + '”.' }), el('div', { className: 'row' }, btn('Use client’s answer', '', () => pick(q, true)), btn('Keep mine', 'text', () => pick(q, false))))),
          el('div', { className: 'row' }, ...(stale ? [btn('Update client page', 'solid', () => update(id, l))] : []), btn('Copy client link', '', () => A.copy(address(l), 'Client link copied.')), btn('End link', 'text', () => end(id)))]));
  }
  A.hooks.push(draw);
  A.saved.push(() => { if (A.current && !box.contains(document.activeElement)) draw(); });
  window.BriefLinks = { receive, live };
})();
