/* Everything in the page that is about AI: calls to our own server, checks left, voice notes and the AI health screen.
   The Groq key is never here. The page only talks to /api/. */
window.BriefAI = (function () {
  'use strict';
  const online = location.protocol !== 'file:';
  const MAX_AUDIO = 25 * 1024 * 1024, MAX_TEXT = 20000;
  const listeners = [];
  let left = null, health = null;
  const changed = () => listeners.forEach(fn => fn());
  const app = () => window.BriefApp;

  const problem = (message, more) => Object.assign(new Error(message), more);
  const fault = d => problem(d.error || 'Something went wrong. Try again.', { code: d.code, until: d.retryAfter ? Date.now() + d.retryAfter * 1000 : 0 });
  async function post(url, options) {
    let r;
    try { r = await fetch(url, Object.assign({ method: 'POST' }, options)); }
    catch (e) { throw problem(navigator.onLine === false ? 'You are offline. Connect to the internet and try again.' : 'The BriefReady server could not be reached.', { code: 'server' }); }
    const n = r.headers.get('X-AI-Left');
    if (n !== null) { left = Number(n); changed(); }
    if (!r.ok) throw fault(await r.json().catch(() => ({})));
    return r;
  }

  /* onText is called with the whole answer so far, each time more of it arrives. */
  async function call(task, body, onText) {
    const r = await post('/api/' + task, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(onText ? Object.assign({ stream: true }, body) : body) });
    if (!/ndjson/.test(r.headers.get('Content-Type') || '')) return { data: await r.json().catch(() => { throw problem('Something went wrong. Try again.'); }) };
    const reader = r.body.getReader(), decoder = new TextDecoder();
    let rest = '', said = '', data = null;
    const read = line => {
      if (!line.trim()) return;
      const d = JSON.parse(line);
      if (d.error) throw fault(d);
      if (d.done) data = d; else if (d.text) { said += d.text; onText(said.replace(/\*\*|^#+ /gm, '')); }
    };
    for (;;) {
      let part;
      try { part = await reader.read(); } catch (e) { throw problem('The connection was lost in the middle of the answer.', { code: 'server' }); }
      rest += decoder.decode(part.value || new Uint8Array(), { stream: !part.done });
      const lines = rest.split('\n'); rest = lines.pop(); lines.forEach(read);
      if (part.done) break;
    }
    if (!data) throw problem('The connection was lost in the middle of the answer.', { code: 'server' });
    refresh();                                            // the number left is only known once the answer has started
    return { data };
  }

  /* ---------- a failure, in plain words, with a way to go on ---------- */
  const inWords = ms => { const s = Math.ceil(ms / 1000); return s < 90 ? s + (s === 1 ? ' second' : ' seconds') : s < 5400 ? 'about ' + Math.ceil(s / 60) + ' minutes' : 'about ' + Math.round(s / 3600) + ' hours'; };
  function notice(error, again, instead) {
    const { el, btn } = app(), text = el('p'), base = error.message.replace(/ AI will be back in .*$/, '');
    const box = el('div', { className: 'trouble', role: 'group', 'aria-label': 'AI problem' }, el('div', {}, el('strong', { textContent: 'AI did not answer' }), text, instead ? el('p', { className: 'small', textContent: 'The answer above comes from the rules, without AI.' }) : null), btn('Try again', '', again));
    const tick = () => {
      const ms = (error.until || 0) - Date.now();
      const now = base + (!error.until ? '' : ms > 0 ? ' AI will be back in ' + inWords(ms) + '.' : ' AI should be ready now.');
      if (text.textContent !== now) text.textContent = now;
      if (ms > 0 && (box.isConnected || !box.shown)) setTimeout(tick, ms > 90000 ? 15000 : 1000);
      box.shown = box.shown || box.isConnected;
    };
    tick();
    return box;
  }

  /* ---------- health ---------- */
  async function refresh(fresh) {
    if (!online) return;
    try { const r = await fetch('/api/health' + (fresh ? '?fresh' : '')); if (r.ok) { health = await r.json(); left = health.left; } } catch (e) { health = null; }
    changed();
  }
  const KEY = { none: ['No key', 'Add a Groq key to the .env file on the server, then press Check now.'], accepted: ['Accepted', 'Groq accepts the key.'], refused: ['Not accepted', 'Groq refused the key. Replace it in the .env file on the server, then press Check now.'], unknown: ['Not checked', 'Groq could not be reached to check the key.'] };
  function page() {
    const { el, btn, plural } = app(), h = health;
    const tile = (title, ...kids) => el('section', { className: 'tile' }, el('h2', { textContent: title }), ...kids);
    const check = btn('Check now', 'solid', async () => { check.setAttribute('aria-disabled', 'true'); await refresh(true); app().show('ai'); app().toast(health ? 'Checked.' : 'The BriefReady server could not be reached.'); });
    const intro = el('p', { className: 'intro', textContent: 'Is the AI working, and how much of today’s Groq limit is left? The key itself is never shown here.' });
    if (!h) return [intro, tile('Server', el('p', { textContent: online ? 'The BriefReady server could not be reached.' : 'This copy runs without a server, so it has no AI. Everything else works.' }), online ? check : null)];
    const [state, help] = KEY[h.key] || KEY.unknown, e = h.lastError;
    const every = h.limit ? Math.round(1440 / h.limit) : 0;
    return [intro, el('div', { className: 'tiles' },
      tile('Groq key', el('p', { className: 'big', textContent: state }), el('p', { textContent: help }), h.checkedAt ? el('p', { className: 'small', textContent: 'Last checked at ' + new Date(h.checkedAt).toLocaleTimeString() }) : null, check),
      tile('AI checks left', el('p', { className: 'big', textContent: h.left === null ? '–' : h.left + ' of ' + h.limit }), el('p', { textContent: 'For finding points. The limit is shared by everyone who uses this Groq account' + (every ? ', and one check comes back about every ' + plural(every, 'minute') : '') + '.' }),
        el('p', { className: 'small', textContent: plural(h.remembered, 'answer') + ' reused since the server started, which cost nothing.' })),
      tile('Last problem', e ? el('p', { textContent: e.message }) : el('p', { textContent: 'None since the server started.' }), e ? el('p', { className: 'small', textContent: new Date(e.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) }) : null)),
    el('div', { className: 'tile table' }, el('table', {}, el('thead', {}, el('tr', {}, ['Model', 'Job', 'Available', 'Checks left', 'Ready'].map(t => el('th', { scope: 'col', textContent: t })))),
      el('tbody', {}, h.models.map(m => el('tr', {}, el('td', { 'data-l': 'Model', textContent: m.name }), el('td', { 'data-l': 'Job', textContent: m.job }), el('td', { 'data-l': 'Available', textContent: m.available === null ? 'Not known' : m.available ? 'Yes' : 'No' }),
        el('td', { 'data-l': 'Checks left', textContent: (m.exact ? '' : 'Up to ') + m.left + ' of ' + m.limit }), el('td', { 'data-l': 'Ready', textContent: m.backIn > 0 ? 'In ' + inWords(m.backIn * 1000) : 'Now' })))))),
    el('p', { className: 'small', textContent: '“Up to” means Groq has not told us yet. The exact number arrives with the first answer.' })];
  }

  /* ---------- voice notes ---------- */
  function voice() {
    const { el, btn, plural } = app(), project = app().current;
    let address = '', busy = false, open = true;
    const status = el('p', { className: 'small', role: 'status' });
    const file = el('input', { type: 'file', id: 'voice-file', accept: 'audio/*,video/mp4,video/webm,.ogg,.opus,.oga,.m4a,.mp3,.mp4,.wav,.webm,.flac' });
    const player = el('audio', { controls: true, hidden: true, 'aria-label': 'The recording' });
    const words = el('textarea', { id: 'voice-text', rows: 5, maxLength: MAX_TEXT });
    const kind = el('select', { id: 'voice-kind' }, [['new', 'A new request'], ...(project ? [['reply', 'A reply to my questions'], ['update', 'An updated request']] : [])].map(([value, textContent]) => el('option', { value, textContent })));
    if (project) kind.value = (document.querySelector('[name=mode]:checked') || {}).value === 'update' ? 'update' : 'reply';
    const result = el('div', { hidden: true }, el('label', { htmlFor: 'voice-text', textContent: 'Listen, and correct any words the AI got wrong' }), words, el('label', { htmlFor: 'voice-kind', textContent: 'What is it?' }), kind);
    const send = btn('Turn into text', 'solid', read), use = btn('Use this text', 'solid', finish);
    use.hidden = true;
    const box = el('dialog', { id: 'voice', 'aria-labelledby': 'voice-h' }, el('h2', { id: 'voice-h', textContent: 'Voice note from a client' }),
      el('p', { textContent: 'The recording is sent to Groq, which turns it into text. You check the text before BriefReady uses it. Get the client’s agreement for confidential recordings.' }),
      el('label', { htmlFor: 'voice-file', textContent: 'Recording, up to 25 MB' }), file, player, status, result, el('div', { className: 'row' }, send, use, btn('Cancel', 'ghost', () => box.close())));
    file.addEventListener('change', () => {
      const f = file.files[0];
      URL.revokeObjectURL(address); result.hidden = use.hidden = true; send.hidden = false; status.textContent = ''; words.value = '';
      player.hidden = !f;
      if (f) { address = URL.createObjectURL(f); player.src = address; }
    });
    async function read() {
      const f = file.files[0];
      if (busy) return;
      if (!f) { status.textContent = 'Choose a recording first.'; file.focus(); return; }
      if (f.size > MAX_AUDIO) { status.textContent = 'This recording is larger than 25 MB. Ask for a shorter one, or cut it into parts.'; return; }
      busy = true; file.disabled = true; send.setAttribute('aria-disabled', 'true'); status.textContent = 'Listening…';
      try {
        const r = await post('/api/voice', { headers: { 'Content-Type': 'application/octet-stream' }, body: f });
        const text = String((await r.json()).text || '');
        words.value = text.slice(0, MAX_TEXT);
        result.hidden = use.hidden = false; send.hidden = true;
        status.textContent = text.length > MAX_TEXT ? 'The text was longer than 20,000 characters, so the end was cut off.' : 'Check names, dates and amounts most carefully.';
        if (open) words.focus();
      } catch (e) { status.textContent = e.message; }
      busy = false; file.disabled = false; send.removeAttribute('aria-disabled');
    }
    function finish() {
      const text = words.value.trim(), $ = app().$;
      if (!/[\p{L}\d]/u.test(text)) { status.textContent = 'There is no text to use.'; return; }
      box.close();
      if (kind.value === 'new') { app().start(text); app().record('Request came from a voice note'); return; }
      const mode = document.querySelector('[name=mode][value=' + kind.value + ']');
      mode.checked = true; mode.dispatchEvent(new Event('change', { bubbles: true }));
      $('text').value = text;
      app().record((kind.value === 'reply' ? 'Reply' : 'Updated request') + ' came from a voice note');
      $('composer').requestSubmit();
    }
    box.addEventListener('close', () => { open = false; URL.revokeObjectURL(address); box.remove(); });
    document.body.append(box); box.showModal();
  }

  /* ---------- beside the message box ---------- */
  document.addEventListener('DOMContentLoaded', () => {
    const { btn, $ } = app(), tools = document.querySelector('#composer .tools');
    const count = btn('', 'text ai-left', () => app().show('ai', true)), mic = btn('Voice note', 'ghost', voice);
    count.hidden = mic.hidden = true;
    const spot = document.createElement('div'); spot.className = 'ai-tools'; spot.append(count, mic);
    tools.insertBefore(spot, $('send'));
    let was = '';
    listeners.push(() => {
      count.hidden = !health; mic.hidden = !(health && health.ai);
      const backup = health && health.models[1];
      count.textContent = !health ? '' : !health.ai ? 'Why?' : left > 0 || !backup ? app().plural(left, 'AI check') + ' left today' : 'Using the backup AI';
      count.setAttribute('aria-label', health && !health.ai ? 'Why is AI not connected?' : count.textContent + '. Open AI health');
      const now = JSON.stringify([health, left]);
      if ($('app').dataset.view === 'ai' && now !== was) app().show('ai');
      was = now;
    });
    refresh();
  });

  return { call, notice, page, refresh };
})();
