#!/usr/bin/env node
// Builds a campus pack (packs/<id>/pack.js) from packs/<id>/csv/*.csv + packs/<id>/meta.json.
// Usage:  node tools/build-pack.mjs iitk
// A new campus = copy packs/iitk to packs/<newid>, edit the CSVs + meta.json, run this script.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packId = process.argv[2] || 'iitk';
const dir = path.join(root, 'packs', packId);
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));

// ---------- CSV ----------
function parseCSV(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map(h => h.trim());
  return rows
    .filter(r => r.some(v => v.trim() !== ''))
    .map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
const csv = name => parseCSV(fs.readFileSync(path.join(dir, 'csv', name), 'utf8'));
const num = v => { const n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };

const STAT_ALIAS = { Res: 'Research', Prod: 'Product', Research: 'Research', Product: 'Product', Algo: 'Algo', POR: 'POR', CPI: 'CPI', Social: 'Social', Health: 'Health', Money: 'Money' };

function costOf(r) {
  return { Time: num(r.Cost_Time), Health: num(r.Cost_Health), Study: num(r.Cost_Study), Social: num(r.Cost_Social), Money: num(r.Cost_Money), Stress: num(r.Cost_Stress) };
}
// gain.Stress is RELIEF (positive = stress goes down), matching the CSV convention.
function gainOf(r) {
  return {
    Health: num(r.Reward_Health), Study: num(r.Reward_Study), Social: num(r.Reward_Social), Money: num(r.Reward_Money), Stress: num(r.Reward_Stress),
    Algo: num(r.Reward_Algo), POR: num(r.Reward_POR), Research: num(r.Reward_Res), Product: num(r.Reward_Prod),
  };
}
const strip = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
const art = id => meta.art[id] ? meta.artBase + meta.art[id] : null;

// Requirement grammar → [{type:'stat',key,min} | {type:'card',id} | {type:'anyIntern'}]
function parseReq(str, nameToId) {
  if (!str || /^none$/i.test(str)) return [];
  return str.split(/[+|]/).map(s => s.trim()).filter(Boolean).map(tok => {
    let m = tok.match(/^([A-Za-z]+)\s*(?:>=|:)\s*([\d.]+)$/);
    if (m) return { type: 'stat', key: STAT_ALIAS[m[1]] || m[1], min: num(m[2]) };
    if (/^any\s*intern/i.test(tok)) return { type: 'anyIntern' };
    if (/^[A-Z]+_\d+$/.test(tok)) return { type: 'card', id: tok };
    if (nameToId[tok]) return { type: 'card', id: nameToId[tok] };
    throw new Error(`Unparsed requirement "${tok}" in "${str}"`);
  });
}

// ---------- Decks ----------
const locations = csv('locations.csv').filter(r => r.ID).map(r => ({
  id: r.ID, kind: 'location', name: r.Location_Name, zone: r.Zone, unlock: num(r.Sem_Unlocked),
  cost: strip(costOf(r)), gain: strip(gainOf(r)), flavor: r.Flavor_Text, art: art(r.ID), icon: meta.icons?.[r.ID] || '📍', style: meta.buildingStyles?.[r.ID] || null,
}));

const friction = csv('friction.csv').map(r => ({
  id: r.ID, kind: 'friction', name: r['Card Name'], category: r.Category, semStart: num(r.Sem_Start), semEnd: num(r.Sem_End),
  cost: strip(costOf(r)), gain: strip(gainOf(r)), flavor: r.Flavor_Text, art: art(r.ID),
}));

const locByName = Object.fromEntries(locations.map(l => [l.name, l.id]));
const friends = csv('social.csv').map(r => {
  if (!locByName[r.Location_Trigger]) throw new Error(`Friend ${r.ID} triggers on unknown location ${r.Location_Trigger}`);
  const g = gainOf(r);
  return {
    id: r.ID, kind: 'friend', name: r['Card Name'], category: r.Category,
    trigger: locByName[r.Location_Trigger], visits: num(r.Visits_Needed), semStart: num(r.Sem_Start), semEnd: num(r.Sem_End),
    cost: strip({ ...costOf(r), Time: Math.max(num(r.Cost_Time), meta.rules.friendMaintenanceTime ?? 1) }),
    recurring: strip({ Health: g.Health, Study: g.Study, Social: g.Social, Money: g.Money, Stress: g.Stress }),
    bonus: strip({ Algo: g.Algo, POR: g.POR, Research: g.Research, Product: g.Product }),
    passive: r.Passive_Effect, flavor: r.Flavor_Text, art: art(r.ID),
  };
});

const porRows = csv('POR.csv');
const porNameToId = Object.fromEntries(porRows.map(r => [r['Card Name'], r.ID]));
const tier = s => s <= 2 ? 1 : s <= 4 ? 2 : s <= 6 ? 3 : 4;
function porTrack(name) {
  if (name === 'senator' || name === 'gymkhana_secy' || name === 'president_gymkhana') return 'gymkhana';
  return name.replace(/^(volunteer|secy|coord|head|oc|organiser|festcoord)_/, '');
}
function porRole(name) {
  if (meta.porRoles[name]) return meta.porRoles[name];
  const k = name.match(/^(volunteer|secy|coord|head|oc|organiser|festcoord)_/)?.[1];
  return meta.porRoles[k] || name;
}
const por = porRows.map(r => {
  const track = porTrack(r['Card Name']);
  const t = meta.porTracks[track] || { name: track, group: 'Council' };
  const tr = r['Card Name'] === 'senator' ? 2 : tier(num(r.Sem_Start));
  return {
    id: r.ID, kind: 'por', key: r['Card Name'], name: porRole(r['Card Name']), track, trackName: t.name, group: t.group, tier: tr,
    semStart: num(r.Sem_Start), semEnd: num(r.Sem_End), cost: strip(costOf(r)), gain: strip(gainOf(r)),
    req: parseReq(r.Req_Prerequisite, porNameToId),
    // each team's own picture for this rung if the pack has one, else the group's shared picture
    art: meta.porTrackArt?.[track]?.[tr - 1] ? meta.artBase + meta.porTrackArt[track][tr - 1] : meta.porArt?.[t.group]?.[tr - 1] ? meta.artBase + meta.porArt[t.group][tr - 1] : null,
  };
});

// Ladders follow the prerequisite chain (e.g. Udghosh Organiser → E-Summit Fest Coordinator).
const porById = Object.fromEntries(por.map(c => [c.id, c]));
const rootOf = c => { const q = c.req.find(r => r.type === 'card' && porById[r.id]); return q ? rootOf(porById[q.id]) : c; };
for (const c of por) { const r = rootOf(c); c.ladder = r.track; c.ladderName = r.trackName; }

const projects = csv('projects.csv').map(r => ({
  id: r.ID, kind: 'project', name: r['Card Name'], category: r.Category, semStart: num(r.Sem_Start), semEnd: num(r.Sem_End),
  cost: strip(costOf(r)), gain: strip(gainOf(r)), req: parseReq(r.Req_Prerequisite, {}), art: art(r.ID),
}));

const prettyIntern = s => s.replace(/_/g, ' ').replace(/\b(\w)/g, m => m.toUpperCase()).replace(/\bSde\b/, 'SDE').replace(/\bMl Ai\b/, 'ML/AI').replace(/\bApm\b/, 'APM');
const interns = csv('internships.csv').map(r => ({
  id: r.ID, kind: 'intern', name: prettyIntern(r['Card Name']), category: r.Category,
  spo: r.Category === 'SPO', semStart: r.Category === 'SPO' ? null : num(r.Sem_Start), semEnd: r.Category === 'SPO' ? null : num(r.Sem_End),
  cost: strip(costOf(r)), gain: strip(gainOf(r)), req: parseReq(r.Req_Prerequisite, {}), art: art(r.ID),
}));

const companies = csv('placement.csv').map(r => {
  const ctc = r['Est. CTC'];
  const nums = (ctc.match(/[\d.]+/g) || ['0']).map(Number);
  return {
    id: r.ID, kind: 'company', name: r['Card Name'], ctc, ctcMin: nums[0], ctcMax: nums[1] ?? nums[0],
    req: parseReq(r.Req_Prerequisite, {}),
  };
}).sort((a, b) => b.ctcMin - a.ctcMin || b.ctcMax - a.ctcMax);

// Narrative timeline
const tl = csv('timeline.csv');
const col = (r, re) => r[Object.keys(r).find(k => re.test(k))] || '';
const narrative = tl.map(r => ({
  turn: num(r.Turn), label: (r.Semester || '').trim(), title: (r.Phase || '').trim(),
  vibe: col(r, /vibe/i), psychology: col(r, /psychology/i), campus: col(r, /IITK stuff/i),
  poem: col(r, /poetic/i).split(/(?<=[,.;])\s*(?=[A-Z])/).map(s => s.trim()).filter(Boolean),
  network: col(r, /^network/i), art: art('T' + num(r.Turn)),
}));

// Integrity checks
const allIds = new Set([...por, ...projects, ...interns].map(c => c.id));
for (const c of [...por, ...interns, ...companies]) for (const q of c.req) if (q.type === 'card' && !allIds.has(q.id)) throw new Error(`${c.id} requires unknown card ${q.id}`);
if (narrative.length !== meta.rules.turns.length) throw new Error(`timeline has ${narrative.length} rows, rules define ${meta.rules.turns.length} turns`);

const pack = { ...meta, built: new Date().toISOString(), locations, friction, friends, por, projects, interns, companies, narrative };
const out = `// GENERATED by tools/build-pack.mjs from packs/${packId}/csv + meta.json — edit those, not this file.\n` +
  `(function (g) { g.CAMPUS_PACKS = g.CAMPUS_PACKS || {}; g.CAMPUS_PACKS[${JSON.stringify(packId)}] = ${JSON.stringify(pack, null, 1)}; })(typeof window !== 'undefined' ? window : globalThis);\n`;
fs.writeFileSync(path.join(dir, 'pack.js'), out);
console.log(`Built packs/${packId}/pack.js — ${locations.length} locations, ${friction.length} friction, ${friends.length} friends, ${por.length} POR, ${projects.length} projects, ${interns.length} internships, ${companies.length} companies, ${narrative.length} turns.`);
