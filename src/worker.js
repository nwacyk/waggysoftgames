// WaggySoft API: leaderboards and play stats.
// Static files are served by Cloudflare's asset handler; only /api/* reaches this code.
// Storage is one D1 table, created automatically on first use.

const DAY = 864e5;
const LAUNCH = Date.UTC(2026, 11, 5); // Jellybean Jar #1

const jarNumber = (now) => Math.floor((now - LAUNCH) / DAY) + 1;

// Per-game rules. `dir` is how the leaderboard sorts (DESC = higher is better).
// `stats` lists the only stat keys a game may send, with their type (n = number, s = short text).
const GAMES = {
  'jellybean-jar': {
    dir: 'DESC',
    board: (b) => /^daily-\d{1,5}$/.test(b) || /^endless-(easy|medium|hard)$/.test(b),
    check(board, score, now) {
      if (board.startsWith('daily-')) {
        const n = +board.slice(6);
        return Math.abs(n - jarNumber(now)) <= 1 && score >= 0 && score <= 5000;
      }
      return score >= 0 && score <= 1e7;
    },
    stats: { rank: 's', grades: 's', exact: 'n', answered: 'n', streak: 'n' },
    // New scoring from Dec 11, 2026 (midnight US Eastern): Endless boards only count runs posted after it.
    // Older runs stay in the database but no longer show or rank.
    // Jar #7 (Dec 11) had its questions re-tiered mid-morning, so its board restarts then too.
    resetAt: (board) => (board.startsWith('endless-') ? Date.UTC(2026, 11, 11, 5)
      : board === 'daily-7' ? Date.UTC(2026, 11, 11, 12, 44) : 0),
  },
  nucleus: {
    dir: 'DESC',
    board: (b) => /^(classic|catalyst-(5|10)b?)$/.test(b),
    check(board, score) {
      if (board === 'classic') return score >= 0 && score <= 5000;
      const levels = +board.match(/\d+/)[0];
      return score >= 0 && score <= levels * 1e6 + 999999;
    },
    stats: { words: 'n', possible: 'n', best: 's', bestPts: 'n', start: 's', bonus: 's', cleared: 'n', levels: 'n', total: 'n' },
  },
  wordslinger: {
    dir: 'ASC', // average draw time in seconds: lower is better
    board: (b) => /^bot-(easy|medium|hard)$/.test(b),
    check: (board, score) => score >= 0.3 && score <= 120,
    stats: { you: 'n', bot: 'n', bestOf: 'n', fastest: 'n', rounds: 'n' },
  },
};

