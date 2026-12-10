// =====================================================================
// Visual effects — floating numbers, particle bursts, confetti, screen shake,
// ambient particle layers for the cinematic turn intros.
// =====================================================================
const FX = (() => {
  const layer = () => document.getElementById('fx-layer');
  const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function rectOf(target) {
    if (!target) return { x: innerWidth / 2, y: innerHeight / 2 };
    if (target.x !== undefined) return target;
    const r = target.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function float(target, text, color = '#fff', delay = 0) {
    setTimeout(() => {
      const { x, y } = rectOf(target);
      const el = document.createElement('div'); el.className = 'fx-float'; el.textContent = text;
      el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.color = color;
      layer().appendChild(el); setTimeout(() => el.remove(), 1500);
    }, delay);
  }

  function burst(target, color = '#e8a33d', n = 18) {
    if (reduce()) return;
    const { x, y } = rectOf(target);
    for (let i = 0; i < n; i++) {
      const p = document.createElement('div'); p.className = 'fx-particle';
      const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 70;
      p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.background = color;
      p.style.setProperty('--dx', Math.cos(a) * d + 'px'); p.style.setProperty('--dy', Math.sin(a) * d + 'px');
      layer().appendChild(p); setTimeout(() => p.remove(), 900);
    }
  }

  function confetti(n = 120) {
    if (reduce()) return;
    const colors = ['#e8a33d', '#c0392b', '#4a90e2', '#4caf50', '#ec4899', '#fff'];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('div'); c.className = 'fx-confetti';
      c.style.left = Math.random() * 100 + 'vw'; c.style.background = colors[i % colors.length];
      c.style.animationDelay = Math.random() * 0.6 + 's'; c.style.animationDuration = 2.2 + Math.random() * 1.8 + 's';
      c.style.setProperty('--rot', (Math.random() * 720 - 360) + 'deg'); c.style.setProperty('--drift', (Math.random() * 200 - 100) + 'px');
      layer().appendChild(c); setTimeout(() => c.remove(), 4800);
    }
  }

  function shake(el = document.getElementById('app'), strength = 1) {
    if (reduce()) return;
    el.style.setProperty('--shake', strength * 6 + 'px');
    el.classList.remove('fx-shake'); void el.offsetWidth; el.classList.add('fx-shake');
    setTimeout(() => el.classList.remove('fx-shake'), 500);
  }

  function flash(color = 'rgba(192,57,43,.35)') {
    const f = document.createElement('div'); f.className = 'fx-flash'; f.style.background = color;
    layer().appendChild(f); setTimeout(() => f.remove(), 600);
  }

  // Ambient particle layer for cinematic scenes. kind: fog | dust | sparks | rain | petals | stars
  function ambient(container, kind = 'dust') {
    if (reduce() || !container) return;
    const count = { fog: 6, dust: 40, sparks: 50, rain: 90, petals: 26, stars: 70 }[kind] || 30;
    for (let i = 0; i < count; i++) {
      const p = document.createElement('div'); p.className = `amb amb-${kind}`;
      p.style.left = Math.random() * 100 + '%'; p.style.top = Math.random() * 100 + '%';
      p.style.animationDelay = -Math.random() * 12 + 's';
      p.style.animationDuration = ({ fog: 28, dust: 14, sparks: 4, rain: 0.9, petals: 11, stars: 4 }[kind] * (0.6 + Math.random() * 0.8)) + 's';
      container.appendChild(p);
    }
  }

  return { float, burst, confetti, shake, flash, ambient };
})();
