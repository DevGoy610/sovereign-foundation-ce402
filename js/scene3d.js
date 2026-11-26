// ============================================================================
// scene3d.js — three.js visuals (decorative; the engineering maths never depends on it)
//   1. Backdrop  : fixed full-page canvas — drifting gold/amethyst star-dust + slow wireframe
//                  jewels, with scroll and pointer parallax.
//   2. Hero model: "the throne" — the active borehole's soil strata as stacked slabs, the
//                  footing (sized from B, L, Df) in burnished gold, a column and a crown
//                  jewel whose glow tells the verdict (emerald = sound, amber = settlement
//                  fails, ruby = bearing fails). Drag to turn it.
//   • If three.js (CDN) or WebGL is unavailable the page simply loses the 3-D layer.
//   • prefers-reduced-motion: a single still frame is drawn, no animation loop.
//   • rendering pauses when the tab is hidden / the hero scrolls out of view.
// ============================================================================

const reduce = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (t) => 1 - Math.pow(1 - t, 3);

const NOOP = { update() {}, pulse() {}, active: false };

/** Soft round sprite used for every glowing dot. */
function glowSprite(T) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.22, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}

// ------------------------------------------------------------------ backdrop
function makeBackdrop(T, canvas) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(55, 1, 0.1, 120);
  camera.position.set(0, 0, 16);
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const tex = glowSprite(T);

  // star-dust
  const N = small ? 650 : 1500;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), spd = new Float32Array(N);
  const palette = [new T.Color(0xf8e29a), new T.Color(0xe2b94f), new T.Color(0xa672ff), new T.Color(0x7f93ff), new T.Color(0xffffff)];
  const X = 30, Y = 20;
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 2 * X; pos[i * 3 + 1] = (Math.random() - 0.5) * 2 * Y; pos[i * 3 + 2] = -34 + Math.random() * 44;
    const c = palette[(Math.random() * palette.length) | 0]; const k = 0.45 + Math.random() * 0.55;
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    spd[i] = 0.12 + Math.random() * 0.5;
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3));
  const dust = new T.Points(geo, new T.PointsMaterial({ size: 0.34, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0.95 }));
  scene.add(dust);

  // slow wireframe jewels drifting far behind the content
  const jewels = new T.Group(); scene.add(jewels);
  const mats = [new T.LineBasicMaterial({ color: 0xe2b94f, transparent: true, opacity: 0.32 }), new T.LineBasicMaterial({ color: 0xa672ff, transparent: true, opacity: 0.34 })];
  const mk = (g, m, x, y, z, s) => { const l = new T.LineSegments(new T.EdgesGeometry(g), m); l.position.set(x, y, z); l.scale.setScalar(s); jewels.add(l); return l; };
  const items = [
    mk(new T.IcosahedronGeometry(1, 0), mats[0], -15, 6, -14, 3.4),
    mk(new T.OctahedronGeometry(1, 0), mats[1], 16, -3, -16, 3.8),
    mk(new T.DodecahedronGeometry(1, 0), mats[0], 11, 10, -22, 3.0),
    mk(new T.TetrahedronGeometry(1, 0), mats[1], -12, -9, -18, 2.6),
    mk(new T.OctahedronGeometry(1, 0), mats[0], 1, -14, -24, 3.2),
  ];

  let w = 1, h = 1, cap = small ? 1.25 : 1.6;
  const px = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener('pointermove', (e) => { px.tx = e.clientX / window.innerWidth - 0.5; px.ty = e.clientY / window.innerHeight - 0.5; }, { passive: true });
  function resize() {
    w = window.innerWidth; h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  resize(); window.addEventListener('resize', resize);

  return {
    resize,
    /** quality governor: 0 = full, 1 = cheaper (1× pixels, half the dust) */
    setQuality(q) { cap = q >= 1 ? 1 : (small ? 1.25 : 1.6); geo.setDrawRange(0, q >= 1 ? N >> 1 : N); resize(); },
    render(t, dt, animate) {
      if (animate) {
        const p = geo.attributes.position.array;
        for (let i = 0; i < N; i++) {
          let y = p[i * 3 + 1] + spd[i] * dt; if (y > Y) y -= 2 * Y; p[i * 3 + 1] = y;
          p[i * 3] += Math.sin(t * 0.25 + i) * 0.0016;
        }
        geo.attributes.position.needsUpdate = true;
        dust.rotation.y = Math.sin(t * 0.05) * 0.12;
        items.forEach((m, i) => { m.rotation.x = t * (0.05 + i * 0.012); m.rotation.y = t * (0.07 - i * 0.008); m.position.y += Math.sin(t * 0.3 + i * 1.7) * 0.0035; });
        px.x += (px.tx - px.x) * 0.04; px.y += (px.ty - px.y) * 0.04;
      }
      const sy = window.scrollY || 0;
      camera.position.x = px.x * 2.2; camera.position.y = -px.y * 1.6 - sy * 0.0032;
      camera.lookAt(0, -sy * 0.0032, 0);
      renderer.render(scene, camera);
    },
  };
}

