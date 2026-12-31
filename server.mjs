/* BriefReady server: serves the site and passes AI requests to server/ai.mjs, which keeps the Groq key out of the browser.
   Client text is never logged. It is stored only when a user turns on saving or sends a client link (server/store.mjs). */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createAI, MAX_AUDIO } from './server/ai.mjs';
import { buildMessages, problem } from './server/prompts.mjs';
import { createShare } from './server/share.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MODELS = { model: 'openai/gpt-oss-120b', small: 'openai/gpt-oss-20b', voice: 'whisper-large-v3-turbo' };   // the first two must support strict structured outputs
const FILES = {
  '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/js/review.js': ['js/review.js', 'text/javascript'], '/js/conversation.js': ['js/conversation.js', 'text/javascript'], '/js/brief.js': ['js/brief.js', 'text/javascript'], '/js/export.js': ['js/export.js', 'text/javascript'],
  '/css/style.css': ['css/style.css', 'text/css'], '/js/lexicon.js': ['js/lexicon.js', 'text/javascript'], '/js/engine.js': ['js/engine.js', 'text/javascript'],
  '/js/playbooks.js': ['js/playbooks.js', 'text/javascript'], '/js/metrics.js': ['js/metrics.js', 'text/javascript'], '/js/workspace.js': ['js/workspace.js', 'text/javascript'],
  '/js/ai.js': ['js/ai.js', 'text/javascript'], '/css/ai.css': ['css/ai.css', 'text/css'],
  '/client': ['client.html', 'text/html'], '/js/client.js': ['js/client.js', 'text/javascript'], '/js/sync.js': ['js/sync.js', 'text/javascript'], '/js/clientlink.js': ['js/clientlink.js', 'text/javascript'], '/css/share.css': ['css/share.css', 'text/css'],
  '/js/guard.js': ['js/guard.js', 'text/javascript'], '/js/app.js': ['js/app.js', 'text/javascript'], '/js/answers.js': ['js/answers.js', 'text/javascript']
};
const MAX_BODY = 120_000;

/* Settings come from the host's environment, or from the private .env file.
   The file is read on each use, so a new key works without a restart. */
