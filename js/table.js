// =====================================================================
// Table — "Together" turns. Everyone plays each phase at the same time instead of one
// player finishing a whole semester while the others wait.
//
//   Friction, Friends, Interlude, Summer → simultaneous (everyone decides at once)
//   Opportunities                         → draft round: one card per player per pass, in seat order
//   Campus                                → one visit per player per move, in seat order (pawns move together)
//   Report                                → everyone's report card is revealed together
//
// The first seat rotates every turn so nobody always moves first. When your pawn arrives
// where another student is standing, you run into each other: +1 Social for both (once
// per pair per turn; house rule, `options.together`). The rules engine is unchanged —
// this only decides WHO acts next by pointing game.current at them.
// =====================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), require('./bots.js'));
  else root.Table = factory(root.Engine, root.Bots);
})(typeof self !== 'undefined' ? self : this, function (E, B) {
  'use strict';
  const RANK = { friction: 0, interlude: 0, summer: 0, maintenance: 1, opportunity: 2, action: 3, report: 4, done: 4 };
  const SEATED = { opportunity: true, action: true };
  const isTogether = game => game.options.flow === 'together';
  const rank = p => RANK[p.phase] ?? 4;

  // Call after E.beginTurn() when game.stage === 'player'.
  function start(game) {
    const n = game.players.length;
    for (let i = 1; i < n; i++) { game.current = i; E.startPlayer(game); }   // beginTurn started player 0
    const first = (game.turn - 1) % n;
    game.table = {
      turn: game.turn, order: Array.from({ length: n }, (_, k) => (k + first) % n),
      seat: { opportunity: 0, action: 0 }, pos: Array(n).fill(null), met: [],
      feed: (game.table && game.table.feed) || [], seq: (game.table && game.table.seq) || 0,
      visits: (game.table && game.table.visits) || {},   // each player's places, per semester (the UI's "repeat last semester")
    };
    game.current = focus(game) ?? 0;
  }
  const ready = game => game.stage === 'player' && game.table && game.table.turn === game.turn;

  function phase(game) {
    let best = null;
    for (const p of game.players) if (best === null || rank(p) < RANK[best]) best = p.phase || 'done';
    return best;
  }
  // Whose move is it in a seated phase? (normalises the seat pointer onto that player)
  function seatActor(game, ph) {
    const t = game.table; const n = game.players.length;
    for (let k = 0; k < n; k++) {
      const s = (t.seat[ph] + k) % n; const i = t.order[s];
      if (game.players[i].phase === ph) { t.seat[ph] = s; return i; }
    }
    return null;
  }
  function actor(game) { const ph = phase(game); return SEATED[ph] ? seatActor(game, ph) : null; }
  function canAct(game, i) {
    const p = game.players[i]; if (rank(p) >= 4) return false;
    if (SEATED[p.phase]) { const ph = phase(game); return p.phase === ph && seatActor(game, ph) === i; }
    return true;
  }
  // Is player i waiting on others (finished their part of this phase)?
  function waiting(game, i) { const p = game.players[i]; return rank(p) >= 4 || (SEATED[p.phase] && !canAct(game, i)); }

  function dueBot(game) {
    if (!ready(game)) return null;
    const ph = phase(game);
    const simul = game.players.findIndex(p => p.bot && !SEATED[p.phase] && rank(p) < 4);
    if (simul >= 0) return simul;
    if (SEATED[ph]) { const a = seatActor(game, ph); return a != null && game.players[a].bot ? a : null; }
    return null;
  }
  const allDone = game => ready(game) && game.players.every(p => rank(p) >= 4);

  // The human the screen should follow.
  function focus(game) {
    const humans = game.players.map((p, i) => i).filter(i => !game.players[i].bot);
    if (!humans.length) return null;
    const ph = phase(game);
    if (SEATED[ph]) { const a = seatActor(game, ph); if (a != null && !game.players[a].bot) return a; }
    const pend = humans.find(i => { const p = game.players[i]; return !SEATED[p.phase] && rank(p) < 4; });
    if (pend != null) return pend;
    return game.table && humans.includes(game.table.lastHuman) ? game.table.lastHuman : humans[0];
  }

  function record(game, ev) {
    const t = game.table; ev.id = ++t.seq; ev.turn = game.turn;
    t.feed.push(ev); if (t.feed.length > 60) t.feed.shift();
    return ev;
  }
  // A pawn arrives somewhere. Anyone already standing there → you run into each other.
  function arrive(game, i, loc) {
    const t = game.table; const meets = []; const cap = game.pack.rules.statCap;
    t.pos.forEach((l, j) => {
      if (j === i || l !== loc) return;
      const key = [i, j].sort().join('-'); if (t.met.includes(key)) return;
      t.met.push(key); meets.push(j);
      if (game.options.together !== false) for (const k of [i, j]) { const q = game.players[k]; q.stats.Social = Math.min(cap, q.stats.Social + 1); }
    });
    t.pos[i] = loc;
    return meets;
  }
  function describe(game, i, kind, res, card, text) {
    const p = game.players[i];
    const ev = { i, kind, text: `${p.name} ${text}`, deltas: res && res.deltas, card: card && card.id, art: card && card.art };
    if (kind === 'visit' && card) {
      ev.loc = card.id; ev.meets = arrive(game, i, card.id);
      if (res.newFriends && res.newFriends.length) ev.friends = res.newFriends.map(f => f.name);
      if (ev.meets.length) ev.text += ` and ran into ${ev.meets.map(j => game.players[j].name).join(' & ')}${game.options.together !== false ? ' (+1 Social each)' : ''}`;
    }
    if (kind === 'report') ev.spi = res.raw ?? res.spi;
    const out = record(game, ev);
    // the last student to finish releases the batch's curved grades: everyone sees whose grade moved
    if (kind === 'report' && res.curve) {
      out.curve = res.curve;
      record(game, { i, kind: 'curve', text: `📊 Grades released on the curve: batch average ${res.curve.mean} study points` });
      for (const c of res.curve.players) if (c.curve) record(game, { i: c.i, kind: 'curve', text: `${game.players[c.i].name}: SPI ${c.raw} → ${c.spi} ${c.curve > 0 ? '▲ above' : '▼ below'} the curve` });
    }
    return out;
  }

  // One bot action. Returns the event (for the feed / animation) or null if no bot is due.
  function botTick(game) {
    const i = dueBot(game); if (i == null) return null;
    const before = game.players[i].phase; const back = game.current;
    game.current = i;
    const st = B.step(game);
    if (SEATED[before]) game.table.seat[before] = (game.table.seat[before] + 1) % game.players.length;
    game.current = back;
    if (!st.text) return { i, kind: 'silent' };
    return describe(game, i, st.kind, st.res, st.card, st.text);
  }

  // A human action: run fn() as player i; if it succeeds in a seated phase, pass the move on.
  function act(game, i, fn, { kind = 'act', text = null, card = null } = {}) {
    const p = game.players[i]; const before = p.phase;
    if (!canAct(game, i)) return { ok: false, reason: 'Wait for your move.' };
    if (SEATED[before]) seatActor(game, before);
    game.current = i;
    const res = fn();
    if (res && res.ok === false) return res;
    if (SEATED[before]) game.table.seat[before] = (game.table.seat[before] + 1) % game.players.length;
    game.table.lastHuman = i;
    if (res && res.card && res.card.kind === 'location' && !text) { kind = 'visit'; text = `went to ${res.card.name}`; }
    const txt = typeof text === 'function' ? text(res || {}) : text;
    const ev = txt ? describe(game, i, kind, res, card || (res && res.card), txt) : null;
    game.current = focus(game) ?? i;
    return { ...(res || { ok: true }), ev };
  }

  // Everyone has finished → close the turn.
  function finish(game) {
    for (const p of game.players) { E.snapshot(game, p); p.phase = null; }
    game.current = 0;
    return E.advanceTurn(game);
  }

  // Convenience for tests / watch mode: play every bot move until a human is needed.
  function runBots(game, limit = 2000) {
    const evs = []; let k = 0;
    while (k++ < limit) { const ev = botTick(game); if (!ev) break; evs.push(ev); }
    return evs;
  }

  return { RANK, isTogether, start, ready, phase, actor, canAct, waiting, dueBot, allDone, focus, botTick, act, finish, runBots, record };
});
