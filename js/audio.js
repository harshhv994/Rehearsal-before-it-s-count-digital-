// =====================================================================
// Audio — all sound is synthesised live with the Web Audio API (no files needed),
// plus narration through the browser's speech engine.
// Music: a tanpura-style drone with raga-flavoured plucks; the mood shifts with each turn.
// Campus packs can override any turn with a real audio file via meta.media.turnAmbience.
// =====================================================================
const Sound = (() => {
  let ctx, master, musicBus, sfxBus, delay, noiseBuf;
  const prefs = Object.assign({ music: 0.5, sfx: 0.8, narration: true, muted: false }, JSON.parse(localStorage.getItem('campusSim.audio') || '{}'));
  const save = () => localStorage.setItem('campusSim.audio', JSON.stringify(prefs));

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = prefs.muted ? 0 : 1; master.connect(ctx.destination);
    musicBus = ctx.createGain(); musicBus.gain.value = prefs.music * 0.35; musicBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = prefs.sfx * 0.6; sfxBus.connect(master);
    // shared echo for plucks
    delay = ctx.createDelay(1.5); delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.32; const lp = ctx.createBiquadFilter(); lp.frequency.value = 2200;
    delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(musicBus);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  // ---------- primitives ----------
  function tone(freq, { type = 'sine', dur = 0.25, vol = 0.3, at = 0, attack = 0.005, bus = sfxBus, glide = null, echo = false } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); if (echo) g.connect(delay);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise({ dur = 0.2, vol = 0.2, at = 0, freq = 1200, q = 1, type = 'bandpass', sweep = null } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t); s.stop(t + dur + 0.05);
  }
  const N = n => 261.63 * Math.pow(2, n / 12); // semitones from middle C

  // ---------- sound effects ----------
  const SFX = {
    click: () => tone(880, { type: 'triangle', dur: 0.06, vol: 0.12 }),
    hover: () => tone(1400, { type: 'sine', dur: 0.03, vol: 0.03 }),
    flip: () => { noise({ dur: 0.18, vol: 0.25, freq: 2500, sweep: 600 }); tone(300, { type: 'triangle', dur: 0.12, vol: 0.08, at: 0.12 }); },
    deal: () => noise({ dur: 0.09, vol: 0.18, freq: 3000, q: 2 }),
    study: () => [0, 4, 7].forEach((n, i) => tone(N(n + 12), { type: 'sine', dur: 0.5, vol: 0.12, at: i * 0.06, echo: true })),
    coin: () => { tone(N(23), { type: 'square', dur: 0.08, vol: 0.06 }); tone(N(28), { type: 'square', dur: 0.25, vol: 0.06, at: 0.08 }); },
    heal: () => [0, 5, 9, 12].forEach((n, i) => tone(N(n + 7), { type: 'sine', dur: 0.35, vol: 0.1, at: i * 0.07 })),
    social: () => [12, 16, 19, 24].forEach((n, i) => tone(N(n), { type: 'triangle', dur: 0.3, vol: 0.07, at: i * 0.05, echo: true })),
    stress: () => { tone(90, { type: 'sine', dur: 0.4, vol: 0.4, glide: 50 }); noise({ dur: 0.25, vol: 0.12, freq: 200, type: 'lowpass' }); },
    blocked: () => { tone(140, { type: 'sawtooth', dur: 0.12, vol: 0.12 }); tone(120, { type: 'sawtooth', dur: 0.18, vol: 0.12, at: 0.13 }); },
    levelup: () => [0, 4, 7, 12, 16].forEach((n, i) => tone(N(n + 12), { type: 'triangle', dur: 0.4, vol: 0.09, at: i * 0.07, echo: true })),
    friend: () => { [7, 12, 16, 19, 24, 28].forEach((n, i) => tone(N(n + 12), { type: 'sine', dur: 0.6, vol: 0.08, at: i * 0.06, echo: true })); },
    whoosh: () => noise({ dur: 0.9, vol: 0.18, freq: 300, sweep: 4000, q: 0.8 }),
    bell: () => { [0, 12, 19].forEach(n => tone(N(n), { type: 'sine', dur: 2.2, vol: 0.12, echo: true })); },
    drumroll: (len = 1.6) => { for (let t = 0; t < len; t += 0.045) noise({ dur: 0.05, vol: 0.06 + 0.14 * (t / len), freq: 900, at: t, q: 1.5 }); },
    stamp: () => { tone(70, { type: 'sine', dur: 0.3, vol: 0.5, glide: 40 }); noise({ dur: 0.12, vol: 0.3, freq: 800 }); },
    fanfare: () => { [[0, 0], [4, 0.15], [7, 0.3], [12, 0.45], [7, 0.62], [12, 0.75]].forEach(([n, at]) => { tone(N(n), { type: 'sawtooth', dur: 0.5, vol: 0.06, at }); tone(N(n + 12), { type: 'triangle', dur: 0.5, vol: 0.06, at, echo: true }); }); SFX.bell(); },
    sad: () => [7, 3, 0, -5].forEach((n, i) => tone(N(n), { type: 'triangle', dur: 0.7, vol: 0.1, at: i * 0.32, echo: true })),
    page: () => noise({ dur: 0.3, vol: 0.12, freq: 4000, sweep: 1500, q: 0.5 }),
  };
  function play(name, ...a) { init(); if (prefs.muted || !SFX[name]) return; SFX[name](...a); }

  // ---------- generative music ----------
  // Each mood: tonic (semitones from C), scale degrees, tempo of plucks.
  const MOODS = {
    hopeful: { tonic: 2, scale: [0, 2, 4, 6, 7, 9, 11], gap: [1.2, 2.6] },     // Yaman-like
    tense: { tonic: 0, scale: [0, 1, 3, 6, 7, 8, 11], gap: [0.9, 2.0] },       // Todi-like
    gritty: { tonic: 4, scale: [0, 1, 4, 5, 7, 8, 11], gap: [0.8, 1.8] },      // Bhairav-like
    warm: { tonic: 5, scale: [0, 2, 4, 5, 7, 9, 11], gap: [1.4, 3.0] },        // Bilawal / major
    festive: { tonic: 7, scale: [0, 2, 4, 7, 9], gap: [0.35, 0.9] },           // pentatonic
    urgent: { tonic: 9, scale: [0, 2, 3, 5, 7, 8, 10], gap: [0.3, 0.7] },
    nostalgic: { tonic: 4, scale: [0, 1, 3, 5, 7, 8, 10], gap: [1.6, 3.4] },   // Bhairavi-like
    calm: { tonic: 0, scale: [0, 2, 4, 7, 9], gap: [2.0, 4.0] },
  };
  const TURN_MOOD = { 1: 'hopeful', 2: 'tense', 3: 'gritty', 4: 'gritty', 5: 'tense', 6: 'calm', 7: 'warm', 8: 'calm', 9: 'festive', 10: 'urgent', 11: 'nostalgic' };
  let music = null; let fileMusic = null;

  function stopMusic() {
    if (music) { const m = music; music = null; clearTimeout(m.timer); m.nodes.forEach(n => { try { n.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.8); n.osc.forEach(o => o.stop(ctx.currentTime + 3)); } catch (e) { } }); }
    if (fileMusic) { const f = fileMusic; fileMusic = null; fadeEl(f, 0, () => f.pause()); }
  }
  function fadeEl(el, to, done) { const from = el.volume; let i = 0; const s = setInterval(() => { i++; el.volume = from + (to - from) * i / 20; if (i >= 20) { clearInterval(s); done && done(); } }, 60); }

  function setMood(moodOrTurn, fileUrl) {
    init(); stopMusic();
    if (fileUrl) { fileMusic = new window.Audio(fileUrl); fileMusic.loop = true; fileMusic.volume = 0; fileMusic.play().catch(() => { }); fadeEl(fileMusic, prefs.muted ? 0 : prefs.music); return; }
    const mood = MOODS[typeof moodOrTurn === 'number' ? TURN_MOOD[moodOrTurn] : moodOrTurn] || MOODS.calm;
    const root = 65.41 * Math.pow(2, mood.tonic / 12); // C2-based
    const nodes = [];
    // tanpura drone: Pa, Sa', Sa', Sa — slow re-plucked partials
    [[1.5, 0.05], [2, 0.06], [2.004, 0.05], [1, 0.08]].forEach(([mult, vol], i) => {
      const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(vol, ctx.currentTime + i * 0.6, 1.5);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07 + i * 0.03; const lg = ctx.createGain(); lg.gain.value = 350; lfo.connect(lg); lg.connect(lp.frequency);
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = root * mult;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = root * mult * 1.002;
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(musicBus);
      [o1, o2, lfo].forEach(o => o.start());
      nodes.push({ gain: g, osc: [o1, o2, lfo] });
    });
    const m = { nodes, timer: null };
    let last = 0;
    const pluck = () => {
      if (music !== m) return;
      if (!prefs.muted) {
        last = Math.max(0, Math.min(mood.scale.length * 2 - 1, last + Math.round((Math.random() - 0.5) * 4)));
        const deg = mood.scale[last % mood.scale.length] + 12 * Math.floor(last / mood.scale.length);
        const f = root * 4 * Math.pow(2, deg / 12);
        tone(f, { type: 'triangle', dur: 1.8, vol: 0.09, bus: musicBus, echo: true, attack: 0.004 });
        if (Math.random() < 0.25) tone(f * 2, { type: 'sine', dur: 1.2, vol: 0.03, bus: musicBus, at: 0.02 });
      }
      m.timer = setTimeout(pluck, 1000 * (mood.gap[0] + Math.random() * (mood.gap[1] - mood.gap[0])));
    };
    music = m; m.timer = setTimeout(pluck, 1500);
  }

  // ---------- narration ----------
  let voice = null;
  function pickVoice(lang) {
    const vs = speechSynthesis.getVoices(); if (!vs.length) return null;
    return vs.find(v => v.lang === lang) || vs.find(v => v.lang.startsWith(lang.split('-')[0]) && /India/i.test(v.name)) || vs.find(v => v.lang.startsWith('en')) || vs[0];
  }
  function speak(text, { lang = 'en-IN', rate = 0.92, onend } = {}) {
    if (!('speechSynthesis' in window) || !prefs.narration || prefs.muted) { onend && onend(); return; }
    speechSynthesis.cancel();
    voice = voice || pickVoice(lang);
    const u = new SpeechSynthesisUtterance(text); if (voice) u.voice = voice; u.lang = lang; u.rate = rate; u.pitch = 1;
    if (musicBus) { musicBus.gain.setTargetAtTime(prefs.music * 0.12, ctx.currentTime, 0.3); }
    u.onend = () => { if (musicBus) musicBus.gain.setTargetAtTime(prefs.music * 0.35, ctx.currentTime, 0.8); onend && onend(); };
    speechSynthesis.speak(u);
  }
  function stopSpeech() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { voice = null; };

  // ---------- prefs ----------
  function set(key, val) {
    prefs[key] = val; save();
    if (!ctx) return;
    if (key === 'muted') master.gain.setTargetAtTime(val ? 0 : 1, ctx.currentTime, 0.05);
    if (key === 'music') { musicBus.gain.setTargetAtTime(val * 0.35, ctx.currentTime, 0.1); if (fileMusic) fileMusic.volume = val; }
    if (key === 'sfx') sfxBus.gain.setTargetAtTime(val * 0.6, ctx.currentTime, 0.1);
    if (key === 'narration' && !val) stopSpeech();
    if (key === 'muted' && val) stopSpeech();
  }

  return { init, play, setMood, stopMusic, speak, stopSpeech, prefs, set };
})();