export function readSettings(file = path.join(ROOT, '.env')) {
  let saved = {};
  try { saved = parseEnv(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { /* no file */ }
  const get = name => (process.env[name] || saved[name] || '').trim();
  const key = get('GROQ_API_KEY');
  return { key: /^[\x21-\x7e]+$/.test(key) ? key : '', model: get('GROQ_MODEL') || MODELS.model, small: get('GROQ_SMALL_MODEL') || MODELS.small, voice: get('GROQ_VOICE_MODEL') || MODELS.voice, perDay: Number(get('GROQ_DAILY_LIMIT')) || 100 };
}

/* perMinute: AI requests from one address. Groq's own limits are handled in server/quota.mjs. */
export function createApp({ store = null, trustProxy = false, shareLimits, settings = readSettings, fetchAI = fetch, perMinute = 10, perDay = settings().perDay || 100, pause, now } = {}) {
  const ai = createAI({ settings, fetchAI, perDay, ...(pause && { pause }), ...(now && { now }) });
  const hits = new Map();
  let uploads = 0;
  function allow(ip) {
    const t = Date.now();
    if (hits.size > 5000) hits.clear();
    const recent = (hits.get(ip) || []).filter(x => t - x < 60_000);
    if (recent.length >= perMinute) throw problem(429, 'Too many AI requests. Wait a minute and try again.', { code: 'fast', retryAfter: Math.ceil((recent[0] + 60_000 - t) / 1000) });
    recent.push(t); hits.set(ip, recent);
  }

  const share = store && createShare({ store, ...(shareLimits && { limits: shareLimits }) });
  // Behind a host's proxy every visitor would share one address, so take the one the proxy added last.
  const address = req => trustProxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;

  async function readBytes(req, max, message) {
    if (Number(req.headers['content-length']) > max) throw problem(413, message);
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > max) throw problem(413, message); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  async function readBody(req, max = MAX_BODY) {
    const bytes = await readBytes(req, max, 'That is too much text to send.');
    try { const v = JSON.parse(bytes.toString('utf8')); if (v && typeof v === 'object') return v; } catch { /* below */ }
    throw problem(400, 'The request was not in the expected form.');
  }

  /* One JSON object a line: { text } as words arrive, then { done, reply } or { error }. */
  async function chat(body, options, res, left) {
    const line = v => res.write(JSON.stringify(v) + '\n');
    const open = () => { if (res.headersSent) return; left(); res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); };
    try {
      const answer = await ai.run('chat', body, { ...options, onText: text => { open(); line({ text }); } });
      open(); line({ done: true, ...answer });
    } catch (e) {
      if (!res.headersSent || e.gone) throw e;          // nothing shown yet, so it is an ordinary error
      line({ error: e.expose ? e.message : 'Something went wrong on the server.', code: e.code, retryAfter: e.retryAfter });
    }
    res.end();
  }

  return http.createServer(async (req, res) => {
    const send = (status, type, data) => { res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': type === 'application/json' ? 'no-store' : 'no-cache' }); res.end(data); };
    const json = (status, value) => send(status, 'application/json', JSON.stringify(value));
    try {
      const url = req.url.split('?')[0];
      if (req.method === 'GET' && Object.hasOwn(FILES, url)) return send(200, FILES[url][1], await readFile(path.join(ROOT, FILES[url][0])));
      if (req.method === 'GET' && url === '/api/status') return json(200, { ai: await ai.ready() });
      if (req.method === 'GET' && url === '/api/health') return json(200, await ai.health(req.url.endsWith('?fresh')));
      // Only this site's own pages may change data or spend the AI budget.
      const own = (type = /^application\/json\b/) => { let origin; try { origin = new URL(req.headers.origin).host; } catch { /* missing */ } if (origin !== req.headers.host || !type.test(req.headers['content-type'] || '')) throw problem(403, 'This request did not come from BriefReady.'); };
      if (/^\/api\/(?:ws|client)(?:\/|$)/.test(url)) {
        if (!share) throw problem(503, 'Saving is not set up on this server.');
        if (req.method !== 'GET') own();
        return json(200, await share({ url, req, ip: address(req), body: max => readBody(req, max) }));
      }
      const task = /^\/api\/(find|reply|chat|translate|voice)$/.exec(url)?.[1];
      if (!task) throw problem(404, 'Not found.');
      if (req.method !== 'POST') throw problem(405, 'Use POST.');
      let counted = false;                             // a long message is split, but it is one request here
      const options = { allow: () => { if (!counted) allow(address(req)); counted = true; }, gone: () => res.destroyed };       // nobody is waiting any more, so a queued request is not sent
      const left = () => { if (!res.headersSent && ai.left() !== null) res.setHeader('X-AI-Left', ai.left()); };
      try {
        if (task === 'voice') {
          own(/^(?:audio|video)\/|^application\/(?:ogg|octet-stream)\b/);
          if (uploads >= 3) throw problem(429, 'Other recordings are being read. Try again in a minute.', { code: 'fast', retryAfter: 60 });
          uploads++;
          try { const text = await ai.transcribe(await readBytes(req, MAX_AUDIO, 'This recording is larger than 25 MB. Send a shorter one.'), options); left(); return json(200, text); } finally { uploads--; }
        }
        own();
        const body = await readBody(req);
        buildMessages(task, body);                     // reject bad input before it counts against the limit
        if (task !== 'chat' || body.stream !== true) { const answer = await ai.run(task, body, options); left(); return json(200, answer); }
        await chat(body, options, res, left);
      } catch (e) { left(); throw e; }
    } catch (e) {
      if (e.expose) return json(e.status, { error: e.message, ...(e.extra && { current: e.extra }), ...(e.code && { code: e.code }), ...(e.retryAfter && { retryAfter: e.retryAfter }) });
      if (e.gone) return res.destroy();
      console.error('Server error:', e.name);
      json(500, { error: 'Something went wrong on the server.' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 5173, host = process.env.HOST || '127.0.0.1';
  let store = null;
  try {
    const { openStore } = await import('./server/store.mjs');
    store = openStore(path.join(process.env.STORAGE_DIR || path.join(ROOT, 'storage'), 'briefready.db'));
    store.cleanUp(); setInterval(store.cleanUp, 3_600_000).unref();
  } catch (e) { console.error('Saving is off. It needs Node 22.13 or later and a folder it can write to.', e.code || e.name); }
  createApp({ store, trustProxy: process.env.TRUST_PROXY === '1' }).listen(port, host, () => console.log(`BriefReady: http://localhost:${port}` + (readSettings().key ? '' : ' (AI is off: add GROQ_API_KEY to .env)')));
}