// Names: 1–8 letters, numbers, spaces and a little punctuation, with a basic word filter.
const BLOCK = ['fuck', 'shit', 'cunt', 'bitch', 'dick', 'cock', 'pussy', 'slut', 'whore', 'fag', 'nigg', 'nigga', 'kike', 'spic', 'chink', 'retard', 'rape', 'nazi', 'hitler', 'penis', 'vagina', 'porn', 'twat', 'wank', 'asshole', 'tranny', 'dyke', 'coon', 'jizz', 'cum'];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i' };
function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  if (len < 1 || len > 8) return null;
  if (!/^[\p{L}\p{N} _.\-!?']+$/u.test(name)) return null;
  const flat = name.toLowerCase().replace(/[0-9@$!]/g, (c) => LEET[c] || c).replace(/[^a-z]/g, '');
  if (BLOCK.some((w) => flat.includes(w))) return null;
  return name;
}

function cleanStats(game, raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, type] of Object.entries(GAMES[game].stats)) {
    const v = raw[k];
    if (type === 'n' && typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 100) / 100;
    if (type === 's' && typeof v === 'string') out[k] = v.replace(/[\u0000-\u001f<>]/g, '').slice(0, 40);
  }
  return out;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    game TEXT NOT NULL,
    mode TEXT,
    board TEXT,
    pid TEXT,
    ip TEXT,
    started_at INTEGER,
    finished_at INTEGER,
    score REAL,
    stats TEXT,
    name TEXT,
    joined_at INTEGER,
    hidden INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS runs_board ON runs (game, board, joined_at)`,
  `CREATE INDEX IF NOT EXISTS runs_started ON runs (started_at)`,
  `CREATE INDEX IF NOT EXISTS runs_finished ON runs (finished_at)`,
  `CREATE INDEX IF NOT EXISTS runs_ip ON runs (ip, started_at)`,
];
let ready = null;
const ensureSchema = (db) => (ready ??= db.batch(SCHEMA.map((s) => db.prepare(s))).catch((e) => { ready = null; throw e; }));

const json = (data, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache } });
const fail = (status, error) => json({ error }, status);

async function body(request) {
  if (request.method !== 'POST') throw fail(405, 'POST only');
  const text = await request.text();
  if (text.length > 4096) throw fail(413, 'Too large');
  try { return JSON.parse(text) || {}; } catch { throw fail(400, 'Bad JSON'); }
}

async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// The visitor's IP is never stored: only a hash that changes every day, used for rate limits.
async function ipHash(request, env, now) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  return (await sha(`${env.SALT || 'waggysoft'}|${Math.floor(now / DAY)}|${ip}`)).slice(0, 16);
}
async function limited(db, ip, column, max, now) {
  const row = await db.prepare(`SELECT COUNT(*) n FROM runs WHERE ip = ?1 AND ${column} >= ?2`).bind(ip, now - 10 * 60e3).first();
  return row.n >= max;
}

const cleanPid = (p) => (typeof p === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(p) ? p : null);
const cleanMode = (m) => (typeof m === 'string' && /^[a-z0-9-]{1,24}$/.test(m) ? m : null);

async function start(request, env, now) {
  const b = await body(request);
  if (!GAMES[b.game]) return fail(400, 'Unknown game');
  const ip = await ipHash(request, env, now);
  if (await limited(env.DB, ip, 'started_at', 150, now)) return fail(429, 'Slow down');
  const id = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO runs (id, game, mode, pid, ip, started_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(id, b.game, cleanMode(b.mode), cleanPid(b.pid), ip, now).run();
  return json({ run: id });
}

async function finish(request, env, now) {
  const b = await body(request);
  const g = GAMES[b.game];
  if (!g) return fail(400, 'Unknown game');
  const ip = await ipHash(request, env, now);
  if (await limited(env.DB, ip, 'finished_at', 80, now)) return fail(429, 'Slow down');
  const score = typeof b.score === 'number' && Number.isFinite(b.score) ? b.score : null;
  let board = typeof b.board === 'string' && g.board(b.board) ? b.board : null;
  if (board && (score === null || !g.check(board, score, now))) board = null; // still counted as a play, just not on a board
  const stats = JSON.stringify(cleanStats(b.game, b.stats));
  let id = null;
  if (typeof b.run === 'string' && /^[0-9a-f-]{36}$/.test(b.run)) {
    const r = await env.DB.prepare('UPDATE runs SET board = ?1, score = ?2, stats = ?3, finished_at = ?4, mode = COALESCE(mode, ?5) WHERE id = ?6 AND game = ?7 AND finished_at IS NULL')
      .bind(board, score, stats, now, cleanMode(b.mode), b.run, b.game).run();
    if (r.meta.changes) id = b.run;
  }
  if (!id) {
    id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO runs (id, game, mode, board, pid, ip, finished_at, score, stats) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)')
      .bind(id, b.game, cleanMode(b.mode), board, cleanPid(b.pid), ip, now, score, stats).run();
  }
  return json({ token: board ? id : null });
}

const SINCE = { all: 0, week: 7 * DAY, today: DAY };

async function ranked(db, game, board, since, limit) {
  const dir = GAMES[game].dir;
  since = Math.max(since, GAMES[game].resetAt ? GAMES[game].resetAt(board) : 0);
  const { results } = await db.prepare(
    `SELECT id, pid, name, score, stats, joined_at FROM (
       SELECT id, pid, name, score, stats, joined_at,
         ROW_NUMBER() OVER (PARTITION BY COALESCE(pid, id) ORDER BY score ${dir}, joined_at ASC) rn
       FROM runs WHERE game = ?1 AND board = ?2 AND name IS NOT NULL AND hidden = 0 AND joined_at >= ?3)
     WHERE rn = 1 ORDER BY score ${dir}, joined_at ASC LIMIT ?4`
  ).bind(game, board, since, limit).all();
  return results;
}

async function join(request, env, now) {
  const b = await body(request);
  if (typeof b.token !== 'string' || !/^[0-9a-f-]{36}$/.test(b.token)) return fail(400, 'Bad token');
  const name = cleanName(b.name);
  if (!name) return fail(400, 'Pick a different name (1–8 letters or numbers)');
  const ip = await ipHash(request, env, now);
  if (await limited(env.DB, ip, 'joined_at', 25, now)) return fail(429, 'Slow down');
  const run = await env.DB.prepare('SELECT * FROM runs WHERE id = ?1').bind(b.token).first();
  if (!run || !run.board || !run.finished_at) return fail(404, 'That result can’t be posted');
  if (run.name) return fail(409, 'Already on the leaderboard');
  if (now - run.finished_at > DAY) return fail(410, 'Too late to post this one');
  await env.DB.prepare('UPDATE runs SET name = ?1, joined_at = ?2, ip = ?3 WHERE id = ?4 AND name IS NULL').bind(name, now, ip, run.id).run();
  const list = await ranked(env.DB, run.game, run.board, 0, 1000);
  let i = list.findIndex((r) => r.id === run.id);
  const best = i < 0;
  if (best && run.pid) i = list.findIndex((r) => r.pid === run.pid);
  return json({ name, board: run.board, rank: i < 0 ? null : i + 1, notBest: best });
}

async function leaderboard(url, env, now) {
  const game = url.searchParams.get('game'), board = url.searchParams.get('board') || '';
  if (!GAMES[game] || !GAMES[game].board(board)) return fail(400, 'Unknown board');
  const period = SINCE[url.searchParams.get('period')] !== undefined ? url.searchParams.get('period') : 'all';
  const rows = await ranked(env.DB, game, board, period === 'all' ? 0 : now - SINCE[period], 50);
  const me = cleanPid(url.searchParams.get('me'));
  return json({
    game, board, period,
    entries: rows.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, stats: JSON.parse(r.stats || '{}'), at: r.joined_at, mine: !!me && r.pid === me })),
  }, 200, me ? 'no-store' : 'public, max-age=15');
}

async function boards(url, env) {
  const game = url.searchParams.get('game');
  if (!GAMES[game]) return fail(400, 'Unknown game');
  const { results } = await env.DB.prepare(
    `SELECT board, COUNT(DISTINCT COALESCE(pid, id)) players, MAX(joined_at) last FROM runs
     WHERE game = ?1 AND name IS NOT NULL AND hidden = 0 GROUP BY board ORDER BY last DESC LIMIT 60`
  ).bind(game).all();
  return json({ game, boards: results }, 200, 'public, max-age=30');
}

// ---------- internal dashboard (needs the ADMIN_KEY secret) ----------

async function isAdmin(request, env) {
  if (!env.ADMIN_KEY) return false;
  const got = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [a, b] = await Promise.all([sha(got), sha(env.ADMIN_KEY)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0 && got.length > 0;
}

async function summary(url, env, now) {
  const days = Math.min(365, Math.max(1, +url.searchParams.get('days') || 30));
  const tz = Math.max(-840, Math.min(840, +url.searchParams.get('tz') || 0)); // minutes east of UTC
  const from = now - days * DAY, d1 = now - DAY, d7 = now - 7 * DAY;
  const local = (col) => `strftime('%Y-%m-%d', (${col} / 1000) + ${tz * 60}, 'unixepoch')`;
  const db = env.DB;
  const q = (sql, ...args) => db.prepare(sql).bind(...args);
  const [totals, games, modes, daily, hours, boardRows, recent, returning, sessions] = await db.batch([
    q(`SELECT
         SUM(started_at >= ?1) starts, SUM(finished_at >= ?1) finishes, SUM(joined_at >= ?1) joins,
         COUNT(DISTINCT CASE WHEN COALESCE(started_at, finished_at) >= ?1 THEN pid END) players,
         SUM(started_at >= ?2) starts1, COUNT(DISTINCT CASE WHEN COALESCE(started_at, finished_at) >= ?2 THEN pid END) players1,
         SUM(started_at >= ?3) starts7, COUNT(DISTINCT CASE WHEN COALESCE(started_at, finished_at) >= ?3 THEN pid END) players7,
         COUNT(*) allRuns
       FROM runs`, from, d1, d7),
    q(`SELECT game, SUM(started_at >= ?1) starts, SUM(finished_at >= ?1) finishes, SUM(joined_at >= ?1) joins,
         COUNT(DISTINCT CASE WHEN COALESCE(started_at, finished_at) >= ?1 THEN pid END) players
       FROM runs GROUP BY game`, from),
    q(`SELECT game, COALESCE(mode, '—') mode, SUM(started_at >= ?1) starts, SUM(finished_at >= ?1) finishes
       FROM runs WHERE COALESCE(started_at, finished_at) >= ?1 GROUP BY game, mode ORDER BY starts DESC`, from),
    q(`SELECT ${local('started_at')} day, game, COUNT(*) starts, COUNT(DISTINCT pid) players
       FROM runs WHERE started_at >= ?1 GROUP BY day, game ORDER BY day`, from),
    q(`SELECT CAST(strftime('%H', (started_at / 1000) + ${tz * 60}, 'unixepoch') AS INTEGER) hour, COUNT(*) starts
       FROM runs WHERE started_at >= ?1 GROUP BY hour`, from),
    q(`SELECT game, board, COUNT(*) plays, SUM(name IS NOT NULL) entries, AVG(score) avg, MAX(score) hi, MIN(score) lo
       FROM runs WHERE board IS NOT NULL AND finished_at >= ?1 GROUP BY game, board ORDER BY plays DESC LIMIT 40`, from),
    q(`SELECT id, game, board, name, score, stats, joined_at, hidden FROM runs
       WHERE name IS NOT NULL ORDER BY joined_at DESC LIMIT 60`),
    q(`SELECT COUNT(*) n FROM (SELECT pid FROM runs WHERE started_at >= ?1 AND pid IS NOT NULL
         GROUP BY pid HAVING COUNT(DISTINCT ${local('started_at')}) > 1)`, from),
    q(`SELECT game, AVG(finished_at - started_at) / 1000.0 secs FROM runs
       WHERE started_at >= ?1 AND finished_at IS NOT NULL AND finished_at - started_at < 3 * 3600000 GROUP BY game`, from),
  ]);
  return json({
    days, tz, generated: now,
    totals: totals.results[0], returning: returning.results[0].n,
    games: games.results, modes: modes.results, daily: daily.results, hours: hours.results,
    boards: boardRows.results.map((r) => ({ ...r, dir: GAMES[r.game]?.dir })),
    sessions: sessions.results,
    recent: recent.results.map((r) => ({ ...r, stats: JSON.parse(r.stats || '{}') })),
  });
}

async function hide(request, env) {
  const b = await body(request);
  if (typeof b.id !== 'string') return fail(400, 'Bad id');
  const r = await env.DB.prepare('UPDATE runs SET hidden = ?1 WHERE id = ?2').bind(b.hidden ? 1 : 0, b.id).run();
  return json({ ok: r.meta.changes > 0 });
}

const ROUTES = {
  'POST /api/start': (r, u, e, n) => start(r, e, n),
  'POST /api/finish': (r, u, e, n) => finish(r, e, n),
  'POST /api/join': (r, u, e, n) => join(r, e, n),
  'GET /api/leaderboard': (r, u, e, n) => leaderboard(u, e, n),
  'GET /api/boards': (r, u, e) => boards(u, e),
};
const ADMIN = {
  'GET /api/admin/summary': (r, u, e, n) => summary(u, e, n),
  'POST /api/admin/hide': (r, u, e) => hide(r, e),
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const key = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
    try {
      if (!env.DB) return fail(503, 'Database not connected');
      await ensureSchema(env.DB);
      const now = Date.now();
      if (ROUTES[key]) return await ROUTES[key](request, url, env, now);
      if (ADMIN[key]) {
        if (!env.ADMIN_KEY) return fail(503, 'ADMIN_KEY secret is not set');
        if (!(await isAdmin(request, env))) return fail(401, 'Wrong key');
        return await ADMIN[key](request, url, env, now);
      }
      return fail(404, 'Not found');
    } catch (e) {
      if (e instanceof Response) return e;
      console.error(e);
      return fail(500, 'Server error');
    }
  },
};
