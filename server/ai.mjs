/* All contact with Groq. The key is read here, added to the request here, and never logged or returned.
   Order of work: remembered answer? -> split if too long -> pick a model -> wait our turn -> ask -> try the other model if it fails.
   Client text is never logged. AI answers are remembered in memory only, for a day at most, and are gone at a restart. */
import { createHash } from 'node:crypto';
import { TASKS, buildMessages, problem } from './prompts.mjs';
import { createQuota, tokens } from './quota.mjs';

const API = 'https://api.groq.com/openai/v1';
export const MAX_AUDIO = 25 * 1024 * 1024;            // Groq's limit for one file
const REMEMBER = 300, KEEP = 86_400_000;              // answers, and for how long
const PATIENCE = 25;                                  // seconds to wait for the preferred model when the other one is free sooner
const LONGEST = 75;                                   // seconds one request may wait when no model is free
const PLAN = { find: ['model', 'small'], reply: ['small', 'model'], translate: ['small', 'model'], chat: ['small', 'model'] };
const JOBS = { model: 'Finds points in messages', small: 'Matches replies, translates and chats', voice: 'Turns voice notes into text' };

const tidy = s => String(s ?? '').replace(/\*\*|^#+ /gm, '').trim();
const inWords = ms => { const s = Math.ceil(ms / 1000); return s < 90 ? 'about ' + Math.max(5, Math.ceil(s / 5) * 5) + ' seconds' : s < 5400 ? 'about ' + Math.ceil(s / 60) + ' minutes' : 'about ' + Math.round(s / 3600) + ' hours'; };
const limited = ms => problem(429, 'The AI limit is used up for now. AI will be back in ' + inWords(ms) + '.', { code: 'limit', retryAfter: Math.ceil(ms / 1000), swap: true });
const TOO_LONG = 'This text is too long for the AI. The normal review still works.';

/* What a recording really is, from its first bytes. A file name can say anything. */
export function audioType(b) {
  const at = (i, s) => b.toString('latin1', i, i + s.length) === s;
  if (at(0, 'OggS')) return 'ogg';
  if (at(0, 'fLaC')) return 'flac';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'wav';
  if (at(4, 'ftyp')) return 'm4a';
  if (b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (at(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return 'mp3';
  return null;
}

/* Cut long text at a paragraph, line, sentence or space, in that order. Joining the pieces gives the text back. */
export function pieces(text, count) {
  const out = [], size = Math.ceil(text.length / count * 1.1);
  while (text.length > size) {
    const w = text.slice(0, size), late = i => i > size * 0.55;
    const sentence = Math.max(...['. ', '? ', '! ', '। '].map(e => w.lastIndexOf(e)));
    let cut = [w.lastIndexOf('\n\n'), w.lastIndexOf('\n'), sentence, w.lastIndexOf(' ')].find(late);
    cut = cut === undefined ? size : cut + 1;
    if (/[\ud800-\udbff]/.test(text[cut - 1])) cut--;
    out.push(text.slice(0, cut)); text = text.slice(cut);
  }
  return [...out, text].filter(t => t.trim());
}

export function createAI({ settings, fetchAI = fetch, pause = s => new Promise(r => setTimeout(r, s * 1000)), now = Date.now, perDay } = {}) {
  const quota = createQuota({ now, pause, perDay });
  const memory = new Map(), running = new Map(), missing = new Set();
  const counts = { remembered: 0, reused: 0 };
  let lastError = null, keyState = null, usedKey = '', checking = null;

  function config() {
    const s = settings();
    if (s.key !== usedKey) { usedKey = s.key; keyState = null; missing.clear(); quota.forget(); lastError = null; }   // a new key may be another account
    return s;
  }
  function note(e) { if (e.code) lastError = { at: now(), code: e.code, message: e.message }; return e; }

  async function groq(url, options = {}, seconds = 60) {
    try { return await fetchAI(API + url, { ...options, signal: AbortSignal.timeout(seconds * 1000), headers: { Authorization: 'Bearer ' + config().key, ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }) } }); }
    catch (e) { throw lost(e); }
  }
  function lost(e) {
    console.error('Groq could not be reached:', e.name);
    return e.name === 'TimeoutError' ? problem(504, 'The AI took too long to answer. Try again.', { code: 'slow' })
      : problem(504, 'The AI service could not be reached. Check the internet connection of the computer running BriefReady.', { code: 'offline' });
  }

  /* Groq's failures in plain words. `swap` means the other model may still manage it. */
  function failure(r, code, model) {
    console.error('Groq error', r.status, String(code).slice(0, 60));         // never the text or the key
    if (r.status === 401 || r.status === 403) { keyState = 'refused'; return problem(503, 'Groq did not accept the API key. Check the .env file on the server.', { code: 'key' }); }
    if (r.status === 429) return limited(quota.wait(model));
    if (r.status === 413) return problem(413, TOO_LONG, { code: 'long' });
    if (r.status === 404) { missing.add(model); return problem(503, 'The AI model is not available on this Groq account.', { code: 'model', swap: true }); }
    if (code === 'json_validate_failed') return problem(502, 'The AI answer could not be read. Try again.', { code: 'answer', swap: true, again: true });
    if (r.status >= 500 || r.status === 498) return problem(502, 'The AI service is having problems right now. Try again in a few minutes.', { code: 'down', swap: true });
    return problem(502, 'The AI service had a problem. Try again.', { code: 'other' });
  }

  /* ---------- one request to one model ---------- */
  function request(task, body) {
    const { system, schema, effort, room } = TASKS[task];
    const messages = [{ role: 'system', content: system }, ...buildMessages(task, body)];
    const format = schema && { response_format: { type: 'json_schema', json_schema: { name: task, strict: true, schema } } };
    return { payload: { max_completion_tokens: room, reasoning_effort: effort, temperature: 0.2, messages, ...format }, need: Math.ceil(tokens(messages.map(m => m.content).join('\n') + (schema ? JSON.stringify(schema) : '')) * 1.05) + 80 + room };
  }
  async function once(task, model, { payload, need }, { patience, gone, onText }) {
    try {
      return await quota.run(model, need, patience * 1000, async () => {
        const r = await groq('/chat/completions', { method: 'POST', body: JSON.stringify({ model, ...payload, ...(onText && { stream: true }) }) });
        quota.learn(model, r);
        if (r.ok) { keyState = 'accepted'; if (onText) return readStream(r, onText); }
        const data = await r.json().catch(e => { if (e.name === 'TimeoutError') throw lost(e); return {}; });
        if (!r.ok) throw failure(r, data.error?.code || data.error?.type || '', model);
        counts.reused += data.usage?.prompt_tokens_details?.cached_tokens || 0;
        return readAnswer(task, data.choices?.[0]);
      }, gone);
    } catch (e) {
      if (e.wait) throw limited(e.wait);
      throw e;
    }
  }
  function readAnswer(task, choice) {
    if (choice?.message?.refusal) throw problem(422, 'The AI declined to work on this text. The normal review still works.', { code: 'refused' });
    if (choice?.finish_reason !== 'stop') throw problem(502, 'The AI did not finish its answer. Try again.', { code: 'answer' });
    if (!TASKS[task].schema) {
      const reply = tidy(choice.message?.content);
      if (reply) return { reply };
      throw problem(502, 'The AI gave no answer. Try again.', { code: 'answer' });
    }
    try { const v = JSON.parse(choice.message.content); if (v && typeof v === 'object') return v; } catch { /* below */ }
    throw problem(502, 'The AI answer could not be read. Try again.', { code: 'answer', swap: true });
  }
  /* Chat only: Groq cannot stream strict JSON. Once words have been shown, the other model is not tried. */
  async function readStream(r, onText) {
    const decoder = new TextDecoder();
    let rest = '', reply = '', end = '';
    const line = l => {
      if (!l.startsWith('data:') || l.includes('[DONE]')) return;
      let d; try { d = JSON.parse(l.slice(5)); } catch { return; }
      if (d.error || d.x_groq?.error) throw problem(502, 'The AI stopped in the middle of its answer. Try again.', { code: 'down', swap: !reply });
      counts.reused += d.usage?.prompt_tokens_details?.cached_tokens || 0;
      const c = d.choices?.[0], t = c?.delta?.content;
      if (t) { reply += t; onText(t); }
      if (c?.finish_reason) end = c.finish_reason;
    };
    try { for await (const chunk of r.body) { rest += decoder.decode(chunk, { stream: true }); const lines = rest.split('\n'); rest = lines.pop(); lines.forEach(line); } }
    catch (e) { throw e.expose ? e : lost(e); }
    line(rest + decoder.decode());
    return readAnswer('chat', { finish_reason: end, message: { content: reply } });
  }

  /* ---------- choosing a model ---------- */
  function models(task) {
    const s = config(), names = [...new Set(PLAN[task].map(k => s[k]).filter(Boolean))], there = names.filter(n => !missing.has(n));
    return there.length ? there : names;
  }
  async function ask(task, body, options) {
    const job = request(task, body);
    let names = models(task);
    if (names.length > 1) { const [a, b] = names.map(n => quota.wait(n, job.need)); if (a > PATIENCE * 1000 && b < a) names = names.reverse(); }
    let again = 1, soonest = null;
    for (let i = 0; ; ) {
      const last = i === names.length - 1;
      try { return await once(task, names[i], job, { ...options, patience: last ? LONGEST : PATIENCE }); }
      catch (e) {
        if (e.gone) throw e;
        if (e.retryAfter) soonest = Math.min(soonest ?? Infinity, e.retryAfter);
        if (e.again && again) { again = 0; continue; }                         // one badly formed answer is worth a second go
        if (e.swap && !last) { i++; continue; }
        if (e.code === 'limit' && soonest <= PATIENCE && again) {              // both are busy, but only for a moment
          again = 0; i = names.reduce((best, n, k) => quota.wait(n) < quota.wait(names[best]) ? k : best, 0); names = [names[i]]; i = 0;
          continue;
        }
        throw e.code === 'limit' && soonest ? limited(soonest * 1000) : e;
      }
    }
  }

  /* ---------- remembering ---------- */
  const keyOf = (...parts) => { const h = createHash('sha256'); for (const p of parts) h.update(p).update('\0'); return h.digest('hex'); };
  function recall(key) {
    const m = memory.get(key);
    if (!m || now() - m.at > KEEP) { memory.delete(key); return null; }
    memory.delete(key); memory.set(key, m);                                    // most recently used goes last
    return m.value;
  }
  function remember(key, value) { memory.set(key, { at: now(), value }); if (memory.size > REMEMBER) memory.delete(memory.keys().next().value); return value; }

  /* The same question asked twice at once is sent once. It is dropped from the queue only when nobody is waiting for it. */
  async function shared(key, allow, gone, work) {
    const old = recall(key);
    if (old) { counts.remembered++; return old; }
    let job = running.get(key);
    if (!job) {
      allow();
      job = { watchers: [] };
      job.done = work(() => job.watchers.every(g => g())).then(v => remember(key, v)).finally(() => running.delete(key));
      running.set(key, job);
    }
    job.watchers.push(gone);
    return job.done;
  }

  /* ---------- fitting long text ---------- */
  const fits = (task, body) => request(task, body).need <= quota.room(models(task)[0]) * 0.97;
  function parts(task, body, least = 1) {
    for (let n = least; n <= 12; n++) {
      let list;
      if (n === 1) list = [body];
      else if (task === 'find') list = pieces(body.message, n).map(message => ({ message, found: body.found.filter(f => f && message.includes(String(f.quote ?? ''))) }));
      else if (task === 'reply') list = pieces(body.reply, n).map(reply => ({ ...body, reply }));
      else { const size = Math.ceil(body.items.length / n); list = []; for (let i = 0; i < body.items.length; i += size) list.push({ ...body, items: body.items.slice(i, i + size) }); }
      if (list.every(b => fits(task, b))) return list;
    }
    throw problem(413, TOO_LONG, { code: 'long' });
  }
  /* A chat keeps its newest turns. Then the message itself is shortened, and the AI is told so. */
  function shorten(body) {
    let b = body;
    while (!fits('chat', b) && b.turns.length > 1) b = { ...b, turns: b.turns.slice(2) };
    for (let keep = b.message.length; !fits('chat', b); ) {
      keep = Math.floor(keep * 0.8);
      if (keep < 500) throw problem(413, TOO_LONG, { code: 'long' });
      const half = Math.floor(keep / 2);
      b = { ...b, message: body.message.slice(0, half) + '\n[Part of this message was left out because it is long.]\n' + body.message.slice(-half) };
    }
    return b;
  }

  /* ---------- the jobs ---------- */
  function needKey() { if (!config().key) throw problem(503, 'AI is not set up on this server. Add a Groq key to the .env file.', { code: 'nokey' }); }

  async function run(task, body, { allow = () => {}, gone = () => false, onText } = {}) {
    try {
      needKey();
      if (task === 'chat') {
        const b = shorten(body), cut = b.message !== body.message, key = keyOf(task, JSON.stringify(b));
        const out = !onText ? await shared(key, allow, gone, g => ask(task, b, { gone: g })) : recall(key) || (allow(), remember(key, await ask(task, b, { gone, onText })));
        return cut ? { ...out, cut: true } : out;
      }
      const one = b => shared(keyOf(task, JSON.stringify(b)), allow, gone, g => ask(task, b, { gone: g }));
      const all = async list => { const out = []; for (const b of list) out.push(await one(b)); return out; };   // each part is remembered, so a retry only asks for the rest
      const list = parts(task, body);
      let out;
      try { out = await all(list); }
      catch (e) { if (e.code !== 'long') throw e; out = await all(parts(task, body, list.length * 2)); }            // Groq counted more than we did
      if (out.length === 1) return out[0];
      const field = { find: 'findings', reply: 'answers', translate: 'items' }[task];
      return { [field]: out.flatMap(o => Array.isArray(o[field]) ? o[field] : []) };
    } catch (e) { throw note(e); }
  }

  async function transcribe(audio, { allow = () => {}, gone = () => false } = {}) {
    try {
      needKey();
      const type = audioType(audio);
      if (!type) throw problem(415, 'This file is not a recording the AI can read. Use OGG, MP3, M4A, MP4, WAV, WEBM or FLAC.', {});
      return await shared(keyOf('voice', audio), allow, gone, async g => {
        const model = config().voice;
        try {
          return await quota.run(model, 0, LONGEST * 1000, async () => {
            const form = new FormData();
            form.set('model', model); form.set('response_format', 'json'); form.set('temperature', '0');
            form.set('file', new Blob([audio]), 'voice.' + type);                // the real file name stays here
            const r = await groq('/audio/transcriptions', { method: 'POST', body: form }, 180);
            quota.learn(model, r);
            const data = await r.json().catch(() => ({}));
            if (r.status === 400) throw problem(422, 'The AI could not read this recording. It may be damaged or empty.', { code: 'answer' });
            if (r.status === 413) throw problem(413, 'This recording is too large for the AI. The limit is 25 MB.', { code: 'long' });
            if (!r.ok) throw failure(r, data.error?.code || data.error?.type || '', model);
            keyState = 'accepted';
            const text = typeof data.text === 'string' ? data.text.trim() : '';
            if (!/[\p{L}\d]/u.test(text)) throw problem(422, 'The AI heard no words in this recording.', { code: 'answer' });
            return { text };
          }, g);
        } catch (e) { throw e.wait ? limited(e.wait) : e; }
      });
    } catch (e) { throw note(e); }
  }

  /* ---------- key health. Sends no client text and uses no AI checks. ---------- */
  let checkedAt = 0;
  function check(fresh) {
    const { key } = config();
    if (!key) return Promise.resolve();
    if (checking) return checking;
    if (now() - checkedAt < (fresh ? 5000 : keyState === 'accepted' ? 600_000 : 15_000) && checkedKey === key) return Promise.resolve();
    return checking = (async () => {
      try {
        const r = await groq('/models');
        if (r.status === 401 || r.status === 403) { note(failure(r, '')); return; }
        if (!r.ok) throw failure(r, '');
        const ids = ((await r.json()).data || []).map(m => m.id), s = settings();
        keyState = 'accepted'; missing.clear();
        for (const k of Object.keys(JOBS)) if (s[k] && !ids.includes(s[k])) { missing.add(s[k]); console.error('This Groq account does not offer ' + s[k] + '.'); }
      } catch (e) { if (keyState !== 'accepted') keyState = 'unknown'; if (e.expose) note(e); }
      finally { checkedAt = now(); checkedKey = key; checking = null; }
    })();
  }
  let checkedKey = '';
  async function ready() {
    await check();
    const s = config();
    return !!s.key && keyState === 'accepted' && !(missing.has(s.model) && (!s.small || missing.has(s.small)));
  }
  const left = () => { const s = config(); return s.key ? quota.left(s.model) : null; };
  async function health(fresh) {
    await check(fresh);
    const s = config();
    return {
      ai: await ready(), key: !s.key ? 'none' : keyState || 'unknown', left: left(), limit: s.key ? quota.limit(s.model) : null, checkedAt: checkedAt || null,
      models: Object.keys(JOBS).filter(k => s[k]).map(k => ({ name: s[k], job: JOBS[k], available: keyState === 'accepted' ? !missing.has(s[k]) : null, left: quota.left(s[k]), limit: quota.limit(s[k]), exact: quota.known(s[k]), used: quota.sent(s[k]), backIn: Math.ceil(quota.wait(s[k]) / 1000) })),
      remembered: counts.remembered, reused: counts.reused, lastError
    };
  }
  return { run, transcribe, ready, health, left };
}
