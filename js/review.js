/* Review screen: the marked message, the points found, the questions, the AI check and translation.
   Loaded before app.js, which passes in the shared state and helpers as X. */
(window.BriefParts = window.BriefParts || {}).review = function (X) {
  'use strict';
  const { E, G, NAMES, $, el, btn, play, talk, plural, quoted, toast, copy, record, snapshot, save, cur, live, questions, answered, shownQuestions, usingAI, setAI, render } = X;

  /* The client's message with every cited phrase marked; unclear wins where citations overlap. */
  function marked(list) {
    const p = cur();
    const cited = list.filter(f => f.quote).concat(p.suggestions.map((s, i) => Object.assign({}, s, { id: 'sug-' + i, status: 'suggested' })));
    const cuts = [...new Set([0, X.result.text.length, ...cited.flatMap(f => [f.start, f.end])])].sort((a, b) => a - b);
    const box = el('div', { className: 'client', id: 'source', tabIndex: 0, role: 'region', 'aria-label': 'Client’s message with highlights' });
    for (let i = 0; i < cuts.length - 1; i++) {
      const piece = X.result.text.slice(cuts[i], cuts[i + 1]);
      const here = cited.filter(f => f.start <= cuts[i] && f.end >= cuts[i + 1]);
      if (!here.length) { box.append(piece); continue; }
      const top = here.find(f => f.status === 'unclear') || here.find(f => f.status === 'confirmed') || here[0];
      box.append(el('span', { className: 'mk ' + top.status, textContent: piece, 'data-ids': here.map(f => f.id).join(' '), title: here.map(f => (NAMES[f.status] || 'AI suggestion') + ': ' + f.label).join('\n'),
        click: () => { X.tab = top.status; renderReview(); const row = $('f-' + top.id); if (row) row.scrollIntoView({ block: 'nearest' }); showInSource(top.id, true); } }));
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
    if (!X.result.english) return 'This does not look like English, and the rules only read English. ' + (X.aiReady ? (X.aiOn ? 'AI can read other languages, so check its suggestions below.' : 'Turn AI on to read other languages.') : 'Most of it will have been missed.');
    if (!n('confirmed')) return 'I could not confirm anything in this message. Send the questions below before you write a brief.';
    const open = questions().filter(q => !answered(q)).length;
    return open ? plural(open, 'question') + (open === 1 ? ' needs' : ' need') + ' the client’s answer before you start.' : 'Every question has an answer. Read the brief through, then agree it with your client.';
  }

  function renderReview() {
    const p = cur(), list = live(), at = $('source') ? $('source').scrollTop : 0;
    const src = marked(list);
    const tabs = [['unclear', 'Unclear'], ['missing', 'Missing'], ['confirmed', 'Confirmed']].map(([k, l]) => [k, l, list.filter(f => f.status === k)]);
    if (p.suggestions.length) tabs.unshift(['suggested', 'AI suggestions', p.suggestions]);
    if (X.result.unused.length) tabs.push(['unused', 'Not used', X.result.unused]);
    if (!tabs.some(t => t[0] === X.tab)) X.tab = (tabs.find(t => ['unclear', 'missing', 'confirmed'].includes(t[0]) && t[2].length) || tabs[0])[0];
    const items = tabs.find(t => t[0] === X.tab)[2];
    const row = { suggested: suggestionRow, unused: u => el('li', {}, el('div', {}, quoted(u.quote))) }[X.tab] || findingRow;
    const points = el('section', { className: 'box', id: 'points', 'aria-label': 'Points found' },
      el('div', { className: 'tabs', role: 'group', 'aria-label': 'Show' }, tabs.map(([k, l, x]) => el('button', { type: 'button', id: 'tab-' + k, className: k, 'aria-pressed': String(k === X.tab), click: () => { X.tab = k; renderReview(); play($('points').querySelector('.items'), 'rise'); $('tab-' + k).focus({ preventScroll: true }); } }, el('strong', { textContent: String(x.length) }), el('span', { textContent: l })))),
      X.tab === 'suggested' ? el('p', { className: 'sub', textContent: 'These are not in the brief until you accept them.' }) : null,
      X.tab === 'unused' ? el('p', { className: 'sub', textContent: 'I found no requirement in these sentences. Check that nothing important was missed.' }) : null,
      items.length ? el('ul', { className: 'items' }, items.map(row)) : el('p', { className: 'none', textContent: 'None.' }),
      usingAI() ? el('footer', {}, btn('Check again with AI', '', () => aiCheck()), el('span', { className: 'small', textContent: 'Sends the message to Groq.' })) : null);
    const old = $('questions-box');
    const keepBox = old && old.contains(document.activeElement);          // do not rebuild a field someone is typing in
    const parts = [
      el('div', { className: 'bubble' + (p.text.length > 380 ? ' long' : '') }, el('p', { className: 'small', textContent: 'Client’s message' }), src,
        el('p', { className: 'small key' }, el('span', { className: 'mk confirmed', textContent: 'Confirmed' }), el('span', { className: 'mk unclear', textContent: 'Unclear' }), 'Plain text: nothing found')),
      Object.assign(talk(el('p', { className: 'lead', id: 'lead', textContent: summary(list), tabIndex: -1 }), X.aiReady && X.aiChoice === null ? askAI() : null), { id: 'lead-row' }), points];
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

  /* Correct a misread point. The client's words stay as they are; only our label changes. */
  function labelPicker(f) {
    const now = E.labelOf(f), pick = el('select', { className: 'label', 'aria-label': 'Label for “' + f.quote + '”' }, ['confirmed', 'unclear', 'excluded'].map(k => el('option', { value: k, textContent: NAMES[k] })));
    pick.value = now;
    pick.addEventListener('change', () => {
      const p = cur(), before = snapshot(), to = pick.value;
      p.marks = Object.assign({}, p.marks, { [f.id]: to });
      record('“' + (f.quote.length > 80 ? f.quote.slice(0, 78) + '…' : f.quote) + '” changed from ' + NAMES[now] + ' to ' + NAMES[to]);
      render(); toast('Changed to ' + NAMES[to] + '.', before); $('tab-' + X.tab).focus({ preventScroll: true });
    });
    return pick;
  }
  function findingRow(f) {
    const q = f.status !== 'confirmed' && questions().find(x => x.findings.includes(f.id));
    return el('li', { id: 'f-' + f.id }, el('div', {},
      el('strong', { textContent: f.label }),
      f.quote ? el('button', { type: 'button', className: 'cite', textContent: '“' + f.quote + '”', title: 'Show in the message', click: () => showInSource(f.id) }) : null,
      [f.reason, f.note, f.ai && 'Found by AI, accepted by you.', f.hand && f.status === 'confirmed' && 'You set this label.', q && answered(q) && 'Answered: “' + answered(q) + '”'].filter(Boolean).map(t => el('p', { textContent: t }))),
    el('div', { className: 'row' }, f.quote ? labelPicker(f) : null, btn('Remove', 'text', () => {
      const p = cur(), before = snapshot();
      if (f.ai) p.accepted = p.accepted.filter(a => !(a.start === f.start && a.topic === f.topic)); else p.dismissed.push(f.id);
      render(); toast('Removed from the review and brief.', before); $('tab-' + X.tab).focus({ preventScroll: true });
    }, 'Remove ' + f.label + (f.quote ? ' “' + f.quote + '”' : ''))));
  }
  function suggestionRow(s, i) {
    const settle = accept => {
      const p = cur(), before = snapshot();
      p.suggestions.splice(i, 1);
      if (accept) { p.accepted.push(s); p.dismissed.push(...s.replaces); }
      render(); toast(accept ? 'Added to the review and brief.' : 'Suggestion ignored.', before); $('tab-' + X.tab).focus({ preventScroll: true });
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
        const why = [...new Set(X.result.findings.filter(f => q.findings.includes(f.id) && f.reason).map(f => f.reason))].join(' ');
        const li = el('li', { className: 'q' + (answered(q) ? ' done' : '') }, el('div', {},
          el('p', { textContent: q.text }), el('p', { className: 'small', textContent: why }),
          el('textarea', { id: 'a-' + q.id, rows: 1, maxLength: 1000, value: p.answers[q.id] || '', placeholder: 'Client’s answer', 'aria-label': 'Client’s answer to: ' + q.text,
            input: e => { p.answers[q.id] = e.target.value; const has = !!e.target.value.trim(); if (has && !li.classList.contains('done')) play(li, 'just'); li.classList.toggle('done', has); save(); renderReview(); X.renderBrief(); } })));
        li.querySelector('textarea').addEventListener('change', X.celebrate);
        return li;
      })),
      rest > 0 ? el('footer', {}, btn(p.all ? 'Show the first ' + E.SHORT_LIST + ' only' : 'Show ' + plural(rest, 'more question'), '', () => { p.all = !p.all; save(); document.activeElement.blur(); renderReview(); })) : null);
  }
  function copyQuestions() {
    const list = shownQuestions().filter(q => !answered(q));
    if (!list.length) { toast('All of these questions have answers.'); return; }
    cur().asked = list.map(q => q.id);                    // so a numbered reply can be matched later
    record(plural(list.length, 'question') + ' copied for the client');
    save(); X.renderSteps(); X.renderSignoff();
    copy(E.questionText(list), plural(list.length, 'question') + ' copied.');
  }

  /* ---------- AI check: optional, and checked by guard.js ---------- */
  const found = () => live().filter(f => f.quote).map(f => ({ label: f.label, status: f.status, quote: f.quote, reason: f.reason }));
  /* quiet: started by itself after a review, so it must not move the page or the focus. */
  function aiCheck(quiet) {
    X.withAI({ quiet, label: 'Reading the message for anything missed' }, 'find', { message: cur().text, found: found() }, d => {
      const r = G.checkFindings(X.result, d.findings);
      cur().suggestions = r.suggestions;
      if (r.suggestions.length && !quiet) X.tab = 'suggested';
      render();
      if (r.suggestions.length) play($('tab-suggested'), 'bump');
      toast((r.suggestions.length ? plural(r.suggestions.length, 'AI suggestion') + ' to check.' : 'AI found nothing to add.') + (r.rejected ? ' ' + plural(r.rejected, 'more was', 'more were') + ' thrown away for a quote that is not in the message.' : ''));
      if (!quiet) $('points').scrollIntoView({ block: 'center' });
    });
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

  return { renderReview, aiCheck, found };
};
