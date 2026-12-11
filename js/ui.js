// =====================================================================
// UI controller — renders every screen from Engine state and plays
// visual effects for each result. All rules live in engine.js.
// =====================================================================
(() => {
  'use strict';
  const E = Engine;
  // The game is silent: sound, music and narration were removed. This stand-in keeps the feedback
  // calls (S.play('coin') and so on) harmless, so the visual effects around them are unchanged.
  const S = { init() {}, play() {}, setMood() {}, stopMusic() {}, stopSpeech() {} };
  const PACKS = window.CAMPUS_PACKS;
  const SAVE_KEY = 'campusSim.save.v5';
  const app = document.getElementById('app');
  let game = null;
  const ui = { screen: 'title', setup: null, manIdx: 0, tab: 'projects', revealed: null, keep: null, justDrew: false, reportAnim: null, placeIdx: 0, placeAnim: null, porFilter: 'reachable' };
  ui.mult = +localStorage.getItem('campusSim.mult') || 1; ui.plan = [];

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const META = {
    Time: { i: '⏱', c: 'var(--accent)' }, Health: { i: '❤️', c: 'var(--health)' }, Stress: { i: '😰', c: 'var(--stress)' },
    Social: { i: '🤝', c: 'var(--social)' }, Money: { i: '💰', c: 'var(--money)' }, Study: { i: '📚', c: 'var(--study)' },
    Algo: { i: '🧮', c: 'var(--career)' }, Research: { i: '🔬', c: 'var(--career)' }, Product: { i: '🎨', c: 'var(--career)' },
    POR: { i: '🏅', c: 'var(--career)' }, Projects: { i: '🛠️', c: 'var(--career)' }, Internships: { i: '💼', c: 'var(--career)' }, CPI: { i: '🎓', c: 'var(--career)' },
  };
  const CAREER = ['Algo', 'Research', 'Product', 'POR'];
  const pack = () => game ? game.pack : PACKS[ui.setup?.packId || Object.keys(PACKS)[0]];
  const img = (url, icon = '') => `${icon ? `<span>${icon}</span>` : ''}${url ? `<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}`;
  const bgArt = url => url ? `style="background-image:url('${esc(url)}')"` : '';

  function pills(cost = {}, gain = {}) {
    const out = [];
    if (cost.Time) out.push(`<span class="pill time">⏱ ${cost.Time} Time</span>`);
    for (const k of ['Health', 'Social', 'Money', 'Study']) if (cost[k]) out.push(`<span class="pill cost">−${cost[k]} ${k}</span>`);
    if (cost.Stress) out.push(`<span class="pill cost">+${cost.Stress} Stress</span>`);
    if (gain.Study) out.push(`<span class="pill study">+${gain.Study} Study</span>`);
    for (const k of ['Health', 'Social', 'Money']) if (gain[k]) out.push(`<span class="pill gain">+${gain[k]} ${k}</span>`);
    if (gain.Stress) out.push(`<span class="pill gain">−${gain.Stress} Stress</span>`);
    for (const k of CAREER) if (gain[k]) out.push(`<span class="pill career">${META[k].i} +${gain[k]} ${k}</span>`);
    return `<div class="pills">${out.join('') || '<span class="pill req">No effect</span>'}</div>`;
  }
  const reqPills = reqs => reqs && reqs.length ? `<div class="pills">${reqs.map(r => `<span class="pill req ${r.met ? 'ok' : ''}">${r.met ? '✓' : '✗'} ${esc(r.label)}</span>`).join('')}</div>` : '';
  function toast(msg, ok = false) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div'); t.className = 'toast' + (ok ? ' ok' : ''); t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
  function spark(vals, { min = 0, max = 10, w = 240, h = 44, color = 'var(--career)', dots = true } = {}) {
    if (!vals.length) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
    const x = i => vals.length === 1 ? w / 2 : 6 + i * (w - 12) / (vals.length - 1);
    const y = v => h - 5 - (v - min) / (max - min) * (h - 10);
    const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>${dots ? vals.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3" fill="${color}"/>`).join('') : ''}</svg>`;
  }

  // ---------- persistence ----------
  function save() { if (game) localStorage.setItem(SAVE_KEY, JSON.stringify({ game: E.serialize(game), ui: { revealed: ui.revealed, tab: ui.tab } })); }
  function load() {
    try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (!s) return false; game = E.deserialize(s.game, PACKS); Object.assign(ui, s.ui); return true; }
    catch (e) { console.warn('Save could not be loaded', e); return false; }
  }
  const hasSave = () => !!localStorage.getItem(SAVE_KEY);

  // ---------- result feedback (visual FX) ----------
  function feedback(res, origin) {
    if (!res) return;
    const deltas = res.deltas || [];
    setTimeout(() => {
      deltas.forEach((d, i) => {
        const tgt = document.querySelector(`[data-stat="${d.key}"]`) || origin;
        const bad = d.key === 'Stress' ? d.amount > 0 : d.amount < 0;
        const color = bad ? '#ff7b7b' : CAREER.includes(d.key) || d.key === 'Projects' || d.key === 'Internships' ? '#ffd76b' : d.key === 'Study' ? '#8fc1ff' : '#8ff0a0';
        FX.float(tgt, `${d.amount > 0 ? '+' : '−'}${Math.abs(d.amount)} ${d.key}`, color, i * 120);
        if (CAREER.includes(d.key) && d.amount > 0) setTimeout(() => FX.burst(tgt, '#f5c451', 14), i * 120);
      });
      const get = k => deltas.filter(d => d.key === k).reduce((a, d) => a + d.amount, 0);
      if (res.cascade && res.cascade.length) {
        S.play('stress'); FX.shake(app, 1.4); FX.flash();
        toast(`Debt cascade: ${res.cascade.map(c => `${c.key} short by ${c.amount}`).join(', ')} → converted into Stress`);
      } else if (CAREER.some(k => get(k) > 0) || get('Projects') || get('Internships')) S.play('levelup');
      else if (get('Stress') >= 2) { S.play('stress'); FX.shake(app, .7); }
      else if (get('Study') > 0) S.play('study');
      else if (get('Health') > 0) S.play('heal');
      else if (get('Social') > 0) S.play('social');
      else if (get('Money') > 0) S.play('coin');
      else if (get('Stress') < 0) S.play('heal');
      else if (get('Stress') > 0) S.play('stress');
    }, 40);
  }

  // ================= RENDER ROOT =================
  function render() {
    if (ui.screen === 'title') return renderTitle();
    if (ui.screen === 'setup') return renderSetup();
    if (ui.screen === 'manifesto') return renderManifesto();
    if (!game) { ui.screen = 'title'; return renderTitle(); }
    if (game.stage === 'narrative') return renderCinema();
    if (game.stage === 'placement') return renderShell(renderPlacement(), { wide: true });
    if (game.stage === 'gameover') return renderShell(renderConvocation(), { wide: true });
    if (Table.isTogether(game)) return renderTogether();
    const p = E.current(game);
    if (p.bot) return renderBotTurn(p);
    const key = `${game.turn}-${game.current}`;
    if (game.players.filter(x => !x.bot).length > 1 && ui.revealed !== key) return renderPass(p, key);
    renderShell(renderPhase(p));
  }

  // ================= TITLE =================
  function renderTitle() {
    const pk = pack();
    app.innerHTML = `
      <div class="title-screen">
        <div class="title-bg" ${bgArt(pk.narrative[0].art)}></div>
        <div class="title-card">
          <div class="kicker" style="color:var(--accent);letter-spacing:.3em;text-transform:uppercase;font-size:.8rem">${esc(pk.campus.name)} · Digital Edition</div>
          <h1>${esc(pk.campus.gameTitle).replace(/(\S+)$/, '<span>$1</span>')}</h1>
          <p class="tag">${esc(pk.campus.tagline)}</p>
          <div class="title-actions">
            ${hasSave() ? `<button class="btn primary big" data-a="continue">▶ Continue saved game</button>` : ''}
            <button class="btn ${hasSave() ? '' : 'primary'} big" data-a="new">🎓 New game</button>
            <button class="btn ghost" data-a="help">How to play</button>
          </div>
        </div>
        <div class="title-foot">1–4 players on one device · 11 turns · ~60–90 min</div>
      </div>`;
  }

  // ================= SETUP =================
  const AVATARS = ['🎓', '🧑‍💻', '👩‍🔬', '🧑‍🎨', '🏀', '🎸', '📚', '🚀', '🧘', '🎭', '🦚', '☕'];
  const COLORS = ['#e8a33d', '#4a90e2', '#ec4899', '#4caf50', '#a855f7', '#14b8a6'];
  function defaultSetup() {
    return {
      packId: Object.keys(PACKS)[0], n: 4, winMode: 'manifesto', exclusive: false, together: true, curve: true,
      players: [0, 1, 2, 3].map(i => seat(i, i === 0 ? 'human' : 'bot')),
    };
  }
  function seat(i, kind, personality = Bots.ORDER[(i + 3) % 4]) {
    if (kind === 'bot') { const b = Bots.PERSONALITIES[personality]; return { kind, personality, name: b.name, avatar: b.avatar, color: b.color, manifesto: null }; }
    return { kind, name: '', avatar: AVATARS[i], color: COLORS[i], manifesto: defaultManifesto() };
  }
  function defaultManifesto() { return { vision: '', goals: { cpi: { target: 8 }, career: { target: 'any' }, leadership: { target: 1 }, friends: { target: 2 }, wellbeing: { target: 'balanced' } } }; }

  function renderSetup() {
    const s = ui.setup;
    app.innerHTML = `
      <div class="page">
        <h2>Set up the game</h2>
        <p class="sub">Each player lives their own four years; decks and campus are shared. Seats can be humans (pass-and-play on one screen) or AI students.</p>
        <div class="seg" style="margin-bottom:16px"><button class="${modeOf(s) === 'bots' ? 'on' : ''}" data-a="preset" data-v="bots">🧑 You vs 3 AI students</button><button class="${modeOf(s) === 'humans' ? 'on' : ''}" data-a="preset" data-v="humans">👥 4 humans, pass & play</button><button class="${modeOf(s) === 'solo' ? 'on' : ''}" data-a="preset" data-v="solo">🎯 Solo practice</button><button class="${modeOf(s) === 'watch' ? 'on' : ''}" data-a="preset" data-v="watch">🍿 Watch 4 AIs</button></div>
        <div class="setup-grid" style="margin-bottom:16px">
          <div class="panel">
            <h3>Campus</h3>
            <div class="seg">${Object.values(PACKS).map(p => `<button class="${s.packId === p.id ? 'on' : ''}" data-a="set" data-k="packId" data-v="${p.id}">${esc(p.campus.name)}</button>`).join('')}</div>
            <p style="color:var(--muted);font-size:.82rem;margin:10px 0 0">New campuses plug in as data packs — see <code>packs/README.md</code>.</p>
          </div>
          <div class="panel">
            <h3>Players</h3>
            <div class="seg">${[1, 2, 3, 4].map(n => `<button class="${s.n === n ? 'on' : ''}" data-a="set" data-k="n" data-v="${n}">${n}</button>`).join('')}</div>
            <p style="color:var(--muted);font-size:.82rem;margin:10px 0 0">The rulebook is written for 4. Solo works for practice.</p>
          </div>
          <div class="panel">
            <h3>How do you win?</h3>
            <div class="opt-row"><div><b>Manifesto</b><small>Write your four-year dream first. Everyone close to it wins — all or none can win. (Rulebook §1.1)</small></div><input type="radio" name="wm" data-a="set" data-k="winMode" data-v="manifesto" ${s.winMode === 'manifesto' ? 'checked' : ''}></div>
            <div class="opt-row"><div><b>Highest offer</b><small>Compare Estimated CTC after Placement. (Rulebook §8)</small></div><input type="radio" name="wm" data-a="set" data-k="winMode" data-v="ctc" ${s.winMode === 'ctc' ? 'checked' : ''}></div>
          </div>
          <div class="panel">
            <h3>House rules</h3>
            <div class="opt-row"><div><b>Play together</b><small>Everyone plays each phase at once: draft in turns, pawns move around campus together. Run into someone and you both get +1 Social. Off = classic one-player-at-a-time.</small></div><input type="checkbox" data-a="toggle" data-k="together" ${s.together ? 'checked' : ''}></div>
            <div class="opt-row"><div><b>Relative grading</b><small>Grades are on a curve, as at IITK. When everyone has finished the semester, a full grade band (${(PACKS[s.packId].rules.curve || { band: 14 }).band} Study) above the batch average lifts your SPI by 1; a band below drops it by 1.</small></div><input type="checkbox" data-a="toggle" data-k="curve" ${s.curve !== false ? 'checked' : ''}></div>
            <div class="opt-row"><div><b>Scarcity</b><small>A card held by one player can't be taken by another (only one Gymkhana President).</small></div><input type="checkbox" data-a="toggle" data-k="exclusive" ${s.exclusive ? 'checked' : ''}></div>
          </div>
        </div>
        <div class="setup-grid">
          ${s.players.slice(0, s.n).map((p, i) => p.kind === 'bot' ? botSeat(p, i) : `
            <div class="panel player-setup" style="border-top:4px solid ${p.color}">
              <h3 style="display:flex;justify-content:space-between;align-items:center">Player ${i + 1}<span class="seg"><button class="on">Human</button><button data-a="seat" data-i="${i}" data-v="bot">🤖 AI</button></span></h3>
              <input placeholder="Name" value="${esc(p.name)}" data-input="name" data-i="${i}" maxlength="18">
              <div class="avatar-pick">${AVATARS.map(a => `<button class="${p.avatar === a ? 'on' : ''}" data-a="pset" data-i="${i}" data-k="avatar" data-v="${a}">${a}</button>`).join('')}</div>
              <div class="row">${COLORS.map(c => `<button class="swatch ${p.color === c ? 'on' : ''}" style="background:${c}" data-a="pset" data-i="${i}" data-k="color" data-v="${c}" aria-label="colour"></button>`).join('')}</div>
            </div>`).join('')}
        </div>
        <div class="footer-actions">
          <button class="btn ghost" data-a="title">← Back</button>
          <button class="btn primary big" data-a="to-manifesto">${s.players.slice(0, s.n).some(p => p.kind === 'human') ? 'Next: write your manifesto →' : 'Start watching ▶'}</button>
        </div>
      </div>`;
  }

  function modeOf(s) {
    const h = s.players.slice(0, s.n).filter(p => p.kind === 'human').length;
    if (s.n === 1 && h === 1) return 'solo';
    if (s.n === 4 && h === 4) return 'humans';
    if (s.n === 4 && h === 1 && s.players[0].kind === 'human') return 'bots';
    if (s.n === 4 && h === 0) return 'watch';
    return 'custom';
  }
  function botSeat(p, i) {
    const b = Bots.PERSONALITIES[p.personality];
    return `<div class="panel player-setup bot-seat" style="border-top:4px solid ${b.color}">
      <h3 style="display:flex;justify-content:space-between;align-items:center">Player ${i + 1}<span class="seg"><button data-a="seat" data-i="${i}" data-v="human">Human</button><button class="on">🤖 AI</button></span></h3>
      <div class="row" style="gap:12px"><span style="font-size:2.4rem">${b.avatar}</span><div><b>${esc(b.name)}</b> <span class="pill career">${b.label}</span><div class="vision" style="margin:4px 0 0;font-size:.82rem">"${esc(b.vision)}"</div></div></div>
      <div class="seg">${Bots.ORDER.map(k => `<button class="${p.personality === k ? 'on' : ''}" data-a="persona" data-i="${i}" data-v="${k}">${Bots.PERSONALITIES[k].avatar} ${Bots.PERSONALITIES[k].label}</button>`).join('')}</div>
    </div>`;
  }

  function renderManifesto() {
    const s = ui.setup; const i = ui.manList[ui.manIdx]; const p = s.players[i]; const m = p.manifesto; const pk = pack();
    const sel = (goal, opts) => `<select data-goal="${goal}">${opts.map(([v, l]) => `<option value="${v}" ${String(m.goals[goal]?.target) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    app.innerHTML = `
      <div class="page"><div class="manifesto">
        <div class="who"><span class="av">${p.avatar}</span><div><div style="color:var(--muted);font-size:.8rem">Manifesto ${ui.manIdx + 1} of ${ui.manList.length}</div><h2 style="margin:0">${esc(p.name || 'Player ' + (i + 1))}, who do you want to become?</h2></div></div>
        <p class="quote">"Before the game begins, write how you want to live your college life and who you want to be after four years — financially, in your career, socially, and in leadership. At the end, compare what you became with what you wrote." — Rulebook §1.1</p>
        <div class="panel">
          <h3>Your vision, in your own words</h3>
          <textarea data-input="vision" placeholder="e.g. I want to do research in AI, keep my close friends from the wing, lead a club by final year and not burn out…">${esc(m.vision)}</textarea>
        </div>
        <div class="goal-grid">
          <div class="panel goal"><label>🎓 Graduate with a CPI of at least</label>${sel('cpi', [[6, '6.0'], [7, '7.0'], [8, '8.0'], [8.5, '8.5'], [9, '9.0+']])}</div>
          <div class="panel goal"><label>💼 Career outcome</label>${sel('career', [['any', 'Any job offer'], ...pk.companies.map(c => [c.id, `${c.name} (${c.ctc})`]), ['research', 'Research / higher studies path'], ['founder', 'Founder / startup path']])}</div>
          <div class="panel goal"><label>🏅 Leadership</label>${sel('leadership', [[0, 'Not a priority'], [1, 'Some responsibility (1+ POR)'], [3, 'Lead a team (3+ POR)'], [5, 'Top leadership (5+ POR)']])}</div>
          <div class="panel goal"><label>🤝 Close friends at graduation</label>${sel('friends', [[1, 'At least 1'], [2, 'At least 2'], [3, 'At least 3'], [4, '4 or more']])}</div>
          <div class="panel goal"><label>🧘 Wellbeing</label>${sel('wellbeing', [['balanced', 'Leave healthy & calm'], ['any', 'Not a priority']])}</div>
        </div>
        <p style="color:var(--muted);font-size:.85rem;margin-top:16px">${ui.manList.length > 1 ? 'Write it, then pass the device on. Others will only see it at Convocation.' : s.n > 1 ? 'The AI students have written theirs too. You will compare at Convocation.' : ''}</p>
        <div class="footer-actions">
          <button class="btn ghost" data-a="man-back">← Back</button>
          <button class="btn primary big" data-a="man-next">${ui.manIdx < ui.manList.length - 1 ? 'Seal & pass on →' : 'Seal manifesto & begin ▶'}</button>
        </div>
      </div></div>`;
  }

  // ================= CINEMATIC =================
  const AMBIENT = { 1: 'dust', 2: 'fog', 3: 'dust', 4: 'sparks', 5: 'rain', 6: 'stars', 7: 'dust', 8: 'petals', 9: 'sparks', 10: 'rain', 11: 'petals' };
  function renderCinema() {
    const n = E.narrativeFor(game); const t = E.turnInfo(game); const pk = game.pack;
    const video = pk.media?.turnVideos?.[game.turn];
    const typeLbl = t.type === 'academic' ? `Year ${t.year} · Semester ${t.semester}` : t.type === 'interlude' ? 'Interlude · Internship season' : t.type === 'summer' ? 'The Summer' : `${pk.campus.placementOffice} Placement Drive`;
    app.innerHTML = `
      <div class="cinema letterbox">
        ${video ? `<video src="${esc(video)}" autoplay muted loop playsinline></video>` : `<div class="bg" ${bgArt(n.art)}></div>`}
        <div class="amb-layer" id="amb"></div>
        <div class="vignette"></div>
        <button class="btn ghost skip" data-a="begin-turn">Skip ⏭</button>
        <div class="content">
          <div class="kicker">Turn ${game.turn} of ${pk.rules.turns.length} · ${esc(typeLbl)}</div>
          <h1>${esc(n.title)}</h1>
          <div class="vibe">${esc(n.vibe)}</div>
          <div class="poem">${n.poem.map(l => `<span>${esc(l)}</span>`).join('')}</div>
          <div class="psych">
            ${n.psychology ? `<div><b>The psychology</b>${esc(n.psychology)}</div>` : ''}
            ${n.campus ? `<div><b>On campus</b>${esc(n.campus)}</div>` : ''}
          </div>
          <div class="actions">
            <button class="btn primary big" data-a="begin-turn">${t.type === 'placement' ? 'Enter the Placement Drive ▶' : 'Begin ▶'}</button>
          </div>
        </div>
      </div>`;
    FX.ambient(document.getElementById('amb'), AMBIENT[game.turn] || 'dust');
    S.play('whoosh');
    S.setMood(game.turn, pk.media?.turnAmbience?.[game.turn]);
    const spans = [...app.querySelectorAll('.poem span')];
    spans.forEach((s, i) => setTimeout(() => s.classList.add('in'), 2600 + i * 1500));
  }

  // ================= PASS DEVICE =================
  function renderPass(p, key) {
    const t = E.turnInfo(game);
    app.innerHTML = `
      <div class="overlay" style="background:radial-gradient(circle at center, color-mix(in srgb, ${p.color} 25%, #0c0907), #0c0907)">
        <div class="modal pass" style="border-top:5px solid ${p.color}">
          <span class="av">${p.avatar}</span>
          <div style="color:var(--muted)">Pass the device to</div>
          <h2>${esc(p.name)}</h2>
          <p>Turn ${game.turn} · ${esc(E.narrativeFor(game).title)}${t.type === 'academic' ? ` · Semester ${t.semester}` : ''}</p>
          <button class="btn primary big" data-a="reveal" data-key="${key}">I'm ready ▶</button>
        </div>
      </div>`;
    S.play('deal');
  }

  // ================= SHELL =================
  function topbar() {
    const pk = game.pack; const turns = pk.rules.turns;
    const icon = t => ({ academic: t.semester, interlude: '💼', summer: '☀️', placement: '🏢' }[t.type]);
    return `
      <header class="topbar">
        <div class="brand">${esc(pk.campus.gameTitle.replace(/Simulator/i, '')).trim()} <span>Sim</span></div>
        <div class="track">${turns.map(t => `
          <div class="node ${t.turn < game.turn ? 'past' : t.turn === game.turn ? 'now' : ''} ${t.type !== 'academic' ? 'special' : ''}" title="${esc(pk.narrative[t.turn - 1].title)}">
            <div class="dot">${icon(t)}</div><div class="lbl">${esc(pk.narrative[t.turn - 1].label || '')}</div>
          </div>`).join('')}</div>
        ${game.players.length > 1 && !(game.table && game.stage === 'player' && Table.isTogether(game)) ? `<div class="chips">${game.players.map((p, i) => `<button class="chip ${game.stage === 'player' && i === game.current ? 'on' : ''}" style="--pc:${p.color}" data-a="peek" data-i="${i}" title="See ${esc(p.name)}'s dashboard"><div class="av" style="background:${p.color}33">${p.avatar}</div><span>${esc(p.name)}${p.bot ? ' 🤖' : ''}</span></button>`).join('')}</div>` : ''}
        <div class="top-tools">
          <button class="icon-btn" data-a="help" title="Rules">❓</button>
          <button class="icon-btn" data-a="menu" title="Menu">☰</button>
        </div>
      </header>`;
  }

  function renderShell(mainHtml, { wide = false } = {}) {
    const prevScroll = (app.querySelector('.main') || {}).scrollTop || 0; const keep = ui.keepScroll; ui.keepScroll = false;
    if (wide) {
      app.innerHTML = `${topbar()}<div class="shell" style="grid-template-columns:1fr"><main class="main">${mainHtml}</main></div>`;
    } else {
      const p = E.current(game);
      app.innerHTML = `${topbar()}<div class="shell" style="--pc:${p.color}"><aside class="side">${dashboard(p)}</aside><main class="main" id="main">${mainHtml}</main><aside class="side right">${rightPanel(p)}</aside></div>`;
    }
    postRender();
    if (keep) { const m = app.querySelector('.main'); if (m) m.scrollTop = prevScroll; }
  }

  function dashboard(p) {
    const t = E.turnInfo(game); const sem = E.semester(game);
    const seg = (k, v) => `<div class="stat ${k === 'Stress' && v >= 8 ? 'danger' : ''}" data-stat="${k}"><div class="top"><span>${META[k].i} ${k}</span><b>${v}/10</b></div><div class="segbar" style="--c:${META[k].c}">${Array.from({ length: 10 }, (_, i) => `<i class="${i < v ? 'f' : ''}"></i>`).join('')}</div></div>`;
    const projSpi = E.spiFor(game, p.stats.Study);
    const cardsHeld = p.cards.map(id => E.card(game, id));
    const label = c => c.kind === 'por' ? `${c.name} · ${c.trackName.split(' — ')[0]}` : c.name;
    return `
      <div class="me" style="--pc:${p.color}"><div class="av">${p.avatar}</div><div><div class="nm">${esc(p.name)}</div><div class="ph">${t.type === 'academic' ? `Semester ${sem} · ${phaseName(p.phase)}` : esc(E.narrativeFor(game).title)}</div></div></div>
      ${t.type === 'academic' ? `<div class="sec"><h4>Time Blocks <span>${p.blocks}/${game.pack.rules.timeBlocksPerTurn}</span></h4><div class="blocks" data-stat="Time">${Array.from({ length: game.pack.rules.timeBlocksPerTurn }, (_, i) => `<i class="${i >= p.blocks ? 'spent' : ''}"></i>`).join('')}</div></div>` : ''}
      <div class="sec"><h4>Wellbeing</h4>
        ${seg('Health', p.stats.Health)}${seg('Stress', p.stats.Stress)}${seg('Social', p.stats.Social)}${seg('Money', p.stats.Money)}
        <div class="stat" data-stat="Study"><div class="top"><span>📚 Study this semester</span><b>${p.stats.Study} → SPI ${projSpi}</b></div><div class="bar"><i style="--c:var(--study);width:${Math.min(100, p.stats.Study / 112 * 100)}%"></i></div></div>
      </div>
      <div class="sec"><h4>Academics</h4>
        <div class="cpi-box" data-stat="CPI"><div><div style="font-size:.72rem;color:var(--muted)">CPI</div><b>${p.spi.length ? p.cpi.toFixed(2) : '—'}</b></div><div class="lock">${p.lockedCPI != null ? `🔒 Placement CPI ${p.lockedCPI.toFixed(2)}` : `${p.spi.length} semester${p.spi.length === 1 ? '' : 's'} graded`}</div></div>
        ${p.spi.length > 1 ? spark(p.spi.map(s => s.spi), { min: 4, max: 10 }) : ''}
      </div>
      <div class="sec"><h4>Resume</h4><div class="resume">${E.RESUME.map(k => `<div data-stat="${k}"><b>${p.resume[k]}</b><small>${k === 'Internships' ? 'Interns' : k}</small></div>`).join('')}</div></div>
      <div class="sec"><h4>Network <span>${p.network.length}</span></h4><div class="thumbs">${p.network.map(id => { const f = E.card(game, id); return `<div class="thumb" title="${esc(f.name)}" ${bgArt(f.art)}>${f.art ? '' : '👤'}</div>`; }).join('') || '<span style="color:var(--dim);font-size:.8rem">Visit places repeatedly to meet people.</span>'}</div></div>
      ${cardsHeld.length ? `<div class="sec"><h4>Cards held <span>${cardsHeld.length}</span></h4><div class="held">${cardsHeld.map(c => `<div style="--c:${c.kind === 'por' ? 'var(--career)' : c.kind === 'intern' ? 'var(--study)' : 'var(--health)'}">${c.kind === 'por' ? '🏅' : c.kind === 'intern' ? '💼' : '🛠️'} ${esc(label(c))}</div>`).join('')}</div></div>` : ''}`;
  }
  const phaseName = ph => ({ friction: 'Friction', maintenance: 'Friends', opportunity: 'Opportunities', action: 'Campus', report: 'Report card', interlude: 'Interlude', summer: 'Summer', done: 'Done' }[ph] || '');

  // One panel at a time, chosen by tabs. Left alone, it shows what matters now: your grade while it is your move,
  // the live feed while you wait for the others.
  function rightPanel(p) {
    const live = !!(game.table && game.stage === 'player' && Table.isTogether(game));
    const academic = E.turnInfo(game).type === 'academic';
    const tabs = [live && ['live', '📣', 'Live'], academic && ['grade', '🎓', 'Grade'], ['people', '🤝', 'People'], ['story', '📖', 'Story']].filter(Boolean);
    const mine = live && Table.canAct(game, viewerIndex()) && !p.bot;
    const auto = live && !mine ? 'live' : academic ? 'grade' : live ? 'live' : 'people';
    const tab = tabs.some(t => t[0] === ui.rtab) ? ui.rtab : auto;
    const feedN = live ? game.table.feed.filter(e => e.turn === game.turn).length : 0;
    if (tab === 'live') ui.liveSeen = feedN;
    const unread = live && tab !== 'live' ? Math.max(0, feedN - (ui.liveSeen || 0)) : 0;
    const body = tab === 'live' ? liveFeed() : tab === 'grade' ? gradePanel(p) : tab === 'people' ? peoplePanel(p) : storyPanel(p);
    return `<div class="rtabs">${tabs.map(([k, ic, nm]) => `<button class="${k === tab ? 'on' : ''}" data-a="rtab" data-v="${k}" title="${nm}">${ic} ${nm}${k === 'live' && unread ? `<i class="dot">${Math.min(unread, 9)}</i>` : ''}</button>`).join('')}</div>
      <div class="rbody">${body}</div>
      ${ui.rtab && ui.rtab !== auto ? '<button class="rtab-auto" data-a="rtab" data-v="">↺ Show what matters now</button>' : ''}`;
  }
  // Relative grading, live: everyone's Study this semester and what it would be worth on today's curve.
  function curvePanel(p) {
    if (!E.curveActive(game)) return '';
    const rows = game.players.map(q => { const done = q.spi.find(e => e.turn === game.turn); const st = done ? done.study : q.stats.Study; return { q, st, done, pv: E.curvePreview(game, q, st) }; });
    const band = (game.pack.rules.curve || { band: 14 }).band; const mean = rows[0].pv.mean;
    const arrow = c => c > 0 ? '<b class="cv up">▲ +1</b>' : c < 0 ? '<b class="cv down">▼ −1</b>' : '<span class="cv">·</span>';
    return `<div class="sec"><h4>The curve <span>batch avg ${mean}</span></h4><div class="curve">${rows.sort((a, b) => b.st - a.st).map(r => `<div class="${r.q === p ? 'me' : ''}" style="--pc:${r.q.color}"><span>${r.q.avatar} ${esc(r.q === p ? 'You' : r.q.name)}${r.done ? ' ✓' : ''}</span><span>${r.st}</span>${arrow(r.pv.curve)}</div>`).join('')}</div>
      <div class="curve-note">${band}+ Study above the average: +1 SPI. ${band}+ below: −1. Final when everyone has finished.</div></div>`;
  }
  function gradePanel(p) {
    const scale = game.pack.rules.spiScale; const cur = E.spiFor(game, p.stats.Study);
    const nextT = [...scale].reverse().find(s => s.min > p.stats.Study);
    const need = nextT ? nextT.min - p.stats.Study : 0;
    return `
      <div class="next-grade">${nextT ? `<b>${need}</b> more Study for <b>SPI ${nextT.spi}</b>` : '<b>Top grade</b> secured 🌟'}</div>
      <div class="sec"><h4>SPI target <span>${p.stats.Study} pts</span></h4><div class="spi-meter">${[...scale].reverse().map(s => `<div class="${s.spi === cur ? 'cur' : p.stats.Study >= s.min ? 'reached' : ''} ${nextT && s.min === nextT.min ? 'next' : ''}"><span>${s.min}+ study</span><span>SPI ${s.spi}</span></div>`).join('')}</div></div>
      ${curvePanel(p)}`;
  }
  function peoplePanel(p) {
    const prog = E.friendProgress(game, p).filter(x => x.need > 0);
    return `<div class="sec"><h4>People you could meet</h4><div class="prog">${prog.map(x => `<div class="${x.open ? '' : 'locked'}" title="${x.open ? '' : 'Not around yet'}"><span>${esc(x.friend.name)}</span><span style="color:var(--dim)">@ ${esc(E.card(game, x.friend.trigger).name)}</span><span class="pips">${Array.from({ length: x.need }, (_, i) => `<i class="${i < x.have ? 'f' : ''}"></i>`).join('')}</span></div>`).join('') || '<div style="color:var(--dim)">Everyone is already in your network.</div>'}</div></div>`;
  }
  function storyPanel(p) {
    return `<div class="sec"><h4>Your story so far</h4><div class="log">${p.log.slice(0, 14).map(l => `<div class="${l.tone}"><span style="color:var(--dim)">T${l.turn}</span> ${esc(l.text)}</div>`).join('') || '<div>Day one. Everything is possible.</div>'}</div></div>`;
  }

  // ================= PHASES =================
  function steps(p) {
    const order = ['friction', 'maintenance', 'opportunity', 'action', 'report'];
    const i = order.indexOf(p.phase);
    return `<div class="steps">${['Friction', 'Friends', 'Opportunities', 'Campus', 'Report'].map((s, j) => `<span class="${j < i ? 'done' : j === i ? 'on' : ''}">${j + 1}. ${s}</span>`).join('')}</div>`;
  }
  function head(k, title, desc, right = '') {
    return `<div class="phase-head"><div><div class="k">${k}</div><h2>${title}</h2>${desc ? `<p>${desc}</p>` : ''}</div><div>${right}</div></div>`;
  }
  function renderPhase(p) {
    switch (p.phase) {
      case 'friction': return steps(p) + renderFriction(p);
      case 'maintenance': return steps(p) + renderMaintenance(p);
      case 'opportunity': return steps(p) + renderOpportunity(p);
      case 'action': return steps(p) + renderAction(p);
      case 'report': return steps(p) + renderReport(p);
      case 'interlude': return renderInterlude(p);
      case 'summer': return renderSummer(p);
      case 'done': return renderDone(p);
    }
    return '';
  }

  // ----- Friction -----
  function renderFriction(p) {
    const c = p.friction ? E.card(game, p.friction) : null;
    const good = c && Object.keys(c.gain || {}).length > 0;
    return head('Phase 2 · Friction', 'Life happens', 'Draw one event. It cannot be declined — campus life is not optional.') + `
      <div class="flip-wrap">
        <div class="flip ${c && !ui.justDrew ? 'done' : ''}" ${c ? '' : 'data-a="draw"'} role="button" tabindex="0" aria-label="Draw a friction card">
          <div class="inner">
            <div class="face back"><div class="emb"><div>🎲</div>LIFE HAPPENS<br><small style="font-size:.8rem;color:#c9a46b">Semester ${E.semester(game)}</small></div></div>
            <div class="face front">${c ? `
              <div class="art" ${bgArt(c.art)}></div>
              <div class="body">
                <div class="fric-tag ${good ? 'good' : 'bad'}">${good ? 'A good day' : 'A setback'} · ${esc(c.category)}</div>
                <h3>${esc(c.name)}</h3>
                <div class="flv" style="font-family:var(--serif);font-style:italic;color:var(--muted);font-size:.86rem">${esc(c.flavor)}</div>
                ${pills(c.cost, c.gain)}
              </div>` : ''}</div>
          </div>
        </div>
        ${c ? `<button class="btn primary big" data-a="after-friction">Continue →</button>` : `<div class="deck-hint">Tap the card to draw</div>`}
      </div>`;
  }

  // ----- Maintenance -----
  function renderMaintenance(p) {
    if (!ui.keep || ui.keep.owner !== `${game.turn}-${p.id}`) ui.keep = { owner: `${game.turn}-${p.id}`, ids: [...p.network] };
    const q = E.maintenanceQuote(game, ui.keep.ids);
    return head('Phase 3 · Maintenance', 'Your people', `Spend time on the friends you want to keep. Anyone you skip drifts away and goes back to the pool — you would have to meet them all over again.`) + `
      <div class="friends">${p.network.map(id => {
        const f = E.card(game, id); const keep = ui.keep.ids.includes(id); const first = !p.bonusClaimed.includes(id);
        return `<button class="friend ${keep ? 'keep' : ''}" data-a="keep" data-id="${id}">
          <div class="art" ${bgArt(f.art)}><span class="state">${keep ? '♥ Keeping' : 'Letting go'}</span></div>
          <div class="body"><b>${esc(f.name)}</b><span style="font-size:.78rem;color:var(--muted)">${esc(f.passive)}</span>
            ${pills(f.cost, f.recurring)}
            ${first && Object.keys(f.bonus).length ? `<div style="font-size:.74rem;color:var(--career)">First meet-up bonus:</div>${pills({}, f.bonus)}` : ''}
          </div></button>`;
      }).join('')}</div>
      <div class="quote-bar">
        <div><div style="font-size:.75rem;color:var(--muted);margin-bottom:4px">Keeping ${ui.keep.ids.length} of ${p.network.length}</div>${pills(q.cost, q.gain)}${q.reason ? `<div style="color:#ff9d9d;font-size:.8rem;margin-top:4px">${esc(q.reason)}</div>` : ''}</div>
        <button class="btn primary" data-a="maintain" ${q.ok ? '' : 'disabled'}>Confirm →</button>
      </div>`;
  }

  // ----- Opportunity -----
  function renderOpportunity(p) {
    const o = E.opportunities(game, p);
    const spoPreview = game.pack.interns.filter(c => c.spo);
    const tabs = [['projects', 'Projects', o.projects.length], ['por', 'Positions (POR)', o.por.length], ['interns', 'Internships', o.interns.length]];
    let body = '';
    if (ui.tab === 'projects') body = `<div class="grid">${o.projects.map(c => oppCard(p, c)).join('') || empty('No projects open this semester.')}</div>`;
    if (ui.tab === 'interns') body = `<div class="grid">${o.interns.map(c => oppCard(p, c)).join('') || empty('Off-campus internships open from Semester 3.')}</div>
      <h4 style="margin:24px 0 10px;color:var(--muted);font-size:.75rem;letter-spacing:.14em;text-transform:uppercase">${esc(game.pack.campus.placementOffice)} internships — open only at the Interlude (Turn 5). Plan for them now.</h4>
      <div class="grid">${spoPreview.map(c => oppCard(p, c, { preview: true })).join('')}</div>`;
    if (ui.tab === 'por') body = renderLadders(p);
    return head('Phase 4 · Opportunity', 'Build your resume', 'Draft projects, positions and internships with Time Blocks. Each card pays out immediately.', `<button class="btn primary" data-a="to-action">Head to campus →</button>`) + `
      <div class="blocks-big" style="margin-bottom:14px"><span class="n" data-stat="Time">${p.blocks}</span><span>Time Blocks left for opportunities and campus</span></div>
      <div class="tabs">${tabs.map(([k, l, n]) => `<button class="${ui.tab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${l}<span class="n">${n}</span></button>`).join('')}</div>${body}`;
  }
  const empty = msg => `<div style="color:var(--muted);padding:20px">${msg}</div>`;
  function oppCard(p, c, { preview = false } = {}) {
    const chk = preview ? { ok: false, reason: 'Opens at the Interlude', reqs: E.checkReqs(game, p, c.req) } : E.canDraft(game, c.id, p);
    const owned = p.cards.includes(c.id);
    const sub = c.kind === 'intern' ? `${c.category} internship` : c.category;
    return `<div class="card ${owned ? 'owned' : chk.ok ? '' : 'locked'}">
      <div class="art">${img(c.art, c.kind === 'intern' ? '💼' : '🛠️')}<span class="badge">${esc(sub)}</span></div>
      <div class="body">
        <div class="nm">${esc(c.name)}${c.semStart ? `<small>Sem ${c.semStart}–${c.semEnd}</small>` : ''}</div>
        ${pills(c.cost, c.gain)}
        ${reqPills(chk.reqs || E.checkReqs(game, p, c.req || []))}
        ${!owned && !chk.ok ? `<div class="warn">${esc(chk.reason)}</div>` : ''}
        <div class="act">${owned ? '' : `<button class="btn ${chk.ok ? 'primary' : ''}" data-a="draft" data-id="${c.id}" ${chk.ok ? '' : 'disabled'}>${c.kind === 'project' ? 'Start project' : 'Apply'}</button>`}</div>
      </div></div>`;
  }
  function renderLadders(p) {
    const sem = E.semester(game);
    const tracks = {};
    for (const c of game.pack.por) { const k = c.ladder || c.track; (tracks[k] = tracks[k] || []).push(c); }
    let list = Object.entries(tracks).map(([k, cards]) => ({ k, cards: cards.sort((a, b) => a.tier - b.tier), held: cards.filter(c => p.cards.includes(c.id)).length, open: cards.some(c => sem >= c.semStart && sem <= c.semEnd && E.canDraft(game, c.id, p).ok) }));
    list.sort((a, b) => (b.held - a.held) || (b.open - a.open));
    if (ui.porFilter === 'reachable') list = list.filter(t => t.held || t.open);
    return `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
        <span style="color:var(--muted);font-size:.85rem">Each club is a four-rung ladder. You need the rung below to climb — and each rung only opens in its semesters.</span>
        <div class="seg"><button class="${ui.porFilter === 'reachable' ? 'on' : ''}" data-a="porf" data-v="reachable">What I can do now</button><button class="${ui.porFilter === 'all' ? 'on' : ''}" data-a="porf" data-v="all">All 15 clubs</button></div>
      </div>
      <div class="ladders">${list.map(t => `
        <div class="ladder"><h5>${esc(t.cards[0].trackName)} <small>${t.held}/4</small></h5>
          <div class="rungs">${t.cards.map(c => {
            const held = p.cards.includes(c.id); const inWin = sem >= c.semStart && sem <= c.semEnd;
            const chk = !held && inWin ? E.canDraft(game, c.id, p) : null;
            const cls = held ? 'held' : chk && chk.ok ? 'open' : sem < c.semStart ? 'future' : '';
            const status = held ? '<span style="color:var(--health)">✓ Held</span>' : chk ? (chk.ok ? `<button data-a="draft" data-id="${c.id}">Take</button>` : `<span class="why">${esc(chk.reason)}</span>`) : sem < c.semStart ? `<span class="c">Sem ${c.semStart}–${c.semEnd}</span>` : '<span class="why">Missed</span>';
            return `<div class="rung ${cls}"><b>${esc(c.name)}${c.ladderName && c.trackName !== c.ladderName ? `<br><small style="font-weight:400;color:var(--muted)">${esc(c.trackName.split(" — ")[0])}</small>` : ""}</b><span class="c">⏱${c.cost.Time || 0} · +${c.cost.Stress || 0}😰${c.cost.Social ? ` · −${c.cost.Social}🤝` : ''}</span><span class="c" style="color:var(--career)">+${c.gain.POR || 0} POR${c.gain.Product ? ` +${c.gain.Product} Prod` : ''}</span>${status}</div>`;
          }).join('')}</div>
        </div>`).join('') || empty('No positions are reachable right now. Volunteer roles open in Semesters 1–2; switch to "All 15 clubs" to plan ahead.')}</div>`;
  }

  // ----- Action -----
  function renderAction(p) {
    const sem = E.semester(game); const zones = game.pack.zones;
    const all = game.pack.locations;
    const byZone = {};
    for (const l of all) (byZone[l.zone] = byZone[l.zone] || []).push(l);
    return head('Phase 5 · Action', 'Spend your semester', 'Visit places on campus. Going back to the same place again and again is how you meet people.',
      `<button class="btn primary" data-a="end-sem">End semester ▶</button>`) + `
      <div class="blocks-big" style="margin-bottom:16px"><span class="n">${p.blocks}</span><div class="blocks" style="flex:1">${Array.from({ length: game.pack.rules.timeBlocksPerTurn }, (_, i) => `<i class="${i >= p.blocks ? 'spent' : ''}"></i>`).join('')}</div></div>
      ${planBar(p, game.current)}
      <div class="zones">${Object.entries(byZone).map(([z, locs]) => `
        <div class="zone" style="--zc:${zones[z]?.color || '#888'}"><h5>${zones[z]?.icon || '📍'} ${esc(z)}</h5>
          <div class="locs">${locs.sort((a, b) => a.unlock - b.unlock).map(l => locTile(p, l, sem, zones[z]?.color)).join('')}</div>
        </div>`).join('')}</div>`;
  }
  function locTile(p, l, sem, zc) {
    const chk = E.canVisit(game, l.id, p);
    const v = p.visitsThisTurn[l.id] || 0;
    const fr = game.pack.friends.filter(f => f.trigger === l.id && !p.network.includes(f.id));
    const hint = fr.map(f => sem < f.semStart ? `👥 ${esc(f.name)} (from Sem ${f.semStart})` : `👥 ${p.visits[l.id] || 0}/${f.visits} → ${esc(f.name)}`).join('<br>');
    return `<button class="loc" style="--zc:${zc}" data-a="visit" data-id="${l.id}" ${chk.ok ? '' : 'disabled'} title="${esc(l.flavor)}">
      <div class="art">${img(l.art, l.icon)}<span class="t">⏱${l.cost.Time}</span>${v ? `<span class="v">×${v}</span>` : ''}</div>
      <div class="inf"><b>${esc(l.name)}</b>${pills({ ...l.cost, Time: 0 }, l.gain)}${hint ? `<span class="friendhint">${hint}</span>` : ''}${chk.ok ? '' : `<span class="why">${esc(chk.reason)}</span>`}</div>
    </button>`;
  }

  // ----- Report -----
  const REMARK = { 10: 'Department rank material. Professors know your name.', 9: 'Excellent. The curve bent in your favour.', 8: 'Very good. Solid, steady work.', 7: 'Good — but the curve was cruel.', 6: 'Satisfactory. You survived.', 5: 'Barely scraped through.', 4: 'Academic warning. The semester got away from you.' };
  function renderReport(p) {
    const r = p.spi[p.spi.length - 1]; const animate = ui.reportAnim !== `${game.turn}-${p.id}`;
    const nextLbl = nextLabel();
    return `
      <div class="report">
        <h2>${esc(game.pack.campus.name)}</h2>
        <div class="inst">Grade Card · Semester ${r.semester} · ${esc(p.name)}</div>
        <table><tr><th>Study points earned</th><td>${r.study}</td></tr>${r.raw != null && E.curveActive(game) ? `<tr><th>Grade before the curve</th><td>${r.raw.toFixed(2)}</td></tr><tr><th>Relative grading</th><td>${r.curve == null ? 'Released when the whole batch has finished' : r.curve > 0 ? `▲ +1 (batch average ${r.mean} study)` : r.curve < 0 ? `▼ −1 (batch average ${r.mean} study)` : `No change (batch average ${r.mean} study)`}</td></tr>` : ''}<tr><th>Semester Performance Index</th><td><b>${r.spi.toFixed(2)}</b></td></tr><tr><th>Cumulative Performance Index</th><td><b>${p.cpi.toFixed(2)}</b></td></tr>${p.lockedCPI != null ? `<tr><th>Locked placement CPI</th><td>${p.lockedCPI.toFixed(2)}</td></tr>` : ''}</table>
        <div class="grade ${animate ? '' : 'in'}" id="grade">${r.spi.toFixed(1)}</div>
        <div class="remark" id="remark">${animate ? '' : REMARK[r.spi]}</div>
        <div class="cpis">${p.spi.map(s => `<span>S${s.semester}: ${s.spi}</span>`).join('')}</div>
      </div>
      <div style="text-align:center;margin-top:22px"><button class="btn primary big" data-a="end-player">${nextLbl}</button></div>`;
  }

  // ----- Interlude -----
  function renderInterlude(p) {
    const opts = E.interludeOptions(game, p);
    return head('Turn 5 · The Interlude', 'The internship portal is open', 'Choose one internship you qualify for — or skip the drive and rest.') + `
      <div class="portal">
        <div class="pbar"><b>${esc(game.pack.campus.placementOffice)} Internship Portal</b><span class="url">portal.${esc(game.pack.id)}.ac.in/intern-drive</span><span>👤 ${esc(p.name)} · CPI ${p.cpi.toFixed(2)}</span></div>
        <div class="inner">
          <h3>Open positions</h3>
          <div class="note">Your profile: CPI ${p.cpi.toFixed(2)} · Algo ${p.resume.Algo} · Research ${p.resume.Research} · Product ${p.resume.Product} · POR ${p.resume.POR}</div>
          <div class="jobs">${opts.map(({ card: c, check }) => `
            <div class="job ${check.ok ? '' : 'no'}">
              <div class="logo" ${bgArt(c.art)}></div>
              <div><b>${esc(c.name)}</b>${reqPills(check.reqs || E.checkReqs(game, p, c.req))}<div style="margin-top:4px">${pills(c.cost, c.gain)}</div>${!check.ok ? `<div style="color:#b3261e;font-size:.78rem;margin-top:4px">${esc(check.reason)}</div>` : ''}</div>
              <button class="btn" data-a="interlude" data-id="${c.id}" ${check.ok ? '' : 'disabled'}>Accept</button>
            </div>`).join('')}</div>
          <div style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px;border:1px dashed #ccd;border-radius:10px">
            <div><b>Skip the drive and rest</b><div class="note" style="margin:0">+5 Health, −5 Stress. No internship card.</div></div>
            <button class="btn" style="background:#556;color:#fff" data-a="interlude" data-id="rest">Rest instead</button>
          </div>
        </div>
      </div>`;
  }

  // ----- Summer -----
  function renderSummer(p) {
    const opts = E.summerOptions(game, p);
    return head('Turn 8 · The Summer Divide', 'Choose your adventure', 'Pick exactly one path. Your CPI is locked for placements at the end of this summer.') + `
      <div class="paths">${opts.map(o => `
        <div class="path ${o.ok ? '' : 'no'}">
          <div class="ic">${o.option.icon}</div><h3>${esc(o.option.name)}</h3><p>${esc(o.option.desc)}</p>
          ${pills(...Object.values(effectSplit(o.option.effect)))}
          ${o.ok ? '' : `<div class="warn" style="font-size:.8rem;color:#ff9d9d">${esc(o.reason)}</div>`}
          <button class="btn ${o.ok ? 'primary' : ''}" data-a="summer" data-id="${o.option.id}" ${o.ok ? '' : 'disabled'}>Choose</button>
        </div>`).join('')}</div>
      <p style="text-align:center;color:var(--muted);margin-top:18px">Current CPI: <b style="color:var(--career)">${p.cpi.toFixed(2)}</b> — this becomes your placement CPI.</p>`;
  }
  function effectSplit(e) {
    const cost = {}, gain = {};
    for (const [k, v] of Object.entries(e)) { if (k === 'Stress') { if (v > 0) cost.Stress = v; else gain.Stress = -v; } else if (v >= 0) gain[k] = v; else cost[k] = -v; }
    return { cost, gain };
  }

  function renderDone(p) {
    const t = E.turnInfo(game);
    const nextLbl = nextLabel();
    let msg = '';
    if (t.type === 'interlude') {
      const c = p.interlude !== 'rest' ? E.card(game, p.interlude) : null;
      msg = c ? `<div style="font-size:3rem">📨</div><h2>Offer accepted: ${esc(c.name)}</h2><p>You'll carry this internship into the Summer and the Placement Drive.</p>`
        : `<div style="font-size:3rem">😴</div><h2>You sat this one out</h2><p>Rested and recovered. No internship card this year.</p>`;
    } else {
      const o = game.pack.rules.summer.find(s => s.id === p.summer);
      msg = `<div style="font-size:3rem">${o.icon}</div><h2>${esc(o.name)}</h2>
        <div class="report" style="margin-top:16px;text-align:left"><h2>Notice · ${esc(game.pack.campus.placementOffice)}</h2><div class="inst">To: ${esc(p.name)}</div>
        <p>Your CPI for the upcoming Placement Drive has been <b>locked at ${p.lockedCPI.toFixed(2)}</b>.</p>
        <p>Semester 7 is your <b>last chance</b> to build your resume. Use its ${game.pack.rules.timeBlocksPerTurn} Time Blocks wisely.</p></div>`;
    }
    return `<div style="max-width:720px;margin:30px auto;text-align:center">${msg}<div style="margin-top:22px"><button class="btn primary big" data-a="end-player">${nextLbl}</button></div></div>`;
  }

  // ================= PLACEMENT =================
  function renderPlacement() {
    const p = game.players[ui.placeIdx];
    const pl = p.placement; const last = ui.placeIdx === game.players.length - 1;
    return `<div class="placement">
      ${head(`Turn 10 · ${esc(game.pack.campus.placementOffice)} Placement Drive`, 'The verdict', 'Every company checks its full list of requirements against your locked CPI and resume. You get the best offer you fully qualify for.')}
      <div class="place-head"><span class="av">${p.avatar}</span><div><h2 style="margin:0;font-family:var(--serif)">${esc(p.name)}${p.bot ? ` <span class="pill career">🤖 ${Bots.PERSONALITIES[p.bot.personality].label}</span>` : ''}</h2>
        <div class="pills" style="margin-top:6px"><span class="pill career">🔒 CPI ${p.lockedCPI.toFixed(2)}</span>${E.RESUME.map(k => `<span class="pill career">${META[k].i} ${k} ${p.resume[k]}</span>`).join('')}</div></div></div>
      <div class="companies">${pl.results.map((r, i) => `
        <div class="company ${pl.offer && pl.offer.id === r.company.id ? 'win-later' : ''}" data-i="${i}">
          <div><b>${esc(r.company.name)}</b><div style="font-size:.78rem;color:var(--muted)">${esc(r.company.ctc)}</div></div>
          <div><div class="mbar"><i data-w="${Math.round(r.match * 100)}"></i></div><div class="reqs">${reqPills(r.reqs)}</div></div>
          <div class="pct">${Math.round(r.match * 100)}%</div>
        </div>`).join('')}</div>
      <div class="offer-letter ${pl.offer ? '' : 'none'}" id="offer">
        ${pl.offer ? `<div style="letter-spacing:.2em;text-transform:uppercase;font-size:.8rem;color:#7a6650">Letter of Offer</div><h2 style="margin:6px 0">${esc(pl.offer.name)}</h2><p>Dear ${esc(p.name)}, we are delighted to offer you a full-time role.</p><div class="ctc">₹ ${esc(pl.offer.ctc)}</div><p style="font-style:italic;color:#7a6650">A signature on a page, a massive exhale, the closing of a chapter.</p>`
        : `<h2 style="margin:0 0 8px">No offer this time</h2><p style="color:var(--muted)">You didn't fully meet any company's requirements. Look at the bars above: they show how close you came, and what was missing.</p>`}
      </div>
      <div style="text-align:center;margin-top:22px"><button class="btn primary big hidden" id="place-next" data-a="place-next">${last ? 'On to the final semester →' : `Next: ${esc(game.players[ui.placeIdx + 1].name)} →`}</button></div>
    </div>`;
  }
  function animatePlacement() {
    const key = `${game.turn}-${ui.placeIdx}`; const rows = [...app.querySelectorAll('.company')];
    const p = game.players[ui.placeIdx];
    if (ui.placeAnim === key) { rows.forEach(r => { r.classList.add('in'); const i = r.querySelector('.mbar i'); i.style.width = i.dataset.w + '%'; if (r.classList.contains('win-later')) r.classList.add('win'); }); app.querySelector('#offer').classList.add('in'); app.querySelector('#place-next').classList.remove('hidden'); return; }
    ui.placeAnim = key; S.setMood('urgent');
    rows.forEach((r, i) => setTimeout(() => { r.classList.add('in'); S.play('deal'); setTimeout(() => { const b = r.querySelector('.mbar i'); b.style.width = b.dataset.w + '%'; }, 120); }, 400 + i * 420));
    const t = 400 + rows.length * 420 + 600;
    setTimeout(() => S.play('drumroll', 1.8), t);
    setTimeout(() => {
      const offer = app.querySelector('#offer'); if (!offer || ui.placeAnim !== key) return;   // the player already moved on
      const win = app.querySelector('.company.win-later'); if (win) win.classList.add('win');
      offer.classList.add('in');
      if (p.placement.offer) { S.play('fanfare'); FX.confetti(140); } else S.play('sad');
      app.querySelector('#place-next').classList.remove('hidden');
    }, t + 1900);
  }

  // ================= CONVOCATION =================
  function renderConvocation() {
    const res = game.result; const winners = res.winners;
    const mode = res.mode;
    const lede = mode === 'ctc'
      ? (winners.length ? `Highest offer wins: ${winners.map(i => esc(game.players[i].name)).join(' & ')}.` : 'No one received an offer — no winner this time.')
      : (winners.length === game.players.length ? 'Everyone lived close to their manifesto. Everyone wins.' : winners.length ? `${winners.map(i => esc(game.players[i].name)).join(', ')} lived close to the life they wrote down.` : 'No one quite became who they set out to be. That is worth talking about.');
    return `<div class="convo">
      <div style="text-align:center;color:var(--accent);letter-spacing:.3em;text-transform:uppercase;font-size:.8rem">Convocation</div>
      <h1>Who did you become?</h1>
      <p class="lede">${lede} Compare what you wrote four years ago with what actually happened — the game never told you the "right" way to spend these years. It just made every trade-off visible.</p>
      <div class="results">${game.players.map(p => resultCard(p, winners.includes(p.id))).join('')}</div>
      <div class="footer-actions" style="justify-content:center">
        <button class="btn" data-a="export">⬇ Save summary</button>
        <button class="btn primary big" data-a="new">Play again</button>
        <button class="btn ghost" data-a="title">Title screen</button>
      </div>
    </div>`;
  }
  function resultCard(p, won) {
    const f = p.final; const offer = p.placement?.offer;
    const cpiSeries = p.spi.map(s => s.spi); const stressSeries = p.history.map(h => h.stats.Stress);
    return `<div class="result ${won ? 'won' : ''}" style="border-top:5px solid ${p.color}">
      ${won ? '<div class="crown">👑</div>' : ''}
      <div class="head"><span class="av">${p.avatar}</span><div><b style="font-size:1.15rem">${esc(p.name)}</b>${p.bot ? ` <span class="pill career">🤖 ${Bots.PERSONALITIES[p.bot.personality].label}</span>` : ''}<div style="color:var(--muted);font-size:.85rem">${offer ? `${esc(offer.name)} · ₹${esc(offer.ctc)}` : 'No placement offer'}</div></div></div>
      ${f ? `<div style="display:flex;align-items:baseline;gap:10px"><span class="score">${Math.round(f.total * 100)}%</span><span style="color:var(--muted)">close to the manifesto${f.lived ? ' — lived it ✨' : ''}</span></div>` : ''}
      ${p.manifesto?.vision ? `<div class="vision">"${esc(p.manifesto.vision)}"</div>` : ''}
      ${f ? `<div class="mrow" style="color:var(--dim);font-size:.7rem;text-transform:uppercase;letter-spacing:.1em"><span>Wanted</span><span>Became</span><span></span></div>${f.rows.map(r => `<div class="mrow"><span class="w">${esc(r.label)}: ${esc(r.wanted)}</span><span>${esc(r.actual)}</span><span class="${r.score >= .99 ? 'ok' : r.score >= .5 ? 'meh' : 'no'}">${r.score >= .99 ? '✓' : Math.round(r.score * 100) + '%'}</span></div>`).join('')}` : ''}
      <div style="margin-top:12px;font-size:.72rem;color:var(--muted);display:flex;gap:14px"><span style="color:var(--career)">━ SPI each semester</span><span style="color:var(--stress)">━ Stress each turn</span></div>
      <svg class="journey" viewBox="0 0 300 120" preserveAspectRatio="none">
        ${line(cpiSeries, 4, 10, 'var(--career)')}${line(stressSeries, 0, 10, 'var(--stress)')}
      </svg>
      <div class="pills">${E.RESUME.map(k => `<span class="pill career">${k} ${p.resume[k]}</span>`).join('')}<span class="pill gain">Friends ${p.network.length}</span><span class="pill gain">Health ${p.stats.Health}</span><span class="pill cost">Stress ${p.stats.Stress}</span></div>
    </div>`;
  }
  function line(vals, min, max, color) {
    if (vals.length < 2) return '';
    const pts = vals.map((v, i) => `${8 + i * 284 / (vals.length - 1)},${112 - (v - min) / (max - min) * 104}`).join(' ');
    return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
  }

  // ================= POST-RENDER HOOKS =================
  function postRender() {
    if (!game) return;
    if (game.stage === 'placement') return animatePlacement();
    if (game.stage === 'gameover') {
      if (ui.convoAnim !== true) { ui.convoAnim = true; S.setMood('nostalgic'); S.play('bell'); if (game.result.winners.length) setTimeout(() => FX.confetti(160), 400); }
      return;
    }
    const p = E.current(game);
    if (p.phase === 'friction' && ui.justDrew) {
      ui.justDrew = false;
      requestAnimationFrame(() => setTimeout(() => { app.querySelector('.flip')?.classList.add('done'); S.play('flip'); }, 60));
    }
    if (p.phase === 'report' && ui.reportAnim !== `${game.turn}-${p.id}`) {
      ui.reportAnim = `${game.turn}-${p.id}`;
      const r = p.spi[p.spi.length - 1];
      S.play('page'); setTimeout(() => S.play('drumroll', 1.4), 500);
      setTimeout(() => {
        app.querySelector('#grade')?.classList.add('in'); S.play('stamp'); FX.shake(app, .5);
        const rm = app.querySelector('#remark'); if (rm) rm.textContent = REMARK[r.spi];
        setTimeout(() => { if (r.spi >= 9) { S.play('fanfare'); FX.confetti(70); } else if (r.spi <= 5) S.play('sad'); }, 300);
      }, 2000);
    }
  }

  // ================= MODALS =================
  function modal(html, { onClose } = {}) {
    const o = document.createElement('div'); o.className = 'overlay'; o.innerHTML = `<div class="modal">${html}</div>`;
    o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-close]')) { o.remove(); onClose && onClose(); } });
    document.body.appendChild(o); return o;
  }
  function showNewFriend(f) {
    S.play('friend'); FX.confetti(40);
    modal(`<div class="newfriend"><div class="art" ${bgArt(f.art)}></div><div style="color:var(--social);letter-spacing:.2em;text-transform:uppercase;font-size:.75rem">New connection</div><h2 style="margin:6px 0">${esc(f.name)}</h2><p class="vision">"${esc(f.flavor)}"</p><p style="color:var(--muted)">${esc(f.passive)}</p>
      <div style="display:flex;flex-direction:column;align-items:center;gap:6px;margin:10px 0"><small style="color:var(--muted)">Every turn you keep them (1 Time Block${f.cost.Money ? ', ' + f.cost.Money + ' Money' : ''}${f.cost.Stress ? ', +' + f.cost.Stress + ' Stress' : ''}):</small>${pills({}, f.recurring)}${Object.keys(f.bonus).length ? `<small style="color:var(--career)">First meet-up bonus:</small>${pills({}, f.bonus)}` : ''}</div>
      <button class="btn primary" data-close>Nice!</button></div>`);
  }
  function showHelp() {
    const pk = pack(); const r = pk.rules;
    modal(`<h2>How to play</h2>
      <p>You live ${r.turns.length} turns of undergraduate life at ${esc(pk.campus.name)}, from Orientation to Convocation. Every academic turn you get <b>${r.timeBlocksPerTurn} Time Blocks</b>. Spend them on Health, Stress, Social, Money and Study, while quietly building a resume for the Placement Drive.</p>
      <h3>Each academic turn</h3><ol>
        <li><b>Narrative</b>: the semester's mood, read aloud.</li>
        <li><b>Friction</b>: draw one random life event. You can't decline it.</li>
        <li><b>Friends</b>: spend 1 block per friend to keep them. Skip one and they drift away.</li>
        <li><b>Opportunities</b>: draft Projects, Positions of Responsibility and off-campus Internships.</li>
        <li><b>Campus</b>: visit locations. Repeat visits unlock friends.</li>
        <li><b>Report card</b>: Study converts to SPI, and CPI is the running average.</li></ol>
      <h3>Hard rules</h3><ul>
        <li><b>Burnout Rule</b>: you can never take an action that pushes Stress above 10. Rest first.</li>
        <li><b>Debt Cascade</b>: if Health, Money or Social would drop below 0, the shortfall becomes Stress.</li>
        <li>SPI scale: ${r.spiScale.map(s => `${s.min}+ → ${s.spi}`).join(' · ')}.</li>
        <li><b>Relative grading</b> (house rule, on by default with 2+ players): when the whole batch has finished the semester, a full grade band (${(r.curve || { band: 14 }).band} Study) above the batch average lifts your SPI by 1, and a band below drops it by 1. The Curve panel shows where you stand while you play.</li></ul>
      <h3>Special turns</h3><ul>
        <li><b>Turn 5 Interlude</b>: take one ${esc(pk.campus.placementOffice)} internship you qualify for, or rest.</li>
        <li><b>Turn 8 Summer</b>: intern, do a summer project or go home. Your CPI locks for placements.</li>
        <li><b>Turn 10 Placement</b>: you get the highest-paying company whose requirements you fully meet.</li></ul>
      <h3>Winning</h3><p>Before the game, each player writes a manifesto. At Convocation, everyone who lived close to theirs wins. All of you can win, or none of you. Or play "Highest offer" mode.</p>
      <div style="text-align:right"><button class="btn primary" data-close>Got it</button></div>`);
  }
  function showMenu() {
    const o = modal(`<h2>Menu</h2><p style="color:var(--muted)">Your game is saved automatically after every move.</p>
      <div style="display:flex;flex-direction:column;gap:10px">
        <button class="btn" data-close>Resume</button>
        <button class="btn ghost" data-a="title" data-close>Save & exit to title</button>
      </div>`);
  }
  function confirmModal(msg, yes) {
    const o = modal(`<h2>Are you sure?</h2><p>${msg}</p><div style="display:flex;gap:10px;justify-content:flex-end"><button class="btn ghost" data-close>Go back</button><button class="btn primary" id="yes">Yes, continue</button></div>`);
    o.querySelector('#yes').addEventListener('click', () => { o.remove(); yes(); });
  }

  function startGame() {
    const s = ui.setup; const pk = PACKS[s.packId];
    const defs = s.players.slice(0, s.n).map(p => p.kind === 'bot' ? Bots.makeBot(pk, p.personality) : { name: p.name.trim(), avatar: p.avatar, color: p.color, manifesto: p.manifesto });
    game = E.createGame(pk, defs, { winMode: s.winMode, exclusiveCards: s.exclusive, flow: s.together ? 'together' : 'classic', relativeGrading: s.curve !== false });
    ui.screen = 'game'; ui.revealed = null; ui.reportAnim = null; ui.placeAnim = null; ui.convoAnim = false; ui.botDone = false; ui.botFeed = { key: null, items: [] };
    save(); render();
  }

  // ================= BOT TURNS =================
  const BOT_DELAY = { watch: 750, fast: 170, instant: 0 };
  ui.botSpeed = localStorage.getItem('campusSim.botSpeed') || 'watch';
  ui.botFeed = { key: null, items: [] };
  const feedKey = () => `${game.turn}-${game.current}`;
  const FEED_ICON = { friction: '🎲', friends: '🤝', draft: '📝', visit: '📍', report: '📜', interlude: '💼', summer: '☀️', phase: '➡️' };
  function deltaPills(deltas = []) {
    return deltas.length ? `<div class="pills">${deltas.map(d => { const bad = d.key === 'Stress' ? d.amount > 0 : d.amount < 0; const cls = CAREER.includes(d.key) || d.key === 'Projects' || d.key === 'Internships' ? 'career' : d.key === 'Study' ? 'study' : bad ? 'cost' : 'gain'; return `<span class="pill ${cls}">${d.amount > 0 ? '+' : '−'}${Math.abs(d.amount)} ${d.key}</span>`; }).join('')}</div>` : '';
  }
  function renderBotTurn(p) {
    const pers = Bots.PERSONALITIES[p.bot.personality]; const tgt = E.card(game, p.bot.target);
    const items = ui.botFeed.key === feedKey() ? ui.botFeed.items : [];
    const t = E.turnInfo(game);
    const speed = `<div class="seg">${[['watch', '▶ Watch'], ['fast', '⏩ Fast'], ['instant', '⏭ Instant']].map(([k, l]) => `<button class="${ui.botSpeed === k ? 'on' : ''}" data-a="bot-speed" data-v="${k}">${l}</button>`).join('')}</div>`;
    const main = head(`🤖 AI student · ${pers.label}`, `${esc(p.name)}'s ${t.type === 'academic' ? 'semester' : 'turn'}`, `Aiming for <b>${esc(tgt ? tgt.name : 'any offer')}</b>. ${esc(pers.vision)}`, speed) + `
      <div class="feed">${items.map((it, i) => `<div class="feed-item ${i === items.length - 1 ? 'new' : ''}">
        ${it.art ? `<div class="fart" ${bgArt(it.art)}></div>` : `<div class="fart">${it.icon}</div>`}
        <div><div>${it.icon} ${esc(it.text)}</div>${deltaPills(it.deltas)}</div></div>`).join('')}
        ${ui.botDone ? '' : `<div class="feed-item thinking"><div class="fart">🤔</div><div>${esc(p.name)} is thinking<span class="dots"><i>.</i><i>.</i><i>.</i></span></div></div>`}
      </div>
      ${ui.botDone ? `<div style="text-align:center;margin-top:18px"><button class="btn primary big" data-a="bot-continue">${nextLabel()}</button></div>` : `<div style="text-align:right;margin-top:12px"><button class="btn ghost" data-a="bot-skip">Skip to end of ${esc(p.name)}'s turn ⏭</button></div>`}`;
    renderShell(main);
    const feed = app.querySelector('.main'); if (feed) feed.scrollTop = feed.scrollHeight;
    if (!ui.botDone) scheduleBot();
  }
  function scheduleBot() {
    if (ui.botTimer || ui.botDone) return;
    if (ui.botSpeed === 'instant') { ui.botTimer = -1; queueMicrotask(() => botTick(true)); return; } // timers are throttled in background tabs
    ui.botTimer = setTimeout(() => botTick(false), BOT_DELAY[ui.botSpeed] ?? 750);
  }
  function botTick(allTheWay) {
    ui.botTimer = null;
    if (!game || ui.screen !== 'game' || game.stage !== 'player' || !E.current(game).bot) return;
    const p = E.current(game);
    if (ui.botFeed.key !== feedKey()) ui.botFeed = { key: feedKey(), items: [] };
    let last = null, guard = 0;
    while (guard++ < 300) {
      const st = Bots.step(game);
      if (st.text) {
        let text = `${p.name} ${st.text}`;
        if (st.res && st.res.newFriends && st.res.newFriends.length) text += ` — and met ${st.res.newFriends.map(f => f.name).join(', ')}!`;
        ui.botFeed.items.push({ icon: FEED_ICON[st.kind] || '•', text, deltas: st.res && st.res.deltas, art: st.card && st.card.art });
      }
      if (st.done) { ui.botDone = true; break; }
      if (st.text && !allTheWay) { last = st; break; }
    }
    save(); render();
    if (last && ui.botSpeed === 'watch') {
      feedback(last.res);
      if (last.kind === 'friction') S.play('flip');
      if (last.res && last.res.newFriends && last.res.newFriends.length) S.play('friend');
      if (last.kind === 'report') S.play('stamp');
    } else if (last) S.play('deal');
    if (ui.botDone && ui.botSpeed === 'instant') { queueMicrotask(() => { if (ui.botDone && game && E.current(game) === p && game.stage === 'player') A['bot-continue'](); }); return; }
    if (ui.botDone && ui.botSpeed === 'fast') setTimeout(() => { if (ui.botDone && game && E.current(game) === p && game.stage === 'player') A['bot-continue'](); }, ui.botSpeed === 'fast' ? 1100 : 300);
  }
  function nextLabel() {
    const nxt = game.players[game.current + 1];
    if (!nxt) return 'End turn →';
    return nxt.bot ? `Next: ${esc(nxt.name)} 🤖 →` : game.players.filter(x => !x.bot).length > 1 ? `Pass to ${esc(nxt.name)} →` : `Next: ${esc(nxt.name)} →`;
  }
  function peek(i) {
    const p = game.players[i];
    const f = p.bot ? Bots.PERSONALITIES[p.bot.personality] : null;
    modal(`<div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">${p.avatar} ${esc(p.name)} ${f ? `<span class="pill career">🤖 ${f.label}</span>` : ''}</h2><button class="btn ghost" data-close>Close</button></div>
      ${p.bot ? `<p class="vision">Aiming for ${esc((E.card(game, p.bot.target) || {}).name || 'any offer')}</p>` : ''}<div class="peek">${dashboard(p)}</div>`);
  }

  // ================= TOGETHER MODE (everyone plays each phase at once) =================
  const CHATTER = {
    topper: { Academic: ['Library till closing. Again.', "The curve won't bend itself.", 'Front row, as always.', 'Office hours > everything.'], Hostel: ['Power nap. Strictly 20 minutes.', 'Lights out at 1. Okay, 2.'], Social: ['Fine. ONE coffee.', "Is this… fun? I think it's fun."], Health: ['A walk is thinking time.'], Career: ['Research proposal, draft 6.', 'Prof said "interesting". That\'s good, right?'], friction: ['This was not in the plan.'], spiHi: ['Told you. Library. 📚'], spiLo: ['I need to see the prof. Now.'] },
    coder: { Academic: ['Codeforces after this lecture.', 'Is this on the endsem? Asking for a friend.'], Hostel: ['Wingies, contest at 8!', 'Maggi and a long debugging night.'], Social: ['Coffee compiles code ☕'], Health: ['Touching grass. Briefly.'], Career: ["Mock interview — let's go.", 'LeetCode streak: alive.'], friction: ['Segfault in real life.'], spiHi: ['Algorithm: study → profit.'], spiLo: ['Grades are O(1) anyway.'] },
    leader: { Academic: ['Taking notes for the whole wing.'], Hostel: ['Hall meeting at 10, everyone!'], Social: ["Who's joining the fest team?", 'SAC at 9 — bring your friends!', 'Sponsors called back! 🎉'], Health: ['Morning run with the club.'], Career: ['Consulting case prep, round 3.'], friction: ['Okay. Damage-control mode.'], spiHi: ['Fest AND grades. Balance!'], spiLo: ['Worth it. The fest was amazing.'] },
    founder: { Academic: ['Could this lecture be a startup?'], Hostel: ['Pitch deck at 3 am, classic.'], Social: ['Networking is a contact sport.', 'Met a co-founder at CCD!'], Health: ['Founders need sleep too… apparently.'], Career: ['Pitching at the incubator today!', 'MVP shipped. Users: 3. One is my mom.'], friction: ['Pivot!'], spiHi: ['Shipped the grades too.'], spiLo: ['GPA is a vanity metric.'] },
  };
  const REPLIES = { '👏': ['😄 thanks!', '🙌', 'You too!'], '🔥': ['🔥🔥', 'On fire this sem!', "Let's gooo"], '😂': ['😂', 'Stop 😂', 'lol'], '☕': ['CCD in 10? ☕', 'Make it two ☕', 'After this, yes!'], '😴': ['Same 😴', 'Go sleep!', 'Night canteen first?'] };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const T_DELAY = { friction: 450, maintenance: 450, opportunity: 800, action: 650, interlude: 900, summer: 900 };

  function run(fn, meta) {
    if (!game || game.stage !== 'player' || !Table.isTogether(game)) return fn();
    return Table.act(game, game.current, fn, meta);
  }
  function viewerIndex() { const f = Table.focus(game); return f != null ? f : (Table.actor(game) ?? 0); }
  function viewKey() {
    const i = viewerIndex(); const p = game.players[i];
    return [game.turn, i, p.phase, Table.phase(game), Table.allDone(game), p.phase === 'opportunity' && Table.canAct(game, i)].join('|');
  }

  function renderTogether() {
    if (!Table.ready(game)) Table.start(game);
    const i = viewerIndex(); game.current = i;
    const p = game.players[i]; const key = viewKey();
    let main;
    if (Table.allDone(game)) {
      main = renderResultsTable();
      if (ui.resultsShown !== game.turn) { ui.resultsShown = game.turn; S.play('drumroll'); setTimeout(() => S.play('stamp'), 900); }
    } else if (p.bot) main = boardView(p, i, true);
    else main = renderTogetherPhase(p, i);
    if (use3d() && !main.includes('board-slot')) main = '<div class="board-slot stage-slot"></div>' + main;
    ui.keepScroll = ui.tLastKey === key; ui.tLastKey = key;
    renderShell(statusStrip(i) + main);
    attachBoard();
    scheduleTable();
  }

  function renderTogetherPhase(p, i) {
    const mine = Table.canAct(game, i);
    switch (p.phase) {
      case 'friction': return steps(p) + renderFriction(p) + othersFriction(i);
      case 'maintenance': return steps(p) + renderMaintenance(p);
      case 'interlude': return renderInterlude(p);
      case 'summer': return renderSummer(p);
      case 'opportunity': {
        const html = (steps(p) + bannerFor(i) + renderOpportunity(p)).replace('data-a="to-action">Head to campus →', 'data-a="to-action">Done drafting — pass →');
        return `<div class="twrap ${mine ? '' : 'not-my-turn'}">${html}</div>`;
      }
      default: return boardView(p, i, false);
    }
  }

  function bannerFor(i) {
    const p = game.players[i]; const ph = Table.phase(game); const a = Table.actor(game); const mine = Table.canAct(game, i);
    const behind = game.players.filter(q => (Table.RANK[q.phase] ?? 4) < (Table.RANK[p.phase] ?? 4)).map(q => esc(q.name));
    const list = behind.join(', ');
    let m = '';
    if (p.phase === 'opportunity') m = ph !== 'opportunity' ? `⏳ The draft starts when ${list} ${behind.length > 1 ? 'are' : 'is'} ready…` : mine ? '🎯 <b>Your pick.</b> Take one card, or pass when you are done drafting.' : `⏳ ${esc(game.players[a].name)} is picking… (one card each, in turn)`;
    else if (p.phase === 'action') m = ph !== 'action' ? `⏳ Waiting for ${list} to finish drafting…` : mine ? `🎯 <b>Your move.</b> Click a glowing building · ${p.blocks} Time Block${p.blocks === 1 ? '' : 's'} left` : `⏳ ${esc(game.players[a].name)} is moving…`;
    else if ((Table.RANK[p.phase] ?? 4) >= 4) m = `✅ You're done for this ${E.isAcademic(game) ? 'semester' : 'turn'}. Watch the others finish — results come out together.`;
    return `<div class="tbanner ${mine ? 'mine' : ''}" ${m ? '' : 'hidden'}>${m}</div>`;
  }
  function spectatorBanner() {
    const a = Table.actor(game); const ph = Table.phase(game);
    const m = a != null ? `👀 ${esc(game.players[a].name)} is ${ph === 'opportunity' ? 'picking a card' : 'moving'}…` : '👀 Students are deciding…';
    return `<div class="tbanner">${m}</div>`;
  }

  function statusStrip(v) {
    const a = Table.actor(game); const t = E.turnInfo(game);
    const last = {}; for (const e of game.table.feed) if (e.turn === game.turn && e.i != null) last[e.i] = e;
    const speed = game.players.some(p => p.bot) ? `<div class="seg tspeed">${[['watch', '▶'], ['fast', '⏩'], ['instant', '⏭']].map(([k, l]) => `<button class="${ui.botSpeed === k ? 'on' : ''}" data-a="bot-speed" data-v="${k}" title="AI speed: ${k}">${l}</button>`).join('')}</div>` : '';
    return `<div class="tstrip">${game.players.map((p, i) => {
      const done = (Table.RANK[p.phase] ?? 4) >= 4;
      const st = done ? '✅ done' : a === i ? (p.bot ? '🤔 moving…' : i === v ? '🎯 your move' : '🎯 their move') : Table.waiting(game, i) ? '⏳ waiting' : p.bot ? '🤔 thinking…' : '✍️ deciding';
      return `<button class="ts ${a === i ? 'on' : ''} ${i === v ? 'me' : ''}" style="--pc:${p.color}" data-a="peek" data-i="${i}" title="See ${esc(p.name)}'s dashboard"><span class="av">${p.avatar}</span><span class="ts-b"><b>${esc(p.name)}${p.bot ? ' 🤖' : ''}</b><small>${t.type === 'academic' ? `${phaseName(p.phase)} · ⏱${p.blocks}` : phaseName(p.phase)} · ${st}</small></span>${last[i] ? `<span class="ts-last">${esc(last[i].text.slice(p.name.length + 1))}</span>` : ''}</button>`;
    }).join('')}${speed}</div>`;
  }

  function liveFeed() {
    const evs = game.table.feed.filter(e => e.turn === game.turn).slice(-14).reverse();
    return `<div class="sec"><h4>Campus live <span class="live-dot">● LIVE</span></h4><div class="lfeed">${evs.map((e, k) => { const p = game.players[e.i]; return `<div class="${k === 0 ? 'new' : ''}" style="--pc:${p.color}"><span class="av">${p.avatar}</span><span>${esc(e.text)}</span></div>`; }).join('') || '<div style="color:var(--dim)">The semester begins…</div>'}</div></div>`;
  }

  function othersFriction(v) {
    const me = game.players[v]; const show = !!me.friction;
    return `<div class="ofric"><h4>${show ? "Everyone's draw" : 'Everyone draws at the same time — flip yours to see theirs'}</h4><div class="ofric-row">${game.players.map((p, i) => {
      if (i === v) return ''; const c = p.friction ? E.card(game, p.friction) : null;
      return `<div class="ofc ${c && show ? 'up' : ''}" style="--pc:${p.color}"><div class="ofc-in"><div class="ofc-back">🎲</div><div class="ofc-front" ${c ? bgArt(c.art) : ''}><span>${c ? esc(c.name) : ''}</span></div></div><small>${p.avatar} ${esc(p.name)}</small></div>`;
    }).join('')}</div></div>`;
  }

  function boardView(p, i, spectator) {
    const mine = !spectator && Table.canAct(game, i);
    return `<div class="board-hud">${spectator ? spectatorBanner() : bannerFor(i)}
        ${!spectator && p.phase === 'action' ? `<button class="btn primary" data-a="end-sem" ${mine ? '' : 'disabled'}>End semester ▶</button>` : ''}</div>
      ${spectator ? '' : planBar(p, i)}
      <div class="board-slot"></div>
      ${spectator ? '' : `<div class="react-row"><span>React:</span>${['👏', '🔥', '😂', '☕', '😴'].map(e => `<button data-a="react" data-v="${e}">${e}</button>`).join('')}</div>`}`;
  }

  function renderResultsTable() {
    const t = E.turnInfo(game); const ps = game.players;
    let cards = '', title = '', sub = '';
    const who = (p, k) => `<div class="rc-h"><span class="av">${p.avatar}</span><b>${esc(p.name)}</b>${p.bot ? ' 🤖' : ''}</div>`;
    if (t.type === 'academic') {
      const best = Math.max(...ps.map(p => p.spi[p.spi.length - 1].spi));
      const e0 = ps[0].spi[ps[0].spi.length - 1];
      title = 'Report cards are out'; sub = `Semester ${t.semester} — everyone opens their grade card at the same time.${e0.curve != null ? ` Graded on a curve: the batch averaged ${e0.mean} study points.` : ''}`;
      cards = ps.map((p, k) => { const r = p.spi[p.spi.length - 1]; return `<div class="rc" style="--pc:${p.color};animation-delay:${k * 0.22}s">${who(p)}<div class="rc-g" style="animation-delay:${0.6 + k * 0.22}s">${r.spi.toFixed(1)}</div><div class="rc-s">SPI · ${r.study} study points</div>${r.curve != null && r.curve !== 0 ? `<div class="rc-curve ${r.curve > 0 ? 'up' : 'down'}">${r.curve > 0 ? '▲' : '▼'} curved from ${r.raw}</div>` : r.curve === 0 ? '<div class="rc-curve">no curve change</div>' : ''}<div class="rc-c">CPI <b>${p.cpi.toFixed(2)}</b></div><div class="rc-mini">❤️ ${p.stats.Health} · 😰 ${p.stats.Stress} · 🤝 ${p.network.length}</div>${r.spi === best ? '<div class="rc-badge">🏆 Top of the batch</div>' : ''}</div>`; }).join('');
    } else {
      title = t.type === 'interlude' ? 'Internship drive results' : 'Summer plans'; sub = 'Here is what everyone chose.';
      cards = ps.map((p, k) => {
        let ic = '', what = '';
        if (t.type === 'interlude') { const c = p.interlude && p.interlude !== 'rest' ? E.card(game, p.interlude) : null; ic = c ? '📨' : '😴'; what = c ? c.name : 'Rested instead'; }
        else { const o = game.pack.rules.summer.find(s => s.id === p.summer); ic = o ? o.icon : '☀️'; what = o ? o.name : ''; }
        return `<div class="rc" style="--pc:${p.color};animation-delay:${k * 0.22}s">${who(p)}<div class="rc-g emoji" style="animation-delay:${0.6 + k * 0.22}s">${ic}</div><div class="rc-s">${esc(what)}</div>${p.lockedCPI != null ? `<div class="rc-c">🔒 Placement CPI <b>${p.lockedCPI.toFixed(2)}</b></div>` : ''}</div>`;
      }).join('');
    }
    const most = (f, lab) => { const s = [...ps].sort((a, b) => f(b) - f(a))[0]; return f(s) > 0 ? `<span>${lab} <b>${s.avatar} ${esc(s.name)}</b></span>` : ''; };
    const sup = [most(p => p.network.length, '🤝 Social butterfly:'), most(p => p.stats.Stress, '😰 Most stressed:'), most(p => p.resume.POR + p.resume.Product + p.resume.Algo + p.resume.Research, '📈 Strongest resume:')].join('');
    return head(`Turn ${game.turn} · Results`, title, sub) + `<div class="rc-row">${cards}</div><div class="sup">${sup}</div>
      <div style="text-align:center;margin-top:22px"><button class="btn primary big" data-a="table-next">${game.turn >= game.pack.rules.turns.length ? 'Continue →' : 'On to the next turn →'}</button></div>`;
  }

  // ----- the 3D board -----
  // Stage3D (three.js tabletop) when WebGL and the three.js module are available; the CSS board otherwise.
  function use3d() { if (ui.use3d == null && window.THREE && window.Stage3D) ui.use3d = Stage3D.supported(); return !!ui.use3d; }
  function boardFor() {
    if (!ui.board || ui.boardGame !== game) {
      if (ui.board && ui.board.dispose) ui.board.dispose();
      const opts = { onPick: (id, el) => A.tvisit({ id }, el), tip: tipHtml };
      ui.board = use3d() ? Stage3D.create(game, { ...opts, onDeck: () => A.tdeck(), onMat: i => peek(i) }) : Board3D.create(game, opts);
      ui.boardGame = game; ui.stageView = null;
    }
    return ui.board;
  }
  function attachBoard() {
    const slot = app.querySelector('.board-slot'); if (!slot) return;
    const b = boardFor(); (b.view ? Stage3D : Board3D).mount(b, slot);
    if (b.view) updateBoard(); else requestAnimationFrame(() => requestAnimationFrame(updateBoard));
  }
  function stageViewFor(p) {
    if (Table.allDone(game)) return 'overview';
    if (p.bot) return Table.phase(game) === 'action' ? 'campus' : 'overview';
    return { friction: 'deck', maintenance: 'mat', opportunity: 'overview', action: 'campus', interlude: 'mat', summer: 'mat' }[p.phase] || 'campus';
  }
  function updateBoard() {
    if (!ui.board || !game || game.stage !== 'player' || !game.table) return;
    const i = viewerIndex(); const p = game.players[i];
    if (!ui.board.view) return ui.board.update(game, { viewer: p.bot ? null : i, canMove: !p.bot && Table.canAct(game, i), actor: Table.actor(game) });
    if (!p.bot) ui.seatViewer = i;
    const viewer = p.bot ? (ui.seatViewer ?? Math.max(0, game.players.findIndex(q => !q.bot))) : i;
    const a = Table.actor(game);
    const labels = game.players.map((q, j) => (Table.RANK[q.phase] ?? 4) >= 4 ? '✅ Done this turn' : a === j ? (q.bot ? '🤔 Moving…' : '🎯 Your move') : Table.waiting(game, j) ? '⏳ Waiting' : `${phaseName(q.phase)}…`);
    ui.board.update(game, { viewer, canMove: !p.bot && Table.canAct(game, i), actor: a, labels, deckActive: !p.bot && p.phase === 'friction' && !p.friction });
    const key = `${game.turn}|${stageViewFor(p)}`;
    if (ui.stageView !== key) { ui.stageView = key; ui.board.view(stageViewFor(p)); }
  }
  function tipHtml(id) {
    const i = viewerIndex(); const p = game.players[i]; const l = E.card(game, id); const sem = E.semester(game);
    const chk = l.unlock > sem ? { ok: false, reason: `Opens in Semester ${l.unlock}.` } : p.phase === 'action' ? E.canVisit(game, id, p) : { ok: true };
    const fr = game.pack.friends.filter(f => f.trigger === id && !p.network.includes(f.id));
    const here = game.table.pos.map((x, j) => x === id && j !== i ? j : -1).filter(j => j >= 0);
    const fresh = here.filter(j => !game.table.met.includes([i, j].sort().join('-')));
    return `<b>${l.icon || ''} ${esc(l.name)}</b><div style="color:var(--muted);font-style:italic;font-family:var(--serif);margin-bottom:4px">${esc(l.flavor || '')}</div>${pills(l.cost, l.gain)}
      ${fr.map(f => `<div style="color:#c4b5fd;font-size:.78rem;margin-top:3px">👥 ${sem < f.semStart ? `${esc(f.name)} (from Sem ${f.semStart})` : `${p.visits[id] || 0}/${f.visits} visits → ${esc(f.name)}`}</div>`).join('')}
      ${here.length ? `<div style="font-size:.78rem;margin-top:4px">Here now: ${here.map(j => `${game.players[j].avatar} ${esc(game.players[j].name)}`).join(', ')}${fresh.length && game.options.together !== false ? ' — join them for <b>+1 Social</b>' : ''}</div>` : ''}
      ${chk.ok ? '' : `<span class="why">${esc(chk.reason)}</span>`}`;
  }

  // ----- AI pacing -----
  function scheduleTable() {
    if (ui.tTimer || !game || game.stage !== 'player' || !Table.isTogether(game) || ui.screen !== 'game') return;
    const due = Table.dueBot(game);
    if (due == null) maybeRunPlan();
    if (due == null) {
      if (Table.allDone(game) && game.players.every(p => p.bot)) ui.tTimer = setTimeout(() => { ui.tTimer = null; if (game && Table.allDone(game)) A['table-next'](); }, ui.botSpeed === 'instant' ? 300 : 3000);
      return;
    }
    const mult = { watch: 1, fast: 0.3, instant: 0 }[ui.botSpeed] ?? 1;
    const d = (T_DELAY[game.players[due].phase] || 500) * mult;
    if (d === 0) { ui.tTimer = -1; queueMicrotask(tableTick); } else ui.tTimer = setTimeout(tableTick, d);
  }
  function tableTick() {
    ui.tTimer = null;
    if (!game || game.stage !== 'player' || !Table.isTogether(game) || ui.screen !== 'game' || !Table.ready(game)) return;
    let ev = Table.botTick(game); let g = 0;
    while (ev && ev.kind === 'silent' && g++ < 6) ev = Table.botTick(game);
    save();
    if (ui.tLastKey === viewKey() && !Table.allDone(game)) { partialRefresh(); scheduleTable(); } else render();
    if (ev && ev.kind !== 'silent') animateEvent(ev);
  }
  function partialRefresh() {
    const i = viewerIndex(); const p = game.players[i]; game.current = i;
    const s = app.querySelector('.tstrip'); if (s) s.outerHTML = statusStrip(i);
    const b = app.querySelector('.tbanner'); if (b) b.outerHTML = p.bot ? spectatorBanner() : bannerFor(i);
    const r = app.querySelector('.side.right'); if (r) r.innerHTML = rightPanel(p);
    const d = app.querySelector('.side:not(.right)'); if (d) d.innerHTML = dashboard(p);
    const pb = app.querySelector('.plan-bar'); if (pb) pb.outerHTML = planBar(p, i);
    const mine = !p.bot && Table.canAct(game, i);
    const w = app.querySelector('.twrap'); if (w) w.classList.toggle('not-my-turn', !mine);
    const es = app.querySelector('[data-a="end-sem"]'); if (es) es.disabled = !mine;
    updateBoard();
  }
  function chatter(ev) {
    const p = game.players[ev.i]; if (!p.bot) return null;
    const C = CHATTER[p.bot.personality] || CHATTER.coder;
    if (ev.kind === 'visit' && Math.random() < 0.42) { const z = E.card(game, ev.loc).zone; return C[z] ? pick(C[z]) : null; }
    if (ev.kind === 'friction' && Math.random() < 0.6) return pick(C.friction);
    if (ev.kind === 'report') return pick(ev.spi >= 8 ? C.spiHi : ev.spi <= 6 ? C.spiLo : ['Survived. 😮‍💨']);
    return null;
  }
  function animateEvent(ev) {
    const b = ui.board && ui.board.el.isConnected ? ui.board : null;
    const p = game.players[ev.i]; const human = !p.bot;
    if (ev.kind === 'visit') {
      if (b) { b.hop(ev.i); b.pulse(ev.loc); }
      S.play(human ? 'deal' : 'hover');
      if (ev.meets && ev.meets.length) setTimeout(() => { S.play('social'); if (b) { b.say(ev.i, `Hey ${game.players[ev.meets[0]].name}! 👋`); ev.meets.forEach(j => b.say(j, pick(['Oh hi! 😄', 'Fancy seeing you here!', 'Sit with us!']))); } }, 550);
      if (ev.friends) setTimeout(() => { S.play('friend'); if (b) b.say(ev.i, `New friend: ${ev.friends[0]}! 🤝`, 3200); }, 700);
    }
    if (ev.kind === 'report' && b) b.say(ev.i, `SPI ${ev.spi.toFixed(1)} ${ev.spi >= 9 ? '🌟' : ev.spi >= 7 ? '🙂' : '😬'}`, 3000);
    if (ev.curve && b) setTimeout(() => ev.curve.players.forEach(c => { if (c.curve) b.say(c.i, c.curve > 0 ? pick(['The curve loves me! 📈', `+1! SPI ${c.spi} 🎉`, 'Topped the batch 😎']) : pick(['The curve was cruel 📉', `−1… SPI ${c.spi} 😩`, 'Everyone studied too much!']), 3400); }), 1600);
    if (ev.kind === 'draft' && !human) S.play('flip');
    const line = chatter(ev);
    if (line && b && !(ev.meets && ev.meets.length) && !ev.friends && ev.kind !== 'report') setTimeout(() => b.say(ev.i, line), 450);
    if (human && b && (ev.friends || (ev.kind === 'report' && ev.spi >= 9))) {
      const bots = game.players.map((q, j) => q.bot ? j : -1).filter(j => j >= 0);
      if (bots.length) setTimeout(() => b.say(pick(bots), pick(['👏👏', 'Nice one!', 'Teach me your ways 🙏'])), 1300);
    }
  }

  // ================= VISIT MOMENTS & PLANS =================
  // A visit gets a short, silent moment: the place's photo, one line of its story, and what it did to you.
  function visitMoment(res) {
    const l = res.card; if (!l) return;
    const slot = app.querySelector('.board-slot'); const r = slot ? slot.getBoundingClientRect() : { left: innerWidth / 2 - 160, top: 90, width: 320 };
    document.querySelectorAll('.vmoment').forEach(x => x.remove());
    const line = (l.flavor || '').split(/(?<=[.!?])\s/)[0];
    const chip = d => { const bad = d.key === 'Stress' ? d.amount > 0 : d.amount < 0; return `<span class="${bad ? 'bad' : 'good'}">${d.amount > 0 ? '+' : '−'}${Math.abs(d.amount)} ${d.key}</span>`; };
    const el = document.createElement('div'); el.className = 'vmoment';
    el.style.left = (r.left + r.width / 2) + 'px'; el.style.top = (r.top + 14) + 'px';
    el.innerHTML = `${l.art ? `<div class="vm-art" style="background-image:url('${l.art}')"></div>` : `<div class="vm-art vm-icon">${l.icon || '📍'}</div>`}
      <div class="vm-b"><b>${esc(l.name)}</b><i>${esc(line)}</i><div class="vm-d">${(res.deltas || []).map(chip).join('')}</div></div>`;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('out'), ui.plan && ui.plan.length ? 1100 : 2000);
    setTimeout(() => el.remove(), ui.plan && ui.plan.length ? 1500 : 2400);
  }
  // Your places this semester and last, for "repeat last semester" (kept on the table in a together game).
  const visitStore = () => game.table ? (game.table.visits || (game.table.visits = {})) : (ui.cvisits || (ui.cvisits = {}));
  function logVisit(i, id) {
    const v = visitStore(); const cur = v[i];
    if (!cur || cur.turn !== game.turn) v[i] = { turn: game.turn, ids: [], last: cur ? (cur.turn !== game.turn ? cur : cur.last) : null };
    v[i].ids.push(id);
  }
  function lastSemester(i) {
    const v = visitStore()[i]; if (!v) return null;
    return v.turn === game.turn ? v.last : v;
  }
  const multOf = () => ui.mult || 1;
  function planBar(p, i) {
    if (p.bot || p.phase !== 'action') return '<div class="plan-bar" hidden></div>';
    const plan = ui.plan || []; const groups = [];
    for (const id of plan) { const g = groups[groups.length - 1]; if (g && g.id === id) g.n++; else groups.push({ id, n: 1 }); }
    const last = lastSemester(i); const mine = ui.planOwner === i;
    return `<div class="plan-bar">
      <span class="pb-l">Per click</span><span class="seg pb-mult">${[1, 2, 3].map(n => `<button class="${multOf() === n ? 'on' : ''}" data-a="mult" data-v="${n}" title="Key ${n}">×${n}</button>`).join('')}</span>
      ${plan.length && mine ? `<span class="pb-plan">Next: ${groups.slice(0, 5).map(g => `<b>${esc(E.card(game, g.id).name.split(/[ /(]/)[0])}${g.n > 1 ? ' ×' + g.n : ''}</b>`).join(' → ')}${groups.length > 5 ? ' …' : ''}</span><button class="pb-x" data-a="plan-clear" title="Esc">✕ Stop</button>`
        : last && last.ids.length && !(visitStore()[i] && visitStore()[i].turn === game.turn && visitStore()[i].ids.length) ? `<button class="pb-rep" data-a="plan-repeat" title="Key R">↻ Same as last semester <small>(${last.ids.length} visits)</small></button>` : '<span class="pb-hint">Keys: 1 2 3 · R repeat · Esc stop</span>'}
    </div>`;
  }
  // Plays your queued visits, one each time it is your move (the table still takes turns).
  function runPlan() {
    ui.planTimer = null;
    if (!game || game.stage !== 'player' || !ui.plan || !ui.plan.length) return;
    const i = ui.planOwner; const p = game.players[i];
    if (!p || p.phase !== 'action') { ui.plan = []; return; }
    if (Table.isTogether(game) && !Table.canAct(game, i)) return;
    if (document.querySelector('.overlay')) { ui.planTimer = setTimeout(runPlan, 700); return; }   // a new friend, a confirm: wait for it
    const id = ui.plan[0]; const chk = E.canVisit(game, id, p);
    if (!chk.ok) { ui.plan = []; toast(`Plan stopped: ${chk.reason || 'cannot go there now'}`); return partialOrRender(); }
    ui.plan.shift(); doVisit(i, id, null);
  }
  function maybeRunPlan() {
    if (ui.planTimer || !ui.plan || !ui.plan.length || !game || game.stage !== 'player') return;
    const i = ui.planOwner; if (Table.isTogether(game) && !Table.canAct(game, i)) return;
    ui.planTimer = setTimeout(runPlan, 650);
  }
  function partialOrRender() { if (Table.isTogether(game) && ui.tLastKey === viewKey()) { partialRefresh(); scheduleTable(); } else render(); }
  function doVisit(i, id, el) {
    const r = el ? el.getBoundingClientRect() : null; const pt = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    const together = Table.isTogether(game);
    const res = together ? Table.act(game, i, () => E.visit(game, id)) : run(() => E.visit(game, id));
    if (!res.ok) { ui.plan = []; S.play('blocked'); toast(res.reason); return false; }
    logVisit(i, id); save(); render(); visitMoment(res); feedback(res, pt || undefined); if (res.ev) animateEvent(res.ev);
    if (res.newFriends && res.newFriends.length) setTimeout(() => res.newFriends.forEach(showNewFriend), 900);   // the plan waits while the card is open
    if (!together) maybeRunPlan();
    return true;
  }
  function queue(i, id, n) {
    if (ui.planOwner !== i) ui.plan = [];
    ui.planOwner = i; ui.plan = (ui.plan || []).concat(Array(n).fill(id));
  }

  // ================= ACTIONS =================
  const A = {
    new() { ui.setup = defaultSetup(); ui.screen = 'setup'; ui.convoAnim = false; S.setMood('calm'); render(); },
    continue() { if (load()) { ui.screen = 'game'; if (game.stage !== 'narrative') S.setMood(game.turn); render(); } else toast('Could not load the saved game.'); },
    title() { S.stopSpeech(); ui.screen = 'title'; S.setMood('calm'); render(); },
    help: showHelp, menu: showMenu,
    set(d) { ui.setup[d.k] = d.k === 'n' ? +d.v : d.v; renderSetup(); },
    toggle(d, el) { ui.setup[d.k] = el.checked; },
    pset(d) { ui.setup.players[+d.i][d.k] = d.v; renderSetup(); },
    'to-manifesto'() {
      ui.setup.players.slice(0, ui.setup.n).forEach((p, i) => { if (!p.name.trim()) p.name = `Player ${i + 1}`; });
      ui.manList = ui.setup.players.slice(0, ui.setup.n).map((p, i) => p.kind === 'human' ? i : -1).filter(i => i >= 0);
      ui.manIdx = 0;
      if (!ui.manList.length) return startGame();
      ui.screen = 'manifesto'; render();
    },
    preset(d) {
      const n = { bots: 4, humans: 4, solo: 1, watch: 4 }[d.v];
      ui.setup.n = n;
      ui.setup.players = [0, 1, 2, 3].map(i => d.v === 'humans' || d.v === 'solo' ? seat(i, 'human') : d.v === 'watch' ? seat(i, 'bot', Bots.ORDER[i]) : seat(i, i === 0 ? 'human' : 'bot'));
      renderSetup();
    },
    seat(d) { const i = +d.i; ui.setup.players[i] = seat(i, d.v); renderSetup(); },
    persona(d) { const i = +d.i; ui.setup.players[i] = seat(i, 'bot', d.v); renderSetup(); },
    'man-back'() { if (ui.manIdx > 0) ui.manIdx--; else ui.screen = 'setup'; render(); },
    'man-next'() {
      if (ui.manIdx < ui.manList.length - 1) { ui.manIdx++; S.play('page'); render(); return; }
      startGame();
    },
    'begin-turn'() {
      S.stopSpeech(); S.play('page');
      E.beginTurn(game); ui.placeIdx = 0; ui.tab = 'projects';
      if (game.stage === 'player' && Table.isTogether(game)) Table.start(game);
      if (game.stage === 'player' && game.players.length === 1) ui.revealed = `${game.turn}-0`;
      save(); render();
    },
    reveal(d) { ui.revealed = d.key; S.play('whoosh'); save(); render(); },
    draw() {
      const res = run(() => E.drawFriction(game), { kind: 'friction', text: r => `drew "${r.card.name}"` }); if (res && res.ok === false) return toast(res.reason); ui.justDrew = true; save(); render();
      setTimeout(() => { feedback(res, app.querySelector('.flip')); if (res.time) FX.float(document.querySelector('[data-stat="Time"]'), `−${res.time} Time`, '#ffb36b'); }, 900);
    },
    'after-friction'() { run(() => E.afterFriction(game)); save(); render(); },
    keep(d) { const k = ui.keep.ids; const i = k.indexOf(d.id); if (i >= 0) k.splice(i, 1); else k.push(d.id); S.play(i >= 0 ? 'deal' : 'social'); render(); },
    maintain() {
      const res = run(() => E.maintain(game, ui.keep.ids), { kind: 'friends', text: r => r.released && r.released.length ? `let ${r.released.length} friend${r.released.length > 1 ? 's' : ''} drift` : 'caught up with friends' }); if (!res.ok) { S.play('blocked'); return toast(res.reason); }
      save(); render(); feedback(res);
      if (res.released.length) toast(`${res.released.map(id => E.card(game, id).name).join(', ')} drifted away.`);
    },
    tab(d) { ui.tab = d.v; save(); render(); },
    porf(d) { ui.porFilter = d.v; render(); },
    draft(d, el) {
      const origin = el.closest('.card,.rung,.job') || el;
      const r = origin.getBoundingClientRect(); const pt = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      const p = E.current(game);
      const inter = p.phase === 'interlude';
      const res = run(() => inter ? E.chooseInterlude(game, d.id) : E.draft(game, d.id), { kind: inter ? 'interlude' : 'draft', text: r => (inter ? 'accepted the ' : 'took ') + (r.card.kind === 'por' ? `${r.card.name} · ${r.card.trackName}` : r.card.name) });
      if (!res.ok) { S.play('blocked'); return toast(res.reason); }
      FX.burst(pt, '#f5c451', 22); save(); render(); feedback(res, pt);
      toast(`${res.card.kind === 'por' ? res.card.name + ' · ' + res.card.trackName : res.card.name} — added to your resume`, true);
    },
    'to-action'() { const r = run(() => E.toAction(game), { kind: 'pass', text: 'is done drafting' }); if (r && r.ok === false) { S.play('blocked'); return toast(r.reason); } S.play('whoosh'); save(); render(); },
    visit(d, el) {
      const i = game.current; const n = multOf();
      ui.plan = []; queue(i, d.id, n - 1);
      if (doVisit(i, d.id, el) && el) { const r = el.getBoundingClientRect(); FX.burst({ x: r.left + r.width / 2, y: r.top + 30 }, game.pack.zones[E.card(game, d.id).zone]?.color || '#fff', 10); }
    },
    'end-sem'() {
      const p = E.current(game); ui.plan = [];
      const go = () => { const r = run(() => E.endAction(game), { kind: 'report', text: r => `wrapped up the semester (SPI ${(r.raw ?? r.spi).toFixed(1)})` }); if (r && r.ok === false) { S.play('blocked'); return toast(r.reason); } save(); render(); if (r && r.ev) animateEvent(r.ev); };
      p.blocks > 0 ? confirmModal(`You still have <b>${p.blocks} Time Block${p.blocks > 1 ? 's' : ''}</b>. Unspent time is lost when the semester ends.`, go) : go();
    },
    'table-next'() { if (!game || !Table.allDone(game)) return; Table.finish(game); S.play('page'); ui.tLastKey = null; save(); render(); },
    tvisit(d, el) {
      const i = game.current; const p = game.players[i]; const n = multOf();
      if (p.bot || p.phase !== 'action') { S.play('blocked'); return toast('You are not out on campus yet.'); }
      const chk = E.canVisit(game, d.id, p); if (!chk.ok) { S.play('blocked'); return toast(chk.reason); }
      if (!Table.canAct(game, i)) {      // not your move yet: it goes in your plan and plays when your move comes
        queue(i, d.id, n); toast(`Planned: ${E.card(game, d.id).name}${n > 1 ? ' ×' + n : ''}. It plays when it's your move.`); return partialOrRender();
      }
      ui.plan = []; queue(i, d.id, n - 1); doVisit(i, d.id, el);
    },
    mult(d) { ui.mult = +d.v; localStorage.setItem('campusSim.mult', d.v); partialOrRender(); },
    'plan-clear'() { ui.plan = []; if (ui.planTimer) clearTimeout(ui.planTimer); ui.planTimer = null; partialOrRender(); },
    'plan-repeat'() {
      const i = game.current; const last = lastSemester(i); if (!last) return;
      const open = new Set(E.boardLocations(game).map(l => l.id)); const ids = last.ids.filter(id => open.has(id));
      if (!ids.length) return toast('None of last semester\'s places are open now.');
      ui.plan = []; queue(i, ids[0], 0); ui.plan = ids.slice(); ui.planOwner = i;
      toast(`Replaying last semester: ${ids.length} visits. Press Esc or ✕ Stop to take over.`); maybeRunPlan(); partialOrRender();
    },
    rtab({ v }) { ui.rtab = v || null; const r = app.querySelector('.side.right'); if (r && game) r.innerHTML = rightPanel(game.players[game.current] || E.current(game)); },
    tdeck() {
      const p = game.players[game.current];
      if (p.bot || p.phase !== 'friction') { S.play('blocked'); return toast('The Life Happens deck is drawn during the Friction phase.'); }
      if (p.friction) return toast('You have already drawn your Friction card this turn.');
      A.draw();
    },
    react(d) {
      const b = ui.board; if (!b) return; const i = viewerIndex(); b.say(i, d.v, 1800); S.play('click');
      const others = game.players.map((q, j) => q.bot && j !== i ? j : -1).filter(j => j >= 0);
      if (others.length && Math.random() < 0.75) setTimeout(() => b.say(pick(others), pick(REPLIES[d.v] || ['😄'])), 900);
    },
    'bot-speed'(d) { ui.botSpeed = d.v; localStorage.setItem('campusSim.botSpeed', d.v); if (ui.botTimer > 0) clearTimeout(ui.botTimer); ui.botTimer = null; if (ui.botDone && d.v !== 'watch') return A['bot-continue'](); render(); },
    'bot-skip'() { if (ui.botTimer > 0) clearTimeout(ui.botTimer); ui.botTimer = null; botTick(true); },
    'bot-continue'() {
      ui.botDone = false; ui.botFeed = { key: null, items: [] };
      const r = E.endPlayerTurn(game); S.play('page'); save(); render();
    },
    peek(d) { peek(+d.i); },
    'end-player'() {
      const r = E.endPlayerTurn(game); S.play('page');
      if (r.next === 'player' && game.players.length === 1) ui.revealed = `${game.turn}-0`;
      save(); render();
    },
    interlude(d, el) {
      if (d.id === 'rest') { const res = run(() => E.chooseInterlude(game, 'rest'), { kind: 'interlude', text: 'skipped the intern drive to rest' }); save(); render(); feedback(res); return; }
      A.draft(d, el);
    },
    summer(d) {
      const res = run(() => E.chooseSummer(game, d.id), { kind: 'summer', text: () => 'chose the summer: ' + ((game.pack.rules.summer.find(o => o.id === d.id) || {}).name || '') }); if (!res.ok) { S.play('blocked'); return toast(res.reason); }
      save(); render(); feedback(res); setTimeout(() => S.play('stamp'), 400);
    },
    'place-next'() {
      if (ui.placeIdx < game.players.length - 1) { ui.placeIdx++; save(); render(); return; }
      E.advanceTurn(game); save(); render();
    },
    export() {
      const lines = [`${game.pack.campus.gameTitle} — Convocation summary`, new Date().toLocaleString(), ''];
      for (const p of game.players) {
        lines.push(`== ${p.name} ==`, `Vision: ${p.manifesto?.vision || '(none written)'}`, `Final CPI ${p.cpi.toFixed(2)} (placement CPI ${p.lockedCPI?.toFixed(2)})`,
          `Offer: ${p.placement?.offer ? p.placement.offer.name + ' ' + p.placement.offer.ctc : 'none'}`,
          `Resume: ${E.RESUME.map(k => k + ' ' + p.resume[k]).join(', ')}`, `Friends: ${p.network.map(id => E.card(game, id).name).join(', ') || 'none'}`,
          `Cards: ${p.cards.map(id => E.card(game, id).name).join(', ')}`);
        if (p.final) { lines.push(`Manifesto closeness: ${Math.round(p.final.total * 100)}%`); p.final.rows.forEach(r => lines.push(`  ${r.label}: wanted ${r.wanted} — became ${r.actual} (${Math.round(r.score * 100)}%)`)); }
        lines.push('SPI by semester: ' + p.spi.map(s => s.spi).join(', '), '');
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'campus-sim-convocation.txt'; a.click();
    },
  };

  // ================= EVENTS =================
  app.addEventListener('click', e => {
    S.init();
    const t = e.target.closest('[data-a]'); if (!t || t.disabled) return;
    if (t.tagName !== 'INPUT') S.play('click');
    const fn = A[t.dataset.a]; if (fn) fn(t.dataset, t);
  });
  document.body.addEventListener('click', e => { const t = e.target.closest('.overlay [data-a]'); if (t && !app.contains(t) && A[t.dataset.a]) A[t.dataset.a](t.dataset, t); });
  document.addEventListener('keydown', e => {
    if (!game || ui.screen !== 'game' || game.stage !== 'player' || e.ctrlKey || e.metaKey || e.altKey || (e.target.matches && e.target.matches('input,textarea,select')) || document.querySelector('.overlay')) return;
    const i = Table.isTogether(game) ? viewerIndex() : game.current; const p = game.players[i]; if (!p || p.bot || p.phase !== 'action') return;
    if (['1', '2', '3'].includes(e.key)) { A.mult({ v: e.key }); e.preventDefault(); }
    else if (e.key === 'r' || e.key === 'R') { game.current = i; A['plan-repeat'](); }
    else if (e.key === 'Escape' && ui.plan && ui.plan.length) A['plan-clear']();
  });
  app.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.flip[data-a]')) { e.preventDefault(); e.target.click(); } });
  app.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.input === 'name') ui.setup.players[+t.dataset.i].name = t.value;
    if (t.dataset.input === 'vision') ui.setup.players[ui.manList[ui.manIdx]].manifesto.vision = t.value;
  });
  app.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.goal) { const v = t.value; ui.setup.players[ui.manList[ui.manIdx]].manifesto.goals[t.dataset.goal] = { target: isNaN(+v) ? v : +v }; }
  });
  let lastHover = 0;
  app.addEventListener('mouseover', e => {
    const t = e.target.closest('.card:not(.locked), .loc:not(:disabled), .rung.open, .friend, .path:not(.no)');
    if (!t || t.contains(e.relatedTarget)) return;
    const now = performance.now(); if (now - lastHover > 70) { lastHover = now; S.play('hover'); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) S.stopSpeech(); });

  // Debug hook for testing in the browser console.
  window.__campus = { get game() { return game; }, ui, render, A, botTick };
  // three.js arrives as an ES module after this script: switch the board to the 3D tabletop when it does.
  window.addEventListener('three-ready', () => {
    ui.use3d = null;
    if (ui.board && !ui.board.view) ui.board = null;
    if (game && ui.screen === 'game' && game.stage === 'player' && Table.isTogether(game)) render();
  });
  render();
})();
