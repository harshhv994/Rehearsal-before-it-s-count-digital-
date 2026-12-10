// =====================================================================
// Board3D — the campus as an interactive 3D model, built from CSS 3D transforms (no libraries,
// works offline and from file://). Every location in the campus pack becomes a building in its
// zone; every player is a pawn that hops between buildings. Drag to orbit, scroll to zoom,
// click a building to go there.
//
// The DOM is built once per game and re-attached after each UI render, so the camera and pawn
// animations survive re-renders.
// =====================================================================
const Board3D = (() => {
  'use strict';
  const W = 1400, H = 1000, PLAZA = { x: 700, y: 480 };
  // Zone districts around the central plaza (works for any pack: unknown zones fill the spare slots).
  const SLOTS = [{ x: 360, y: 250 }, { x: 1050, y: 250 }, { x: 1080, y: 720 }, { x: 330, y: 740 }, { x: 710, y: 860 }, { x: 700, y: 120 }];
  const PREFERRED = { Academic: 0, Career: 1, Social: 2, Hostel: 3, Health: 4 };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function layout(pack) {
    const byZone = {};
    for (const l of pack.locations) (byZone[l.zone] = byZone[l.zone] || []).push(l);
    const used = new Set(); const zones = {};
    const names = Object.keys(byZone).sort((a, b) => byZone[b].length - byZone[a].length);
    for (const z of names) { const s = PREFERRED[z] != null && !used.has(PREFERRED[z]) ? PREFERRED[z] : SLOTS.findIndex((_, i) => !used.has(i)); used.add(s); zones[z] = { ...SLOTS[s] }; }
    const B = {};
    for (const z of names) {
      const locs = byZone[z].sort((a, b) => a.unlock - b.unlock || a.id.localeCompare(b.id));
      const cols = locs.length > 4 ? 3 : locs.length > 1 ? 2 : 1; const rows = Math.ceil(locs.length / cols); const gap = 150;
      locs.forEach((l, k) => {
        const c = k % cols, r = Math.floor(k / cols);
        const size = 78 + (l.cost.Time || 1) * 12;
        B[l.id] = { x: zones[z].x + (c - (cols - 1) / 2) * gap, y: zones[z].y + (r - (rows - 1) / 2) * gap, size, h: 34 + (l.cost.Time || 1) * 26 };
      });
      const xs = locs.map(l => B[l.id].x), ys = locs.map(l => B[l.id].y);
      Object.assign(zones[z], { x0: Math.min(...xs) - 95, x1: Math.max(...xs) + 95, y0: Math.min(...ys) - 95, y1: Math.max(...ys) + 105 });
    }
    return { B, zones };
  }

  function create(game, { onPick, tip } = {}) {
    const pack = game.pack; const L = layout(pack);
    const el = document.createElement('div');
    el.className = 'scene3d';
    const cam = { tilt: 56, spin: -16, zoom: 0.72 }; const home = { ...cam };
    const trees = [];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; trees.length < 34 && k < 600; k++) {
      const x = 40 + rnd() * (W - 80), y = 40 + rnd() * (H - 80);
      const inZone = Object.values(L.zones).some(z => x > z.x0 - 20 && x < z.x1 + 20 && y > z.y0 - 20 && y < z.y1 + 20);
      if (!inZone && Math.hypot(x - PLAZA.x, y - PLAZA.y) > 130) trees.push({ x, y, s: 0.8 + rnd() * 0.6 });
    }
    const bb = 'transform: rotateZ(calc(var(--spin) * -1)) rotateX(calc(var(--tilt) * -1))';
    el.innerHTML = `
      <div class="world" style="width:${W}px;height:${H}px;margin:${-H / 2}px 0 0 ${-W / 2}px">
        <div class="ground"></div>
        ${Object.entries(L.zones).map(([z, r]) => `<div class="zone3" style="left:${r.x0}px;top:${r.y0}px;width:${r.x1 - r.x0}px;height:${r.y1 - r.y0}px;--zc:${pack.zones[z]?.color || '#888'}"><span>${pack.zones[z]?.icon || ''} ${esc(z)}</span></div>
          <div class="path3" style="left:${PLAZA.x}px;top:${PLAZA.y}px;width:${Math.hypot(r.x - PLAZA.x, r.y - PLAZA.y)}px;transform:rotate(${Math.atan2(r.y - PLAZA.y, r.x - PLAZA.x)}rad)"></div>`).join('')}
        <div class="plaza3" style="left:${PLAZA.x - 95}px;top:${PLAZA.y - 95}px"><span>${esc(pack.campus.name)}</span></div>
        ${trees.map(t => `<div class="tree3" style="transform:translate3d(${t.x}px,${t.y}px,0)"><div class="bb" style="${bb}"><span style="font-size:${Math.round(34 * t.s)}px">${t.s > 1.15 ? '🌳' : '🌲'}</span></div></div>`).join('')}
        ${pack.locations.map(l => { const b = L.B[l.id]; const zc = pack.zones[l.zone]?.color || '#888'; const s = b.size;
          const side = (rot, label) => `<div class="f side" style="width:${s}px;height:var(--h);left:0;top:calc(${s / 2}px - var(--h));transform:rotateZ(${rot}deg) translateY(${s / 2}px) rotateX(-90deg)">${label ? `<b>${esc(l.name)}</b>` : ''}</div>`;
          return `<div class="b3" data-loc="${l.id}" style="left:${b.x - s / 2}px;top:${b.y - s / 2}px;width:${s}px;height:${s}px;--h:${b.h}px;--zc:${zc}">
            <div class="shadow"></div>
            ${side(0, true)}${side(180, true)}${side(-90, false)}${side(90, false)}
            <div class="f top" style="${l.art ? `background-image:url('${esc(l.art)}')` : ''}"><span class="ic">${l.icon || '📍'}</span><span class="badge"></span></div>
            <div class="label3" style="transform:translateZ(calc(var(--h) + 6px))"><div class="bb" style="${bb}"><span class="nm">${esc(l.name)}</span><span class="cost">⏱${l.cost.Time || 0}</span></div></div>
          </div>`; }).join('')}
        ${game.players.map((p, i) => `<div class="pw" data-i="${i}" style="--pc:${p.color}"><div class="ring"></div><div class="bb" style="${bb}"><div class="bob"><div class="bubble"></div><div class="head">${p.avatar}</div><div class="stick"></div></div></div></div>`).join('')}
      </div>
      <div class="cam3"><button data-cam="left" title="Rotate left">⟲</button><button data-cam="right" title="Rotate right">⟳</button><button data-cam="top" title="Top-down / tilted">⤢</button><button data-cam="in" title="Zoom in">＋</button><button data-cam="out" title="Zoom out">－</button><button data-cam="reset" title="Reset view">⌂</button></div>
      <div class="hint3">Drag to orbit · scroll to zoom · click a building</div>
      <div class="tip3"></div>`;
    const world = el.querySelector('.world'); const tipEl = el.querySelector('.tip3');
    const apply = () => { world.style.setProperty('--tilt', cam.tilt + 'deg'); world.style.setProperty('--spin', cam.spin + 'deg'); world.style.transform = `scale(${cam.zoom}) rotateX(${cam.tilt}deg) rotateZ(${cam.spin}deg)`; };
    apply();

    // ----- camera controls -----
    let drag = null;
    el.addEventListener('pointerdown', e => { if (e.target.closest('.cam3')) return; drag = { x: e.clientX, y: e.clientY, tilt: cam.tilt, spin: cam.spin, moved: false }; });
    window.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (!drag.moved) { drag.moved = true; el.classList.add('dragging'); try { el.setPointerCapture(e.pointerId); } catch (_) {} }
      cam.spin = drag.spin + dx * 0.35; cam.tilt = Math.max(12, Math.min(78, drag.tilt - dy * 0.25)); apply();
    });
    window.addEventListener('pointerup', e => {
      if (!drag) return; const d = drag; drag = null; el.classList.remove('dragging');
      if (d.moved) return;
      const b = e.target.closest && e.target.closest('.b3'); if (b && onPick) onPick(b.dataset.loc, b);
    });
    el.addEventListener('wheel', e => { e.preventDefault(); cam.zoom = Math.max(0.4, Math.min(1.7, cam.zoom * (e.deltaY > 0 ? 0.92 : 1.08))); apply(); }, { passive: false });
    el.querySelector('.cam3').addEventListener('click', e => {
      const k = e.target.dataset.cam; if (!k) return;
      if (k === 'left') cam.spin -= 45; if (k === 'right') cam.spin += 45;
      if (k === 'top') cam.tilt = cam.tilt > 30 ? 14 : 56;
      if (k === 'in') cam.zoom = Math.min(1.7, cam.zoom * 1.15); if (k === 'out') cam.zoom = Math.max(0.4, cam.zoom / 1.15);
      if (k === 'reset') Object.assign(cam, home);
      world.classList.add('glide'); apply(); setTimeout(() => world.classList.remove('glide'), 650);
    });
    el.addEventListener('pointerover', e => {
      const b = e.target.closest('.b3'); if (!b || !tip) return;
      tipEl.innerHTML = tip(b.dataset.loc); tipEl.classList.add('on');
    });
    el.addEventListener('pointermove', e => {
      if (!tipEl.classList.contains('on')) return;
      if (!e.target.closest('.b3') || drag) { tipEl.classList.remove('on'); return; }
      const r = el.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
      tipEl.style.left = Math.min(x + 16, r.width - 280) + 'px'; tipEl.style.top = Math.min(y + 16, r.height - 180) + 'px';
    });
    el.addEventListener('pointerleave', () => tipEl.classList.remove('on'));

    // ----- state → visuals -----
    const pawns = [...el.querySelectorAll('.pw')];
    function pawnSpot(i, pos) {
      const here = pos.map((l, j) => l === pos[i] ? j : -1).filter(j => j >= 0); const k = here.indexOf(i);
      const n = here.length; const ang = (k / n) * Math.PI * 2 + 0.6; const r = n > 1 ? 24 : 0;
      if (pos[i] && L.B[pos[i]]) { const b = L.B[pos[i]]; return { x: b.x + Math.cos(ang) * r, y: b.y + Math.sin(ang) * r, z: b.h + 1 }; }
      return { x: PLAZA.x + Math.cos(i * 1.57 + 0.8) * 46, y: PLAZA.y + Math.sin(i * 1.57 + 0.8) * 46, z: 2 };
    }
    function update(game, { viewer = null, canMove = false, actor = null } = {}) {
      const sem = game.stage === 'player' ? Engine.semester(game) : 99;
      const v = viewer != null ? game.players[viewer] : null;
      for (const b of el.querySelectorAll('.b3')) {
        const id = b.dataset.loc; const l = Engine.card(game, id);
        const locked = l.unlock > sem;
        const ok = !locked && v && canMove && v.phase === 'action' && Engine.canVisit(game, id, v).ok;
        b.classList.toggle('locked', locked); b.classList.toggle('can', !!ok);
        b.style.setProperty('--h', locked ? '14px' : L.B[id].h + 'px');
        const n = v ? (v.visitsThisTurn[id] || 0) : 0;
        const fr = v ? game.pack.friends.filter(f => f.trigger === id && !v.network.includes(f.id) && sem >= f.semStart && sem <= f.semEnd) : [];
        b.querySelector('.badge').innerHTML = `${n ? `<i>×${n}</i>` : ''}${fr.length ? `<i class="fr">👥 ${v.visits[id] || 0}/${fr[0].visits}</i>` : ''}${locked ? `<i>🔒 Sem ${l.unlock}</i>` : ''}`;
      }
      const pos = game.table ? game.table.pos : game.players.map(() => null);
      pawns.forEach((pw, i) => {
        const s = pawnSpot(i, pos); pw.style.transform = `translate3d(${s.x}px,${s.y}px,${s.z}px)`;
        pw.classList.toggle('actor', actor === i); pw.classList.toggle('me', viewer === i);
        const ph = game.players[i].phase; pw.classList.toggle('done', ph === 'report' || ph === 'done');
      });
    }
    function hop(i) { const b = pawns[i] && pawns[i].querySelector('.bob'); if (!b) return; b.classList.remove('hop'); void b.offsetWidth; b.classList.add('hop'); }
    const timers = {};
    function say(i, text, ms = 2600) {
      const bub = pawns[i] && pawns[i].querySelector('.bubble'); if (!bub) return;
      bub.textContent = text; bub.classList.add('on'); clearTimeout(timers[i]);
      timers[i] = setTimeout(() => bub.classList.remove('on'), ms);
    }
    function pulse(id) { const b = el.querySelector(`.b3[data-loc="${id}"]`); if (!b) return; b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); }
    // Pick a zoom that shows the whole campus in the space available.
    function fit() { const w = el.clientWidth, h = el.clientHeight; if (!w) return; cam.zoom = Math.max(0.4, Math.min(1.1, Math.min(w / 1180, h / 820))); home.zoom = cam.zoom; apply(); }
    return { el, update, hop, say, pulse, fit, layout: L };
  }

  // Re-attach a persistent board into a placeholder after the UI re-renders.
  function mount(board, slot) {
    if (!board || !slot) return;
    if (board.el.parentNode !== slot) slot.appendChild(board.el);
    if (!board.fitted && slot.clientWidth) { board.fitted = true; board.fit(); }
  }
  return { create, mount, layout };
})();
if (typeof window !== 'undefined') window.Board3D = Board3D;
