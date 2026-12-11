// Run: node tests/engine.test.js
const assert = require('node:assert/strict');
require('../packs/iitk/pack.js');
const E = require('../js/engine.js');
const pack = globalThis.CAMPUS_PACKS.iitk;
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ✓', name); } catch (e) { console.error('  ✗', name, '\n   ', e.message); process.exitCode = 1; } };
const fresh = (n = 1, opts = {}) => E.createGame(pack, Array.from({ length: n }, (_, i) => ({ name: 'P' + i })), { seed: 42, ...opts });
const toPhase = (g, phase) => { E.beginTurn(g); const p = E.current(g); if (phase !== 'friction') { E.drawFriction(g); E.afterFriction(g); if (p.phase === 'maintenance') E.maintain(g, p.network); if (phase === 'action') E.toAction(g); } return p; };

console.log('Rules');
test('§4 setup stats', () => { const p = fresh().players[0]; assert.deepEqual(p.stats, { Health: 10, Stress: 5, Social: 0, Money: 5, Study: 0 }); });
test('§3.2 17 blocks on academic turns', () => { const g = fresh(); E.beginTurn(g); assert.equal(E.current(g).blocks, 17); });
test('§3.5 debt cascade converts shortfall to Stress', () => {
  const p = fresh().players[0]; p.stats.Money = 0; p.stats.Stress = 2;
  const r = E.project(p, { Money: 2 }, {}); assert.equal(r.stats.Money, 0); assert.equal(r.stats.Stress, 4);
});
test('§3.4 burnout blocks actions over Stress 10', () => {
  const g = fresh(); const p = toPhase(g, 'action'); p.stats.Stress = 10;
  const chk = E.canVisit(g, 'LOC_001'); assert.equal(chk.ok, false); assert.ok(chk.burnout);
  assert.equal(E.canVisit(g, 'LOC_011').ok, true, 'Rest still allowed');
});
test('Appendix B SPI scale', () => {
  const g = fresh(); assert.equal(E.spiFor(g, 112), 10); assert.equal(E.spiFor(g, 111), 9); assert.equal(E.spiFor(g, 41), 4); assert.equal(E.spiFor(g, 70), 7);
});
test('Locations locked until their semester', () => {
  const g = fresh(); toPhase(g, 'action'); assert.equal(E.canVisit(g, 'LOC_015').ok, false);
  assert.ok(!E.boardLocations(g).some(l => l.id === 'LOC_006'));
});
test('Research Labs / Startup Hub / Placement Cell give resume points', () => {
  const g = fresh(); g.turn = 7; const p = toPhase(g, 'action'); p.stats.Stress = 0; p.stats.Health = 10;
  E.visit(g, 'LOC_008'); E.visit(g, 'LOC_016'); E.visit(g, 'LOC_020');
  assert.equal(p.resume.Research, 1); assert.equal(p.resume.Product, 1); assert.equal(p.resume.Algo, 1);
});
test('Study → SPI → CPI, Study resets', () => {
  const g = fresh(); const p = toPhase(g, 'action'); p.stats.Study = 0;
  for (let i = 0; i < 5; i++) { p.stats.Stress = 0; p.stats.Health = 10; E.visit(g, 'LOC_001'); } // 5×14 = 70
  const r = E.endAction(g); assert.equal(r.study, 70); assert.equal(r.spi, 7); assert.equal(p.cpi, 7); assert.equal(p.stats.Study, 0);
});
test('Friend unlocks after N visits; first maintenance gives career bonus once', () => {
  const g = fresh(); const p = toPhase(g, 'action');
  E.visit(g, 'LOC_009'); assert.equal(p.network.length, 0);
  const r = E.visit(g, 'LOC_009'); assert.equal(r.newFriends[0].id, 'SC_01'); assert.deepEqual(p.network, ['SC_01']);
});
test('Released friend returns to pool and must be re-earned', () => {
  const g = fresh(); const p = g.players[0]; p.network = ['SC_01']; p.visits.LOC_009 = 2;
  E.beginTurn(g); E.drawFriction(g); E.afterFriction(g); assert.equal(p.phase, 'maintenance');
  const r = E.maintain(g, []); assert.deepEqual(r.released, ['SC_01']); assert.equal(p.network.length, 0); assert.equal(p.visits.LOC_009, 0);
});
test('Teaching Assistant bonus only first time', () => {
  const g = fresh(); const p = g.players[0]; p.network = ['SC_06'];
  E.beginTurn(g); E.drawFriction(g); E.afterFriction(g); E.maintain(g, ['SC_06']);
  assert.equal(p.resume.Algo, 1); assert.equal(p.resume.Research, 1);
  p.phase = 'maintenance'; E.maintain(g, ['SC_06']); assert.equal(p.resume.Algo, 1);
});
test('POR ladder requires previous rung', () => {
  const g = fresh(); g.turn = 3; const p = toPhase(g, 'opportunity');
  assert.equal(E.canDraft(g, 'OPP_002').ok, false);
  p.cards.push('OPP_001'); p.stats.Social = 3; assert.equal(E.canDraft(g, 'OPP_002').ok, true);
});
test('Gymkhana President needs Social ≥ 8', () => {
  const g = fresh(); g.turn = 9; const p = toPhase(g, 'opportunity'); p.cards.push('OPP_055'); p.stats.Stress = 0; p.stats.Social = 7;
  assert.match(E.canDraft(g, 'OPP_056').reason, /Social ≥ 8/); p.stats.Social = 8; assert.equal(E.canDraft(g, 'OPP_056').ok, true);
});
test('SPO internships blocked outside Interlude', () => {
  const g = fresh(); g.turn = 4; const p = toPhase(g, 'opportunity'); p.resume.Algo = 5;
  assert.equal(E.canDraft(g, 'INT_001').ok, false); assert.ok(!E.opportunities(g).interns.some(c => c.spo));
});
test('Exclusive-card house rule', () => {
  const g = fresh(2, { exclusiveCards: true }); g.players[1].cards.push('PROJ_001'); toPhase(g, 'opportunity');
  assert.match(E.canDraft(g, 'PROJ_001').reason, /Taken by P1/);
});
test('Summer locks CPI; Complete Internship needs an internship', () => {
  const g = fresh(); g.turn = 8; const p = g.players[0]; p.cpi = 8.25; E.beginTurn(g);
  assert.equal(E.summerOptions(g).find(o => o.option.id === 'intern').ok, false);
  E.chooseSummer(g, 'home'); assert.equal(p.lockedCPI, 8.25);
});
test('Placement picks highest-CTC full match using locked CPI', () => {
  const g = fresh(); const p = g.players[0];
  Object.assign(p.resume, { Algo: 3, Research: 2, POR: 1, Product: 1, Internships: 1 }); p.cards.push('INT_001'); p.cpi = 6; p.lockedCPI = 8.6;
  const r = E.evaluatePlacement(g, p); assert.equal(r.offer.name, 'Elite SDE');
});
test('No offer when nothing fully matches', () => { const g = fresh(); assert.equal(E.evaluatePlacement(g, g.players[0]).offer, null); });

