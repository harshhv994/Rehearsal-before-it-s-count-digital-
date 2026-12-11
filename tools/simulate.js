// Balance simulator: plays N full games with 4 bots and reports outcomes per personality.
// Usage: node tools/simulate.js [games=200] [pack=iitk]
require('../packs/' + (process.argv[3] || 'iitk') + '/pack.js');
const E = require('../js/engine.js');
const B = require('../js/bots.js');
const pack = globalThis.CAMPUS_PACKS[process.argv[3] || 'iitk'];
const N = +process.argv[2] || 200;

function playGame(seed) {
  const g = E.createGame(pack, B.lineup(pack, 4), { seed, relativeGrading: process.env.CURVE !== '0' }); // CURVE=0 turns relative grading off
  let guard = 0;
  while (g.stage !== 'gameover' && guard++ < 2000) {
    if (g.stage === 'narrative') { E.beginTurn(g); continue; }
    if (g.stage === 'placement') { E.advanceTurn(g); continue; }
    B.playTurn(g); E.endPlayerTurn(g);
  }
  if (g.stage !== 'gameover') throw new Error('Game did not finish, seed ' + seed);
  return g;
}

const stats = {};
const offers = {};
for (let s = 1; s <= N; s++) {
  const g = playGame(s * 7919);
  for (const p of g.players) {
    const k = p.bot.personality;
    const st = stats[k] = stats[k] || { n: 0, cpi: 0, locked: 0, stress: 0, health: 0, friends: 0, offer: 0, ctc: 0, manifesto: 0, lived: 0, Algo: 0, Research: 0, Product: 0, POR: 0, intern: 0 };
    st.n++; st.cpi += p.cpi; st.locked += p.lockedCPI; st.stress += p.stats.Stress; st.health += p.stats.Health; st.friends += p.network.length;
    for (const r of ['Algo', 'Research', 'Product', 'POR']) st[r] += p.resume[r];
    st.intern += p.resume.Internships > 0 ? 1 : 0;
    if (p.placement.offer) { st.offer++; st.ctc += p.placement.offer.ctcMin; }
    st.manifesto += p.final.total; st.lived += p.final.lived ? 1 : 0;
    const o = (offers[k] = offers[k] || {}); const name = p.placement.offer ? p.placement.offer.name : '— none —'; o[name] = (o[name] || 0) + 1;
  }
}
const f = (x, n, d = 2) => (x / n).toFixed(d);
console.log(`${N} games × 4 bots\n`);
console.log('personality  CPI   lockCPI stress health friends Algo Res  Prod POR  intern% offer%  avgCTC  manifesto% lived%');
for (const [k, s] of Object.entries(stats)) {
  console.log(`${k.padEnd(11)}  ${f(s.cpi, s.n)}  ${f(s.locked, s.n)}    ${f(s.stress, s.n, 1).padStart(4)}   ${f(s.health, s.n, 1).padStart(4)}   ${f(s.friends, s.n, 1).padStart(4)}   ${f(s.Algo, s.n, 1).padStart(4)} ${f(s.Research, s.n, 1).padStart(4)} ${f(s.Product, s.n, 1).padStart(4)} ${f(s.POR, s.n, 1).padStart(4)}  ${(s.intern / s.n * 100).toFixed(0).padStart(4)}%  ${(s.offer / s.n * 100).toFixed(0).padStart(4)}%  ${(s.offer ? s.ctc / s.offer : 0).toFixed(0).padStart(5)}   ${(s.manifesto / s.n * 100).toFixed(0).padStart(5)}%    ${(s.lived / s.n * 100).toFixed(0)}%`);
}
console.log('\nOffers by personality:');
for (const [k, o] of Object.entries(offers)) console.log(' ', k.padEnd(9), Object.entries(o).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${(c / N * 100).toFixed(0)}%`).join(' | '));
