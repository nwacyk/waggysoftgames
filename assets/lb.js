/* WaggySoft leaderboards: shared by every game and the /leaderboards/ page.
   window.WS.start(game, mode)            count a play when a round starts
   window.WS.post(el, {game, mode, board, key, score, stats, summary, btnClass, auto})
                                          record a finished round; if it can go on a board, show "Join leaderboard" in el.
                                          With auto: true the join form offers "post my scores automatically"; once the
                                          player ticks it, later rounds of that game go on the board without asking.
   window.WS.openBoards(game, board)      show the leaderboard in a pop-up */
(() => {
  if (window.WS) return;
  const API = '/api';
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  };
  const pid = (() => {
    let id = store.get('waggysoft-pid');
    if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,40}$/.test(id)) {
      id = (crypto.randomUUID ? crypto.randomUUID() : 'p-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
      store.set('waggysoft-pid', id);
    }
    return id;
  })();
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  async function api(path, data) {
    const r = await fetch(API + path, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), keepalive: true } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong');
    return j;
  }

  // ---------- what each game's boards are called, and how scores read ----------
  const LAUNCH = new Date(2026, 11, 5);
  const jarNo = () => { const n = new Date(); const t = new Date(n.getFullYear(), n.getMonth(), n.getDate()); return Math.max(1, Math.round((t - LAUNCH) / 864e5) + 1); };
  const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '');
  const GAMES = {
    'jellybean-jar': {
      name: 'Jellybean Jar', href: '/jellybean-jar/',
      boards: () => [`daily-${jarNo()}`, 'endless-easy', 'endless-medium', 'endless-hard'],
      label(b) { return b.startsWith('daily-') ? `Jar #${b.slice(6)}` : `Endless · ${b.slice(8).replace(/^./, (c) => c.toUpperCase())}`; },
      score: (e) => `${fmt(e.score)} beans`,
      detail(e, b) {
        const s = e.stats;
        return b.startsWith('daily-') ? [s.rank, s.grades, s.exact ? `${s.exact} exact` : ''].filter(Boolean).join(' · ')
          : [s.answered != null ? `${s.answered} answered` : '', s.streak ? `best streak ${s.streak}` : ''].filter(Boolean).join(' · ');
      },
      daily: (b) => b.startsWith('daily-'),
    },
    nucleus: {
      name: 'Nucleus', href: '/nucleus/',
      boards: () => ['classic', 'catalyst-5', 'catalyst-10', 'catalyst-5b', 'catalyst-10b'],
      label(b) { if (b === 'classic') return 'Classic'; const m = b.match(/(\d+)(b?)/); return `Catalyst · ${m[1]} levels${m[2] ? ' + bonus' : ''}`; },
      score(e, b) { return b === 'classic' ? `${fmt(e.score)}` : `${e.stats.cleared ?? Math.floor(e.score / 1e6)}/${e.stats.levels ?? b.match(/\d+/)[0]} levels`; },
      detail(e, b) {
        const s = e.stats;
        if (b === 'classic') return [s.words != null ? `${s.words} word${s.words === 1 ? '' : 's'}` : '', s.best ? `best ${s.best}${s.bestPts ? ` (${s.bestPts})` : ''}` : '', s.start ? `${s.start} + ${s.bonus || ''}` : ''].filter(Boolean).join(' · ');
        return s.total != null ? `total score ${fmt(s.total)}` : '';
      },
    },
    wordslinger: {
      name: 'Wordslinger', href: '/wordslinger/',
      boards: () => ['bot-easy', 'bot-medium', 'bot-hard'],
      label: (b) => ({ 'bot-easy': 'vs Dusty', 'bot-medium': 'vs Ruby', 'bot-hard': 'vs The Kid' })[b] || b,
      score: (e) => `${Number(e.score).toFixed(1)}s`,
      detail(e) {
        const s = e.stats;
        return [s.you != null ? `won ${s.you}–${s.bot}` : '', s.fastest ? `fastest ${Number(s.fastest).toFixed(1)}s` : ''].filter(Boolean).join(' · ');
      },
      note: 'Ranked by average draw time in a won duel. Lower is faster.',
    },
  };

  // ---------- styles (WaggySoft yellow and blue, the same in every game) ----------
  const css = `
.wsl-join{margin:14px auto 0;max-width:340px;text-align:center;font-size:15px}
.wsl-join .wsl-jbtn{min-height:40px;padding:8px 16px;font-size:14px;cursor:pointer}
.wsl-join .wsl-jbtn.wsl-def{border:2px solid currentColor;border-radius:999px;background:transparent;color:inherit;font:inherit;font-weight:700}
.wsl-form{display:grid;gap:8px;text-align:left}
.wsl-form label{font-weight:700;font-size:14px}
.wsl-row{display:flex;gap:8px}
.wsl-form input{flex:1;min-width:0;min-height:44px;padding:8px 12px;border:2px solid currentColor;border-radius:10px;background:#fff;color:#14141a;font:600 17px/1.2 system-ui,sans-serif;letter-spacing:.04em}
.wsl-form .wsl-sub{min-height:44px;padding:0 16px;border:2px solid #0D2470;border-radius:10px;background:#1840C8;color:#FFD21F;cursor:pointer;font:700 15px system-ui,sans-serif}
.wsl-small{font-size:13px;opacity:.8;margin:0}
.wsl-link{background:none;border:0;padding:4px;color:inherit;font:inherit;font-weight:700;text-decoration:underline;cursor:pointer}
.wsl-err{color:#c81e3a;background:#fff;border-radius:8px;padding:4px 8px;font-size:13px;font-weight:700;margin:0}
.wsl-done{font-weight:700}
.wsl-auto{display:flex;gap:8px;align-items:center;font-size:14px;font-weight:600}
.wsl-auto input{width:20px;height:20px;min-height:0;flex:none;accent-color:#1840C8}
.wsl-ov{position:fixed;inset:0;z-index:2147483000;background:rgba(13,36,112,.55);display:flex;align-items:flex-end;justify-content:center;padding:12px}
@media(min-width:600px){.wsl-ov{align-items:center}}
.wsl-pan{width:100%;max-width:480px;max-height:88vh;display:flex;flex-direction:column;background:#FFD21F;color:#0D2470;border:3px solid #0D2470;border-radius:24px;box-shadow:8px 8px 0 #0D2470;font:16px/1.4 'Bricolage Grotesque',system-ui,sans-serif;text-align:left;overflow:hidden}
.wsl-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:16px 18px 8px}
.wsl-head h2{margin:0;font:800 22px/1.1 'Bricolage Grotesque',system-ui,sans-serif;color:#1840C8}
.wsl-head h2 small{display:block;font-size:13px;color:#0D2470;font-weight:700;opacity:.8}
.wsl-x{width:44px;height:44px;flex:0 0 44px;border:3px solid #0D2470;border-radius:50%;background:#fff;color:#0D2470;font:800 18px system-ui;cursor:pointer}
.wsl-chips[hidden]{display:none}
.wsl-chips{display:flex;gap:6px;flex-wrap:wrap;padding:4px 18px 8px}
.wsl-chip{min-height:36px;padding:4px 12px;border:2px solid #0D2470;border-radius:999px;background:#fff;color:#0D2470;font:700 13px system-ui,sans-serif;cursor:pointer}
.wsl-chip[aria-pressed=true]{background:#1840C8;color:#FFD21F}
.wsl-body{overflow:auto;padding:4px 18px 8px;flex:1}
.wsl-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.wsl-list li{display:grid;grid-template-columns:34px 1fr auto;gap:2px 10px;align-items:center;background:#fff;border:2px solid #0D2470;border-radius:14px;padding:8px 12px}
.wsl-list li.me{background:#DDE7FF}
.wsl-rk{font:800 18px system-ui;color:#1840C8;text-align:center}
.wsl-list li:nth-child(1) .wsl-rk{color:#E0301E}
.wsl-nm{font-weight:800;font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wsl-sc{font-weight:800;font-size:17px;text-align:right;white-space:nowrap}
.wsl-dt{grid-column:2/4;font-size:13px;color:#3A4456;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wsl-empty{background:#fff;border:2px dashed #0D2470;border-radius:14px;padding:18px;text-align:center;margin:0}
.wsl-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 18px 16px;font-size:14px}
.wsl-foot a{color:#1840C8;font-weight:800}
.wsl-note{margin:0 0 8px;font-size:13px;color:#3A4456}`;
  function ensureCss() {
    if (document.getElementById('wsl-css')) return;
    const st = document.createElement('style');
    st.id = 'wsl-css';
    st.textContent = css;
    document.head.appendChild(st);
  }

  // ---------- plays ----------
  const runs = {};
  function start(game, mode) {
    runs[game] = api('/start', { game, mode, pid }).then((r) => r.run).catch(() => null);
  }
  const pending = {};
  function finish(o) {
    const k = o.key ? 'waggysoft-res:' + o.key : null;
    if (k) {
      const saved = store.get(k);
      if (saved) return Promise.resolve(saved);
      if (pending[k]) return pending[k];
    }
    const run = runs[o.game] || Promise.resolve(null);
    delete runs[o.game];
    const p = run
      .then((r) => api('/finish', { run: r, game: o.game, mode: o.mode, board: o.board || null, score: o.score, stats: o.stats || {}, pid }))
      .then((r) => {
        const rec = { token: r.token, game: o.game, board: r.token ? o.board : null, summary: o.summary || '', at: Date.now() };
        if (k) store.set(k, rec);
        return rec;
      })
      .catch(() => ({ token: null, failed: true }));
    if (k) pending[k] = p;
    return p;
  }

  // ---------- auto-posting (per game, only after the player opts in) ----------
  const autoGames = () => { const a = store.get('waggysoft-auto'); return Array.isArray(a) ? a : []; };
  const isAuto = (game) => autoGames().includes(game);
  const setAuto = (game, on) => store.set('waggysoft-auto', on ? [...new Set([...autoGames(), game])] : autoGames().filter((g) => g !== game));

  // ---------- "Join leaderboard" ----------
  function post(el, o) {
    ensureCss();
    const box = document.createElement('div');
    box.className = 'wsl-join';
    if (el) { el.querySelectorAll('.wsl-join').forEach((n) => n.remove()); el.appendChild(box); }
    const k = o.key ? 'waggysoft-res:' + o.key : null;
    finish(o).then((rec) => {
      if (!rec.token || !o.board) { box.remove(); return; }
      const label = GAMES[o.game].label(o.board);
      const save = (patch) => { Object.assign(rec, patch); if (k) store.set(k, rec); };
      const doneView = () => {
        const auto = o.auto && isAuto(o.game);
        if (o.auto) { // opted in: the join button becomes "See leaderboard"
          const j = rec.joined;
          box.innerHTML = `<button type="button" class="wsl-jbtn wsl-view ${o.btnClass ? esc(o.btnClass) : 'wsl-def'}">See leaderboard</button>
            <p class="wsl-small" style="margin-top:8px">Posted as ${esc(j.name)}${j.rank ? ` · #${j.rank} on ${esc(label)}` : ''}${j.notBest ? ' (your best stays up)' : ''}${auto ? ' · <a href="#" role="button" class="wsl-stop" style="color:inherit;font-weight:700;white-space:nowrap">Stop auto-posting</a>' : ''}</p>`;
          box.querySelector('.wsl-view').onclick = () => openBoards(o.game, o.board);
          const st = box.querySelector('.wsl-stop');
          if (st) st.onclick = (e) => { e.preventDefault(); setAuto(o.game, false); doneView(); };
          return;
        }
        box.innerHTML = `<p class="wsl-done">${esc(rec.joined.name)} is on the ${esc(label)} board${rec.joined.rank ? ` at #${rec.joined.rank}` : ''}${rec.joined.notBest ? ' (your best score stays up)' : ''}.</p>
          <button type="button" class="wsl-link wsl-view">View leaderboard</button>
          ${auto ? `<p class="wsl-small">Your scores post automatically. <button type="button" class="wsl-link wsl-stop">Stop</button></p>` : ''}`;
        box.querySelector('.wsl-view').onclick = () => openBoards(o.game, o.board);
        const stop = box.querySelector('.wsl-stop');
        if (stop) stop.onclick = () => { setAuto(o.game, false); doneView(); };
      };
      const join = async (name) => {
        const r = await api('/join', { token: rec.token, name });
        store.set('waggysoft-name', r.name);
        save({ joined: { name: r.name, rank: r.rank, notBest: r.notBest } });
        doneView();
      };
      const idle = (tryAuto) => {
        if (rec.joined) return doneView();
        if (Date.now() - rec.at > 23 * 3600e3) { box.remove(); return; }
        const name = store.get('waggysoft-name');
        if (tryAuto && o.auto && isAuto(o.game) && name) {
          box.innerHTML = `<p class="wsl-small">Posting to the ${esc(label)} board as ${esc(name)}…</p>`;
          join(name).catch((x) => {
            if (/Already/.test(x.message)) { save({ joined: rec.joined || { name } }); return doneView(); }
            idle(false);
          });
          return;
        }
        box.innerHTML = `<button type="button" class="wsl-jbtn ${o.btnClass ? esc(o.btnClass) : 'wsl-def'}">Join leaderboard</button>`;
        box.querySelector('button').onclick = form;
      };
      const form = () => {
        const last = store.get('waggysoft-name') || '';
        box.innerHTML = `<form class="wsl-form" novalidate>
          <label for="wsl-name">Your name for the ${esc(label)} board</label>
          <div class="wsl-row"><input id="wsl-name" maxlength="8" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="send" placeholder="8 letters max" value="${esc(last)}">
          <button type="submit" class="wsl-sub">Post</button></div>
          ${o.auto ? `<label class="wsl-auto"><input type="checkbox" class="wsl-autobox" ${isAuto(o.game) || !store.get('waggysoft-auto-asked:' + o.game) ? 'checked' : ''}> Post my scores automatically from now on</label>` : ''}
          ${rec.summary ? `<p class="wsl-small">Posts: ${esc(rec.summary)}</p>` : ''}
          <p class="wsl-err" hidden></p>
          <button type="button" class="wsl-link wsl-cancel">Not now</button></form>`;
        const f = box.querySelector('form'), inp = f.querySelector('input'), err = f.querySelector('.wsl-err');
        inp.focus({ preventScroll: true });
        f.querySelector('.wsl-cancel').onclick = () => idle(false);
        f.onsubmit = async (e) => {
          e.preventDefault();
          const name = inp.value.replace(/\s+/g, ' ').trim();
          if (!name) { err.textContent = 'Type a name first.'; err.hidden = false; return; }
          const btn = f.querySelector('.wsl-sub');
          btn.disabled = true; err.hidden = true;
          const ab = f.querySelector('.wsl-autobox');
          try {
            await join(name);
            if (ab) { store.set('waggysoft-auto-asked:' + o.game, true); setAuto(o.game, ab.checked); doneView(); }
          } catch (x) {
            err.textContent = x.message; err.hidden = false; btn.disabled = false;
            if (/Already|Too late|can’t be posted/.test(x.message)) { save({ joined: rec.joined || null }); }
          }
        };
      };
      idle(true);
    });
    return box;
  }

  // ---------- the leaderboard list ----------
  async function fetchBoard(game, board, period) {
    return api(`/leaderboard?game=${encodeURIComponent(game)}&board=${encodeURIComponent(board)}&period=${period || 'all'}&me=${encodeURIComponent(pid)}`);
  }
  function listHtml(game, board, entries) {
    const g = GAMES[game];
    if (!entries.length) return `<p class="wsl-empty">No one on this board yet. Finish a round and tap <b>Join leaderboard</b> to be first.</p>`;
    return `<ol class="wsl-list">${entries.map((e) => `<li class="${e.mine ? 'me' : ''}"><span class="wsl-rk">${e.rank}</span><span class="wsl-nm">${esc(e.name)}${e.mine ? ' <small>(you)</small>' : ''}</span><span class="wsl-sc">${esc(g.score(e, board))}</span><span class="wsl-dt">${esc(g.detail(e, board))}</span></li>`).join('')}</ol>`;
  }

  // ---------- pop-up ----------
  function openBoards(game, board) {
    ensureCss();
    const g = GAMES[game];
    if (!g) return;
    const opener = document.activeElement;
    let cur = board && g.boards().includes(board) ? board : (board || g.boards()[0]);
    let period = 'all';
    const ov = document.createElement('div');
    ov.className = 'wsl-ov';
    ov.innerHTML = `<div class="wsl-pan" role="dialog" aria-modal="true" aria-labelledby="wsl-t">
      <div class="wsl-head"><h2 id="wsl-t"><small>${esc(g.name)}</small>Leaderboard</h2><button type="button" class="wsl-x" aria-label="Close">✕</button></div>
      <div class="wsl-chips" data-k="board"></div><div class="wsl-chips" data-k="period"></div>
      <div class="wsl-body" aria-live="polite"></div>
      <div class="wsl-foot"><span>Top 50, one spot each</span><a href="/leaderboards/#${encodeURIComponent(game)}">All leaderboards →</a></div></div>`;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); if (opener && opener.focus) opener.focus({ preventScroll: true }); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    ov.querySelector('.wsl-x').onclick = close;
    const boardsEl = ov.querySelector('[data-k=board]'), perEl = ov.querySelector('[data-k=period]'), body = ov.querySelector('.wsl-body');
    const boards = [...new Set([...(g.boards().includes(cur) ? [] : [cur]), ...g.boards()])];
    const draw = async () => {
      boardsEl.innerHTML = boards.map((b) => `<button type="button" class="wsl-chip" data-b="${esc(b)}" aria-pressed="${b === cur}">${esc(g.label(b))}</button>`).join('');
      const daily = g.daily && g.daily(cur);
      perEl.hidden = !!daily;
      perEl.innerHTML = daily ? '' : [['all', 'All time'], ['week', 'This week'], ['today', 'Today']].map(([v, t]) => `<button type="button" class="wsl-chip" data-p="${v}" aria-pressed="${v === period}">${t}</button>`).join('');
      body.innerHTML = `${g.note ? `<p class="wsl-note">${esc(g.note)}</p>` : ''}<p class="wsl-empty">Loading…</p>`;
      try {
        const r = await fetchBoard(game, cur, daily ? 'all' : period);
        body.innerHTML = (g.note ? `<p class="wsl-note">${esc(g.note)}</p>` : '') + listHtml(game, cur, r.entries);
      } catch (e) { body.innerHTML = `<p class="wsl-empty">Couldn’t load the leaderboard. ${esc(e.message)}</p>`; }
    };
    boardsEl.onclick = (e) => { const b = e.target.closest('[data-b]'); if (b) { cur = b.dataset.b; draw(); } };
    perEl.onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) { period = b.dataset.p; draw(); } };
    draw();
    ov.querySelector('.wsl-x').focus({ preventScroll: true });
  }

  window.WS = { start, post, finish, openBoards, fetchBoard, listHtml, ensureCss, GAMES, jarNo, pid, esc };
})();
