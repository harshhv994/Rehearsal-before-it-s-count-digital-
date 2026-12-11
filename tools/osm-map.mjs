// Builds packs/<id>/map.js (the real campus map for the 3D table) from OpenStreetMap data.
//
//   node tools/osm-map.mjs iitk path/to/overpass.json
//
// overpass.json is the raw answer of an Overpass API query for the campus (buildings, highways, landuse,
// leisure, water, with "out geom"). packs/<id>/map-anchors.json says which real building each game location
// stands on, the area to keep and the scale. Map data © OpenStreetMap contributors, ODbL 1.0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [packId, src] = process.argv.slice(2);
if (!packId || !src) { console.error('usage: node tools/osm-map.mjs <packId> <overpass.json>'); process.exit(1); }
const dir = path.join(root, 'packs', packId);
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'map-anchors.json'), 'utf8'));
const osm = JSON.parse(fs.readFileSync(src, 'utf8'));
const { crop, metersPerUnit: mpu } = cfg;

// ---- projection: local metres → table units; +x east, +y south (the player sits on the south side) ----
const lat0 = (crop.south + crop.north) / 2, lon0 = (crop.west + crop.east) / 2;
const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
const P = g => [+((g.lon - lon0) * kx / mpu).toFixed(2), +((lat0 - g.lat) * ky / mpu).toFixed(2)];
const W = +((crop.east - crop.west) * kx / mpu).toFixed(2), D = +((crop.north - crop.south) * ky / mpu).toFixed(2);
const inside = ([x, y], m = 0) => Math.abs(x) <= W / 2 + m && Math.abs(y) <= D / 2 + m;

