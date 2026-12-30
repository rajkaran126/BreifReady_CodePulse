/* Storage for shared workspaces and client links, in one SQLite file (built into Node).
   Codes and link tokens are stored only as SHA-256 hashes: reading this file does not reveal a working code. */
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const DAY = 86_400_000;
export const LINK_DAYS = 14;
export const MAX_PROJECTS = 500;
const secret = () => randomBytes(24).toString('base64url');          // 192 random bits: cannot be guessed
const hash = s => createHash('sha256').update(String(s)).digest('hex');

export function openStore(file = ':memory:', now = Date.now) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS ws (id TEXT PRIMARY KEY, seq INTEGER NOT NULL DEFAULT 0, team TEXT, team_rev INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS project (ws TEXT NOT NULL, id TEXT NOT NULL, data TEXT, rev INTEGER NOT NULL, PRIMARY KEY (ws, id));
    CREATE TABLE IF NOT EXISTS link (id TEXT PRIMARY KEY, ws TEXT NOT NULL, project TEXT NOT NULL, page TEXT NOT NULL, pub INTEGER NOT NULL, answers TEXT NOT NULL DEFAULT '{}', answered_pub INTEGER NOT NULL DEFAULT 0, answers_rev INTEGER NOT NULL DEFAULT 0, answered_at INTEGER, approved TEXT, created INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS link_ws ON link (ws);`);
  const q = Object.fromEntries(Object.entries({
    wsAdd: 'INSERT INTO ws (id, created) VALUES (?, ?)', ws: 'SELECT * FROM ws WHERE id = ?', wsDel: 'DELETE FROM ws WHERE id = ?',
    bump: 'UPDATE ws SET seq = seq + 1 WHERE id = ? RETURNING seq', team: 'UPDATE ws SET team = ?, team_rev = ? WHERE id = ?',
    since: 'SELECT id, data, rev FROM project WHERE ws = ? AND rev > ? ORDER BY rev', one: 'SELECT data, rev FROM project WHERE ws = ? AND id = ?',
    count: 'SELECT COUNT(*) AS n FROM project WHERE ws = ? AND data IS NOT NULL',
    put: 'INSERT INTO project (ws, id, data, rev) VALUES (?, ?, ?, ?) ON CONFLICT (ws, id) DO UPDATE SET data = excluded.data, rev = excluded.rev',
    projectsDel: 'DELETE FROM project WHERE ws = ?', linksDel: 'DELETE FROM link WHERE ws = ?', linkOff: 'DELETE FROM link WHERE id = ? AND ws = ?', linkProjectDel: 'DELETE FROM link WHERE ws = ? AND project = ?',
    linkAdd: 'INSERT INTO link (id, ws, project, page, pub, created, expires) VALUES (?, ?, ?, ?, 1, ?, ?)', link: 'SELECT * FROM link WHERE id = ? AND expires > ?', links: 'SELECT * FROM link WHERE ws = ? AND expires > ? ORDER BY created DESC',
    publish: 'UPDATE link SET page = ?, pub = pub + 1 WHERE id = ? AND ws = ?', answer: 'UPDATE link SET answers = ?, answered_pub = pub, answers_rev = answers_rev + 1, answered_at = ? WHERE id = ?', approve: 'UPDATE link SET approved = ? WHERE id = ?',
    expire: 'DELETE FROM link WHERE expires <= ?'
  }).map(([k, sql]) => [k, db.prepare(sql)]));
  const all = fn => { db.exec('BEGIN IMMEDIATE'); try { const v = fn(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; } };
  const bump = ws => q.bump.get(ws).seq;
  const view = l => ({ id: l.id, project: l.project, pub: l.pub, answers: JSON.parse(l.answers), answersRev: l.answers_rev, answeredPub: l.answered_pub, answeredAt: l.answered_at, approved: l.approved ? JSON.parse(l.approved) : null, created: l.created, expires: l.expires });

  return {
    close: () => db.close(),
    cleanUp: () => q.expire.run(now()).changes,
    createWorkspace() { const code = secret(); q.wsAdd.run(hash(code), now()); return code; },
    workspace: code => q.ws.get(hash(code))?.id || null,
    /* Everything that changed after `since`. A null `data` means deleted. */
    changes(ws, since) { const w = q.ws.get(ws); return { seq: w.seq, projects: q.since.all(ws, since).map(p => ({ id: p.id, rev: p.rev, data: p.data && JSON.parse(p.data) })), team: w.team ? JSON.parse(w.team) : null, teamRev: w.team_rev }; },
    /* `base` is the revision the caller started from. A newer one on the server is returned, not overwritten. */
    putProject: (ws, id, data, base) => all(() => {
      const old = q.one.get(ws, id);
      if (old && old.rev !== base) return { conflict: { id, rev: old.rev, data: old.data && JSON.parse(old.data) } };
      if (data && !old?.data && q.count.get(ws).n >= MAX_PROJECTS) return { full: true };
      const rev = bump(ws);
      q.put.run(ws, id, data ? JSON.stringify(data) : null, rev);
      if (!data) q.linkProjectDel.run(ws, id);
      return { rev };
    }),
    putTeam: (ws, team, base) => all(() => { const w = q.ws.get(ws); if (w.team_rev !== base) return { conflict: { team: w.team ? JSON.parse(w.team) : null, teamRev: w.team_rev } }; const rev = bump(ws); q.team.run(JSON.stringify(team), rev, ws); return { rev }; }),
    deleteWorkspace: ws => all(() => { q.linksDel.run(ws); q.projectsDel.run(ws); q.wsDel.run(ws); }),

    createLink(ws, project, page) { const token = secret(), id = hash(token), expires = now() + LINK_DAYS * DAY; q.linkAdd.run(id, ws, project, JSON.stringify(page), now(), expires); return { id, token, expires, pub: 1 }; },
    links: ws => q.links.all(ws, now()).map(view),
    publish: (ws, id, page) => q.link.get(id, now())?.ws === ws ? (q.publish.run(JSON.stringify(page), id, ws), view(q.link.get(id, now()))) : null,
    deleteLink: (ws, id) => q.linkOff.run(id, ws).changes > 0,

    /* The client's side: the token is the only key, and it opens one page. */
    openLink(token) { const l = q.link.get(hash(token), now()); return l && Object.assign(view(l), { page: JSON.parse(l.page) }); },
    answerLink: (id, answers) => q.answer.run(JSON.stringify(answers), now(), id),
    approveLink: (id, by, text, pub) => q.approve.run(JSON.stringify({ by, at: now(), text, pub }), id)
  };
}
