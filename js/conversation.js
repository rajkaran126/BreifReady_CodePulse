/* Conversation: questions, client replies, updated requests, and the calls to our own AI routes.
   Loaded before app.js, which passes in the shared state and helpers as X. */
(window.BriefParts = window.BriefParts || {}).conversation = function (X) {
  'use strict';
  const { E, G, Local, NAMES, $, el, btn, play, face, talk, plural, quoted, say, toast, copy, grow, record, snapshot, cur, live, questions, shownQuestions, usingAI, render, mode, start } = X;

  const bubble = (who, text, client) => el('div', { className: 'bubble' + (text.length > 380 ? ' long' : '') }, el('p', { className: 'small', textContent: who }), el('div', { className: client ? 'client' : 'said', textContent: text }));
  function renderLog() {
    const p = cur();
    $('log').replaceChildren(...p.log.map((entry, i) => el('article', { className: 'turn' }, views[entry.type](entry, i))));
    if (X.pending && !X.pending.quiet && X.pending.id === p.id) $('log').append(el('article', { className: 'turn' }, X.pending.text ? bubble(X.pending.who, X.pending.text, X.pending.client) : null, el('p', { className: 'wait' }, face(true), X.pending.label)));
  }
  /* Both messages next to each other, with the changed words marked. Worked out once for each pair. */
  const seen = new WeakMap();
  function sideBySide(e) {
    const text = cur().text, end = '\n\n' + e.text;
    const old = e.base ? text.slice(0, e.base) : e.used && text.endsWith(end) ? text.slice(0, -end.length) : text;
    let d = seen.get(e);
    if (!d || d.old !== old) { d = Object.assign({ old }, E.wordDiff(old, e.text)); seen.set(e, d); }
    if (d.before.concat(d.after).every(x => x.same)) return null;
    const side = (title, list, tag) => el('div', {}, el('h4', { textContent: title }), el('div', { className: 'client', tabIndex: 0, role: 'region', 'aria-label': title }, list.map(x => x.same ? x.text : el(tag, { textContent: x.text }))));
    return el('section', { className: 'box compare', 'aria-label': 'Both messages side by side' }, el('header', {}, el('h3', { textContent: 'Side by side' }), el('p', { className: 'small' }, el('del', { textContent: 'Taken out' }), ' ', el('ins', { textContent: 'Added' }))),
      el('div', { className: 'sides' }, side('Before', d.before, 'del'), side('Now', d.after, 'ins')));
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
      const use = (list, first) => { const before = snapshot(); if (first) first(); list.forEach(m => { p.answers[m.id] = m.text; m.used = true; }); record(plural(list.length, 'answer') + ' added from the client’s reply'); render(); toast(plural(list.length, 'answer') + ' added to the brief.', before); play($('ready-box'), 'bump'); X.celebrate(); };
      const left = Local.unplaced(e.text, e.matches), free = qs.filter(q => !e.matches.some(m => m.id === q.id));
      const lead = !e.matches.length ? 'I could not match this to your questions. ' + (left.length ? 'Choose the question for each part below, or type' : 'Type') + ' the answers next to the questions.'
        : open.length ? 'I matched ' + plural(open.length, 'answer') + '. Check each one before you use it.' : plural(used, 'answer') + ' added to the brief.';
      return [bubble('Client’s reply', e.text, true), talk(el('p', { className: 'lead', textContent: lead + (e.rejected ? ' ' + plural(e.rejected, 'AI match was', 'AI matches were') + ' thrown away because the words are not in the reply.' : '') })),
        open.length ? el('section', { className: 'box', 'aria-label': 'Matched answers' }, el('ul', { className: 'items' }, open.map(m => el('li', {},
          el('div', {}, el('p', { textContent: qs.find(q => q.id === m.id).text }), quoted(m.text), (p.answers[m.id] || '').trim() ? el('p', { textContent: 'This replaces the answer you have now.' }) : null),
          btn('Use answer', '', () => use([m]), 'Use “' + m.text + '”')))),
        open.length > 1 ? el('footer', {}, btn('Use all answers', 'solid', () => use(open))) : null) : null,
        left.length && free.length ? el('section', { className: 'box', 'aria-label': 'Not matched' }, el('header', {}, el('h3', { textContent: 'Not matched (' + left.length + ')' })), el('ul', { className: 'items' }, left.map(t => {
          const pick = el('select', { 'aria-label': 'Question answered by “' + t + '”' }, el('option', { value: '', textContent: 'Choose its question' }), free.map(q => el('option', { value: q.id, textContent: q.text })));
          pick.addEventListener('change', () => { if (!pick.value) return; const m = { id: pick.value, text: t.slice(0, 1000), used: false }; pick.blur(); use([m], () => e.matches.push(m)); });
          return el('li', { className: 'pick' }, el('div', {}, quoted(t)), pick);
        }))) : null];
    },
    update(e) {
      const d = e.diff, n = d.changed.length + d.added.length + d.gone.length;
      const side = (word, s) => el('p', {}, word + ', ' + NAMES[s.status].toLowerCase() + ': ', el('span', { className: 'client', textContent: s.quotes.map(q => '“' + q + '”').join(', ') }));
      const part = (title, hint, list) => list.length ? el('section', { className: 'box' }, el('header', {}, el('h3', { textContent: title + ' (' + list.length + ')' })), hint ? el('p', { className: 'small', textContent: hint }) : null,
        el('ul', { className: 'items' }, list.map(c => el('li', {}, el('div', {}, el('strong', { textContent: c.label }), c.before ? side('Before', c.before) : null, c.after ? side('Now', c.after) : null))))) : null;
      return [bubble('Updated request', e.text, true),
        talk(el('p', { className: 'lead', textContent: n ? 'Compared with the first message, ' + d.changed.length + ' changed, ' + d.added.length + (d.added.length === 1 ? ' is new and ' : ' are new and ') + d.gone.length + (d.gone.length === 1 ? ' is' : ' are') + ' not mentioned.' : 'I found no differences in the points I recognise.' })),
        sideBySide(e), part('Changed', '', d.changed), part('New', '', d.added), part('Not in the new message', 'This may not mean it was dropped. Ask the client if it matters.', d.gone),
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

  function submit(preset) {
    const text = preset || $('text').value, m = mode();
    if (X.pending) { say('Wait for the current answer to finish.'); return; }
    if (!/[\p{L}\d]/u.test(text)) { say(m === 'ask' ? 'Type a question first.' : 'Paste a message first.'); $('text').focus(); return; }
    say('');
    if (m === 'new') { start(text); return; }
    const p = cur(), clear = () => { if (!preset) { $('text').value = ''; grow($('text')); } };
    if (m === 'update') { clear(); push({ type: 'update', text, base: p.text.length, diff: E.compare(E.analyse(p.text), E.analyse(text)) }); return; }
    if (m === 'reply') {
      const qs = questions();
      if (!usingAI()) {
        const asked = p.asked.length ? p.asked : shownQuestions().map(q => q.id), numbered = G.numberedAnswers(text, asked);
        clear(); push({ type: 'reply', text, matches: numbered.length ? numbered : Local.matchReply(text, qs, asked) });
        return;
      }
      clear();
      withAI({ who: 'Client’s reply', text, client: true, label: 'Matching the reply to your questions' }, 'reply', { reply: text, questions: qs.map(q => ({ id: q.id, text: q.text })) }, d => {
        const r = G.checkAnswers(text, qs, d.answers);
        push({ type: 'reply', text, matches: r.answers, rejected: r.rejected, ai: true });
      });
      return;
    }
    if (text.length > 4000) { say('Keep questions under 4,000 characters. To add a client message, choose “Client’s reply” or “Updated request”.'); return; }
    clear();
    if (!usingAI()) { push({ type: 'ask', text, answer: Local.answer(text, X.result, p) }); return; }
    const turns = p.log.filter(e => e.type === 'ask').flatMap(e => [e.text, e.answer.slice(0, 4000)]).concat(text).slice(-19);
    withAI({ who: 'You', text, label: 'Thinking' }, 'chat', { message: p.text, found: X.found(), questions: questions().map(q => ({ text: q.text, answer: p.answers[q.id] || '' })), turns },
      d => push({ type: 'ask', text, answer: String(d.reply || '').trim().slice(0, 4000) || 'I have no answer to that.', ai: true }));
  }

  /* ---------- AI: optional, and checked by guard.js ---------- */
  async function withAI(wait, task, body, done) {
    if (X.pending) return;
    const id = X.store.current, text = cur().text;
    X.pending = Object.assign({ id }, wait);
    renderLog();
    if (wait.quiet) $('lead-row').classList.add('reading'); else $('log').lastElementChild.scrollIntoView({ block: 'nearest' });
    let data, error;
    try {
      const r = await fetch('/api/' + task, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      data = await r.json().catch(() => ({}));
      if (!r.ok) error = data.error || 'Something went wrong. Try again.';
    } catch (e) { error = 'The BriefReady server could not be reached.'; }
    X.pending = null;
    if ($('lead-row')) $('lead-row').classList.remove('reading');
    if (X.store.current !== id || !cur() || cur().text !== text) { if (cur()) renderLog(); if (!wait.quiet) toast('The project changed, so the AI answer was dropped.'); return; }
    if (!error) { done(data); return; }
    renderLog();
    say(error);
    if (wait.text && !$('text').value) $('text').value = wait.text;       // give the typed text back
  }

  return { renderLog, push, submit, withAI };
};
