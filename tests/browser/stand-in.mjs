/* A private copy of the server for each group of checks, with a stand-in for Groq. No real AI request is ever made. */
import { createApp } from '../../server.mjs';
import { openStore } from '../../server/store.mjs';

const BIG = 'openai/gpt-oss-120b', SMALL = 'openai/gpt-oss-20b', VOICE = 'whisper-large-v3-turbo';
export async function serve() {
  const s = { key: 'gsk_test_only', asked: [], mode: 'ok', found: [], delay: 0, said: 'We need a shop website with 5 pages. Our budget is £900.' };
  let left = 100;
  const head = () => ({ 'x-ratelimit-limit-requests': '100', 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-remaining-requests': String(left), 'x-ratelimit-remaining-tokens': '8000', 'x-ratelimit-reset-requests': '14m24s', 'x-ratelimit-reset-tokens': '0s' });
  const reply = content => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) } }] }, { headers: head() });
  async function fetchAI(url, o) {
    if (o.headers?.Authorization !== 'Bearer gsk_test_only') return Response.json({ error: { code: 'invalid_api_key', message: 'no' } }, { status: 401 });
    if (url.endsWith('/models')) return Response.json({ data: [BIG, SMALL, VOICE].map(id => ({ id })) });
    if (s.delay) await new Promise(r => setTimeout(r, s.delay));
    if (s.mode === 'limit') return Response.json({ error: { code: 'rate_limit_exceeded', message: 'x' } }, { status: 429, headers: { ...head(), 'retry-after': '600', 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-reset-requests': '10m' } });
    if (o.body instanceof FormData) { s.asked.push('voice'); return Response.json({ text: s.said }, { headers: head() }); }
    const body = JSON.parse(o.body), task = body.response_format?.json_schema?.name || 'chat', last = body.messages.at(-1).content;
    s.asked.push(task); if (body.model === BIG) left--;
    if (task === 'find') return reply({ findings: s.found });
    if (task === 'reply') return reply({ answers: [] });
    if (task === 'translate') return reply({ items: JSON.parse(last).items.map(t => 'हिन्दी ' + t) });
    const words = 'Ask about the budget first, then the date.'.match(/\S+\s*/g), line = v => 'data: ' + JSON.stringify(v) + '\n\n', enc = new TextEncoder();
    return new Response(new ReadableStream({ async start(c) { for (const w of words) { c.enqueue(enc.encode(line({ choices: [{ delta: { content: w } }] }))); await new Promise(r => setTimeout(r, 60)); } c.enqueue(enc.encode(line({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n')); c.close(); } }), { headers: head() });
  }
  const app = createApp({ store: openStore(), perMinute: 1000, fetchAI, settings: () => ({ key: s.key, model: BIG, small: SMALL, voice: VOICE, perDay: 100 }) });
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  return Object.assign(s, { url: 'http://127.0.0.1:' + app.address().port + '/', stop() { app.closeAllConnections(); app.close(); } });
}
