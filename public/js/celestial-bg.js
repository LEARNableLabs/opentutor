// Whisper-quiet Celestial Knowledge Map canvas for the landing page.
// Adapts to light (#FAF9F6) and dark (#0C0D0D) themes; renders a static frame by default
// and only animates when explicitly opted in (`data-bg-motion="on"` or `localStorage['opentutor-bg-motion'] = 'on'`)
// and reduced motion is not preferred.
export function initCelestialBg() {
  const canvas = document.querySelector?.('#bg-canvas');
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const motionMedia = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let reducedMotion = !!motionMedia?.matches;
  const readBgMotionPref = () => {
    try {
      return window.localStorage?.getItem?.('opentutor-bg-motion') === 'on';
    } catch {
      return false;
    }
  };
  const shouldAnimate = () => !reducedMotion
    && (document.documentElement?.getAttribute?.('data-bg-motion') === 'on' || readBgMotionPref());
  let rafId = 0;
  const darkMedia = window.matchMedia?.('(prefers-color-scheme: dark)');
  const isDarkTheme = () => {
    const t = document.documentElement?.getAttribute?.('data-theme');
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return !!darkMedia?.matches;
  };

  let nodes = [];
  let edges = [];
  let pulses = [];
  const mouse = { x: -999, y: -999, smoothX: -999, smoothY: -999 };

  function initNodes() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    const cols = Math.max(5, Math.min(8, Math.round(w / 190)));
    const rows = Math.max(4, Math.min(6, Math.round(h / 180)));
    nodes = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const bx = ((c + 0.5) / cols) * w;
        const by = ((r + 0.5) / rows) * h;
        const jx = (Math.random() - 0.5) * (w / cols) * 0.72;
        const jy = (Math.random() - 0.5) * (h / rows) * 0.72;
        const isAnchor = (r + c) % 4 === 0;
        const isSpark = (r * 3 + c) % 5 === 0;
        nodes.push({
          x: bx + jx,
          y: by + jy,
          homeX: bx + jx,
          homeY: by + jy,
          driftAmpX: 6 + Math.random() * 14,
          driftAmpY: 6 + Math.random() * 14,
          driftSpeed: 0.00018 + Math.random() * 0.00022,
          phase: Math.random() * Math.PI * 2,
          r: isAnchor ? 3.2 : 1.5 + Math.random() * 1.1,
          isAnchor,
          isSpark,
        });
      }
    }
    edges = [];
    const seen = new Set();
    for (let i = 0; i < nodes.length; i++) {
      const dists = nodes
        .map((n, j) => ({
          j,
          d: i === j ? Infinity : Math.hypot(nodes[i].homeX - n.homeX, nodes[i].homeY - n.homeY),
        }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      for (const { j, d } of dists) {
        if (d > Math.max(w, h) * 0.28) continue;
        const key = i < j ? `${i}-${j}` : `${j}-${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ a: i, b: j, curve: (Math.random() - 0.5) * 34 });
      }
    }
    pulses = Array.from({ length: Math.min(7, edges.length) }, (_, idx) => ({
      edgeIdx: Math.floor((idx / 7) * edges.length),
      t: Math.random(),
      speed: 0.0014 + Math.random() * 0.0012,
      dir: Math.random() > 0.5 ? 1 : -1,
    }));
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initNodes();
    if (!shouldAnimate()) draw(0);
  }

  function drawMiniSpark(x, y, size, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.quadraticCurveTo(x, y, x + size, y);
    ctx.quadraticCurveTo(x, y, x, y + size);
    ctx.quadraticCurveTo(x, y, x - size, y);
    ctx.quadraticCurveTo(x, y, x, y - size);
    ctx.fill();
  }

  function quadPoint(ax, ay, cx, cy, bx, by, t) {
    const inv = 1 - t;
    return {
      x: inv * inv * ax + 2 * inv * t * cx + t * t * bx,
      y: inv * inv * ay + 2 * inv * t * cy + t * t * by,
    };
  }

  function draw(t) {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const isDark = isDarkTheme();
    const rgb = isDark ? '108, 199, 154' : '0, 105, 62';
    const animating = shouldAnimate();
    const time = animating ? t : 0;
    mouse.smoothX += (mouse.x - mouse.smoothX) * 0.08;
    mouse.smoothY += (mouse.y - mouse.smoothY) * 0.08;

    // Centered faint astrolabe orbital arcs
    const orbX = w * 0.5;
    const orbY = h * 0.3;
    const radii = [Math.min(w, h) * 0.34, Math.min(w, h) * 0.48, Math.min(w, h) * 0.64];
    ctx.save();
    ctx.translate(orbX, orbY);
    radii.forEach((rad, i) => {
      ctx.save();
      ctx.rotate(time * 0.000016 * (i % 2 === 0 ? 1 : -1) + i * 1.1);
      ctx.strokeStyle = `rgba(${rgb}, ${(isDark ? 0.065 : 0.05) - i * 0.01})`;
      ctx.lineWidth = 1;
      ctx.setLineDash(i === 1 ? [5, 11] : [100, 32]);
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
    ctx.restore();

    for (const n of nodes) {
      n.x = n.homeX + Math.sin(time * n.driftSpeed + n.phase) * n.driftAmpX;
      n.y = n.homeY + Math.cos(time * n.driftSpeed * 0.85 + n.phase) * n.driftAmpY;
    }

    for (const e of edges) {
      const a = nodes[e.a];
      const b = nodes[e.b];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      e.cx = mx - (dy / len) * e.curve;
      e.cy = my + (dx / len) * e.curve;
      const md = Math.hypot(mx - mouse.smoothX, my - mouse.smoothY);
      const near = md < 220 ? 1 - md / 220 : 0;
      ctx.strokeStyle = `rgba(${rgb}, ${((isDark ? 0.095 : 0.075) + near * (isDark ? 0.22 : 0.16)).toFixed(3)})`;
      ctx.lineWidth = 0.9 + near * 0.6;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(e.cx, e.cy, b.x, b.y);
      ctx.stroke();
    }

    if (!reducedMotion) {
      for (const p of pulses) {
        const e = edges[p.edgeIdx];
        if (!e) continue;
        p.t += p.speed * p.dir;
        if (p.t > 1 || p.t < 0) {
          p.edgeIdx = Math.floor(Math.random() * edges.length);
          p.dir = Math.random() > 0.5 ? 1 : -1;
          p.t = p.dir === 1 ? 0 : 1;
          continue;
        }
        const a = nodes[e.a];
        const b = nodes[e.b];
        const pt = quadPoint(a.x, a.y, e.cx, e.cy, b.x, b.y, p.t);
        const fade = Math.sin(p.t * Math.PI);
        const g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, 12);
        g.addColorStop(0, `rgba(${rgb}, ${(fade * (isDark ? 0.55 : 0.42)).toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    for (const n of nodes) {
      const md = Math.hypot(n.x - mouse.smoothX, n.y - mouse.smoothY);
      const near = md < 210 ? 1 - md / 210 : 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * 0.001 + n.phase);
      const alpha = (isDark ? 0.24 : 0.18) + pulse * 0.08 + near * 0.42;
      if (n.isSpark) {
        drawMiniSpark(n.x, n.y, 5.2 + near * 3, `rgba(${rgb}, ${alpha.toFixed(3)})`);
      } else {
        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + near * 1.1, 0, Math.PI * 2);
        ctx.fill();
        if (n.isAnchor) {
          ctx.strokeStyle = `rgba(${rgb}, ${(alpha * 0.45).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r + 5 + pulse * 2 + near * 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // Soft radial legibility veil behind the centered hero
    const veil = ctx.createRadialGradient(w * 0.5, h * 0.34, 40, w * 0.5, h * 0.34, Math.max(w, h) * 0.44);
    const bgRgb = isDark ? '12, 13, 13' : '250, 249, 246';
    veil.addColorStop(0, `rgba(${bgRgb}, 0.78)`);
    veil.addColorStop(0.6, `rgba(${bgRgb}, 0.24)`);
    veil.addColorStop(1, `rgba(${bgRgb}, 0)`);
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, w, h);

    if (animating && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(draw);
    } else {
      rafId = 0;
    }
  }

  function syncAnimation() {
    if (!shouldAnimate()) {
      if (rafId && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId);
      rafId = 0;
      draw(0);
    } else if (!rafId && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(draw);
    }
  }

  window.addEventListener?.('pointermove', (e) => {
    if (!shouldAnimate()) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    if (mouse.smoothX < -500) {
      mouse.smoothX = mouse.x;
      mouse.smoothY = mouse.y;
    }
  });
  window.addEventListener?.('resize', resize);
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      syncAnimation();
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-bg-motion'],
    });
  }
  darkMedia?.addEventListener?.('change', () => {
    if (!shouldAnimate()) draw(0);
  });
  motionMedia?.addEventListener?.('change', (e) => {
    reducedMotion = !!e.matches;
    syncAnimation();
  });
  resize();
  if (shouldAnimate() && typeof window.requestAnimationFrame === 'function') {
    rafId = window.requestAnimationFrame(draw);
  }
}

if (typeof document !== 'undefined') {
  initCelestialBg();
}
