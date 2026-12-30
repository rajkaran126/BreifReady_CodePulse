/* The client's page. The private code is after the # in the address, so browsers never send it as part of a web address. */
(function () {
  'use strict';
  const token = location.hash.slice(1), root = document.getElementById('page');
  const DRAFT = 'briefready-draft';
  let data, note;
  function el(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) if (k === 'click') n.addEventListener('click', v); else if (k in n) n[k] = v; else n.setAttribute(k, v);
    n.append(...kids.flat().filter(Boolean));
    return n;
  }
  const day = t => new Date(t).toLocaleDateString(undefined, { dateStyle: 'long' });
  const drafts = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) || {}; } catch (e) { return {}; } };
  const keep = v => { try { sessionStorage.setItem(DRAFT, JSON.stringify(v)); } catch (e) { /* not kept */ } };

  async function call(path, body) {
    let r;
    try { r = await fetch('/api/client' + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + token }, body && { 'Content-Type': 'application/json' }), body: body && JSON.stringify(body) }); }
    catch (e) { throw new Error('No connection. What you typed is still here. Please try again.'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || 'Something went wrong. Please try again.'), { status: r.status });
    return d;
  }
  async function act(button, path, body) {
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true'); note.className = 'client-note'; note.textContent = 'Sending…';
    try { data = await call(path, body); keep({}); draw(); scrollTo(0, 0); }
    catch (e) {
      button.removeAttribute('aria-disabled'); note.className = 'client-note bad'; note.textContent = e.message;
      if (e.status === 409) { try { data = await call(''); const m = e.message; draw(); note.className = 'client-note bad'; note.textContent = m; } catch (x) { /* the message is already shown */ } }
    }
  }

  /* The brief arrives as plain text with "## Heading" lines. It is shown as text, never as HTML. */
  function brief(text) {
    const out = [];
    for (const part of text.split(/\n(?=## )/)) {
      const m = /^## (.*)\n?([\s\S]*)$/.exec(part);
      if (!m || m[1] === 'Waiting for the client') continue;
      out.push(el('h3', { textContent: m[1] }), el('p', { textContent: m[2].trim().replace(/^- \[ \] /gm, '☐ ').replace(/^- /gm, '• ') }));
    }
    return out;
  }
  function draw() {
    const d = data, done = d.approved && d.approved.current, typed = drafts();
    document.title = d.title;
    note = el('p', { className: 'client-note', role: 'status' });
    const fields = d.questions.map((q, i) => {
      const t = el('textarea', { id: 'q' + i, rows: 2, maxLength: 1000, value: d.answers[q.id] || typed[q.id] || '' });
      t.addEventListener('input', () => { const v = drafts(); v[q.id] = t.value; keep(v); });
      return { q, t };
    });
    const send = el('button', { type: 'button', className: 'solid', textContent: d.waiting ? 'Send changes' : 'Send answers', click: e => {
      if (!fields.some(f => f.t.value.trim())) { note.className = 'client-note bad'; note.textContent = 'Please answer at least one question.'; fields[0].t.focus(); return; }
      act(e.currentTarget, '/answers', { pub: d.pub, answers: fields.map(f => ({ id: f.q.id, text: f.t.value })) });
    } });
    const name = el('input', { type: 'text', id: 'name', maxLength: 120, autocomplete: 'name' });
    const approve = el('button', { type: 'button', className: 'solid', textContent: 'Approve this brief', click: e => { if (!name.value.trim()) { note.className = 'client-note bad'; note.textContent = 'Please type your name first.'; name.focus(); return; } act(e.currentTarget, '/approve', { name: name.value, pub: d.pub }); } });
    const step = done ? ['Thank you. You approved this brief', 'Approved by ' + d.approved.by + ' on ' + day(d.approved.at) + '. ' + d.from + ' can see it now.']
      : d.waiting ? ['Thank you. Your answers were sent', d.from + ' will add them to the brief. Open this page again to read and approve it. You can still change your answers below.']
        : d.questions.length ? [d.from + ' has ' + (d.questions.length === 1 ? 'one question' : d.questions.length + ' questions') + ' for you', 'Short answers are fine. Skip any you are not sure about.']
          : ['Your brief is ready to approve', (d.approved ? 'It changed after your last approval. ' : '') + 'Read it below. If something is wrong, tell ' + d.from + ' before you approve.'];
    root.replaceChildren(...[
      el('section', { className: 'client-hero' + (done || d.waiting ? ' ok' : '') }, el('p', { className: 'small', textContent: d.title }), el('h1', { textContent: step[0] }), el('p', { textContent: step[1] })),
      d.questions.length && !done ? el('section', { className: 'client-card', 'aria-label': 'Questions' }, fields.map(({ q, t }, i) => el('div', { className: 'client-q' }, el('label', { htmlFor: t.id }, el('span', { className: 'dot', textContent: String(i + 1) }), el('span', { textContent: q.text })), t)), el('div', { className: 'client-act' }, send, note)) : null,
      el('section', { className: 'client-card client-brief' }, el('h2', { textContent: done ? 'The brief you approved' : 'Draft brief' }), brief(d.brief)),
      !d.questions.length && !done ? el('section', { className: 'client-card', 'aria-label': 'Approve' }, el('label', { htmlFor: 'name', textContent: 'Your name' }), name, el('p', { className: 'small', textContent: 'Approving records your name, the time and this exact text. It is not an electronic signature.' }), el('div', { className: 'client-act' }, approve, note)) : null,
      el('p', { className: 'small client-foot', textContent: 'This private page closes on ' + day(d.expires) + '. Your answers are stored on the BriefReady server for ' + d.from + ' and their team. Please do not share the link.' })
    ].filter(Boolean));
  }
  (async () => {
    try { if (!token) throw new Error('This address is incomplete. Please open the full link you were sent.'); data = await call(''); draw(); }
    catch (e) { root.replaceChildren(el('section', { className: 'client-hero' }, el('h1', { textContent: 'This page is not available' }), el('p', { textContent: e.message }))); }
  })();
})();
