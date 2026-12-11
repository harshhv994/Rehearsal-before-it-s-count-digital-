// =====================================================================
// Bots — AI students that play by exactly the same rules as humans.
//
// How a bot thinks:
//   1. TARGET: it picks a company from the campus pack that suits its personality and
//      reads that company's real requirements (CPI, Algo, Research, Product, POR, and the
//      internship it needs). Before the Interlude it also plans for that internship's own
//      requirements. It re-targets when its CPI or internship luck changes. Nothing here is
//      IITK-specific — it works for any campus pack.
//   2. PLANNING: in the Action phase it searches ahead (beam search) over sequences of
//      location visits and scores the END-OF-SEMESTER position: SPI reached, stress and
//      health carried into next turn, social, money, resume gaps, friend progress.
//   3. DECISIONS: drafting a card or keeping a friend = "is my best possible semester
//      better with it or without it (plus its long-term value)?"
//   4. It acts one move at a time so humans can watch.
// =====================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.Bots = factory(root.Engine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  // ---------- personalities ----------
  // w: weight of each resume stat. cpi: CPI they aim for. cpiW: how much grades matter.
  // porTracks: ladders they climb. relax: weight on calm/health. social: weight on social life.
  const PERSONALITIES = {
    topper: {
      label: 'Topper', name: 'Riya', avatar: '👩‍🔬', color: '#4a90e2',
      w: { Algo: 1.0, Research: 1.4, Product: 0.2, POR: 0.2 }, cpi: 9, cpiW: 1.6, porTracks: 0, relax: 0.8, social: 0.5,
      vision: 'Top of the class. Research in AI, a CPI above 9, and a recommendation letter that opens doors.',
      goals: { leadership: 0, friends: 1, wellbeing: 'any' },
    },
    coder: {
      label: 'Coder', name: 'Kabir', avatar: '🧑‍💻', color: '#4caf50',
      w: { Algo: 1.5, Research: 0.6, Product: 0.6, POR: 0.6 }, cpi: 8.5, cpiW: 1.3, porTracks: 1, relax: 1.0, social: 0.8,
      vision: 'Crack competitive programming, land an elite SDE offer, keep my wing friends.',
      goals: { leadership: 1, friends: 2, wellbeing: 'any' },
    },
    leader: {
      label: 'Leader', name: 'Ananya', avatar: '🎭', color: '#ec4899',
      w: { Algo: 0.3, Research: 0.7, Product: 0.8, POR: 1.6 }, cpi: 7.5, cpiW: 0.9, porTracks: 2, relax: 1.2, social: 1.5,
      vision: 'Run the biggest fest on campus, know everyone, and walk into consulting.',
      goals: { leadership: 5, friends: 3, wellbeing: 'balanced' },
    },
    founder: {
      label: 'Founder', name: 'Dev', avatar: '🚀', color: '#e8a33d',
      w: { Algo: 0.6, Research: 0.3, Product: 1.6, POR: 1.0 }, cpi: 7, cpiW: 0.8, porTracks: 1, relax: 1.3, social: 1.2,
      vision: 'Build products people use. Product role or my own startup — and a life outside the library.',
      goals: { leadership: 3, friends: 3, wellbeing: 'balanced' },
    },
  };
  const ORDER = ['coder', 'leader', 'topper', 'founder'];
  const CAREER = ['Algo', 'Research', 'Product', 'POR'];
  const BEAM = 18;

  // ---------- target selection ----------
  function scoreCompany(c, pers, expectedCPI) {
    let fit = 0, penalty = 0;
    for (const q of c.req) {
      if (q.type !== 'stat') continue;
      if (q.key === 'CPI') penalty += Math.max(0, q.min - expectedCPI) * 8;   // grades out of reach
      else if (pers.w[q.key] !== undefined) fit += pers.w[q.key] * q.min - Math.max(0, q.min - 3) * 0.5;
    }
    return fit + c.ctcMin / 20 - penalty;
  }
  function pickTarget(pack, pers, { owned = null, expectedCPI = pers.cpi } = {}) {
    let pool = pack.companies;
    if (owned) {
      pool = pool.filter(c => c.req.every(q => q.type !== 'card' || owned.includes(q.id)));
      if (owned.length && !pool.length) pool = pack.companies.filter(c => c.req.some(q => q.type === 'anyIntern'));
    }
    return [...pool].sort((a, b) => scoreCompany(b, pers, expectedCPI) - scoreCompany(a, pers, expectedCPI))[0] || null;
  }
  // POR ladders are followed by prerequisite chain (the pack's `ladder` field), not track name.
  function ladders(pack) {
    const L = {};
    for (const c of pack.por) (L[c.ladder || c.track] = L[c.ladder || c.track] || []).push(c);
    for (const k in L) L[k].sort((a, b) => a.tier - b.tier);
    return L;
  }
  function pickTracks(pack, pers) {
    if (!pers.porTracks) return [];
    return Object.entries(ladders(pack)).filter(([, cards]) => cards.length >= 3).map(([k, cards]) => {
      const gain = cards.reduce((a, c) => a + CAREER.reduce((s, r) => s + (c.gain[r] || 0) * pers.w[r], 0), 0);
      const cost = cards.reduce((a, c) => a + (c.cost.Time || 0) + (c.cost.Stress || 0) + (c.cost.Social || 0) * 0.5, 0);
      const gated = cards.some(c => c.req.some(q => q.type === 'stat')) ? 0.08 : 0;
      return { k, v: gain / cost - gated };
    }).sort((a, b) => b.v - a.v).slice(0, pers.porTracks).map(t => t.k);
  }

  function makeBot(pack, personality) {
    const pers = PERSONALITIES[personality];
    const target = pickTarget(pack, pers);
    return {
      name: pers.name, avatar: pers.avatar, color: pers.color,
      bot: { personality, target: target && target.id, tracks: pickTracks(pack, pers), plan: null },
      manifesto: { vision: pers.vision, goals: { cpi: { target: pers.cpi }, career: { target: target ? target.id : 'any' }, leadership: { target: pers.goals.leadership }, friends: { target: pers.goals.friends }, wellbeing: { target: pers.goals.wellbeing } } },
    };
  }
  const lineup = (pack, n, start = 0) => Array.from({ length: n }, (_, i) => makeBot(pack, ORDER[(start + i) % ORDER.length]));

  // ---------- needs ----------
  function needs(game, p) {
    const pers = PERSONALITIES[p.bot.personality];
    const target = E.card(game, p.bot.target);
    const want = { Algo: 0, Research: 0, Product: 0, POR: pers.goals.leadership, Social: Math.round(3 * pers.social), intern: null };
    const take = reqs => { for (const q of reqs) { if (q.type === 'stat' && q.key in want) want[q.key] = Math.max(want[q.key], q.min); if (q.type === 'card') want.intern = q.id; } };
    if (target) take(target.req);
    if (want.intern && game.turn < 5 && !p.cards.includes(want.intern)) { const it = E.card(game, want.intern); if (it) take(it.req); }
    const L = ladders(game.pack);
    for (const t of p.bot.tracks) for (const c of L[t] || []) for (const q of c.req) if (q.type === 'stat' && q.key === 'Social') want.Social = Math.max(want.Social, q.min);
    const gap = {}; for (const k of CAREER) gap[k] = Math.max(0, want[k] - p.resume[k]);
    return { pers, want, gap, target };
  }

  // ---------- state evaluation ----------
  function turnsLeft(game) { return game.pack.rules.turns.length - game.turn; }
  function resumeValue(N, res) {
    let v = 0;
    for (const k of CAREER) { const have = res[k], want = N.want[k]; v += (Math.min(have, want) * 9 + Math.max(0, have - want) * 0.5) * (0.6 + N.pers.w[k] * 0.4); }
    return v;
  }
  function friendValue(game, p, N, f) {
    const r = f.recurring; const pers = N.pers;
    const perTurn = (r.Study || 0) * 0.5 + (r.Health || 0) * 1.6 * pers.relax + (r.Social || 0) * 1.0 * pers.social + (r.Money || 0) * 0.8 + (r.Stress || 0) * 2.0 * pers.relax
      - ((f.cost.Time || 1) * 2 + (f.cost.Stress || 0) * 1.5 + (f.cost.Money || 0) * 0.8);
    const bonus = p.bonusClaimed.includes(f.id) ? 0 : CAREER.reduce((a, k) => a + (f.bonus[k] || 0) * (N.gap[k] > 0 ? 9 : 1.5) * (0.6 + pers.w[k] * 0.4), 0);
    return Math.max(0, perTurn) * Math.min(5, turnsLeft(game)) * 0.6 + bonus;
  }
  // Expected batch average Study this semester: finished students count as they are, the rest as they usually do.
  function batchMean(game, p, myStudy) {
    const vals = game.players.filter(q => q !== p).map(q => {
      const done = q.spi.find(e => e.turn === game.turn); if (done) return done.study;
      const past = q.spi.slice(-2); const usual = past.length ? past.reduce((a, e) => a + e.study, 0) / past.length : 70;
      return Math.max(q.stats.Study, usual);
    });
    return (vals.reduce((a, v) => a + v, 0) + myStudy) / (vals.length + 1);
  }
  // How good is this end-of-semester state for this bot?
  function evalState(game, p, N, s) {
    const pers = N.pers; const st = s.stats; const sem = E.semester(game);
    let v = 0;
    if (E.isAcademic(game)) {
      // SPI only jumps every tier; blend in a continuous version so partial study plans survive the search.
      const scale = game.pack.rules.spiScale; const lo = scale[scale.length - 2], hi = scale[0];
      const cont = st.Study < lo.min ? scale[scale.length - 1].spi + st.Study / lo.min * 0.6 : Math.min(hi.spi, lo.spi + (st.Study - lo.min) * (hi.spi - lo.spi) / (hi.min - lo.min));
      let spi = 0.35 * E.spiFor(game, st.Study) + 0.65 * cont;
      // relative grading: guess the batch average from what the others usually study, and aim to beat it
      if (E.curveActive && E.curveActive(game)) { const band = (game.pack.rules.curve || { band: 14 }).band; spi += Math.max(-1, Math.min(1, (st.Study - batchMean(game, p, st.Study)) / band)) * 0.8; }
      const cpiNow = p.spi.length ? p.cpi : pers.cpi;
      const lift = cpiNow < pers.cpi ? 1.15 : 0.85;                         // behind on grades → care more
      v += (spi - 4) * 8 * pers.cpiW * (sem <= 6 ? 1 : 0.35) * lift + st.Study * 0.03;
    }
    v -= pers.relax * 0.16 * st.Stress * st.Stress;
    v -= pers.relax * 0.55 * Math.pow(Math.max(0, 7 - st.Health), 2) - 0.1 * st.Health;
    v += pers.social * (Math.min(st.Social, N.want.Social) * 1.3 + Math.max(0, st.Social - N.want.Social) * 0.15);
    v += Math.min(st.Money, 3) * 1.0 + st.Money * 0.08;
    v += resumeValue(N, s.resume);
    // friend progress (visits persist across turns)
    for (const f of game.pack.friends) {
      if (p.network.includes(f.id) || sem < f.semStart || sem > f.semEnd) continue;
      const have = s.visits[f.trigger] || 0; const fv = friendValue(game, p, N, f);
      v += have >= f.visits ? fv : (have / f.visits) * 0.3 * fv;
    }
    return v;
  }

  // ---------- semester planner (beam search over visits) ----------
  function startState(p) { return { stats: { ...p.stats }, resume: { ...p.resume }, blocks: p.blocks, visits: { ...p.visits }, path: [] }; }
  function plan(game, p, N, start = startState(p), K = BEAM) {
    const locs = E.boardLocations(game); const cap = game.pack.rules.statCap;
    const triggers = new Set(game.pack.friends.map(f => f.trigger));
    let beam = [start]; let best = { s: start, v: evalState(game, p, N, start) };
    while (beam.length) {
      const seen = new Map();
      for (const s of beam) for (const l of locs) {
        const t = l.cost.Time || 0; if (t > s.blocks) continue;
        const pr = E.project(s, l.cost, l.gain, cap); if (pr.rawStress > 10) continue;
        const visits = triggers.has(l.id) ? { ...s.visits, [l.id]: (s.visits[l.id] || 0) + 1 } : s.visits;
        const ns = { stats: pr.stats, resume: pr.resume, blocks: s.blocks - t, visits, path: s.path.concat(l.id) };
        const key = [ns.blocks, ...Object.values(ns.stats), ...CAREER.map(k => ns.resume[k]), ...[...triggers].map(id => ns.visits[id] || 0)].join(',');
        if (seen.has(key)) continue;
        ns.v = evalState(game, p, N, ns); seen.set(key, ns);
      }
      beam = [...seen.values()].sort((a, b) => b.v - a.v).slice(0, K);
      if (beam.length && beam[0].v > best.v) best = { s: beam[0], v: beam[0].v };
    }
    return best;
  }

  // ---------- decisions ----------
  function chooseFriends(game, p, N) {
    let keep = [...p.network];
    while (keep.length && !E.maintenanceQuote(game, keep).ok) keep.pop();
    const withSet = ids => { const q = E.maintenanceQuote(game, ids); const s = startState(p); s.stats = q.proj.stats; s.resume = q.proj.resume; s.blocks -= q.cost.Time || 0; return plan(game, p, N, s, 10).v; };
    let base = withSet(keep);
    for (const id of [...keep].sort((a, b) => friendValue(game, p, N, E.card(game, a)) - friendValue(game, p, N, E.card(game, b)))) {
      const f = E.card(game, id); const without = keep.filter(x => x !== id);
      const retention = friendValue(game, p, N, f) * 0.35 + 2;   // losing them means re-earning them later
      const v = withSet(without);
      if (v > base + retention) { keep = without; base = v; }
    }
    return keep;
  }

  function ladderFuture(game, p, N, c) {
    const L = ladders(game.pack)[c.ladder || c.track] || []; const sem = E.semester(game);
    const later = L.filter(x => x.tier > c.tier && x.semEnd >= sem);
    return later.reduce((a, x) => a + (x.gain.POR || 0) + (x.gain.Product || 0) * 0.5, 0) * (N.gap.POR > 0 ? 4 : 1.2) * (0.6 + N.pers.w.POR * 0.4) * 0.55;
  }

  function chooseDraft(game, p, N) {
    const o = E.opportunities(game, p);
    const cands = [...o.projects, ...o.interns, ...o.por.filter(c => p.bot.tracks.includes(c.ladder || c.track))]
      .filter(c => E.canDraft(game, c.id, p).ok);
    if (!cands.length) return null;
    const base = plan(game, p, N, startState(p), 10).v;
    let best = null;
    for (const c of cands) {
      const pr = E.project(p, c.cost, c.gain, game.pack.rules.statCap);
      const s = startState(p); s.stats = pr.stats; s.resume = pr.resume; s.blocks -= c.cost.Time || 0;
      let v = plan(game, p, N, s, 10).v - base;
      if (c.kind === 'por') v += ladderFuture(game, p, N, c);
      if (c.kind === 'project' || c.kind === 'intern') v += 1.5;
      v += (E.rand(game) - 0.5) * 1.2;                         // a little personality noise
      if (v > 0.8 && (!best || v > best.v)) best = { c, v };
    }
    return best && best.c;
  }

  function chooseIntern(game, p, N) {
    const opts = E.interludeOptions(game, p).filter(o => o.check.ok);
    if (!opts.length) return 'rest';
    const exp = p.cpi || N.pers.cpi;
    return opts.map(({ card: c }) => {
      const unlocks = game.pack.companies.filter(co => co.req.some(q => q.type === 'card' && q.id === c.id));
      return { id: c.id, v: Math.max(1, ...unlocks.map(co => scoreCompany(co, N.pers, exp))) + (c.id === N.want.intern ? 25 : 0) };
    }).sort((a, b) => b.v - a.v)[0].id;          // any internship also unlocks the baseline offer
  }

  function retarget(game, p) {
    const pers = PERSONALITIES[p.bot.personality];
    const expectedCPI = p.spi.length >= 2 ? Math.min(pers.cpi, p.cpi + 0.4) : pers.cpi;
    const t = pickTarget(game.pack, pers, { owned: game.turn >= 5 ? p.cards.filter(id => E.card(game, id).kind === 'intern') : null, expectedCPI });
    if (t) p.bot.target = t.id;
  }

  function summerChoice(game, p, N) {
    const opts = E.summerOptions(game, p).filter(o => o.ok);
    return opts.map(o => {
      const s = startState(p); s.stats = o.proj.stats; s.resume = o.proj.resume;
      return { o, v: evalState(game, p, N, s) - (o.proj.stats.Study - p.stats.Study) * 0.03 + (o.proj.stats.Study - p.stats.Study) * 0.45 };
    }).sort((a, b) => b.v - a.v)[0].o;
  }

  // ---------- one move at a time ----------
  function step(game) {
    const p = E.current(game);
    if (!p.bot) throw new Error('Current player is not a bot');
    const N = needs(game, p);
    switch (p.phase) {
      case 'friction': {
        if (!p.friction) { const r = E.drawFriction(game); return { kind: 'friction', text: `drew "${r.card.name}"`, res: r, card: r.card }; }
        E.afterFriction(game); p.bot.plan = null; return { kind: 'phase' };
      }
      case 'maintenance': {
        const keep = chooseFriends(game, p, N); const dropped = p.network.filter(id => !keep.includes(id));
        const r = E.maintain(game, keep);
        const txt = [keep.length ? `kept up with ${keep.map(id => E.card(game, id).name).join(', ')}` : '', dropped.length ? `drifted from ${dropped.map(id => E.card(game, id).name).join(', ')}` : ''].filter(Boolean).join('; ');
        return { kind: 'friends', text: txt || 'had no one to keep up with', res: r };
      }
      case 'opportunity': {
        const c = chooseDraft(game, p, N);
        if (c) { const r = E.draft(game, c.id); return { kind: 'draft', text: `took ${c.kind === 'por' ? c.name + ' · ' + c.trackName : c.name}`, res: r, card: c }; }
        E.toAction(game); p.bot.plan = null; return { kind: 'phase', text: 'headed out onto campus' };
      }
      case 'action': {
        if (!p.bot.plan) p.bot.plan = plan(game, p, N).s.path;
        while (p.bot.plan.length) {
          const id = p.bot.plan.shift();
          if (E.canVisit(game, id, p).ok) { const r = E.visit(game, id); return { kind: 'visit', text: `went to ${r.card.name}`, res: r, card: r.card }; }
          p.bot.plan = plan(game, p, N).s.path;                 // something changed — replan
        }
        p.bot.plan = null;
        const r = E.endAction(game); retarget(game, p);
        return { kind: 'report', text: `finished Semester ${r.semester || E.semester(game)} with SPI ${(r.raw ?? r.spi).toFixed(1)}`, res: r };
      }
      case 'interlude': {
        const id = chooseIntern(game, p, N); const r = E.chooseInterlude(game, id); retarget(game, p);
        return { kind: 'interlude', text: id === 'rest' ? 'skipped the intern drive to rest' : `accepted the ${E.card(game, id).name}`, res: r };
      }
      case 'summer': {
        const o = summerChoice(game, p, N); const r = E.chooseSummer(game, o.option.id);
        return { kind: 'summer', text: `spent the summer: ${o.option.name}`, res: r };
      }
      case 'report': case 'done': return { kind: 'done', done: true };
    }
    return { kind: 'done', done: true };
  }

  function playTurn(game) {
    const log = []; let guard = 0;
    while (guard++ < 300) { const s = step(game); if (s.text) log.push(s.text); if (s.done) break; }
    return log;
  }

  return { PERSONALITIES, ORDER, makeBot, lineup, step, playTurn, needs, plan, pickTarget, ladders };
});