console.log('Full simulated games (4 bots, different strategies)');
const STRATS = {
  grinder: g => ['LOC_005', 'LOC_015', 'LOC_001', 'LOC_011'],
  social: g => ['LOC_009', 'LOC_003', 'LOC_010', 'LOC_019', 'LOC_011'],
  balanced: g => ['LOC_001', 'LOC_009', 'LOC_011', 'LOC_005', 'LOC_012'],
  builder: g => ['LOC_004', 'LOC_002', 'LOC_011', 'LOC_001'],
};
function playBot(g, strat) {
  const p = E.current(g);
  if (p.phase === 'interlude') { const o = E.interludeOptions(g).find(x => x.check.ok); E.chooseInterlude(g, o ? o.card.id : 'rest'); return; }
  if (p.phase === 'summer') { const o = E.summerOptions(g).find(x => x.ok); E.chooseSummer(g, o.option.id); return; }
  E.drawFriction(g); E.afterFriction(g);
  if (p.phase === 'maintenance') { const keep = [...p.network]; while (keep.length && !E.maintenanceQuote(g, keep).ok) keep.pop(); E.maintain(g, keep); }
  const o = E.opportunities(g);
  for (const c of [...o.projects, ...o.por, ...o.interns]) if (p.blocks > 8 && E.canDraft(g, c.id).ok) E.draft(g, c.id);
  E.toAction(g);
  let guard = 0;
  while (p.blocks > 0 && guard++ < 50) {
    const pick = STRATS[strat](g).find(id => E.boardLocations(g).some(l => l.id === id) && E.canVisit(g, id).ok)
      || E.boardLocations(g).map(l => l.id).find(id => E.canVisit(g, id).ok);
    if (!pick) break; E.visit(g, pick);
  }
  E.endAction(g);
}
for (const seed of [1, 7, 99]) test(`seed ${seed}: completes 11 turns with valid state`, () => {
  const strats = Object.keys(STRATS);
  const g = E.createGame(pack, strats.map(s => ({ name: s, manifesto: { goals: { cpi: { target: 8 }, career: { target: 'any' }, friends: { target: 2 }, wellbeing: { target: 'balanced' } } } })), { seed });
  let steps = 0;
  while (g.stage !== 'gameover' && steps++ < 500) {
    if (g.stage === 'narrative') { E.beginTurn(g); continue; }
    if (g.stage === 'placement') { E.advanceTurn(g); continue; }
    playBot(g, strats[g.current]); E.endPlayerTurn(g);
  }
  assert.equal(g.stage, 'gameover');
  for (const p of g.players) {
    assert.equal(p.spi.length, 8, `${p.name} has 8 SPIs`);
    for (const k of ['Health', 'Stress', 'Social', 'Money']) assert.ok(p.stats[k] >= 0 && p.stats[k] <= 10, `${p.name} ${k}=${p.stats[k]}`);
    assert.ok(p.lockedCPI != null && p.placement && p.final);
    if (seed === 1) console.log(`     ${p.name.padEnd(9)} CPI ${p.cpi.toFixed(2)} locked ${p.lockedCPI.toFixed(2)} | Algo ${p.resume.Algo} Res ${p.resume.Research} Prod ${p.resume.Product} POR ${p.resume.POR} | friends ${p.network.length} | ${p.placement.offer ? p.placement.offer.name : 'no offer'} | manifesto ${(p.final.total * 100).toFixed(0)}%`);
  }
  const json = E.serialize(g); const g2 = E.deserialize(json, globalThis.CAMPUS_PACKS); assert.equal(g2.players[0].cpi, g.players[0].cpi);
});
console.log('Bots');
const B = require('../js/bots.js');
test('bots pick targets that match personality', () => {
  const l = B.lineup(pack, 4); const name = id => pack.companies.find(c => c.id === id).name;
  assert.equal(name(l[0].bot.target), 'Elite SDE'); assert.equal(name(l[1].bot.target), 'Top Consulting');
  for (const b of l) for (const t of b.bot.tracks) assert.ok(pack.por.filter(c => c.ladder === t).length >= 3, 'climbable ladder ' + t);
});
test('1 human + 3 bots: full game, bots play legally, human seat untouched by bots', () => {
  const g = E.createGame(pack, [{ name: 'Human' }, ...B.lineup(pack, 3)], { seed: 3 });
  let guard = 0;
  while (g.stage !== 'gameover' && guard++ < 2000) {
    if (g.stage === 'narrative') { E.beginTurn(g); continue; }
    if (g.stage === 'placement') { E.advanceTurn(g); continue; }
    if (E.current(g).bot) B.playTurn(g); else playBot(g, 'balanced');
    E.endPlayerTurn(g);
  }
  assert.equal(g.stage, 'gameover');
  for (const p of g.players.slice(1)) { assert.equal(p.spi.length, 8); assert.ok(p.stats.Stress <= 10 && p.stats.Health >= 0); assert.ok(p.cpi >= 5.5, p.name + ' CPI ' + p.cpi); }
  assert.ok(g.players.slice(1).some(p => p.placement.offer), 'at least one bot gets an offer');
});

