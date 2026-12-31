/* Keeps us inside Groq's limits. Groq counts every person using the account together, and each model separately.
   Checked on the real account: limits refill steadily (100 a day means one more every 14 min 24 s),
   and the space reserved for the answer counts as used. Its x-ratelimit-* headers are the truth; between answers we estimate. */
const MINUTE = 60_000, DAY = 86_400_000;

/* "14m24s", "2.047s", "120ms", "1h2m3s" -> milliseconds */
export function duration(s) {
  const unit = { d: DAY, h: 3_600_000, m: MINUTE, s: 1000, ms: 1 };
  let total = 0, found = false;
  for (const [, n, u] of String(s ?? '').matchAll(/(\d+(?:\.\d+)?)(ms|[dhms])/g)) { total += n * unit[u]; found = true; }
  return found ? Math.round(total) : null;
}
/* About four characters to a token in English. Other scripts use far more, so they are counted higher. */
export function tokens(text) {
  const wide = (text.match(/[^\x00-\x7f]/g) || []).length;
  return Math.ceil((text.length - wide) / 4 + wide * 0.8);
}

const LINE = 12;                                      // more waiting requests than this are turned away

export function createQuota({ now = Date.now, pause, perDay = 100, perMinuteTokens = 8000 }) {
  const meters = new Map();
  let waiting = 0;
  const meter = name => {
    if (!meters.has(name)) meters.set(name, { name, known: false, requests: { limit: perDay, left: perDay, at: 0, reset: 0 }, tokens: { limit: perMinuteTokens, left: perMinuteTokens, at: 0, reset: 0 }, blocked: 0, sent: [], turn: Promise.resolve() });
    return meters.get(name);
  };
  const level = b => { const past = now() - b.at; return past >= b.reset ? b.limit : b.left + (b.limit - b.left) * past / b.reset; };
  const until = (b, need) => { need = Math.min(need, b.limit); return level(b) >= need ? 0 : Math.max(0, (need - b.left) / (b.limit - b.left) * b.reset - (now() - b.at)); };
  const recent = m => { m.sent = m.sent.filter(t => now() - t < DAY); return m.sent; };
  const own = m => recent(m).length < perDay ? 0 : m.sent[m.sent.length - perDay] + DAY - now();   // our own ceiling, in case the account is upgraded to a paid plan

  /* Milliseconds until this model can take a request of this size. */
  const wait = (name, need = 0) => { const m = meter(name); return Math.max(0, m.blocked - now(), own(m), until(m.tokens, need)); };

  /* One request at a time for each model. `patience` is the longest this request may wait. */
  function run(name, need, patience, work, gone) {
    const m = meter(name);
    if (waiting >= LINE) return Promise.reject(Object.assign(new Error('line'), { wait: MINUTE }));
    waiting++;
    const mine = m.turn.then(async () => {
      try {
        if (gone?.()) throw Object.assign(new Error('gone'), { gone: true });
        const ms = wait(name, need);
        if (ms > patience) throw Object.assign(new Error('limit'), { wait: ms });
        if (ms > 0) { await pause(ms / 1000 + 0.5); if (gone?.()) throw Object.assign(new Error('gone'), { gone: true }); }
      } finally { waiting--; }
      m.sent.push(now());
      if (need) m.tokens = spend(m.tokens, need, MINUTE);
      m.requests = spend(m.requests, 1, DAY);
      return work();
    });
    m.turn = mine.catch(() => {});
    return mine;
  }
  const spend = (b, n, full) => { const left = Math.max(0, level(b) - n); return { limit: b.limit, left, at: now(), reset: (b.limit - left) / b.limit * full }; };

  /* Learn from Groq's answer, whatever its status. */
  function learn(name, response) {
    const m = meter(name), get = h => response.headers.get('x-ratelimit-' + h);
    for (const kind of ['requests', 'tokens']) {
      const limit = parseFloat(get('limit-' + kind)), left = parseFloat(get('remaining-' + kind)), reset = duration(get('reset-' + kind));
      if (limit > 0 && left >= 0 && reset !== null) { m[kind] = { limit, left, at: now(), reset }; if (kind === 'requests') m.known = true; }
    }
    if (response.status === 429) { m.sent.pop(); const s = Number(response.headers.get('retry-after')); m.blocked = now() + (s > 0 ? s : 60) * 1000; }
    else if (response.ok) m.blocked = 0;
  }
  const left = name => { const m = meter(name); return Math.max(0, Math.min(Math.floor(level(m.requests) + 1e-6), perDay - recent(m).length)); };

  return { wait, run, learn, left, limit: name => Math.min(meter(name).requests.limit, perDay), known: name => meter(name).known, room: name => meter(name).tokens.limit, sent: name => recent(meter(name)).length, forget: () => meters.clear() };
}
