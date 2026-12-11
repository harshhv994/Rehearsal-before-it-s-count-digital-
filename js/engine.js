// =====================================================================
// Campus Simulator — Rules Engine (v5)
// Pure game logic. No DOM. Works in the browser (window.Engine) and in Node (require).
// Every rule here maps to a section of the Official Rulebook; see the § comments.
// =====================================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATS = ['Health', 'Stress', 'Social', 'Money', 'Study'];
  const RESUME = ['Algo', 'Research', 'Product', 'POR', 'Projects', 'Internships'];
  const CAPPED = ['Health', 'Social', 'Money']; // debt-cascade stats (§3.5)

  // ---------- seeded RNG (so games can be saved/replayed) ----------
  function rand(game) {
    let t = (game.seed = (game.seed + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ---------- lookups ----------
  function index(pack) {
    if (pack._index) return pack._index;
    const byId = {};
    for (const k of ['locations', 'friction', 'friends', 'por', 'projects', 'interns', 'companies']) for (const c of pack[k]) byId[c.id] = c;
    Object.defineProperty(pack, '_index', { value: byId, enumerable: false });
    return byId;
  }
  const card = (game, id) => index(game.pack)[id];
  const turnInfo = game => game.pack.rules.turns[game.turn - 1];
  const narrativeFor = game => game.pack.narrative[game.turn - 1];
  const current = game => game.players[game.current];

  // ---------- setup (§4) ----------
  function createGame(pack, playerDefs, options = {}) {
    const r = pack.rules;
    const game = {
      version: 5, packId: pack.id, pack,
      options: { exclusiveCards: false, winMode: 'manifesto', manifestoThreshold: 0.75, ...options },
      seed: options.seed ?? (Date.now() & 0x7fffffff),
      turn: 1, current: 0, stage: 'narrative', // narrative | player | placement | gameover
      players: playerDefs.map((d, i) => ({
        id: i, name: d.name || `Player ${i + 1}`, color: d.color || ['#e8a33d', '#4a90e2', '#ec4899', '#4caf50'][i % 4],
        avatar: d.avatar || '🎓', manifesto: d.manifesto || null, bot: d.bot || null,
        stats: { ...r.startStats }, resume: Object.fromEntries(RESUME.map(k => [k, 0])),
        cards: [], network: [], bonusClaimed: [], visits: {}, visitsThisTurn: {},
        spi: [], cpi: 0, lockedCPI: null,
        blocks: 0, phase: null, friction: null, interlude: null, summer: null,
        placement: null, history: [], log: [],
      })),
      log: [],
    };
    return game;
  }

  // ---------- effects ----------
  // cost: positive amounts paid. gain: positive amounts received (gain.Stress = relief).
  // Returns a projected copy of stats/resume plus a list of visible deltas.
  function project(player, cost = {}, gain = {}, cap = 10) {
    const s = { ...player.stats }; const res = { ...player.resume };
    const deltas = [];
    const add = (k, v) => { if (v) deltas.push({ key: k, amount: v }); };
    for (const k of CAPPED) { const d = (gain[k] || 0) - (cost[k] || 0); s[k] += d; add(k, d); }
    const dStudy = (gain.Study || 0) - (cost.Study || 0); s.Study += dStudy; add('Study', dStudy);
    let dStress = (cost.Stress || 0) - (gain.Stress || 0);
    s.Stress += dStress; add('Stress', dStress);
    // §3.5 Debt cascade: shortfall below 0 converts 1:1 into Stress.
    const cascade = [];
    for (const k of CAPPED) if (s[k] < 0) { s.Stress += -s[k]; cascade.push({ key: k, amount: -s[k] }); s[k] = 0; }
    const rawStress = s.Stress;
    for (const k of CAPPED) s[k] = Math.min(cap, s[k]);
    s.Stress = Math.max(0, Math.min(cap, s.Stress));
    s.Study = Math.max(0, s.Study);
    for (const k of ['Algo', 'Research', 'Product', 'POR']) if (gain[k]) { res[k] += gain[k]; add(k, gain[k]); }
    return { stats: s, resume: res, deltas, cascade, rawStress };
  }

  function commit(player, proj) {
    player.stats = proj.stats; player.resume = proj.resume;
  }

  function log(game, player, text, tone = 'info') {
    const entry = { turn: game.turn, player: player ? player.id : null, text, tone };
    game.log.unshift(entry);
    if (player) player.log.unshift(entry);
    if (game.log.length > 200) game.log.pop();
  }

  // ---------- requirements ----------
  function statValue(game, player, key, { useLocked = false } = {}) {
    if (key === 'CPI') return useLocked && player.lockedCPI != null ? player.lockedCPI : player.cpi;
    if (key in player.resume) return player.resume[key];
    return player.stats[key] ?? 0;
  }
  function checkReqs(game, player, reqs, opts) {
    return reqs.map(q => {
      let met, label;
      if (q.type === 'stat') { const v = statValue(game, player, q.key, opts); met = v >= q.min; label = `${q.key} ≥ ${q.min}`; }
      else if (q.type === 'card') { met = player.cards.includes(q.id); const c = card(game, q.id); label = c ? (c.kind === 'por' ? `${c.name} · ${c.trackName}` : c.name) : q.id; }
      else if (q.type === 'anyIntern') { met = player.resume.Internships > 0; label = 'Any Internship'; }
      return { ...q, met, label };
    });
  }

  // ---------- turn flow (§6) ----------
  function isAcademic(game) { return turnInfo(game).type === 'academic'; }
  function semester(game) { return turnInfo(game).semester; }

  // Shared narrative beat finished → first player starts.
  function beginTurn(game) {
    const t = turnInfo(game);
    game.current = 0;
    if (t.type === 'placement') { runPlacement(game); game.stage = 'placement'; return; }
    game.stage = 'player';
    startPlayer(game);
  }

  function startPlayer(game) {
    const p = current(game); const t = turnInfo(game);
    p.visitsThisTurn = {}; p.friction = null;
    if (t.type === 'academic') { p.blocks = game.pack.rules.timeBlocksPerTurn; p.phase = 'friction'; }
    else { p.blocks = 0; p.phase = t.type; } // interlude | summer
  }

  // §6.2 Friction — draw from cards covering this semester; returned to the pile afterwards.
  function drawFriction(game) {
    const p = current(game); if (p.phase !== 'friction') throw new Error('Not friction phase');
    const sem = semester(game);
    const pool = game.pack.friction.filter(c => sem >= c.semStart && sem <= c.semEnd);
    const c = pool[Math.floor(rand(game) * pool.length)];
    const proj = project(p, c.cost, c.gain, game.pack.rules.statCap);
    commit(p, proj);
    const t = c.cost.Time || 0; p.blocks = Math.max(0, p.blocks - t);
    p.friction = c.id;
    log(game, p, `Friction: ${c.name}`, isNegative(c) ? 'bad' : 'good');
    return { card: c, deltas: proj.deltas, cascade: proj.cascade, time: t };
  }
  function isNegative(c) { return Object.keys(c.gain || {}).length === 0; }

  function afterFriction(game) {
    const p = current(game);
    p.phase = p.network.length ? 'maintenance' : 'opportunity';
  }

  // §6.3 Maintenance — keep (pay) or release each Friend.
  function maintenanceQuote(game, ids) {
    const p = current(game); const cost = {}; const gain = {};
    for (const id of ids) {
      const f = card(game, id);
      for (const [k, v] of Object.entries(f.cost)) cost[k] = (cost[k] || 0) + v;
      for (const [k, v] of Object.entries(f.recurring)) gain[k] = (gain[k] || 0) + v;
      if (!p.bonusClaimed.includes(id)) for (const [k, v] of Object.entries(f.bonus)) gain[k] = (gain[k] || 0) + v;
    }
    const proj = project(p, cost, gain, game.pack.rules.statCap);
    let reason = null;
    if ((cost.Time || 0) > p.blocks) reason = `Needs ${cost.Time} Time Blocks, you have ${p.blocks}.`;
    else if (proj.rawStress > 10) reason = 'Burnout Rule: this would push Stress above 10.';
    return { cost, gain, proj, ok: !reason, reason };
  }
  function maintain(game, keepIds) {
    const p = current(game); if (p.phase !== 'maintenance') throw new Error('Not maintenance phase');
    const q = maintenanceQuote(game, keepIds); if (!q.ok) return { ok: false, reason: q.reason };
    commit(p, q.proj); p.blocks -= q.cost.Time || 0;
    const firstTime = keepIds.filter(id => !p.bonusClaimed.includes(id));
    p.bonusClaimed.push(...firstTime);
    const released = p.network.filter(id => !keepIds.includes(id));
    for (const id of released) { // back to the pool; must be re-earned through visits
      const f = card(game, id); p.visits[f.trigger] = 0;
      log(game, p, `Drifted apart from ${f.name}.`, 'bad');
    }
    p.network = [...keepIds];
    if (keepIds.length) log(game, p, `Kept up with ${keepIds.map(id => card(game, id).name).join(', ')}.`, 'good');
    p.phase = 'opportunity';
    return { ok: true, deltas: q.proj.deltas, cascade: q.proj.cascade, bonusFrom: firstTime, released };
  }

  // §6.4 Opportunity pools
  function opportunities(game, p = current(game)) {
    const sem = semester(game);
    const inWin = c => sem >= c.semStart && sem <= c.semEnd;
    return {
      projects: game.pack.projects.filter(inWin),
      por: game.pack.por.filter(inWin),
      interns: game.pack.interns.filter(c => !c.spo && inWin(c)),
    };
  }
  function heldByOther(game, p, id) {
    return game.players.some(o => o !== p && o.cards.includes(id));
  }
  function canDraft(game, id, p = current(game), { spo = false } = {}) {
    const c = card(game, id);
    if (p.cards.includes(id)) return { ok: false, reason: 'You already hold this card.', held: true };
    if (game.options.exclusiveCards && heldByOther(game, p, id)) return { ok: false, reason: `Taken by ${game.players.find(o => o.cards.includes(id)).name}.` };
    if (c.kind === 'intern' && c.spo && !spo) return { ok: false, reason: `${game.pack.campus.placementOffice} internships open only at the Interlude.` };
    const reqs = checkReqs(game, p, c.req || []);
    const missing = reqs.filter(r => !r.met);
    if (missing.length) return { ok: false, reason: 'Requires ' + missing.map(m => m.label).join(', '), reqs };
    if ((c.cost.Time || 0) > p.blocks) return { ok: false, reason: `Needs ${c.cost.Time} Time Blocks (${p.blocks} left).`, reqs };
    const proj = project(p, c.cost, c.gain, game.pack.rules.statCap);
    if (proj.rawStress > 10) return { ok: false, reason: 'Burnout Rule: Stress would go above 10. Rest first.', burnout: true, reqs };
    return { ok: true, proj, reqs };
  }
  function draft(game, id, opts) {
    const p = current(game); const c = card(game, id);
    const chk = canDraft(game, id, p, opts); if (!chk.ok) return chk;
    commit(p, chk.proj); p.blocks -= c.cost.Time || 0; p.cards.push(id);
    const extra = [];
    if (c.kind === 'project') { p.resume.Projects++; extra.push({ key: 'Projects', amount: 1 }); }
    if (c.kind === 'intern') { p.resume.Internships++; extra.push({ key: 'Internships', amount: 1 }); }
    log(game, p, `Took ${c.kind === 'por' ? c.name + ' · ' + c.trackName : c.name}.`, 'good');
    return { ok: true, card: c, deltas: [...chk.proj.deltas, ...extra], cascade: chk.proj.cascade };
  }
  function toAction(game) { const p = current(game); if (p.phase === 'opportunity') p.phase = 'action'; }

  // §6.5 Action — visit Locations.
  function boardLocations(game) {
    const sem = semester(game);
    return game.pack.locations.filter(l => l.unlock <= sem);
  }
  function canVisit(game, id, p = current(game)) {
    const l = card(game, id);
    if (l.unlock > semester(game)) return { ok: false, reason: `Opens in Semester ${l.unlock}.` };
    if ((l.cost.Time || 0) > p.blocks) return { ok: false, reason: `Needs ${l.cost.Time} Time Blocks (${p.blocks} left).` };
    const proj = project(p, l.cost, l.gain, game.pack.rules.statCap);
    if (proj.rawStress > 10) return { ok: false, reason: 'Burnout Rule: Stress would go above 10.', burnout: true };
    return { ok: true, proj };
  }
  function visit(game, id) {
    const p = current(game); if (p.phase !== 'action') throw new Error('Not action phase');
    const chk = canVisit(game, id, p); if (!chk.ok) return chk;
    const l = card(game, id);
    commit(p, chk.proj); p.blocks -= l.cost.Time || 0;
    p.visits[id] = (p.visits[id] || 0) + 1;
    p.visitsThisTurn[id] = (p.visitsThisTurn[id] || 0) + 1;
    // Social Connection triggers (Appendix D)
    const sem = semester(game); const newFriends = [];
    for (const f of game.pack.friends) {
      if (f.trigger !== id || p.network.includes(f.id) || sem < f.semStart || sem > f.semEnd) continue;
      if (p.visits[id] >= f.visits) { p.network.push(f.id); newFriends.push(f); log(game, p, `New friend: ${f.name}!`, 'good'); }
    }
    return { ok: true, card: l, deltas: chk.proj.deltas, cascade: chk.proj.cascade, newFriends };
  }
  function friendProgress(game, p = current(game)) {
    const sem = semester(game);
    return game.pack.friends.filter(f => !p.network.includes(f.id)).map(f => ({
      friend: f, have: p.visits[f.trigger] || 0, need: f.visits, open: sem >= f.semStart && sem <= f.semEnd,
    }));
  }

  // §3.6 / §6.6 Report card
  function spiFor(game, study) {
    return game.pack.rules.spiScale.find(t => study >= t.min).spi;
  }
  function endAction(game) {
    const p = current(game);
    const study = p.stats.Study; const spi = spiFor(game, study);
    const entry = { turn: game.turn, semester: semester(game), study, raw: spi, spi };
    p.spi.push(entry);
    p.cpi = cpiOf(p);
    p.stats.Study = 0;
    p.phase = 'report';
    log(game, p, `Semester ${semester(game)} SPI ${spi.toFixed(2)} · CPI ${p.cpi.toFixed(2)}`, spi >= 8 ? 'good' : spi <= 5 ? 'bad' : 'info');
    const curve = applyCurve(game);          // the last student of the batch to finish releases everyone's curved grades
    return { study, raw: spi, spi: entry.spi, cpi: p.cpi, curve };
  }
  const cpiOf = p => round2(p.spi.reduce((a, b) => a + b.spi, 0) / p.spi.length);

  // House rule: relative grading (on by default with 2+ players). Grades are released once the whole batch has
  // finished the semester. The batch's average Study sets the curve: a full grade band (rules.curve.band Study
  // points) above the average lifts your SPI by one, a band below lowers it by one (at most rules.curve.max).
  function curveRule(game) { return game.pack.rules.curve || { band: 14, max: 1 }; }
  function curveActive(game) { return game.options.relativeGrading !== false && game.players.length > 1; }
  function curveFor(game, study, mean) { const c = curveRule(game); return Math.max(-c.max, Math.min(c.max, Math.trunc((study - mean) / c.band))); }
  function applyCurve(game) {
    if (!curveActive(game)) return null;
    const entries = game.players.map(p => p.spi.find(e => e.turn === game.turn));
    if (entries.some(e => !e || e.curve != null)) return null;
    const mean = entries.reduce((a, e) => a + e.study, 0) / entries.length;
    const sc = game.pack.rules.spiScale; const hi = sc[0].spi, lo = sc[sc.length - 1].spi;
    const players = game.players.map((p, i) => {
      const e = entries[i]; const c = curveFor(game, e.study, mean);
      e.mean = Math.round(mean); e.curve = c; e.spi = Math.max(lo, Math.min(hi, e.raw + c));
      p.cpi = cpiOf(p);
      if (e.spi !== e.raw) log(game, p, `Relative grading: SPI ${e.raw} → ${e.spi} (${e.study} study vs batch average ${e.mean}) · CPI ${p.cpi.toFixed(2)}`, e.spi > e.raw ? 'good' : 'bad');
      return { i, raw: e.raw, spi: e.spi, curve: e.spi - e.raw, study: e.study };
    });
    return { mean: Math.round(mean), players };
  }
  // What a Study total would be worth right now against the rest of the batch (for previews; others may still be studying).
  function curvePreview(game, p, study = p.stats.Study) {
    if (!curveActive(game)) return null;
    const vals = game.players.map(q => q === p ? study : (q.spi.find(e => e.turn === game.turn) || {}).study ?? q.stats.Study);
    const mean = vals.reduce((a, v) => a + v, 0) / vals.length; const c = curveFor(game, study, mean);
    const sc = game.pack.rules.spiScale; const raw = spiFor(game, study);
    return { mean: Math.round(mean), curve: c, raw, spi: Math.max(sc[sc.length - 1].spi, Math.min(sc[0].spi, raw + c)) };
  }
  const round2 = x => Math.round(x * 100) / 100;

  // §7.1 Interlude
  function interludeOptions(game, p = current(game)) {
    return game.pack.interns.filter(c => c.spo).map(c => ({ card: c, check: canDraft(game, c.id, p, { spo: true }) }));
  }
  function chooseInterlude(game, choice) {
    const p = current(game); if (p.phase !== 'interlude') throw new Error('Not interlude');
    let res;
    if (choice === 'rest') {
      const e = game.pack.rules.interludeRest;
      const proj = project(p, { Stress: Math.max(0, e.Stress || 0) }, { Health: e.Health || 0, Stress: Math.max(0, -(e.Stress || 0)) });
      commit(p, proj); res = { ok: true, deltas: proj.deltas, rest: true };
      log(game, p, 'Skipped the intern drive and rested.', 'info');
    } else {
      res = draft(game, choice, { spo: true }); if (!res.ok) return res;
    }
    p.interlude = choice; p.phase = 'done';
    return res;
  }

  // §7.2 Summer
  function summerOptions(game, p = current(game)) {
    return game.pack.rules.summer.map(s => {
      let reason = null;
      if (s.requires === 'anyIntern' && p.resume.Internships < 1) reason = 'You need an Internship card from earlier.';
      if (s.requires === 'social2' && p.stats.Social < 2) reason = 'Requires Social ≥ 2.';
      const { cost, gain } = effectToCostGain(s.effect);
      const proj = project(p, cost, gain);
      if (!reason && proj.rawStress > 10) reason = 'Burnout Rule: Stress would go above 10.';
      return { option: s, ok: !reason, reason, proj };
    });
  }
  function effectToCostGain(e) {
    const cost = {}, gain = {};
    for (const [k, v] of Object.entries(e)) {
      if (k === 'Stress') { if (v > 0) cost.Stress = v; else gain.Stress = -v; }
      else if (v >= 0) gain[k] = v; else cost[k] = -v;
    }
    return { cost, gain };
  }
  function chooseSummer(game, id) {
    const p = current(game); if (p.phase !== 'summer') throw new Error('Not summer');
    const o = summerOptions(game, p).find(x => x.option.id === id);
    if (!o || !o.ok) return { ok: false, reason: o ? o.reason : 'Unknown option' };
    commit(p, o.proj);
    p.summer = id; p.lockedCPI = p.cpi; p.phase = 'done';
    log(game, p, `Summer: ${o.option.name}. CPI locked at ${p.cpi.toFixed(2)}.`, 'info');
    return { ok: true, deltas: o.proj.deltas, lockedCPI: p.lockedCPI };
  }

  // §7.3 Placement drive
  function evaluatePlacement(game, p) {
    const results = game.pack.companies.map(c => {
      const reqs = checkReqs(game, p, c.req, { useLocked: true });
      const met = reqs.filter(r => r.met).length;
      return { company: c, reqs, match: reqs.length ? met / reqs.length : 1 };
    });
    const offer = results.find(r => r.match === 1) || null; // companies pre-sorted by CTC
    return { results, offer: offer ? offer.company : null };
  }
  function runPlacement(game) {
    for (const p of game.players) {
      if (p.lockedCPI == null) p.lockedCPI = p.cpi;
      p.placement = evaluatePlacement(game, p);
      log(game, p, p.placement.offer ? `Offer: ${p.placement.offer.name} (${p.placement.offer.ctc})` : 'No offer at the Placement Drive.', p.placement.offer ? 'good' : 'bad');
    }
  }

  // ---------- advancing ----------
  function snapshot(game, p) {
    p.history.push({ turn: game.turn, stats: { ...p.stats }, resume: { ...p.resume }, cpi: p.cpi, friends: p.network.length, cards: p.cards.length });
  }
  // Called when the current player has finished their turn (report seen / special choice made).
  function endPlayerTurn(game) {
    const p = current(game); snapshot(game, p); p.phase = null;
    if (game.current < game.players.length - 1) { game.current++; startPlayer(game); return { next: 'player' }; }
    return advanceTurn(game);
  }
  function advanceTurn(game) {
    if (game.stage === 'placement') for (const p of game.players) snapshot(game, p);
    if (game.turn >= game.pack.rules.turns.length) { game.stage = 'gameover'; finalize(game); return { next: 'gameover' }; }
    game.turn++; game.current = 0; game.stage = 'narrative';
    return { next: 'narrative' };
  }

  // ---------- §1.1 Manifesto & winning ----------
  // Manifesto goals are chosen at setup. Each goal returns a 0..1 closeness score.
  const GOALS = {
    cpi: { label: 'Graduate with a CPI of', score: (g, p) => clamp01(1 - Math.max(0, g.target - p.cpi) / 1.5), actual: p => p.cpi.toFixed(2), fmt: g => `≥ ${g.target}` },
    career: {
      label: 'Career outcome',
      score: (g, p, game) => {
        if (g.target === 'research') return clamp01(p.resume.Research / 6);
        if (g.target === 'founder') return clamp01(p.resume.Product / 6);
        if (g.target === 'any') return p.placement?.offer ? 1 : 0;
        const want = game.pack.companies.find(c => c.id === g.target);
        const got = p.placement?.offer; if (!want) return 0;
        if (got && got.ctcMin >= want.ctcMin) return 1;
        const r = p.placement?.results.find(x => x.company.id === want.id); return r ? r.match * 0.5 : 0;
      },
      actual: (p, g) => g && g.target === 'research' ? `Research ${p.resume.Research}` : g && g.target === 'founder' ? `Product ${p.resume.Product}` : p.placement?.offer ? `${p.placement.offer.name} (${p.placement.offer.ctc})` : 'No offer',
      fmt: (g, game) => g.target === 'research' ? 'Research path (Research 6+)' : g.target === 'founder' ? 'Founder path (Product 6+)' : g.target === 'any' ? 'Any job offer' : (game.pack.companies.find(c => c.id === g.target) || {}).name,
    },
    leadership: {
      label: 'Leadership (POR)',
      score: (g, p) => clamp01(p.resume.POR / Math.max(1, g.target)), actual: p => `${p.resume.POR} POR`,
      fmt: g => g.target === 0 ? 'Not a priority' : `${g.target}+ POR points`,
    },
    friends: { label: 'Close friends at graduation', score: (g, p) => clamp01(p.network.length / Math.max(1, g.target)), actual: p => `${p.network.length} friends`, fmt: g => `${g.target}+ friends` },
    wellbeing: {
      label: 'Wellbeing',
      score: (g, p) => g.target === 'balanced' ? clamp01(((p.stats.Health / 10) + (1 - p.stats.Stress / 10)) / 2 / 0.7) : 1,
      actual: p => `Health ${p.stats.Health} · Stress ${p.stats.Stress}`, fmt: g => g.target === 'balanced' ? 'Leave healthy & calm' : 'Not a priority',
    },
    money: { label: 'Savings', score: (g, p) => clamp01(p.stats.Money / Math.max(1, g.target)), actual: p => `Money ${p.stats.Money}`, fmt: g => `Money ${g.target}+` },
  };
  const clamp01 = x => Math.max(0, Math.min(1, x));
  function manifestoScore(game, p) {
    const m = p.manifesto; if (!m || !m.goals) return null;
    const rows = Object.entries(m.goals).filter(([k, g]) => GOALS[k] && g && g.target !== undefined && !(k === 'leadership' && g.target === 0) && !(k === 'wellbeing' && g.target === 'any'))
      .map(([k, g]) => ({ key: k, label: GOALS[k].label, wanted: GOALS[k].fmt(g, game), actual: GOALS[k].actual(p, g), score: GOALS[k].score(g, p, game) }));
    const total = rows.length ? rows.reduce((a, r) => a + r.score, 0) / rows.length : 0;
    return { rows, total, lived: total >= game.options.manifestoThreshold };
  }
  function finalize(game) {
    for (const p of game.players) p.final = manifestoScore(game, p);
    const byCTC = [...game.players].sort((a, b) => (b.placement?.offer?.ctcMin || 0) - (a.placement?.offer?.ctcMin || 0));
    game.result = {
      mode: game.options.winMode,
      winners: game.options.winMode === 'ctc'
        ? (byCTC[0].placement?.offer ? game.players.filter(p => (p.placement?.offer?.ctcMin || 0) === byCTC[0].placement.offer.ctcMin).map(p => p.id) : [])
        : game.players.filter(p => p.final?.lived).map(p => p.id),
    };
  }

  // ---------- save / load ----------
  function serialize(game) { const { pack, ...rest } = game; return JSON.stringify(rest); }
  function deserialize(json, packs) { const g = JSON.parse(json); g.pack = packs[g.packId]; if (!g.pack) throw new Error('Missing pack ' + g.packId); return g; }

  return {
    STATS, RESUME, GOALS, rand, createGame, beginTurn, startPlayer, drawFriction, afterFriction, maintenanceQuote, maintain,
    opportunities, canDraft, draft, toAction, boardLocations, canVisit, visit, friendProgress, spiFor, endAction, applyCurve, curveActive, curveFor, curvePreview,
    interludeOptions, chooseInterlude, summerOptions, chooseSummer, evaluatePlacement, endPlayerTurn, advanceTurn,
    manifestoScore, checkReqs, project, card, snapshot, turnInfo, narrativeFor, current, semester, isAcademic, serialize, deserialize,
  };
});
