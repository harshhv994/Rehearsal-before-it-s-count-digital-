// =====================================================================
// Stage3D — the game as a real 3D tabletop (three.js, WebGL).
//
// A wooden table under a warm lamp. In the middle: the printed campus board with raised
// buildings (card art on the roofs). Around it: one player mat per seat with stat tracks and
// sliding markers, wooden Time-Block cubes, the cards and friends each player holds, and
// this turn's Friction card. Two decks sit on the corners. Wooden pawns hop between buildings.
//
// Everything is driven by game state: call update() after any change and the stage animates
// the difference (a new card flies from its deck to the right mat, a spent Time cube pops off,
// a marker slides, a pawn hops). Your mat is always the one in front of you.
// Needs window.THREE (loaded as an ES module in index.html). Falls back to Board3D if absent.
// =====================================================================
const Stage3D = (() => {
  'use strict';
  let sup = null;
  const supported = () => {
    if (!window.THREE) return false; if (sup != null) return sup;
    try { const c = document.createElement('canvas'); sup = !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { sup = false; } return sup;
  };
  const S = 1 / 14;                                  // Board3D layout units → table units
  const toXZ = (x, y) => ({ x: (x - 700) * S, z: (y - 500) * S });
  const BOARD = { w: 100, d: 72, h: 1.2 };
  const MAT = { w: 70, d: 22, h: 0.5, cw: 1400, ch: 440 };
  const CARD = { w: 4.2, d: 5.9 };
  const EMOJI = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
  const STATS = [['Health', '#5fbf6a', '❤'], ['Stress', '#e0524a', '😰'], ['Social', '#a77bf0', '🤝'], ['Money', '#e8b43d', '💰']];
  const KIND_COL = { friction: '#c0392b', project: '#3f8f5a', por: '#e8a33d', intern: '#4a90e2', location: '#888' };
  const ease = k => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;

  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  function create(game, { onPick, onDeck, onMat, tip } = {}) {
    const T = window.THREE; const pack = game.pack; const L = Board3D.layout(pack);
    const el = document.createElement('div'); el.className = 'stage3d';
    el.innerHTML = `<canvas></canvas><div class="ov3"></div>
      <div class="cam3"><button data-cam="left" title="Rotate left">⟲</button><button data-cam="right" title="Rotate right">⟳</button><button data-cam="top" title="Top-down / tilted">⤢</button><button data-cam="in" title="Zoom in">＋</button><button data-cam="out" title="Zoom out">－</button><button data-cam="home" title="Back to the default view">⌂</button></div>
      <div class="hint3">Drag to orbit · scroll to zoom · click buildings, the deck or a player's mat</div><div class="tip3"></div>`;
    const canvas = el.querySelector('canvas'); const ov = el.querySelector('.ov3'); const tipEl = el.querySelector('.tip3');

    // ----- renderer, scene, lights -----
    const renderer = new T.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
    // Draw on demand: a frame is drawn only when something changed (camera, an animation, a texture arriving).
    // Glowing "you can go here" pulses are drawn at a low frame rate. Idle, the table costs nothing.
    let dirty = 2; let shadowsDirty = true; const wake = () => { dirty = Math.max(dirty, 1); };
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    const scene = new T.Scene(); scene.background = new T.Color(0x120d0a); scene.fog = new T.Fog(0x120d0a, 260, 560);
    const camera = new T.PerspectiveCamera(38, 1, 1, 1200);
    scene.add(new T.HemisphereLight(0xfff0dc, 0x2a1c12, 1.1));
    const sun = new T.DirectionalLight(0xffe0b0, 2.4); sun.position.set(70, 160, 90); sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 110, bottom: -110, near: 10, far: 420 }); sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
    scene.add(sun);
    const lamp = new T.PointLight(0xffc27a, 900, 260, 1.6); lamp.position.set(-40, 70, 40); scene.add(lamp);

    const loader = new T.TextureLoader();
    const tex = (c) => { wake(); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t; };
    const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const imgCache = {};
    function withImage(url, cb) {
      if (!url) return;
      if (!imgCache[url]) { const im = new Image(); im.src = url; imgCache[url] = { im, cbs: [], ok: false }; im.onload = () => { imgCache[url].ok = true; imgCache[url].cbs.forEach(f => f(im)); imgCache[url].cbs = []; }; }
      const e = imgCache[url]; if (e.ok) cb(e.im); else e.cbs.push(cb);
    }
    const coverDraw = (g, im, x, y, w, h) => { const s = Math.max(w / im.width, h / im.height); const iw = im.width * s, ih = im.height * s; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); g.restore(); };

    // ----- table -----
    const wood = canvasOf(1024, 1024); { const g = wood.getContext('2d'); g.fillStyle = '#5e3b22'; g.fillRect(0, 0, 1024, 1024); let s = 3;
      const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 260; i++) { const y = r() * 1024; g.strokeStyle = `rgba(${r() < 0.5 ? '30,16,8' : '140,95,55'},${0.08 + r() * 0.18})`; g.lineWidth = 1 + r() * 4; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin(x / (60 + r() * 90) + i) * (3 + r() * 7)); g.stroke(); } }
    const woodTex = tex(wood); woodTex.wrapS = woodTex.wrapT = T.RepeatWrapping; woodTex.repeat.set(2, 2);
    const table = new T.Mesh(new T.BoxGeometry(220, 4, 180), [0, 0, 0, 0, 0, 0].map((_, k) => new T.MeshStandardMaterial(k === 2 ? { map: woodTex, roughness: 0.75 } : { color: 0x3b2414, roughness: 0.8 })));
    table.position.y = -2; table.receiveShadow = true; scene.add(table);

    // ----- campus board (printed top) -----
    // With a real map (packs/<id>/map.js, from OpenStreetMap) the board is the actual campus: roads, lawns, sports
    // fields and every building, with the game's locations raised on their real footprints. Otherwise a generic board.
    const MAP = window.CAMPUS_MAPS && window.CAMPUS_MAPS[pack.id];
    const BW = MAP ? MAP.size.w + 3 : BOARD.w, BD = MAP ? MAP.size.d + 3 : BOARD.d;
    const bc = canvasOf(2048, Math.round(2048 * BD / BW));
    if (MAP) drawMapBoard(bc.getContext('2d'), bc.width, bc.height); else { const g = bc.getContext('2d'); const W = 2048, H = 1475; const px = x => x / 1400 * W, py = y => y / 1000 * H;
      g.fillStyle = '#efe2bf'; g.fillRect(0, 0, W, H);
      const lawn = g.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, W * 0.62); lawn.addColorStop(0, '#86a35e'); lawn.addColorStop(1, '#5d7a40');
      g.fillStyle = lawn; rr(g, 46, 46, W - 92, H - 92, 50); g.fill();
      g.strokeStyle = '#a8946d'; g.lineWidth = 10; g.stroke();
      const P = { x: px(700), y: py(480) };
      g.strokeStyle = '#d8c79c'; g.lineCap = 'round'; g.lineWidth = 46;
      for (const z of Object.values(L.zones)) { g.beginPath(); g.moveTo(P.x, P.y); g.lineTo(px(z.x), py(z.y)); g.stroke(); }
      for (const [name, z] of Object.entries(L.zones)) {
        const col = pack.zones[name]?.color || '#888';
        g.fillStyle = col + '55'; rr(g, px(z.x0), py(z.y0), px(z.x1 - z.x0), py(z.y1 - z.y0), 40); g.fill();
        g.strokeStyle = col; g.lineWidth = 8; g.stroke();
        g.fillStyle = '#2a1e17cc'; g.font = 'bold 44px Georgia'; g.fillText(`${name.toUpperCase()}`, px(z.x0) + 30, py(z.y1) - 26);
      }
      g.fillStyle = '#e9dbb4'; g.beginPath(); g.arc(P.x, P.y, 140, 0, 7); g.fill(); g.strokeStyle = '#b39f74'; g.lineWidth = 10; g.stroke();
      g.fillStyle = '#5b4630'; g.font = 'bold 40px Georgia'; g.textAlign = 'center'; g.fillText(pack.campus.name, P.x, P.y + 14);
      g.font = 'bold 60px Georgia'; g.fillStyle = '#4a3826'; g.fillText(pack.campus.gameTitle || 'Campus Simulator', W / 2, 32 + 0);
    }
    function drawMapBoard(g, W, H) {
      const k = W / BW; const X = x => (x + BW / 2) * k, Y = y => (y + BD / 2) * k;
      const poly = p => { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.closePath(); };
      g.fillStyle = '#e9dcb8'; g.fillRect(0, 0, W, H);                                     // board margin (paper)
      const m = 1.5 * k; g.save(); g.beginPath(); g.rect(m, m, W - 2 * m, H - 2 * m); g.clip();
      g.fillStyle = '#9fae78'; g.fillRect(0, 0, W, H);                                     // campus land: mostly green
      let sd = 5; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '70,95,50' : '190,200,140'},${0.05 + r() * 0.08})`; g.beginPath(); g.arc(r() * W, r() * H, 6 + r() * 26, 0, 7); g.fill(); }
      const FILL = { residential: '#a9a882', retail: '#cbb98f', forest: '#6c8a4e', green: '#8fae63', sports: '#cdbb8c', pitch: '#79ad58', water: '#6aa6c8' };
      for (const a of MAP.areas) { poly(a.p); g.fillStyle = FILL[a.t] || '#999'; g.fill(); if (a.t === 'pitch') { g.strokeStyle = '#ffffffb0'; g.lineWidth = 2.5; g.stroke(); } if (a.t === 'water') { g.strokeStyle = '#4b86a8'; g.lineWidth = 3; g.stroke(); } }
      const W_ = { major: 0.62, minor: 0.36, path: 0.16 };
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (const pass of [0, 1]) for (const t of ['path', 'minor', 'major']) for (const rd of MAP.roads) {
        if (rd.t !== t || (pass === 0 && t === 'path')) continue;
        g.beginPath(); rd.p.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)));
        g.strokeStyle = pass === 0 ? '#8d8466' : t === 'path' ? '#e8dfc6cc' : '#ece2c8'; g.lineWidth = W_[t] * k + (pass === 0 ? 4 : 0); g.stroke();
      }
      for (const b of MAP.buildings) { poly(b.p); g.fillStyle = '#00000030'; g.fill(); }        // footprints (soft contact shadow)
      for (const l of pack.locations) {                                                     // zone-coloured glow under each game building
        const a = MAP.anchors[l.id]; if (!a) continue; const c = a.p.reduce((s, q) => [s[0] + q[0] / a.p.length, s[1] + q[1] / a.p.length], [0, 0]);
        const col = pack.zones[l.zone]?.color || '#888'; const gr = g.createRadialGradient(X(c[0]), Y(c[1]), 0, X(c[0]), Y(c[1]), 4.2 * k);
        gr.addColorStop(0, col + 'cc'); gr.addColorStop(0.55, col + '55'); gr.addColorStop(1, col + '00'); g.fillStyle = gr; g.beginPath(); g.arc(X(c[0]), Y(c[1]), 4.2 * k, 0, 7); g.fill();
      }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const lb of MAP.labels) { g.font = 'bold 22px system-ui'; g.lineWidth = 5; g.strokeStyle = '#f4ecd8cc'; g.strokeText(lb.n, X(lb.p[0]), Y(lb.p[1]) + 0.2 * k); g.fillStyle = '#4b3a2a'; g.fillText(lb.n, X(lb.p[0]), Y(lb.p[1]) + 0.2 * k); }
      g.restore();
      g.strokeStyle = '#7a6448'; g.lineWidth = 6; g.strokeRect(m, m, W - 2 * m, H - 2 * m);
      // cartouche, compass, credit
      g.fillStyle = '#f3e9d2ee'; rr(g, m + 24, m + 24, 520, 104, 16); g.fill(); g.strokeStyle = '#7a6448'; g.lineWidth = 3; g.stroke();
      g.textAlign = 'left'; g.fillStyle = '#3b2c1e'; g.font = 'bold 44px Georgia'; g.fillText(pack.campus.name, m + 48, m + 62);
      g.font = 'italic 24px Georgia'; g.fillStyle = '#6b5a48'; g.fillText('the real campus, from OpenStreetMap', m + 48, m + 102);
      const cx0 = W - m - 80, cy0 = m + 86; g.fillStyle = '#f3e9d2ee'; g.beginPath(); g.arc(cx0, cy0, 50, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#b3261e'; g.beginPath(); g.moveTo(cx0, cy0 - 38); g.lineTo(cx0 + 14, cy0 + 6); g.lineTo(cx0 - 14, cy0 + 6); g.closePath(); g.fill();
      g.fillStyle = '#3b2c1e'; g.font = 'bold 26px Georgia'; g.textAlign = 'center'; g.fillText('N', cx0, cy0 + 28);
      g.font = '20px system-ui'; g.textAlign = 'right'; g.fillStyle = '#3b2c1ecc'; g.fillText(MAP.attribution, W - m - 16, H - m - 18);
    }
    const boardTop = new T.MeshStandardMaterial({ map: tex(bc), roughness: 0.9 }); const edge = new T.MeshStandardMaterial({ color: 0x2f241b, roughness: 0.9 });
    const board = new T.Mesh(new T.BoxGeometry(BW, BOARD.h, BD), [edge, edge, boardTop, edge, edge, edge]);
    board.position.y = BOARD.h / 2; board.receiveShadow = true; board.castShadow = true; scene.add(board);

    // ----- buildings -----
    const wallTex = {};
    function zoneWall(zone) {
      if (wallTex[zone]) return wallTex[zone];
      const col = pack.zones[zone]?.color || '#888'; const c = canvasOf(256, 256); const g = c.getContext('2d');
      g.fillStyle = '#9c4a33'; g.fillRect(0, 0, 256, 256);                                   // Kanvinde red brick
      for (let y = 0; y < 256; y += 8) for (let x = (y / 8) % 2 ? -8 : 0; x < 256; x += 16) { g.fillStyle = `hsl(12,${38 + (x * y) % 14}%,${32 + ((x + y) % 9)}%)`; g.fillRect(x + 1, y + 1, 14, 6); }
      g.fillStyle = '#c9c3b8'; for (let y = 0; y < 256; y += 64) g.fillRect(0, y, 256, 8);    // concrete floor bands
      g.fillStyle = '#c9c3b8'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 6, 256);
      for (let y = 16; y < 256; y += 64) for (let x = 14; x < 256; x += 64) { g.fillStyle = '#1d2a33'; g.fillRect(x, y, 36, 34); g.fillStyle = 'rgba(255,220,150,.35)'; g.fillRect(x + 3, y + 3, 14, 28); }
      g.fillStyle = col; g.globalAlpha = MAP ? 0.42 : 0.28; g.fillRect(0, 0, 256, 256); g.globalAlpha = 1;
      const t = tex(c); t.wrapS = t.wrapT = T.RepeatWrapping; return (wallTex[zone] = t);
    }
    // Walls after the real buildings: each style draws one 256px tile covering 6 table units.
    const styleTex = {};
    function styleWall(style) {
      if (styleTex[style]) return styleTex[style];
      const c = canvasOf(256, 256); const g = c.getContext('2d');
      const brick = (x0, y0, w, h, hue = 12) => { g.fillStyle = '#8e4630'; g.fillRect(x0, y0, w, h); for (let y = y0; y < y0 + h; y += 8) for (let x = x0 + ((y / 8) % 2 ? -8 : 0); x < x0 + w; x += 16) { g.fillStyle = `hsl(${hue},${36 + (x * 7 + y) % 12}%,${30 + ((x + y * 3) % 10)}%)`; g.fillRect(Math.max(x0, x + 1), y + 1, Math.min(14, x0 + w - x - 1), Math.min(6, y0 + h - y - 1)); } };
      const win = (x, y, w, h, lit = 0.3) => { g.fillStyle = '#1f2b33'; g.fillRect(x, y, w, h); g.fillStyle = `rgba(255,214,150,${lit})`; g.fillRect(x + 2, y + 2, w * 0.45, h - 4); };
      if (style === 'kanvinde' || style === 'lhc' || style === 'library' || style === 'workshop') {
        // Kanvinde: exposed concrete frame (columns + floor beams) with brick infill and deep-set windows
        g.fillStyle = '#b9b3a8'; g.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) { brick(x + 8, y + 12, 48, 52); if (style !== 'workshop') win(x + 14, y + 24, 36, style === 'lhc' ? 16 : 26, 0.25); }
        g.fillStyle = '#a8a196'; for (let y = 0; y < 256; y += 64) g.fillRect(0, y, 256, 12);
        g.fillStyle = '#cfc9bd'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 8, 256);
      } else if (style === 'hall' ) {
        brick(0, 0, 256, 256, 10);
        for (let y = 0; y < 256; y += 64) { g.fillStyle = '#e8e1d2'; g.fillRect(0, y + 44, 256, 10); g.fillStyle = '#00000022'; g.fillRect(0, y + 54, 256, 6); for (let x = 6; x < 256; x += 32) win(x, y + 12, 18, 28, 0.45); }
      } else if (style === 'glass' || style === 'modern') {
        g.fillStyle = style === 'glass' ? '#3d6b86' : '#e9e6df'; g.fillRect(0, 0, 256, 256);
        if (style === 'glass') { for (let y = 0; y < 256; y += 32) for (let x = 0; x < 256; x += 32) { g.fillStyle = `hsl(203,${38 + (x + y) % 15}%,${36 + ((x * 3 + y) % 22)}%)`; g.fillRect(x + 2, y + 2, 28, 28); } g.fillStyle = '#ffffff40'; g.beginPath(); g.moveTo(0, 256); g.lineTo(90, 0); g.lineTo(130, 0); g.lineTo(40, 256); g.fill(); }
        else for (let y = 0; y < 256; y += 64) { g.fillStyle = '#2c4a5c'; g.fillRect(0, y + 18, 256, 30); g.fillStyle = '#8fb3c788'; for (let x = 0; x < 256; x += 24) g.fillRect(x + 2, y + 20, 20, 26); }
      } else if (style === 'clinic') {
        g.fillStyle = '#f1efe9'; g.fillRect(0, 0, 256, 256); for (let y = 0; y < 256; y += 64) { g.fillStyle = '#1e8a84'; g.fillRect(0, y + 54, 256, 6); for (let x = 10; x < 256; x += 40) win(x, y + 14, 24, 30, 0.2); }
      } else if (style === 'sac') {
        g.fillStyle = '#bfb6a6'; g.fillRect(0, 0, 256, 256); const cols = ['#e2574c', '#f2b134', '#3fa7d6', '#7c3aed', '#59c36a'];
        for (let i = 0; i < 18; i++) { g.fillStyle = cols[i % 5]; g.globalAlpha = 0.85; g.beginPath(); g.arc((i * 47) % 256, 150 + ((i * 31) % 60), 14 + (i * 7) % 18, 0, 7); g.fill(); } g.globalAlpha = 1;
        for (let x = 8; x < 256; x += 42) win(x, 26, 28, 40, 0.4);
      } else if (style === 'gym') {
        g.fillStyle = '#d7d0c2'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#9aa7ad'; for (let x = 0; x < 256; x += 16) g.fillRect(x, 0, 3, 256); g.fillStyle = '#2b3a44'; g.fillRect(0, 30, 256, 40);
      } else if (style === 'cafe') {
        brick(0, 0, 256, 256, 22); for (let x = 0; x < 256; x += 64) win(x + 6, 120, 52, 110, 0.55);
        for (let x = 0; x < 256; x += 32) { g.fillStyle = (x / 32) % 2 ? '#f4efe2' : '#7a1f1f'; g.fillRect(x, 70, 32, 40); }
      } else return zoneWall('_');
      const t = tex(c); t.wrapS = t.wrapT = T.RepeatWrapping; return (styleTex[style] = t);
    }
    // The shapes that make a building recognisable, added to its body so they rise and sink with it.
    function decorate(style, body, p, h, roofMat) {
      const xs = p.map(q => q[0]), zs = p.map(q => q[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const w = x1 - x0, d = z1 - z0, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, along = w >= d;
      const concrete = new T.MeshStandardMaterial({ color: 0xc4beb2, roughness: 0.9 }); const add = (m) => { m.castShadow = m.receiveShadow = true; m.userData = body.userData; body.add(m); pickables.push(m); return m; };
      if (style === 'library') {          // the Kelkar Library's upper floors are far bigger than its ground floor
        const sh = new T.Shape(p.map(([x, z]) => new T.Vector2(mx + (x - mx) * 1.22, -(mz + (z - mz) * 1.22))));
        const g = new T.ExtrudeGeometry(sh, { depth: h * 0.45, bevelEnabled: false }); g.rotateX(-Math.PI / 2);
        const m = add(new T.Mesh(g, [roofMat, new T.MeshStandardMaterial({ map: styleWall('library').clone(), roughness: 0.85 })])); m.position.y = h * 0.55; m.material[1].map.repeat.set(1 / 6, 1 / 6); m.material[1].map.needsUpdate = true;
        add(new T.Mesh(new T.BoxGeometry(w * 1.24, 0.25, d * 1.24), concrete)).position.set(mx, h * 0.55, mz);
      } else if (style === 'lhc') {       // long concrete fins along the lecture halls
        const n = Math.max(3, Math.round((along ? w : d) / 0.9)); const fin = new T.BoxGeometry(along ? 0.1 : 0.28, h * 0.92, along ? 0.28 : 0.1);
        for (let i = 0; i <= n; i++) for (const side of [-1, 1]) { const t = i / n; add(new T.Mesh(fin, concrete)).position.set(along ? x0 + t * w : mx + side * (w / 2 + 0.1), h * 0.46, along ? mz + side * (d / 2 + 0.1) : z0 + t * d); }
      } else if (style === 'gym') {       // vaulted roof over the court
        const r = (along ? d : w) / 2; const g = new T.CylinderGeometry(r, r, along ? w : d, 20, 1, false, 0, Math.PI); g.rotateZ(Math.PI / 2); if (!along) g.rotateY(Math.PI / 2);
        const m = add(new T.Mesh(g, new T.MeshStandardMaterial({ color: 0x8fa3ad, roughness: 0.5, metalness: 0.35 }))); m.scale.y = 0.55; m.position.set(mx, h, mz); if (along) m.rotation.x = Math.PI / 2; else m.rotation.z = -Math.PI / 2;
      } else if (style === 'workshop') {  // sawtooth factory roof
        const n = Math.max(2, Math.round((along ? w : d) / 1.6)); const L = (along ? w : d) / n, tooth = new T.Shape([new T.Vector2(0, 0), new T.Vector2(L, 0), new T.Vector2(L, 1.2)]);
        const tg = new T.ExtrudeGeometry(tooth, { depth: along ? d : w, bevelEnabled: false });
        for (let i = 0; i < n; i++) { const m = add(new T.Mesh(tg, [new T.MeshStandardMaterial({ color: 0x9aa0a3, roughness: 0.6 }), new T.MeshStandardMaterial({ color: 0x5d7e93, roughness: 0.3 })])); if (along) m.position.set(x0 + i * L, h, z0); else { m.rotation.y = -Math.PI / 2; m.position.set(x0, h, z0 + i * L); } }
      } else if (style === 'oat') {       // open-air amphitheatre: stepped seating around a stage
        const R = Math.min(w, d) * 0.62 + 1.2, prof = []; const steps = 5;
        prof.push(new T.Vector2(R * 0.32, 0.05)); for (let i = 0; i < steps; i++) { const r = R * (0.32 + 0.68 * i / steps), y = 0.15 + i * 0.42; prof.push(new T.Vector2(r, y), new T.Vector2(r + R * 0.68 / steps, y)); }
        prof.push(new T.Vector2(R, 0.05));
        const m = add(new T.Mesh(new T.LatheGeometry(prof, 24, 0, Math.PI), new T.MeshStandardMaterial({ color: 0xbdb5a5, roughness: 0.95, side: T.DoubleSide }))); m.position.set(mx, 0.25, mz);
        add(new T.Mesh(new T.CylinderGeometry(R * 0.3, R * 0.3, 0.5, 20, 1, false, Math.PI, Math.PI), new T.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.7 }))).position.set(mx, 0.25, mz);
      } else if (style === 'hall') {      // hostel water tank on the roof
        add(new T.Mesh(new T.CylinderGeometry(0.55, 0.55, 0.9, 12), new T.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.6 }))).position.set(mx + w * 0.25, h + 0.45, mz);
      } else if (style === 'clinic') {    // red cross on the roof
        const c = canvasOf(64, 64); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#d32f2f'; g.fillRect(24, 8, 16, 48); g.fillRect(8, 24, 48, 16);
        const m = add(new T.Mesh(new T.PlaneGeometry(Math.min(w, d) * 0.6, Math.min(w, d) * 0.6), new T.MeshStandardMaterial({ map: tex(c) }))); m.rotation.x = -Math.PI / 2; m.position.set(mx, h + 0.03, mz);
      } else if (style === 'cafe') {      // striped awning
        add(new T.Mesh(new T.BoxGeometry(w + 0.8, 0.15, 0.9), new T.MeshStandardMaterial({ color: 0x7a1f1f }))).position.set(mx, h * 0.55, z1 + 0.4);
      } else if (style === 'glass' || style === 'modern') {   // thin white roof slab overhang
        add(new T.Mesh(new T.BoxGeometry(w + 0.6, 0.22, d + 0.6), new T.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.6 }))).position.set(mx, h + 0.11, mz);
      }
    }
    function label(text, { w = 512, h = 96, font = 'bold 44px system-ui', bg = 'rgba(15,10,8,.82)', fg = '#fff', scale = 11 } = {}) {
      const c = canvasOf(w, h); const g = c.getContext('2d');
      const draw = (t) => { g.clearRect(0, 0, w, h); g.font = font; const tw = Math.min(w - 8, g.measureText(t).width + 40); g.fillStyle = bg; rr(g, (w - tw) / 2, 6, tw, h - 12, (h - 12) / 2); g.fill(); g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, w / 2, h / 2 + 2); };
      draw(text);
      const m = new T.SpriteMaterial({ map: tex(c), transparent: true, depthWrite: false });
      const s = new T.Sprite(m); s.scale.set(scale, scale * h / w, 1);
      s.userData.set = (t) => { if (s.userData.text === t) return; s.userData.text = t; draw(t); m.map.needsUpdate = true; wake(); }; s.userData.text = text;
      return s;
    }
    // Extrude a footprint (table units, +y = south) into a mesh standing on the board, base at y = 0.
    function extrude(p, h, cx = 0, cz = 0) {
      const sh = new T.Shape(p.map(([x, y]) => new T.Vector2(x - cx, -(y - cz))));
      const g = new T.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return g;
    }
    // A signpost above a game building: card art and name, drawn again when the building unlocks.
    function sign(l, col) {
      const c = canvasOf(256, 300); const g = c.getContext('2d'); const t = tex(c);
      const draw = (locked, im) => {
        g.clearRect(0, 0, 256, 300); g.fillStyle = locked ? '#3a3530' : '#1d1611'; rr(g, 6, 6, 244, 288, 22); g.fill();
        g.lineWidth = 9; g.strokeStyle = locked ? '#77706a' : col; g.stroke();
        if (im) { g.save(); rr(g, 20, 20, 216, 170, 14); g.clip(); coverDraw(g, im, 20, 20, 216, 170); if (locked) { g.fillStyle = '#000a'; g.fillRect(20, 20, 216, 170); } g.restore(); }
        else { g.fillStyle = col + '66'; rr(g, 20, 20, 216, 170, 14); g.fill(); g.font = `90px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.fillText(l.icon || '📍', 128, 108); }
        if (locked) { g.font = `64px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.fillText('🔒', 128, 98); }
        g.fillStyle = locked ? '#bdb5ad' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        const words = (locked ? `Sem ${l.unlock} · ${l.name}` : l.name).split(' '); const lines = []; let ln = ''; g.font = 'bold 30px system-ui';
        for (const w of words) { if (ln && g.measureText(ln + ' ' + w).width > 222) { lines.push(ln); ln = w; } else ln = ln ? ln + ' ' + w : w; } lines.push(ln);
        const ls = lines.slice(0, 2); if (ls.length === 1) g.fillText(ls[0], 128, 248); else { g.font = 'bold 26px system-ui'; ls.forEach((s, i) => g.fillText(s, 128, 230 + i * 32)); }
        t.needsUpdate = true; wake();
      };
      let im = null, locked = false; draw(false, null); withImage(l.art, x => { im = x; draw(locked, im); });
      const s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.center.set(0.5, 0); s.scale.set(4.3, 5.04, 1); s.renderOrder = 2;
      s.userData.lock = v => { if (v === locked) return; locked = v; draw(locked, im); };
      return s;
    }
    const buildings = {}; const pickables = []; let plaza;
    if (MAP) {
      // every other building, merged into one mesh (one draw call)
      const pos = [], nor = [], colr = []; const tint = new T.Color(); let sd = 9; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const BASE = { r: 0xa8634a, u: 0xcdbfa8, o: 0xbdb3a2 };
      for (const b of MAP.buildings) {
        let geo; try { geo = extrude(b.p, 0.8 + b.lv * 0.5); } catch (e) { continue; }
        const pa = geo.attributes.position.array, na = geo.attributes.normal.array;
        tint.set(BASE[b.k] || BASE.o).offsetHSL(0, (r() - 0.5) * 0.06, (r() - 0.5) * 0.08);
        for (let i = 0; i < pa.length; i += 3) { pos.push(pa[i], pa[i + 1] + BOARD.h, pa[i + 2]); nor.push(na[i], na[i + 1], na[i + 2]); const top = na[i + 1] > 0.9; colr.push(top ? tint.r * 0.82 : tint.r, top ? tint.g * 0.82 : tint.g, top ? tint.b * 0.82 : tint.b); }
        geo.dispose();
      }
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(colr, 3));
      const town = new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })); town.castShadow = town.receiveShadow = true; scene.add(town);
      // the game's buildings, on their real footprints (small ones enlarged so they stay clickable)
      const placed = [];
      const locs = pack.locations.filter(l => MAP.anchors[l.id]).sort((a, b) => MAP.anchors[a.id].p[0][0] - MAP.anchors[b.id].p[0][0]);
      for (const l of locs) {
        let p = MAP.anchors[l.id].p; const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...ys) + Math.max(...ys)) / 2;
        const sx = Math.max(1, 3.4 / (Math.max(...xs) - Math.min(...xs))), sz = Math.max(1, 3.4 / (Math.max(...ys) - Math.min(...ys)));
        p = p.map(([x, y]) => [cx + (x - cx) * sx, cz + (y - cz) * sz]);
        const st = l.style; const h = st === 'oat' ? 2.4 : 3 + (l.cost.Time || 1) * 0.55;   // low and wide like the real 3–4 storey campus, a little taller than its neighbours
        const col =pack.zones[l.zone]?.color || '#888888';
        const grp = new T.Group(); grp.position.set(cx, BOARD.h, cz); scene.add(grp);
        const wt = (st ? styleWall(st) : zoneWall(l.zone)).clone(); wt.needsUpdate = true; wt.repeat.set(1 / 6, 1 / 6);
        const wall = new T.MeshStandardMaterial({ map: wt, roughness: 0.85 });
        // the roof keeps the zone colour, so you can still tell the zones apart from above
        const roofMat = new T.MeshStandardMaterial({ color: new T.Color(col).lerp(new T.Color(0xf2ece0), 0.35), roughness: 0.7, emissive: new T.Color(0xffc24a), emissiveIntensity: 0 });
        const body = new T.Mesh(extrude(p, st === 'oat' ? 0.5 : st === 'library' ? h * 0.56 : h, cx, cz), [roofMat, wall]); body.castShadow = body.receiveShadow = true; body.userData = { type: 'loc', id: l.id }; grp.add(body); pickables.push(body);
        if (st) decorate(st, body, p.map(([x, y]) => [x - cx, y - cz]), h, roofMat);
        // stack signs so neighbours in the dense academic area do not cover each other
        let lvl = 0; while (placed.some(q => q.lvl === lvl && Math.abs(q.x - cx) < 4.6 && Math.abs(q.z - cz) < 7)) lvl++;
        placed.push({ x: cx, z: cz, lvl }); const off = 1.4 + lvl * 5.6;
        const sg = sign(l, col); sg.userData.type = 'loc'; sg.userData.id = l.id; grp.add(sg); pickables.push(sg);
        const post = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, off, 6), new T.MeshBasicMaterial({ color: new T.Color(col) })); grp.add(post);
        const badge = label('', { w: 256, h: 80, font: 'bold 40px system-ui', bg: 'rgba(124,58,237,.9)', scale: 4.2 }); badge.visible = false; grp.add(badge);
        buildings[l.id] = { grp, body, roofMat, badge, h, k: 1, kGoal: 1, loc: l, base: 0,
          tops: [[sg, off], [post, off / 2], [badge, off + 5.6]],
          setLocked: v => sg.userData.lock(v) };
      }
      const home = MAP.anchors.LOC_009 ? buildings.LOC_009 : Object.values(buildings)[0];
      plaza = { x: home ? home.grp.position.x : 0, z: home ? home.grp.position.z + 3.2 : 0 };
      // trees: lawns and woods first, then scattered over open ground (instanced: two draw calls)
      const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
      const boxes = MAP.buildings.map(b => { const xs = b.p.map(q => q[0]), ys = b.p.map(q => q[1]); return [Math.min(...xs) - 0.6, Math.max(...xs) + 0.6, Math.min(...ys) - 0.6, Math.max(...ys) + 0.6]; })
        .concat(Object.values(MAP.anchors).map(a => { const xs = a.p.map(q => q[0]), ys = a.p.map(q => q[1]); return [Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...ys) - 2, Math.max(...ys) + 2]; }));
      const blocked = (x, y) => boxes.some(b => x > b[0] && x < b[1] && y > b[2] && y < b[3]) || MAP.areas.some(a => (a.t === 'pitch' || a.t === 'water') && inPoly(x, y, a.p));
      const spots = [];
      for (const a of MAP.areas) if (a.t === 'forest' || a.t === 'green') {
        const xs = a.p.map(q => q[0]), ys = a.p.map(q => q[1]); const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const n = Math.min(40, Math.ceil((x1 - x0) * (y1 - y0) / (a.t === 'forest' ? 6 : 14)));
        for (let i = 0; i < n * 3 && spots.length < 420; i++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0); if (inPoly(x, y, a.p) && !blocked(x, y) && Math.abs(x) < BW / 2 - 1 && Math.abs(y) < BD / 2 - 1) spots.push([x, y]); if (spots.length >= 420) break; }
      }
      for (let i = 0; i < 2500 && spots.length < 620; i++) { const x = (r() - 0.5) * (BW - 4), y = (r() - 0.5) * (BD - 4); if (!blocked(x, y)) spots.push([x, y]); }
      const trunkI = new T.InstancedMesh(new T.CylinderGeometry(0.12, 0.16, 0.9, 5), new T.MeshStandardMaterial({ color: 0x5a3b22 }), spots.length);
      const crownI = new T.InstancedMesh(new T.IcosahedronGeometry(0.85, 0), new T.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), spots.length);
      const mtx = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), v = new T.Vector3(), cc = new T.Color();
      spots.forEach(([x, y], i) => {
        const s = 0.7 + r() * 0.8;
        mtx.compose(v.set(x, BOARD.h + 0.45 * s, y), q, sc.set(s, s, s)); trunkI.setMatrixAt(i, mtx);
        q.setFromAxisAngle(v.set(0, 1, 0), r() * 6); mtx.compose(v.set(x, BOARD.h + 1.35 * s, y), q, sc.set(s, s * (0.9 + r() * 0.5), s)); crownI.setMatrixAt(i, mtx); q.identity();
        crownI.setColorAt(i, cc.setHSL(0.24 + r() * 0.08, 0.38 + r() * 0.15, 0.27 + r() * 0.1));
      });
      for (const m of [trunkI, crownI]) { m.castShadow = true; scene.add(m); }
    } else {
      for (const l of pack.locations) {
        const b = L.B[l.id]; const p = toXZ(b.x, b.y); const s = b.size * S; const h = b.h * S;
        const col = new T.Color(pack.zones[l.zone]?.color || '#888888');
        const grp = new T.Group(); grp.position.set(p.x, BOARD.h, p.z); scene.add(grp);
        const wt = zoneWall(l.zone).clone(); wt.needsUpdate = true; wt.repeat.set(s / 8, h / 8);
        const wall = new T.MeshStandardMaterial({ map: wt, roughness: 0.85 });
        const roofMat = new T.MeshStandardMaterial({ color: col.clone().lerp(new T.Color(0xd8d2c4), 0.55), roughness: 0.7, emissive: new T.Color(0xffc24a), emissiveIntensity: 0 });
        const body = new T.Mesh(new T.BoxGeometry(s, h, s), [wall, wall, roofMat, wall, wall, wall]);
        body.position.y = h / 2; body.castShadow = body.receiveShadow = true; body.userData = { type: 'loc', id: l.id }; grp.add(body); pickables.push(body);
        const parapet = new T.Mesh(new T.BoxGeometry(s + 0.7, 0.5, s + 0.7), roofMat); parapet.position.y = h + 0.25; parapet.castShadow = true; parapet.userData = body.userData; grp.add(parapet); pickables.push(parapet);
        const artMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
        if (l.art) { const t = loader.load(l.art, wake); t.colorSpace = T.SRGBColorSpace; artMat.map = t; } else artMat.color = col;
        const art = new T.Mesh(new T.PlaneGeometry(s * 0.8, s * 0.8), artMat); art.rotation.x = -Math.PI / 2; art.position.y = h + 0.52; art.receiveShadow = true; art.userData = body.userData; grp.add(art); pickables.push(art);
        const name = label(l.name, { scale: 12 }); name.position.y = h + 4.2; grp.add(name);
        const badge = label('', { w: 256, h: 80, font: 'bold 40px system-ui', bg: 'rgba(124,58,237,.9)', scale: 4.6 }); badge.position.set(0, h + 7.4, 0); badge.visible = false; grp.add(badge);
        buildings[l.id] = { grp, body, roofMat, badge, h, k: 1, kGoal: 1, loc: l, base: 0.5,
          tops: [[parapet, 0.25], [art, 0.52], [name, 4.2], [badge, 7.4]],
          setLocked: v => { art.visible = !v; name.userData.set(v ? `🔒 Sem ${l.unlock} · ${l.name}` : l.name); name.material.opacity = v ? 0.55 : 1; } };
      }

      // ----- trees & plaza -----
      plaza = toXZ(700, 480);
      const disc = new T.Mesh(new T.CylinderGeometry(6, 6.4, 0.6, 40), new T.MeshStandardMaterial({ color: 0xdccba0, roughness: 0.8 })); disc.position.set(plaza.x, BOARD.h + 0.3, plaza.z); disc.receiveShadow = true; scene.add(disc);
      const fountain = new T.Mesh(new T.CylinderGeometry(1.6, 2, 1.6, 24), new T.MeshStandardMaterial({ color: 0x9fb7c9, roughness: 0.3, metalness: 0.1 })); fountain.position.set(plaza.x, BOARD.h + 1.2, plaza.z); fountain.castShadow = true; scene.add(fountain);
      const trunkM = new T.MeshStandardMaterial({ color: 0x5a3b22 }); const leafM = [0x3f6b34, 0x4d7d3a, 0x355e2e].map(c => new T.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }));
      { let sd = 11; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647; let n = 0;
        for (let k = 0; n < 34 && k < 800; k++) {
          const x = 30 + r() * 1340, y = 30 + r() * 940;
          if (Object.values(L.zones).some(z => x > z.x0 - 25 && x < z.x1 + 25 && y > z.y0 - 25 && y < z.y1 + 25) || Math.hypot(x - 700, y - 480) < 150) continue;
          const p = toXZ(x, y); const sc = 0.7 + r() * 0.6; n++;
          const tr = new T.Group(); tr.position.set(p.x, BOARD.h, p.z); tr.scale.setScalar(sc); scene.add(tr);
          const trunk = new T.Mesh(new T.CylinderGeometry(0.35, 0.45, 2.2, 6), trunkM); trunk.position.y = 1.1; trunk.castShadow = true; tr.add(trunk);
          const c1 = new T.Mesh(new T.ConeGeometry(2.2, 3.6, 7), leafM[n % 3]); c1.position.y = 3.4; c1.castShadow = true; tr.add(c1);
          const c2 = new T.Mesh(new T.ConeGeometry(1.6, 2.8, 7), leafM[(n + 1) % 3]); c2.position.y = 5.1; c2.castShadow = true; tr.add(c2);
        } }
    }

    // ----- decks -----
    function cardBack(title, icon, col) {
      const c = canvasOf(300, 420); const g = c.getContext('2d');
      g.fillStyle = '#2a1e17'; g.fillRect(0, 0, 300, 420);
      for (let i = -420; i < 420; i += 22) { g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 9; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 420, 420); g.stroke(); }
      g.strokeStyle = col; g.lineWidth = 14; rr(g, 12, 12, 276, 396, 22); g.stroke();
      g.textAlign = 'center'; g.font = `110px ${EMOJI}`; g.fillText(icon, 150, 210);
      g.fillStyle = col; g.font = 'bold 30px Georgia'; g.fillText(title, 150, 300);
      return tex(c);
    }
    const fricBack = cardBack('LIFE HAPPENS', '🎲', '#e8a33d'); const oppBack = cardBack('OPPORTUNITY', '⭐', '#6fb3ff');
    const paperM = new T.MeshStandardMaterial({ color: 0xece3cf, roughness: 0.9 });
    function deck(x, z, back, type) {
      const m = new T.Mesh(new T.BoxGeometry(CARD.w * 1.3, 2.2, CARD.d * 1.3), [paperM, paperM, new T.MeshStandardMaterial({ map: back, roughness: 0.7, emissive: new T.Color(0xffc24a), emissiveIntensity: 0 }), paperM, paperM, paperM]);
      m.position.set(x, 1.1, z); m.castShadow = m.receiveShadow = true; m.userData = { type }; scene.add(m); pickables.push(m); return m;
    }
    const fricDeck = deck(-64, 50, fricBack, 'deck'); const oppDeck = deck(64, 50, oppBack, 'opp');
    const fricLbl = label('Life Happens deck', { scale: 10 }); fricLbl.position.set(-64, 6, 50); scene.add(fricLbl);
    const oppLbl = label('Opportunity deck', { scale: 10 }); oppLbl.position.set(64, 6, 50); scene.add(oppLbl);

    // ----- cards -----
    const cardTexCache = {};
    function cardFront(c) {
      if (cardTexCache[c.id]) return cardTexCache[c.id];
      const cv = canvasOf(300, 420); const g = cv.getContext('2d'); const col = KIND_COL[c.kind] || '#888'; const t = tex(cv);
      const paint = (im) => {
        g.fillStyle = '#f6efe2'; g.fillRect(0, 0, 300, 420);
        if (im) coverDraw(g, im, 14, 14, 272, 280); else { g.fillStyle = col; g.fillRect(14, 14, 272, 280); }
        g.fillStyle = col; g.fillRect(0, 300, 300, 8);
        g.fillStyle = '#2a1e17'; g.font = 'bold 30px Georgia'; g.textAlign = 'center';
        const words = String(c.name).split(' '); let line = '', y = 346; const lines = [];
        for (const w of words) { if (g.measureText(line + ' ' + w).width > 270 && line) { lines.push(line); line = w; } else line = line ? line + ' ' + w : w; } lines.push(line);
        lines.slice(0, 2).forEach((ln, k) => g.fillText(ln, 150, y + k * 34));
        g.strokeStyle = col; g.lineWidth = 10; g.strokeRect(5, 5, 290, 410);
        t.needsUpdate = true; wake();
      };
      paint(null); withImage(c.art, paint);
      return (cardTexCache[c.id] = t);
    }
    function cardMesh(c, back) {
      const m = new T.Mesh(new T.BoxGeometry(CARD.w, 0.12, CARD.d), [paperM, paperM, new T.MeshStandardMaterial({ map: cardFront(c), roughness: 0.6 }), new T.MeshStandardMaterial({ map: back, roughness: 0.6 }), paperM, paperM]);
      m.castShadow = true; m.receiveShadow = true; return m;
    }

    // ----- pawns -----
    const pawnPts = [[0, 0], [1.9, 0], [1.9, 0.4], [1.45, 0.65], [1.0, 1.3], [0.78, 2.9], [1.2, 3.2], [1.15, 3.5], [0.55, 3.7], [0, 3.7]].map(([x, y]) => new T.Vector2(x, y));
    const pawnGeo = new T.LatheGeometry(pawnPts, 28); const headGeo = new T.SphereGeometry(1.1, 24, 16);
    const pawns = game.players.map((p, i) => {
      const g = new T.Group(); const m = new T.MeshStandardMaterial({ color: new T.Color(p.color), roughness: 0.45 });
      const body = new T.Mesh(pawnGeo, m); body.castShadow = true; g.add(body);
      const head = new T.Mesh(headGeo, m); head.position.y = 4.55; head.castShadow = true; g.add(head);
      const av = label(p.avatar, { w: 128, h: 128, font: `84px ${EMOJI}`, bg: 'rgba(255,255,255,.92)', fg: '#000', scale: 3.4 }); av.position.y = 7.6; g.add(av);
      const ring = new T.Mesh(new T.RingGeometry(2.2, 2.9, 40), new T.MeshBasicMaterial({ color: new T.Color(p.color), transparent: true, opacity: 0.9, side: T.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; ring.visible = false; g.add(ring);
      g.scale.setScalar(0.8); scene.add(g);
      return { g, ring, cur: null, from: null, to: null, t0: 0, key: undefined };
    });

    // ----- player mats -----
    const seatsFor = n => n === 1 ? [0] : n === 2 ? [0, 2] : n === 3 ? [0, 1, 3] : [0, 1, 2, 3];
    const SEAT = [{ x: 0, z: 51, r: 0 }, { x: -67, z: 0, r: -Math.PI / 2 }, { x: 0, z: -51, r: Math.PI }, { x: 67, z: 0, r: Math.PI / 2 }];
    const cx = x => (x / MAT.cw - 0.5) * MAT.w, cz = y => (y / MAT.ch - 0.5) * MAT.d;
    const TRACK = { x0: 430, dx: 44, y: [52, 108, 164, 220] };
    const TIME = { x0: 300, dx: 34, y: 352 };
    const markerGeo = new T.CylinderGeometry(0.75, 0.75, 0.6, 20); const cubeGeo = new T.BoxGeometry(1.25, 1.25, 1.25);
    const cubeM = new T.MeshStandardMaterial({ color: 0xd9b27a, roughness: 0.6 }); const tokenGeo = new T.CylinderGeometry(0.85, 0.85, 0.35, 24);
    const mats = game.players.map((p, i) => {
      const g = new T.Group(); scene.add(g);
      const cv = canvasOf(MAT.cw, MAT.ch); const t = tex(cv);
      const side = new T.MeshStandardMaterial({ color: 0x241a14 });
      const slab = new T.Mesh(new T.BoxGeometry(MAT.w, MAT.h, MAT.d), [side, side, new T.MeshStandardMaterial({ map: t, roughness: 0.85 }), side, side, side]);
      slab.position.y = MAT.h / 2; slab.receiveShadow = true; slab.userData = { type: 'mat', i }; g.add(slab); pickables.push(slab);
      const markers = STATS.map(([, col]) => { const m = new T.Mesh(markerGeo, new T.MeshStandardMaterial({ color: new T.Color(col), roughness: 0.4 })); m.castShadow = true; m.position.y = MAT.h + 0.3; g.add(m); return { m, v: null }; });
      const cubes = Array.from({ length: game.pack.rules.timeBlocksPerTurn }, (_, k) => { const c = new T.Mesh(cubeGeo, cubeM); c.castShadow = true; c.position.set(cx(TIME.x0 + k * TIME.dx), MAT.h + 0.62, cz(TIME.y)); g.add(c); return { c, on: true, anim: 0 }; });
      return { g, cv, t, slab, markers, cubes, cards: {}, friends: {}, fric: null, sig: '', seat: -1, spiN: p.spi.length };
    });
    function drawMat(mt, p, info) {
      const g = mt.cv.getContext('2d'); const W = MAT.cw, H = MAT.ch;
      g.fillStyle = '#efe5cf'; g.fillRect(0, 0, W, H);
      g.fillStyle = p.color; g.fillRect(0, 0, W, 16); g.fillRect(0, H - 10, W, 10);
      if (info.actor) { g.strokeStyle = p.color; g.lineWidth = 18; g.strokeRect(9, 9, W - 18, H - 18); }
      // identity
      g.fillStyle = p.color + '44'; g.beginPath(); g.arc(140, 100, 70, 0, 7); g.fill();
      g.fillStyle = '#000'; g.font = `86px ${EMOJI}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.avatar, 140, 104);
      g.fillStyle = '#2a1e17'; g.font = 'bold 40px Georgia'; g.fillText(p.name.slice(0, 14), 140, 206);
      g.font = '26px system-ui'; g.fillStyle = '#6b5a48'; g.fillText(info.role, 140, 244);
      g.font = 'bold 24px system-ui'; g.fillStyle = info.actor ? p.color : '#6b5a48'; g.fillText(info.status, 140, 278);
      g.strokeStyle = '#cdbf9f'; g.lineWidth = 3; g.setLineDash([8, 8]); g.strokeRect(70, 296, 140, 128); g.setLineDash([]);
      g.font = '18px system-ui'; g.fillStyle = '#a3937c'; g.fillText('this turn', 140, 410);
      // tracks
      g.textAlign = 'left';
      STATS.forEach(([k, col, ic], r) => {
        const y = TRACK.y[r]; g.font = `26px ${EMOJI}`; g.fillStyle = '#2a1e17'; g.fillText(`${ic} ${k}`, 296, y + 2);
        for (let s = 0; s < 10; s++) { g.beginPath(); g.arc(TRACK.x0 + s * TRACK.dx + 22, y, 15, 0, 7); g.fillStyle = s < p.stats[k] ? col + '55' : '#fff8'; g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); }
      });
      const st = p.stats.Study; g.font = `24px ${EMOJI}`; g.fillStyle = '#2a1e17'; g.fillText(`📚 Study ${st}`, 296, 282);
      g.fillStyle = '#d9cfb8'; rr(g, 470, 268, 410, 26, 13); g.fill(); g.fillStyle = '#4a90e2'; rr(g, 470, 268, Math.max(26, Math.min(410, st / 112 * 410)), 26, 13); g.fill();
      g.font = '22px system-ui'; g.fillStyle = '#6b5a48'; g.fillText(info.academic ? `Time Blocks ${p.blocks}/${game.pack.rules.timeBlocksPerTurn}` : 'No Time Blocks this turn', 296, 322);
      for (let k = 0; k < game.pack.rules.timeBlocksPerTurn; k++) { g.strokeStyle = '#cdbf9f'; g.lineWidth = 2; g.strokeRect(TIME.x0 + k * TIME.dx - 13, TIME.y - 13, 26, 26); }
      g.font = 'bold 20px system-ui'; g.fillStyle = '#a3937c'; g.fillText('FRIENDS', 296, 410);
      // career column
      g.textAlign = 'center'; g.fillStyle = '#2a1e17'; g.font = 'bold 26px system-ui'; g.fillText('CPI', 990, 50);
      g.font = 'bold 64px Georgia'; g.fillStyle = '#b3261e'; g.fillText(p.spi.length ? p.cpi.toFixed(2) : '—', 990, 104);
      g.font = '24px system-ui'; g.fillStyle = '#2a1e17';
      const SH = { Algo: 'Algo', Research: 'Res', Product: 'Prod', POR: 'POR', Internships: 'Intern' };
      Object.keys(SH).forEach((k, j) => { g.fillText(`${SH[k]} ${p.resume[k] || 0}`, 1130 + (j % 3) * 104, 56 + Math.floor(j / 3) * 40); });
      g.strokeStyle = '#cdbf9f'; g.lineWidth = 3; g.setLineDash([8, 8]); g.strokeRect(910, 150, 470, 274); g.setLineDash([]);
      g.font = '18px system-ui'; g.fillStyle = '#a3937c'; g.fillText('CARDS', 1145, 412);
      mt.t.needsUpdate = true;
    }

    // ----- tweens & camera -----
    const tweens = [];
    const tween = (dur, upd, done) => { shadowsDirty = true; wake(); tweens.push({ t0: performance.now(), dur, upd, done }); };
    const PRESET = {
      overview: { tx: 0, ty: 0, tz: 6, dist: 158, pol: 0.8, az: 0 },
      campus: { tx: 0, ty: 0, tz: 2, dist: 128, pol: 0.74, az: 0 },
      mat: { tx: 0, ty: 0, tz: 44, dist: 84, pol: 0.62, az: 0 },
      deck: { tx: -44, ty: 0, tz: 50, dist: 66, pol: 0.68, az: 0.22 },
    };
    if (MAP) {     // frame the game's buildings, which sit in the middle of the real campus
      const ps = Object.values(buildings).map(b => b.grp.position); const xs = ps.map(p => p.x), zs = ps.map(p => p.z);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      PRESET.campus = { tx: (x0 + x1) / 2, ty: 0, tz: (z0 + z1) / 2 + 2, dist: Math.max(60, Math.max(x1 - x0, (z1 - z0) * 0.95) * 1.4 + 14), pol: 0.6, az: 0 };
    }
    const cam = { ...PRESET.overview }; const goal = { ...PRESET.overview }; let viewName = 'overview'; let inset = 0;
    function placeCamera() {
      const sp = Math.sin(cam.pol);
      camera.position.set(cam.tx + cam.dist * sp * Math.sin(cam.az), cam.ty + cam.dist * Math.cos(cam.pol), cam.tz + cam.dist * sp * Math.cos(cam.az));
      camera.lookAt(cam.tx, cam.ty, cam.tz);
    }
    function view(name) { if (!PRESET[name]) return; wake(); viewName = name; Object.assign(goal, PRESET[name]); }
    function resize() {
      const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h;
      if (inset > 0) camera.setViewOffset(w, h, 0, Math.round(inset / 2), w, h); else camera.clearViewOffset();
      camera.updateProjectionMatrix(); dirty = 2;
    }
    function setInset(px) { if (Math.abs(px - inset) < 2) return; inset = px; resize(); }
    new ResizeObserver(resize).observe(el);

    // ----- input -----
    const ray = new T.Raycaster(); const ndc = new T.Vector2();
    function hit(e) {
      const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera); const h = ray.intersectObjects(pickables, false)[0]; return h ? h.object.userData : null;
    }
    let drag = null; let hoverId = null;
    canvas.addEventListener('pointerdown', e => { wake(); drag = { x: e.clientX, y: e.clientY, az: goal.az, pol: goal.pol, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 5) return;
        drag.moved = true; wake(); el.classList.add('dragging'); tipEl.classList.remove('on');
        goal.az = drag.az - dx * 0.006; goal.pol = Math.max(0.12, Math.min(1.32, drag.pol - dy * 0.005));
        cam.az = goal.az; cam.pol = goal.pol; return;
      }
      const u = hit(e); const r = el.getBoundingClientRect();
      const id = u && u.type === 'loc' ? u.id : null;
      canvas.style.cursor = u ? 'pointer' : 'grab';
      if (u && tip) {
        tipEl.innerHTML = u.type === 'loc' ? tip(u.id) : u.type === 'deck' ? '<b>🎲 Life Happens deck</b>Click to draw your Friction card when it is your Friction phase.' : u.type === 'opp' ? '<b>⭐ Opportunity deck</b>Projects, positions and internships fly from here to whoever drafts them.' : `<b>${game.players[u.i].avatar} ${game.players[u.i].name}'s mat</b>Click to see their full dashboard.`;
        tipEl.classList.add('on'); tipEl.style.left = Math.min(e.clientX - r.left + 16, r.width - 280) + 'px'; tipEl.style.top = Math.min(e.clientY - r.top + 16, r.height - 170) + 'px';
      } else tipEl.classList.remove('on');
      if (hoverId !== id) wake(); hoverId = id;
    });
    canvas.addEventListener('pointerup', e => {
      const d = drag; drag = null; el.classList.remove('dragging'); if (!d || d.moved) return;
      const u = hit(e); if (!u) return;
      const pt = { getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, width: 0, height: 0 }) };
      if (u.type === 'loc' && onPick) onPick(u.id, pt); else if (u.type === 'deck' && onDeck) onDeck(); else if (u.type === 'mat' && onMat) onMat(u.i);
    });
    canvas.addEventListener('pointerleave', () => { tipEl.classList.remove('on'); if (hoverId) wake(); hoverId = null; });
    canvas.addEventListener('wheel', e => { e.preventDefault(); wake(); goal.dist = Math.max(45, Math.min(300, goal.dist * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });
    el.querySelector('.cam3').addEventListener('click', e => {
      const k = e.target.dataset.cam; if (!k) return; wake();
      if (k === 'left') goal.az -= Math.PI / 4; if (k === 'right') goal.az += Math.PI / 4;
      if (k === 'top') goal.pol = goal.pol > 0.35 ? 0.14 : PRESET[viewName].pol;
      if (k === 'in') goal.dist = Math.max(45, goal.dist * 0.85); if (k === 'out') goal.dist = Math.min(300, goal.dist / 0.85);
      if (k === 'home') Object.assign(goal, PRESET[viewName]);
    });

    // ----- speech bubbles (HTML, projected) -----
    const bubbles = game.players.map(() => { const d = document.createElement('div'); d.className = 'bub3'; ov.appendChild(d); return { d, until: 0 }; });
    function say(i, text, ms = 2600) { const b = bubbles[i]; if (!b) return; b.d.textContent = text; b.until = performance.now() + ms; b.d.classList.add('on'); wake(); }
    function pulse(id) { const b = buildings[id]; if (!b) return; b.flash = performance.now(); wake(); }
    function hop() {}

    // ----- state → scene -----
    let viewerIdx = 0; const v3 = new T.Vector3();
    function spotFor(i, pos) {
      const here = pos.map((l, j) => l === pos[i] ? j : -1).filter(j => j >= 0); const k = here.indexOf(i), n = here.length;
      const ang = (k / n) * Math.PI * 2 + 0.7; const r = n > 1 ? 1.9 : 0;
      if (pos[i] && buildings[pos[i]]) { const b = buildings[pos[i]]; return new T.Vector3(b.grp.position.x + Math.cos(ang) * r, BOARD.h + b.h * b.kGoal + 0.5, b.grp.position.z + Math.sin(ang) * r); }
      const a = i * 1.57 + 0.8; return new T.Vector3(plaza.x + Math.cos(a) * 3.8, BOARD.h + 0.6, plaza.z + Math.sin(a) * 3.8);
    }
    function flyCard(card, back, fromObj, toGroup, toLocal, rotY, after) {
      const m = cardMesh(card, back); scene.add(m);
      const a = fromObj.getWorldPosition(new T.Vector3()); a.y += 1.4;
      const b = toGroup.localToWorld(toLocal.clone());
      m.position.copy(a); m.rotation.set(0, 0, Math.PI);   // face down
      const startRotY = 0, endRotY = toGroup.rotation.y + rotY;
      tween(1100, k => {
        const e = ease(k); m.position.lerpVectors(a, b, e); m.position.y += Math.sin(Math.PI * e) * 22;
        m.rotation.z = Math.PI * (1 - Math.min(1, e * 1.6)); m.rotation.y = startRotY + (endRotY - startRotY) * e;
      }, () => { scene.remove(m); after && after(); });
    }
    function placeCardOnMat(mt, id, local, rotY) {
      const c = Engine.card(game, id); const m = cardMesh(c, c.kind === 'friction' ? fricBack : oppBack);
      m.position.copy(local); m.rotation.y = rotY; mt.g.add(m); return m;
    }
    function update(gm, { viewer = 0, canMove = false, actor = null, labels = [], deckActive = false } = {}) {
      game = gm; viewerIdx = viewer ?? 0; wake(); shadowsDirty = true;
      const sem = game.stage === 'player' ? Engine.semester(game) : 99; const vp = game.players[viewerIdx];
      const academic = game.stage === 'player' && Engine.isAcademic(game);
      // buildings
      for (const [id, b] of Object.entries(buildings)) {
        const locked = b.loc.unlock > sem; b.kGoal = locked ? (MAP ? 0.3 : 0.08) : 1; b.setLocked(locked);
        if (!b.seen) { b.seen = true; b.k = b.kGoal; }      // no sinking animation when the table first appears
        b.can = !locked && canMove && vp && vp.phase === 'action' && Engine.canVisit(game, id, vp).ok;
        const fr = vp ? game.pack.friends.find(f => f.trigger === id && !vp.network.includes(f.id) && sem >= f.semStart && sem <= f.semEnd) : null;
        const prog = fr ? (vp.visits[id] || 0) : 0;
        b.badge.visible = !!(fr && prog > 0); if (b.badge.visible) b.badge.userData.set(`👥 ${prog}/${fr.visits}`);
      }
      fricDeck.userData.active = deckActive;
      // pawns
      const pos = game.table ? game.table.pos : game.players.map(() => null);
      pawns.forEach((pw, i) => {
        const key = pos[i] || '·';
        const target = spotFor(i, pos);
        if (pw.key === undefined) { pw.g.position.copy(target); pw.key = key; }
        else if (key !== pw.key || pw.g.position.distanceTo(target) > 0.05) {
          const from = pw.g.position.clone(); const jump = key !== pw.key; pw.key = key;
          tween(jump ? 720 : 300, k => { const e = ease(k); pw.g.position.lerpVectors(from, target, e); if (jump) pw.g.position.y += Math.sin(Math.PI * e) * 9; });
        }
        pw.ring.visible = actor === i; pw.isActor = actor === i;
      });
      // mats
      const seats = seatsFor(game.players.length);
      mats.forEach((mt, i) => {
        const p = game.players[i]; const seat = seats[(i - viewerIdx + game.players.length) % game.players.length];
        if (mt.seat !== seat) { mt.seat = seat; const s = SEAT[seat]; mt.g.position.set(s.x, 0, s.z); mt.g.rotation.y = s.r; }
        const info = { actor: actor === i, role: p.bot ? `🤖 ${Bots.PERSONALITIES[p.bot.personality].label}` : (i === viewerIdx ? 'You' : 'Player'), status: labels[i] || '', academic };
        const initial = !mt.ready; mt.ready = true;
        const sig = JSON.stringify([p.stats, p.resume, p.cpi, p.spi.length, p.blocks, info]);
        if (sig !== mt.sig) { mt.sig = sig; drawMat(mt, p, info); }
        // stat markers slide
        STATS.forEach(([k], r) => {
          const mk = mt.markers[r]; const v = Math.max(0, Math.min(10, p.stats[k]));
          const x = v > 0 ? cx(TRACK.x0 + (v - 1) * TRACK.dx + 22) : cx(TRACK.x0 - 8), z = cz(TRACK.y[r]);
          if (mk.v === null) { mk.m.position.set(x, MAT.h + 0.3, z); mk.v = v; }
          else if (mk.v !== v) { const from = mk.m.position.clone(); const to = new T.Vector3(x, MAT.h + 0.3, z); mk.v = v; tween(500, k2 => { const e = ease(k2); mk.m.position.lerpVectors(from, to, e); mk.m.position.y += Math.sin(Math.PI * e) * 1.6; }); }
        });
        // time cubes
        mt.cubes.forEach((cb, k) => {
          const on = academic && k < p.blocks;
          if (cb.on === on) return; cb.on = on; const c = cb.c;
          if (initial) { c.visible = on; return; }
          const tok = ++cb.anim; const y0 = MAT.h + 0.62; c.position.y = y0;
          if (on) { c.visible = true; c.scale.setScalar(0.01); tween(350, e => { if (cb.anim === tok) c.scale.setScalar(Math.max(0.01, ease(e))); }); }
          else tween(420, e => { if (cb.anim !== tok) return; c.position.y = y0 + Math.sin(Math.PI * e) * 3; c.scale.setScalar(Math.max(0.01, 1 - e)); }, () => { if (cb.anim !== tok) return; c.visible = false; c.position.y = y0; c.scale.setScalar(1); });
        });
        // friends tokens
        const fids = p.network.slice(0, 8);
        for (const id of Object.keys(mt.friends)) if (!fids.includes(id)) { mt.g.remove(mt.friends[id]); delete mt.friends[id]; }
        fids.forEach((id, k) => {
          if (!mt.friends[id]) {
            const f = Engine.card(game, id); const top = new T.MeshStandardMaterial({ color: 0xffffff });
            withImage(f.art, im => { const c = canvasOf(128, 128); const g = c.getContext('2d'); g.beginPath(); g.arc(64, 64, 64, 0, 7); g.clip(); coverDraw(g, im, 0, 0, 128, 128); top.map = tex(c); top.needsUpdate = true; });
            const tok = new T.Mesh(tokenGeo, [new T.MeshStandardMaterial({ color: new T.Color(p.color) }), top, top]); tok.castShadow = true;
            tok.position.set(cx(420 + k * 52), MAT.h + 0.2, cz(404)); tok.scale.setScalar(0.01); mt.g.add(tok); mt.friends[id] = tok;
            tween(500, e => tok.scale.setScalar(Math.max(0.01, ease(e))));
          } else mt.friends[id].position.set(cx(420 + k * 52), MAT.h + 0.2, cz(404));
        });
        // held cards fan
        const ids = p.cards.slice(-9);
        for (const id of Object.keys(mt.cards)) if (!ids.includes(id)) { mt.g.remove(mt.cards[id]); delete mt.cards[id]; }
        ids.forEach((id, k) => {
          const local = new T.Vector3(cx(950) + CARD.w / 2 + k * Math.min(2.6, 19 / Math.max(1, ids.length - 1)), MAT.h + 0.1 + k * 0.03, cz(287));
          if (!mt.cards[id] && initial) mt.cards[id] = placeCardOnMat(mt, id, local, -0.05);
          else if (!mt.cards[id]) {
            mt.cards[id] = null;
            const c = Engine.card(game, id);
            flyCard(c, oppBack, oppDeck, mt.g, local, -0.05, () => { if (mt.cards[id] === null) mt.cards[id] = placeCardOnMat(mt, id, local, -0.05); });
          } else if (mt.cards[id]) mt.cards[id].position.copy(local);
        });
        // friction card of this turn
        const fid = p.friction || null;
        if ((mt.fric && mt.fric.id) !== fid) {
          if (mt.fric && mt.fric.m) mt.g.remove(mt.fric.m);
          mt.fric = fid ? { id: fid, m: null } : null;
          if (fid && initial) mt.fric.m = placeCardOnMat(mt, fid, new T.Vector3(cx(140), MAT.h + 0.1, cz(360)), 0);
          else if (fid) { const local = new T.Vector3(cx(140), MAT.h + 0.1, cz(360)); const c = Engine.card(game, fid); const holder = mt.fric;
            flyCard(c, fricBack, fricDeck, mt.g, local, 0, () => { if (mt.fric === holder) holder.m = placeCardOnMat(mt, fid, local, 0); }); }
        }
        // report: a grade sheet rises over the mat
        const rise = (text, fg, w = 400, delay = 0) => setTimeout(() => {
          const s = label(text, { w, h: 140, font: 'bold 84px Georgia', bg: 'rgba(246,239,226,.96)', fg, scale: 9 * w / 400 });
          const base = mt.g.localToWorld(new T.Vector3(cx(140), 2, cz(120))); s.position.copy(base); scene.add(s);
          tween(3200, k => { s.position.y = base.y + ease(Math.min(1, k * 2.5)) * 9; s.material.opacity = k > 0.8 ? (1 - k) * 5 : 1; }, () => scene.remove(s));
        }, delay);
        const last = p.spi[p.spi.length - 1];
        if (p.spi.length > mt.spiN) rise(`SPI ${(last.raw ?? last.spi).toFixed(1)}`, '#b3261e');
        // relative grading released: the grade moves up or down the curve
        if (last && last.curve != null && mt.curveSeen !== `${p.spi.length}` && !initial) { if (last.curve) rise(`${last.curve > 0 ? '▲' : '▼'} Curve: SPI ${last.spi}`, last.curve > 0 ? '#2e7d32' : '#c62828', 640, p.spi.length > mt.spiN ? 1400 : 0); }
        if (last && last.curve != null) mt.curveSeen = `${p.spi.length}`;
        mt.spiN = p.spi.length;
      });
    }

    // ----- loop -----
    let running = false; let disposed = false; let last = performance.now(); let lastDraw = 0; let frames = 0;
    function frame(now) {
      if (!el.isConnected || disposed) { running = false; return; }
      requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const f = 1 - Math.exp(-dt * 5);
      let moving = false;
      for (const k of ['tx', 'ty', 'tz', 'dist', 'pol', 'az']) { const d = goal[k] - cam[k]; if (Math.abs(d) > 1e-3) { cam[k] += d * f; moving = true; } else cam[k] = goal[k]; }
      let growing = false; for (const b of Object.values(buildings)) if (Math.abs(b.kGoal - b.k) > 2e-3 || (b.flash && now - b.flash < 700)) { growing = true; break; }
      const glowing = fricDeck.userData.active || pawns.some(pw => pw.isActor) || Object.values(buildings).some(b => b.can);
      const bubbling = bubbles.some(b => b.d.classList.contains('on'));
      const busy = dirty > 0 || moving || growing || tweens.length > 0;
      // idle except for glow pulses (and speech bubbles fading out): ~11 frames a second is plenty
      if (!busy && !((glowing || bubbling) && now - lastDraw > 90)) return;
      if (now - lastDraw < 15) return;     // at most ~60 frames a second, even on 120/165 Hz laptop screens
      const fd = 1 - Math.exp(-Math.min(0.1, (now - lastDraw) / 1000) * 6);   // easing per drawn frame
      lastDraw = now; if (dirty > 0) dirty--;
      if (growing || tweens.length) shadowsDirty = true;
      placeCamera();
      for (let k = tweens.length - 1; k >= 0; k--) { const tw = tweens[k]; const e = Math.min(1, (now - tw.t0) / tw.dur); tw.upd(e); if (e >= 1) { tweens.splice(k, 1); tw.done && tw.done(); } }
      const pul = 0.5 + 0.5 * Math.sin(now / 260);
      for (const b of Object.values(buildings)) {
        b.k = Math.abs(b.kGoal - b.k) > 2e-3 ? b.k + (b.kGoal - b.k) * fd : b.kGoal; b.body.scale.y = b.k; b.body.position.y = b.h * b.k * b.base;
        for (const [o, off] of b.tops) o.position.y = b.h * b.k + off;
        const flash = b.flash ? Math.max(0, 1 - (now - b.flash) / 700) : 0;
        b.roofMat.emissiveIntensity = Math.max(b.can ? 0.25 + pul * 0.55 : 0, flash * 1.4, hoverId === b.loc.id ? 0.3 : 0);
      }
      fricDeck.material[2].emissiveIntensity = fricDeck.userData.active ? 0.2 + pul * 0.6 : 0;
      for (const pw of pawns) if (pw.isActor) { const s = 1 + pul * 0.35; pw.ring.scale.set(s, s, 1); pw.ring.material.opacity = 0.95 - pul * 0.5; }
      if (shadowsDirty) { renderer.shadowMap.needsUpdate = true; shadowsDirty = false; }
      renderer.render(scene, camera); frames++;
      // bubbles
      const w = el.clientWidth, h = el.clientHeight;
      bubbles.forEach((b, i) => {
        if (!b.d.classList.contains('on')) return;
        if (now > b.until) { b.d.classList.remove('on'); return; }
        v3.copy(pawns[i].g.position); v3.y += 9.5; v3.project(camera);
        if (v3.z > 1) { b.d.style.display = 'none'; return; }
        b.d.style.display = ''; b.d.style.left = ((v3.x + 1) / 2 * w) + 'px'; b.d.style.top = ((1 - v3.y) / 2 * h) + 'px';
      });
    }
    function dispose() { disposed = true; el.remove(); try { renderer.dispose(); renderer.forceContextLoss(); } catch (e) {} }
    function start() { if (running || disposed) return; running = true; dirty = 2; last = performance.now(); resize(); requestAnimationFrame(frame); }
    placeCamera();
    return { el, update, say, pulse, hop, view, aim: o => { wake(); Object.assign(goal, o); }, focusOn: id => { const b = buildings[id]; if (b) { wake(); Object.assign(goal, { tx: b.grp.position.x, tz: b.grp.position.z }); } }, setInset, start, dispose, get frames() { return frames; }, get viewName() { return viewName; } };
  }

  function mount(stage, slot) {
    if (!stage || !slot) return;
    if (stage.el.parentNode !== slot) slot.appendChild(stage.el);
    stage.start();
  }
  return { supported, create, mount };
})();
if (typeof window !== 'undefined') window.Stage3D = Stage3D;