// ---- geometry helpers ----
function stitch(segs) {                      // join a multipolygon's outer ways into rings
  segs = segs.map(s => s.slice()); const rings = [];
  while (segs.length) {
    let ring = segs.shift(); let grew = true;
    const same = (a, b) => a.lat === b.lat && a.lon === b.lon;
    while (grew && !same(ring[0], ring[ring.length - 1])) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]; const end = ring[ring.length - 1];
        if (same(s[0], end)) { ring = ring.concat(s.slice(1)); } else if (same(s[s.length - 1], end)) { ring = ring.concat(s.slice().reverse().slice(1)); } else continue;
        segs.splice(i, 1); grew = true; break;
      }
    }
    rings.push(ring);
  }
  return rings;
}
const area2 = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
function outline(e) {                        // largest outer ring, in table units, without the closing point
  let rings;
  if (e.type === 'way') rings = [e.geometry || []];
  else rings = stitch((e.members || []).filter(m => m.role === 'outer' && m.geometry).map(m => m.geometry));
  let best = null, ba = 0;
  for (const r of rings) { const p = r.map(P); if (p.length > 2 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop(); const a = Math.abs(area2(p)); if (p.length > 2 && a > ba) { best = p; ba = a; } }
  return best;
}
const centroid = p => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };
const inPoly = ([x, y], p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const r2 = n => +n.toFixed(2);

// ---- anchors: the game's locations on their real buildings ----
const byRef = ref => {
  const m = /^(way|relation)\/(\d+)$/.exec(ref);
  const hits = osm.elements.filter(e => m ? e.type === m[1] && e.id === +m[2] : e.tags?.name === ref);
  if (!hits.length) throw new Error(`anchor not found in OpenStreetMap data: ${ref}`);
  if (hits.length > 1) console.warn(`  note: "${ref}" matches ${hits.length} features, using the largest`);
  return hits.map(e => ({ e, p: outline(e) })).filter(h => h.p).sort((a, b) => Math.abs(area2(b.p)) - Math.abs(area2(a.p)))[0];
};
const anchors = {}; const usedIds = new Set(); const anchorShapes = [];
for (const [loc, a] of Object.entries(cfg.anchors)) {
  const h = byRef(a.osm); usedIds.add(h.e.type + h.e.id);
  let p = h.p;
  if (a.part) {                              // a slice of a large site, along its longer side
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const [i, n] = a.part; const alongX = x1 - x0 >= y1 - y0; const L = (alongX ? x1 - x0 : y1 - y0) / n; const pad = L * 0.12;
    const s0 = (alongX ? x0 : y0) + i * L + pad, s1 = s0 + L - 2 * pad;
    const t0 = (alongX ? y0 : x0) + (alongX ? y1 - y0 : x1 - x0) * 0.15, t1 = (alongX ? y1 : x1) - (alongX ? y1 - y0 : x1 - x0) * 0.15;
    p = alongX ? [[s0, t0], [s1, t0], [s1, t1], [s0, t1]] : [[t0, s0], [t1, s0], [t1, s1], [t0, s1]];
  }
  anchorShapes.push(p);
  anchors[loc] = { name: h.e.tags?.name || a.osm, p: p.map(q => q.map(r2)), ...(a.guess ? { guess: true } : {}) };
}

// ---- everything else ----
const buildings = [], areas = [], roads = []; const hallPts = {};
const AREA = t => t.natural === 'water' || t.leisure === 'swimming_pool' ? 'water'
  : t.leisure === 'pitch' || t.leisure === 'track' ? 'pitch'
  : ['park', 'garden', 'playground'].includes(t.leisure) || ['grass', 'recreation_ground', 'meadow'].includes(t.landuse) ? 'green'
  : ['forest', 'orchard', 'plant_nursery'].includes(t.landuse) || t.natural === 'wood' ? 'forest'
  : t.landuse === 'residential' ? 'residential' : t.landuse === 'retail' ? 'retail' : t.leisure === 'sports_centre' ? 'sports' : null;
const ROAD = { tertiary: 'major', secondary: 'major', primary: 'major', unclassified: 'major', residential: 'major', service: 'minor', track: 'minor', living_street: 'minor',
  footway: 'path', cycleway: 'path', path: 'path', corridor: 'path', steps: 'path', pedestrian: 'path' };
for (const e of osm.elements) {
  const t = e.tags || {};
  if (t.highway && e.type === 'way') {
    const cls = ROAD[t.highway]; if (!cls || !e.geometry) continue;
    const p = e.geometry.map(P); if (!p.some(q => inside(q, 4))) continue;
    roads.push({ t: cls, p }); continue;
  }
  if (t.building) {
    if (usedIds.has(e.type + e.id)) continue;
    const p = outline(e); if (!p) continue; const c = centroid(p);
    if (!inside(c) || anchorShapes.some(s => inPoly(c, s))) continue;
    const n = t.name || '';
    const k = /^hall ?\d+|hostel|apartment|residence|house|quarter/i.test(n) || ['residential', 'apartments', 'dormitory', 'house'].includes(t.building) ? 'r' : t.building === 'university' ? 'u' : 'o';
    const lv = +t['building:levels'] || (k === 'u' ? 3 : 2);
    buildings.push({ p, lv: Math.min(lv, 8), k });
    const hm = /^(?:Mess )?Hall ?(\d+)/i.exec(n); if (hm) (hallPts['Hall ' + hm[1]] = hallPts['Hall ' + hm[1]] || []).push(c);
    continue;
  }
  const a = AREA(t);
  if (a) { const p = outline(e); if (p && p.some(q => inside(q, 4))) areas.push({ t: a, p }); }
}
const order = ['residential', 'retail', 'forest', 'green', 'sports', 'pitch', 'water'];
areas.sort((a, b) => order.indexOf(a.t) - order.indexOf(b.t));
const labels = Object.entries(hallPts).map(([n, pts]) => ({ n, p: centroid(pts).map(r2) })).filter(l => inside(l.p));

const map = {
  attribution: '© OpenStreetMap contributors (ODbL)', source: cfg.source, crop, metersPerUnit: mpu, size: { w: W, d: D },
  anchors, buildings, areas, roads, labels,
};
const out = `// GENERATED by tools/osm-map.mjs from OpenStreetMap data and packs/${packId}/map-anchors.json.\n` +
  `// Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL 1.0): https://www.openstreetmap.org/copyright\n` +
  `(function (g) { g.CAMPUS_MAPS = g.CAMPUS_MAPS || {}; g.CAMPUS_MAPS[${JSON.stringify(packId)}] = ${JSON.stringify(map)}; })(typeof window !== 'undefined' ? window : globalThis);\n`;
fs.writeFileSync(path.join(dir, 'map.js'), out);
console.log(`packs/${packId}/map.js: ${W}×${D} units, ${buildings.length} buildings, ${areas.length} areas, ${roads.length} roads, ${Object.keys(anchors).length} anchored locations, ${(out.length / 1024).toFixed(0)} KB`);
