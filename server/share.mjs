/* Web addresses for shared workspaces (/api/ws...) and client pages (/api/client...).
   Secrets travel in the Authorization header, never in a web address, so they stay out of logs and history. */
const MAX_PROJECT = 400_000;
const bad = () => problem(400, 'The request was not in the expected form.');
const problem = (status, message, extra) => Object.assign(new Error(message), { status, expose: true, extra });
const text = (v, max, empty) => { if (typeof v !== 'string' || v.length > max || (!empty && !v.trim())) throw bad(); return v; };
const list = (v, max) => { if (!Array.isArray(v) || v.length > max) throw bad(); return v; };
const rev = v => { if (!Number.isInteger(v) || v < 0) throw bad(); return v; };
const id = v => { if (!/^[\w-]{1,80}$/.test(v || '')) throw bad(); return v; };
const page = b => ({ title: text(b.title, 200), from: text(b.from, 120), brief: text(b.brief, 60_000), questions: list(b.questions, 60).map(q => ({ id: id(q?.id), text: text(q?.text, 1500) })) });
const GONE = 'This link is not active. Please ask the person who sent it for a new one.';

export function createShare({ store, now = Date.now, limits = { ws: 240, create: 20, client: 60 } }) {
  const hits = new Map();
  function limit(kind, ip) {
    const key = kind + ip, t = now(), recent = (hits.get(key) || []).filter(x => t - x < 60_000);
    if (recent.length >= limits[kind]) throw problem(429, 'Too many requests. Wait a minute and try again.');
    recent.push(t); hits.set(key, recent);
    if (hits.size > 5000) for (const [k, v] of hits) if (t - v[v.length - 1] > 60_000) hits.delete(k);
  }
  const bearer = req => /^Bearer ([\w-]{20,100})$/.exec(req.headers.authorization || '')?.[1] || '';

  /* Returns the answer to send, or undefined when the address is not one of these. */
  return async function handle({ url, req, ip, body }) {
    const at = req.method + ' ' + url;
    if (!/^\/api\/(?:ws|client)(?:\/|$)/.test(url)) return undefined;
    if (at === 'GET /api/ws') return { on: true };
    if (at === 'POST /api/ws') { limit('create', ip); await body(1000); return { code: store.createWorkspace() }; }

    if (url.startsWith('/api/client')) {
      limit('client', ip);
      const l = store.openLink(bearer(req));
      if (!l) throw problem(404, GONE);
      const waiting = l.answersRev > 0 && l.answeredPub === l.pub;                    // sent, but not yet worked into the brief
      const show = x => ({ title: x.page.title, from: x.page.from, brief: x.page.brief, questions: x.page.questions, answers: x.answeredPub === x.pub ? x.answers : {}, pub: x.pub, waiting: x.answersRev > 0 && x.answeredPub === x.pub, approved: x.approved && { by: x.approved.by, at: x.approved.at, current: x.approved.pub === x.pub }, expires: x.expires });
      if (at === 'GET /api/client') return show(l);
      if (at === 'POST /api/client/answers') {
        const b = await body(120_000);
        if (rev(b.pub) !== l.pub) throw problem(409, 'This page was updated while you were writing. Your answers are still here. Check the questions and send again.');
        const known = new Set(l.page.questions.map(q => q.id)), answers = {};
        for (const a of list(b.answers, 60)) { if (!known.has(a?.id)) throw bad(); const v = text(a.text, 1000, true).trim(); if (v) answers[a.id] = v; }
        if (!Object.keys(answers).length) throw problem(400, 'Please answer at least one question.');
        store.answerLink(l.id, answers);
        return show(store.openLink(bearer(req)));
      }
      if (at === 'POST /api/client/approve') {
        const b = await body(2000), by = text(b.name, 120).trim();
        if (rev(b.pub) !== l.pub) throw problem(409, 'The brief was updated. Please read it again before you approve it.');
        if (waiting) throw problem(409, 'Your answers are not in the brief yet. You can approve it once it is updated.');
        if (l.page.questions.length) throw problem(409, 'Please answer the open questions first.');
        store.approveLink(l.id, by, l.page.brief, l.pub);
        return show(store.openLink(bearer(req)));
      }
      throw problem(404, 'Not found.');
    }

    limit('ws', ip);
    const ws = store.workspace(bearer(req));
    if (!ws) throw problem(401, 'This workspace code is not valid any more.');
    if (at === 'GET /api/ws/changes') { const since = Number(new URL(req.url, 'http://x').searchParams.get('since')) || 0; return Object.assign(store.changes(ws, rev(since)), { links: store.links(ws) }); }
    if (at === 'POST /api/ws/project') {
      const b = await body(MAX_PROJECT);
      if (b.data !== null && (typeof b.data !== 'object' || Array.isArray(b.data) || b.data?.id !== b.id || typeof b.data.text !== 'string')) throw bad();
      const r = store.putProject(ws, id(b.id), b.data, rev(b.base));
      if (r.conflict) throw problem(409, 'This project was changed on another device.', r.conflict);
      if (r.full) throw problem(413, 'This workspace is full. Delete some projects first.');
      return r;
    }
    if (at === 'POST /api/ws/team') {
      const b = await body(60_000);
      const r = store.putTeam(ws, { words: list(b.words, 50).map(x => text(x, 200)), questions: list(b.questions, 5).map(x => text(x, 1000)) }, rev(b.base));
      if (r.conflict) throw problem(409, 'The team checks were changed on another device.', r.conflict);
      return r;
    }
    if (at === 'POST /api/ws/link') { const b = await body(200_000); return store.createLink(ws, id(b.project), page(b)); }
    if (at === 'POST /api/ws/publish') { const b = await body(200_000), l = store.publish(ws, id(b.id), page(b)); if (!l) throw problem(404, 'That client link has ended. Create a new one.'); return l; }
    if (at === 'POST /api/ws/unlink') return { off: store.deleteLink(ws, id((await body(1000)).id)) };
    if (at === 'POST /api/ws/delete') { await body(1000); store.deleteWorkspace(ws); return { deleted: true }; }
    throw problem(404, 'Not found.');
  };
}
