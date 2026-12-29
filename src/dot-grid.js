// Dot Grid background (after React Bits' "Dot Grid"): a field of small dots that keeps moving on
// its own. A soft wave runs through the dots and an orange glow drifts across them; the glow follows
// the mouse, or a finger on phones, and drifts again once you let go.
// Light on phones: one small canvas, about 30 frames a second there, the plain dots drawn as a
// single shape, and it stops when it is off screen. When the phone asks for reduced motion it stays
// moving at full speed, only with a smaller wave and push (the user chose this on 2026-11-23).
//
//   const grid = mountDotGrid(element)   // fills the element (which must be positioned)
//   grid.destroy()

const MM = q => typeof matchMedia === 'function' && matchMedia(q).matches;
const REDUCED = MM('(prefers-reduced-motion: reduce)');
const COARSE = MM('(hover: none), (pointer: coarse)');

export function mountDotGrid(host, opts = {}) {
  const gap = opts.gap ?? 26;          // distance between dots, px
  const size = opts.size ?? 2.6;       // dot diameter, px
  const reach = opts.reach ?? (COARSE ? 170 : 140); // how far the glow reaches, px
  const push = opts.push ?? 7;         // how far dots lean away from the glow, px
  const wave = opts.wave ?? 1.6;       // how far the idle wave moves each dot, px
  const base = opts.base ?? [21, 23, 26, COARSE ? 0.17 : 0.13];
  const lit = opts.lit ?? [217, 79, 30, 0.95];
  const baseCss = `rgba(${base[0]},${base[1]},${base[2]},${base[3]})`;
  const BUCKETS = 16;
  const palette = Array.from({ length: BUCKETS }, (_, b) => {
    const k = (b + 0.5) / BUCKETS;
    const c = base.map((v, q) => Math.round(v + (lit[q] - v) * k));
    return `rgba(${c[0]},${c[1]},${c[2]},${c[3]})`;
  });
  const reach2 = reach * reach;
  const litDots = [];
  let diagBase = new Float32Array(1), cosD = new Float32Array(1), sinD = new Float32Array(1);
  let diagCount = 1;

  const canvas = document.createElement('canvas');
  canvas.className = 'dg-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  host.classList.add('dg-on');
  const ctx = canvas.getContext('2d');

  let w = 0, h = 0, dpr = 1, cols = 0, rows = 0;
  let gx = -9999, gy = -9999;          // where the glow is now (eases toward its target)
  let tx = 0, ty = 0;                  // where it is heading
  let px = 0, py = 0, lastTouch = -1e9; // last pointer / finger position
  let frame = 0, visible = true, last = 0, following = false;
  let rect = { left: 0, top: 0, right: 0, bottom: 0 };

  function resize() {
    const r = host.getBoundingClientRect();
    rect = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    w = Math.max(1, Math.round(r.width)); h = Math.max(1, Math.round(r.height));
    // Cap the backing store so a 4K screen never allocates a huge canvas.
    const raw = Math.min(devicePixelRatio || 1, COARSE ? 1.25 : 1.5);
    dpr = Math.max(0.6, Math.min(raw, Math.sqrt(4500000 / Math.max(1, w * h))));
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    cols = Math.ceil(w / gap) + 1; rows = Math.ceil(h / gap) + 1;
    diagCount = cols + rows - 1;
    diagBase = new Float32Array(diagCount); cosD = new Float32Array(diagCount); sinD = new Float32Array(diagCount);
    const ox = (w - (cols - 1) * gap) / 2, oy = (h - (rows - 1) * gap) / 2;
    for (let d = 0; d < diagCount; d++) diagBase[d] = (ox + oy + d * gap) * 0.018;
    if (gx < -999) { gx = w * 0.7; gy = h * 0.35; }
    draw(performance.now());
  }

  function draw(now) {
    const t = now / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const ox = (w - (cols - 1) * gap) / 2, oy = (h - (rows - 1) * gap) / 2;
    const r0 = size / 2, lean = REDUCED ? push * 0.5 : push, sway = REDUCED ? wave * 0.7 : wave;
    const waveT = t * 1.4;
    // Every dot on a diagonal shares one phase, so only cols+rows trig calls are needed.
    for (let d = 0; d < diagCount; d++) {
      const ph = diagBase[d] - waveT;
      cosD[d] = Math.cos(ph) * sway; sinD[d] = Math.sin(ph) * sway;
    }
    litDots.length = 0;
    ctx.fillStyle = baseCss;
    ctx.beginPath();
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const dg = i + j;
        let x = ox + i * gap + cosD[dg], y = oy + j * gap + sinD[dg];
        const dx = x - gx, dy = y - gy, dist2 = dx * dx + dy * dy;
        if (dist2 < reach2) {
          const dist = Math.sqrt(dist2);
          let k = 1 - dist / reach; k = k * k * (3 - 2 * k);
          if (dist > 0.5 && lean) { x += (dx / dist) * lean * k; y += (dy / dist) * lean * k; }
          litDots.push(x, y, k);
        } else {
          ctx.moveTo(x + r0, y);
          ctx.arc(x, y, r0, 0, Math.PI * 2);
        }
      }
    }
    ctx.fill();
    // Batch the lit dots into colour buckets instead of a new fill per dot.
    for (let b = 0; b < BUCKETS; b++) {
      let any = false;
      for (let n = 0; n < litDots.length; n += 3) {
        const k = litDots[n + 2];
        if (Math.min(BUCKETS - 1, (k * BUCKETS) | 0) !== b) continue;
        if (!any) { ctx.fillStyle = palette[b]; ctx.beginPath(); any = true; }
        const rr = r0 * (1 + k * (COARSE ? 1.1 : 0.7));
        ctx.moveTo(litDots[n] + rr, litDots[n + 1]);
        ctx.arc(litDots[n], litDots[n + 1], rr, 0, Math.PI * 2);
      }
      if (any) ctx.fill();
    }
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    const minMs = COARSE ? 32 : (following ? 16 : 32);
    if (last && now - last < minMs) return;
    last = now;
    const t = now / 1000;
    following = now - lastTouch < 1200;
    if (following) { tx = px; ty = py; }                   // following the pointer or finger
    else {                                                 // drifting on its own
      tx = w * (0.5 + 0.4 * Math.sin(t * 0.62));
      ty = h * (0.45 + 0.32 * Math.sin(t * 0.47 + 1.3));
    }
    const ease = following ? 0.25 : 0.07;
    gx += (tx - gx) * ease; gy += (ty - gy) * ease;
    draw(now);
  }
  const start = () => { if (!frame && visible) frame = requestAnimationFrame(tick); };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };

  function point(clientX, clientY) {
    if (!visible) return;
    if (clientY < rect.top || clientY > rect.bottom || clientX < rect.left || clientX > rect.right) return;
    px = clientX - rect.left; py = clientY - rect.top;
    lastTouch = performance.now();
  }
  const onPointer = e => point(e.clientX, e.clientY);
  const onTouch = e => { const tt = e.touches[0]; if (tt) point(tt.clientX, tt.clientY); };

  const ro = new ResizeObserver(resize);
  ro.observe(host);
  const io = new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    if (visible) { rect = host.getBoundingClientRect(); start(); } else stop();
  });
  io.observe(host);
  const onVis = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener('visibilitychange', onVis);
  addEventListener('pointermove', onPointer, { passive: true });
  addEventListener('pointerdown', onPointer, { passive: true });
  if (COARSE) addEventListener('touchmove', onTouch, { passive: true });   // only stores the point; drawing stays at 30 fps
  resize();
  start();

  return {
    destroy() {
      stop();
      ro.disconnect(); io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('pointermove', onPointer);
      removeEventListener('pointerdown', onPointer);
      removeEventListener('touchmove', onTouch);
      canvas.remove(); host.classList.remove('dg-on');
    },
  };
}

// Mounts a grid on every element matching `selector` inside `root` that has none yet.
const mounted = new Map();
export function mountDotGrids(root, selector) {
  for (const [el, g] of mounted) if (!el.isConnected) { g.destroy(); mounted.delete(el); }
  root.querySelectorAll(selector).forEach((el) => { if (!mounted.has(el)) mounted.set(el, mountDotGrid(el)); });
}