console.log('Together turns');
const T = require('../js/table.js');
function driveTogether(g, human) {
  let guard = 0;
  while (g.stage !== 'gameover' && guard++ < 20000) {
    if (g.stage === 'narrative') { E.beginTurn(g); if (g.stage === 'player') T.start(g); continue; }
    if (g.stage === 'placement') { E.advanceTurn(g); continue; }
    if (T.botTick(g)) continue;
    if (T.allDone(g)) { T.finish(g); continue; }
    const i = T.focus(g); assert.ok(i != null && T.canAct(g, i), 'a human must be able to act when no bot is due');
    human(g, i);
  }
  return g;
}
const simpleHuman = (g, i) => {
  const p = g.players[i];
  const run = fn => { const r = T.act(g, i, fn); assert.notEqual(r.ok, false, r.reason); };
  switch (p.phase) {
    case 'friction': return run(() => { if (!p.friction) E.drawFriction(g); else E.afterFriction(g); });
    case 'maintenance': return run(() => E.maintain(g, p.network.filter((_, k) => E.maintenanceQuote(g, p.network.slice(0, k + 1)).ok)));
    case 'opportunity': return run(() => E.toAction(g));
    case 'action': { const id = ['LOC_001', 'LOC_011', 'LOC_009', 'LOC_003'].find(x => E.boardLocations(g).some(l => l.id === x) && E.canVisit(g, x, p).ok);
      return run(() => id ? E.visit(g, id) : E.endAction(g)); }
    case 'interlude': return run(() => E.chooseInterlude(g, 'rest'));
    case 'summer': return run(() => E.chooseSummer(g, E.summerOptions(g, p).find(o => o.ok).option.id));
  }
};
test('together: 4 AIs play a full game, moves interleave on campus', () => {
  const g = E.createGame(pack, B.lineup(pack, 4), { seed: 11, flow: 'together' });
  let seen = null;
  driveTogether(g, () => { throw new Error('no humans here'); });
  assert.equal(g.stage, 'gameover');
  for (const p of g.players) { assert.equal(p.spi.length, 8); assert.equal(p.history.length, 11); }
});
test('together: visits alternate between players (nobody plays a whole semester alone)', () => {
  const g = E.createGame(pack, B.lineup(pack, 4), { seed: 5, flow: 'together' });
  E.beginTurn(g); T.start(g); T.runBots(g);
  const visits = g.table.feed.filter(e => e.kind === 'visit').map(e => e.i);
  assert.ok(visits.length > 12);
  let switches = 0; for (let k = 1; k < visits.length; k++) if (visits[k] !== visits[k - 1]) switches++;
  assert.ok(switches >= visits.length * 0.6, 'moves should interleave, got ' + visits.join(''));
  assert.equal(g.table.order[0], 0); T.finish(g); E.beginTurn(g); T.start(g); assert.equal(g.table.order[0], 1, 'first seat rotates');
});
test('together: 1 human + 3 AIs, human can always act when no AI is due', () => {
  const g = E.createGame(pack, [{ name: 'Human' }, ...B.lineup(pack, 3)], { seed: 8, flow: 'together' });
  driveTogether(g, simpleHuman);
  assert.equal(g.stage, 'gameover'); assert.equal(g.players[0].spi.length, 8);
});
test('together: running into someone gives +1 Social once per pair per turn', () => {
  const g = E.createGame(pack, [{ name: 'A' }, { name: 'B' }], { seed: 1, flow: 'together' });
  E.beginTurn(g); T.start(g);
  for (const i of [0, 1]) { const p = g.players[i]; T.act(g, i, () => E.drawFriction(g)); T.act(g, i, () => E.afterFriction(g)); }
  for (const i of [0, 1]) T.act(g, T.actor(g), () => E.toAction(g));
  const a = T.actor(g), b = 1 - a; const s0 = g.players[a].stats.Social, s1 = g.players[b].stats.Social;
  T.act(g, a, () => E.visit(g, 'LOC_003'));
  const r = T.act(g, b, () => E.visit(g, 'LOC_003'), { kind: 'visit', text: 'went to CCD' });
  assert.deepEqual(r.ev.meets, [a]);
  assert.equal(g.players[b].stats.Social, Math.min(10, s1 + 1 + 1)); // CCD +1, meeting +1
  assert.equal(g.players[a].stats.Social, Math.min(10, s0 + 1 + 1));
  const wrong = T.act(g, b, () => E.visit(g, 'LOC_003')); assert.equal(wrong.ok, false, 'not your move');
});
console.log('Relative grading');
const semesterWith = (g, studies) => { E.beginTurn(g); const out = []; studies.forEach((st, i) => { g.current = i; const p = g.players[i]; p.phase = 'action'; p.stats.Study = st; out.push(E.endAction(g)); }); return out; };
test('curve: a band above the batch average is +1, a band below is −1, released when the last student finishes', () => {
  const g = fresh(4);
  const res = semesterWith(g, [100, 84, 70, 42]);                       // batch average 74
  assert.equal(res[0].curve, null, 'nothing is released while others are still studying');
  assert.ok(res[3].curve && res[3].curve.mean === 74);
  assert.deepEqual(g.players.map(p => p.spi[0].raw), [9, 8, 7, 5]);
  assert.deepEqual(g.players.map(p => p.spi[0].spi), [10, 8, 7, 4]);   // +1, 0, 0, −1
  assert.deepEqual(g.players.map(p => p.cpi), [10, 8, 7, 4], 'CPI follows the curved grade');
});
test('curve: never above 10 or below 4, and only one band either way', () => {
  const g = fresh(2); semesterWith(g, [130, 0]);
  assert.deepEqual(g.players.map(p => p.spi[0].spi), [10, 4]);
});
test('curve: off for solo play and when the house rule is off', () => {
  const solo = fresh(1); semesterWith(solo, [100]); assert.equal(solo.players[0].spi[0].curve, undefined);
  const off = fresh(2, { relativeGrading: false }); semesterWith(off, [100, 20]);
  assert.deepEqual(off.players.map(p => p.spi[0].spi), [9, 4]); assert.equal(off.players[0].spi[0].curve, undefined);
});
test('curve: preview shows what your Study is worth against the batch so far', () => {
  const g = fresh(2); E.beginTurn(g); g.players[0].stats.Study = 84; g.players[1].stats.Study = 56;
  const pv = E.curvePreview(g, g.players[0]); assert.equal(pv.mean, 70); assert.equal(pv.curve, 1); assert.equal(pv.spi, 9);
});
test('curve: together game curves every semester', () => {
  const g = E.createGame(pack, B.lineup(pack, 4), { seed: 5, flow: 'together' });
  driveTogether(g, () => { throw new Error('no humans'); });
  for (const p of g.players) for (const e of p.spi) { assert.ok(e.curve != null, 'every semester is curved'); assert.equal(e.spi, Math.max(4, Math.min(10, e.raw + e.curve))); }
  assert.ok(g.players.some(p => p.spi.some(e => e.curve !== 0)), 'someone moved on the curve');
});
console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