// ---------------------------------------------------------------- hero model
const SLAB_COLOR = { fill: 0x4b3a8c, granular: 0xa87a2a, gravel: 0x6f6a90, cohesive: 0x2f48b8 };
const VERDICT = { sound: 0x35e6a8, warn: 0xffb84a, breach: 0xff4d6d };

function makeHero(T, host) {
  const canvas = document.createElement('canvas');
  host.prepend(canvas);
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0); renderer.outputEncoding = T.sRGBEncoding;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(0, 1.5, 11.5); camera.lookAt(0, 0.1, 0);
  const tex = glowSprite(T);

  scene.add(new T.AmbientLight(0x8d7fcf, 0.5));
  const key = new T.DirectionalLight(0xffe6ad, 0.95); key.position.set(4, 7, 6); scene.add(key);
  const rim = new T.PointLight(0x8a63ff, 2.0, 30); rim.position.set(-6, 2, -4); scene.add(rim);
  const fill = new T.PointLight(0x35d0b0, 0.7, 24); fill.position.set(5, -3, 5); scene.add(fill);

  const root = new T.Group(); scene.add(root);
  root.rotation.set(0.12, -0.55, 0);
  root.position.y = 0.2;
  const model = new T.Group(); root.add(model);

  // crown jewel + orbiting rings + halo — persistent across rebuilds
  const jewel = new T.Group(); root.add(jewel);
  const gemMat = new T.MeshStandardMaterial({ color: 0xfff1c0, emissive: VERDICT.sound, emissiveIntensity: 0.95, roughness: 0.12, metalness: 0.35, flatShading: true });
  const gem = new T.Mesh(new T.OctahedronGeometry(0.46, 0), gemMat); gem.scale.set(1, 1.5, 1); jewel.add(gem);
  const gemEdges = new T.LineSegments(new T.EdgesGeometry(gem.geometry), new T.LineBasicMaterial({ color: 0xfff3c8, transparent: true, opacity: 0.9 }));
  gemEdges.scale.copy(gem.scale); jewel.add(gemEdges);
  const halo = new T.Sprite(new T.SpriteMaterial({ map: tex, color: VERDICT.sound, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(3.4); jewel.add(halo);
  const ringMat = new T.MeshBasicMaterial({ color: 0xe2b94f, transparent: true, opacity: 0.8 });
  const rings = [0.95, 1.28, 1.62].map((r, i) => {
    const m = new T.Mesh(new T.TorusGeometry(r, 0.013 + i * 0.002, 8, 120), ringMat);
    m.rotation.set(1.1 + i * 0.5, i * 0.7, i * 0.4); jewel.add(m); return m;
  });
  // sparkles circling the jewel
  const SP = 90, sp = new Float32Array(SP * 3), sph = [];
  for (let i = 0; i < SP; i++) sph.push({ a: Math.random() * 6.28, r: 1.1 + Math.random() * 1.1, y: (Math.random() - 0.5) * 1.8, s: 0.25 + Math.random() * 0.6 });
  const spGeo = new T.BufferGeometry(); spGeo.setAttribute('position', new T.BufferAttribute(sp, 3));
  const sparkles = new T.Points(spGeo, new T.PointsMaterial({ size: 0.16, map: tex, color: 0xfff0b0, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
  jewel.add(sparkles);

  let sig = '', popT = 1, pulseT = 1, gemY = 1.9;
  const target = new T.Color(VERDICT.sound);

  function build(state, results) {
    while (model.children.length) { const c = model.children.pop(); disposeTree(c); }
    const layers = state.site.layers, f = state.footing;
    const total = Math.max(1, layers[layers.length - 1].bottom);
    const H = 2.7, W = 3.6, gap = 0.025;
    const scale = H / total;
    let prev = 0, cum = 0;
    const heights = layers.map((l) => { const hh = Math.max(0.15, (l.bottom - prev) * scale); prev = l.bottom; return hh; });
    layers.forEach((l, i) => {
      const hh = heights[i];
      const base = new T.Color(SLAB_COLOR[l.type] ?? SLAB_COLOR.fill);
      base.offsetHSL(0, 0, ((i % 3) - 1) * 0.035);
      const mat = new T.MeshStandardMaterial({ color: base, roughness: 0.62, metalness: 0.12, transparent: true, opacity: 0.92 });
      const geo = new T.BoxGeometry(W, hh - gap, W);
      const m = new T.Mesh(geo, mat); m.position.y = -(cum + hh / 2); model.add(m);
      const e = new T.LineSegments(new T.EdgesGeometry(geo), new T.LineBasicMaterial({ color: 0xf8e29a, transparent: true, opacity: 0.38 }));
      e.position.copy(m.position); model.add(e);
      cum += hh;
    });
    const totalH = cum;
    // design water table (Aug)
    const wt = clamp((state.site.wtAug || 0) * scale, 0.02, totalH);
    const water = new T.Mesh(new T.PlaneGeometry(W + 0.12, W + 0.12), new T.MeshBasicMaterial({ color: 0x59b8ff, transparent: true, opacity: 0.2, side: T.DoubleSide, depthWrite: false }));
    water.rotation.x = -Math.PI / 2; water.position.y = -wt; model.add(water);
    // footing in burnished gold
    const ref = 6, fw = clamp((f.B || 2) * W / ref, 0.5, W - 0.2);
    const fl = f.shape === 'strip' ? W - 0.2 : f.shape === 'circle' ? fw : clamp((f.L || f.B || 2) * W / ref, 0.5, W - 0.2);
    const tF = 0.26, base = -clamp((f.Df || 1.5) * scale, 0.12, totalH * 0.85);
    const goldMat = new T.MeshStandardMaterial({ color: 0xe2b94f, emissive: 0x3d2b04, roughness: 0.28, metalness: 0.85 });
    const fgeo = f.shape === 'circle' ? new T.CylinderGeometry(fw / 2, fw / 2, tF, 48) : new T.BoxGeometry(fw, tF, fl);
    const foot = new T.Mesh(fgeo, goldMat); foot.position.y = base + tF / 2; model.add(foot);
    const fe = new T.LineSegments(new T.EdgesGeometry(fgeo), new T.LineBasicMaterial({ color: 0xfff3c8 })); fe.position.copy(foot.position); model.add(fe);
    // column + capital
    const colTop = 1.15, colH = colTop - (base + tF);
    const col = new T.Mesh(new T.BoxGeometry(0.34, colH, 0.34), new T.MeshStandardMaterial({ color: 0xe9e0ff, roughness: 0.35, metalness: 0.3 }));
    col.position.y = base + tF + colH / 2; model.add(col);
    const cap = new T.Mesh(new T.BoxGeometry(0.62, 0.1, 0.62), goldMat); cap.position.y = colTop + 0.05; model.add(cap);
    // ground plate hairline
    const ground = new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(W + 0.5, W + 0.5)), new T.LineBasicMaterial({ color: 0xa672ff, transparent: true, opacity: 0.6 }));
    ground.rotation.x = -Math.PI / 2; model.add(ground);
    gemY = colTop + 0.95;
    model.position.y = -0.15;                   // stack + column + jewel span ≈ −2.7 … +3.2 → already centred on the camera target
    jewel.position.y = model.position.y + gemY;
  }

  function verdict(r) {
    if (!r) return VERDICT.sound;
    if (!r.bearing.ok) return VERDICT.breach;
    return r.settle && r.settle.lim && !r.settle.lim.ok ? VERDICT.warn : VERDICT.sound;
  }

  // pointer drag with inertia
  const drag = { on: false, x: 0, vy: 0, idle: 0 };
  host.addEventListener('pointerdown', (e) => { drag.on = true; drag.x = e.clientX; drag.vy = 0; try { host.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ } });
  host.addEventListener('pointermove', (e) => {
    if (drag.on) { const dx = e.clientX - drag.x; drag.x = e.clientX; root.rotation.y += dx * 0.011; drag.vy = dx * 0.011; }
    const r = host.getBoundingClientRect(); tilt.tx = ((e.clientY - r.top) / r.height - 0.5) * 0.35; tilt.ty = 0;
  });
  const end = () => { drag.on = false; drag.idle = 0; };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end); host.addEventListener('pointerleave', () => { tilt.tx = 0; });
  const tilt = { x: 0, tx: 0, ty: 0 };

  let w = 1, h = 1, cap = 2;
  function resize() {
    w = Math.max(1, host.clientWidth); h = Math.max(1, host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    camera.position.z = w / h < 1.05 ? 13.2 : 11.5;
  }
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(host); else window.addEventListener('resize', resize);

  return {
    resize,
    setQuality(q) { cap = q >= 1 ? 1 : 2; resize(); },
    update(state, results) {
      const s = [state.site.layers.map((l) => `${l.type}${l.bottom}`).join('|'), state.site.wtAug, state.footing.B, state.footing.L, state.footing.Df, state.footing.shape].join('/');
      if (s !== sig) { sig = s; build(state, results); popT = 0; }
      target.setHex(verdict(results));
    },
    pulse() { pulseT = 0; popT = Math.min(popT, 0.35); },
    render(t, dt, animate) {
      if (animate) {
        popT = Math.min(1, popT + dt / 0.7); pulseT = Math.min(1, pulseT + dt / 0.9);
        if (!drag.on) { drag.idle += dt; drag.vy *= 0.94; root.rotation.y += drag.vy * 0.6 + dt * (drag.idle > 1.2 ? 0.22 : 0.0); }
        tilt.x += (tilt.tx - tilt.x) * 0.06; root.rotation.x = 0.12 + tilt.x;
        const e = ease(popT);
        model.scale.set(1, 0.7 + 0.3 * e, 1); model.scale.x = model.scale.z = 0.9 + 0.1 * e;
        jewel.position.y = model.position.y + gemY + Math.sin(t * 1.6) * 0.09 + (1 - e) * 0.6;
        gem.rotation.y = t * 0.9; gemEdges.rotation.y = gem.rotation.y;
        rings.forEach((r, i) => { r.rotation.z += dt * (0.5 + i * 0.25) * (i % 2 ? -1 : 1); r.rotation.x += dt * 0.12; });
        const pu = 1 + Math.sin(pulseT * Math.PI) * 0.55;
        jewel.scale.setScalar(pu);
        gemMat.emissive.lerp(target, 0.08); halo.material.color.lerp(target, 0.08);
        gemMat.emissiveIntensity = 0.85 + Math.sin(t * 2.2) * 0.18;
        const p = spGeo.attributes.position.array;
        sph.forEach((s, i) => { s.a += dt * s.s; p[i * 3] = Math.cos(s.a) * s.r; p[i * 3 + 2] = Math.sin(s.a) * s.r; p[i * 3 + 1] = s.y + Math.sin(t * s.s * 2 + i) * 0.12; });
        spGeo.attributes.position.needsUpdate = true;
        rim.position.x = Math.sin(t * 0.5) * 6; rim.position.z = Math.cos(t * 0.5) * 6 - 2;
      } else {
        gemMat.emissive.copy(target); halo.material.color.copy(target);
        model.scale.set(1, 1, 1); jewel.position.y = model.position.y + gemY;
      }
      renderer.render(scene, camera);
    },
  };
}

// ------------------------------------------------------------------ driver
/**
 * Create both scenes and start the shared render loop.
 * @returns {{update(state, results):void, pulse():void, active:boolean}}
 */
export function initScenes(heroHost) {
  const T = window.THREE;
  if (!T) { document.body.classList.add('no-webgl'); return NOOP; }
  let bg, hero;
  try {
    bg = makeBackdrop(T, document.getElementById('bg3d'));
    hero = makeHero(T, heroHost);
  } catch (err) {
    console.warn('three.js scene disabled:', err && err.message);
    document.body.classList.add('no-webgl');
    return NOOP;
  }
  const still = reduce();
  let heroVisible = true, last = performance.now(), raf = 0, ema = 0.016, slow = 0, level = 0, tick = 0;
  if (window.IntersectionObserver) new IntersectionObserver((es) => { heroVisible = es[0].isIntersecting; }, { rootMargin: '80px' }).observe(heroHost);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const real = (now - last) / 1000, dt = Math.min(0.05, real); last = now;
    const t = now / 1000;
    // frame-rate governor: on slow machines first drop resolution / particles, then render the backdrop less often
    ema += (Math.min(real, 0.5) - ema) * 0.1;
    slow = ema > 0.045 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 45 && level < 2) { level++; slow = 0; bg.setQuality(1); hero.setQuality(1); }
    tick++;
    if (level < 2 || tick % 3 === 0) bg.render(t, dt * (level < 2 ? 1 : 3), true);
    if (heroVisible) hero.render(t, dt, true);
  }
  function stillFrame() { bg.render(0, 0, false); hero.render(0, 0, false); }

  if (still) {
    stillFrame();
    window.addEventListener('resize', () => { bg.resize(); hero.resize(); stillFrame(); });
    window.addEventListener('scroll', () => bg.render(0, 0, false), { passive: true });
  } else raf = requestAnimationFrame(frame);

  return {
    active: true,
    update(state, results) { hero.update(state, results); if (still) stillFrame(); },
    pulse() { hero.pulse(); },
  };
}
