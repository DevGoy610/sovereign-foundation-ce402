// ============================================================================
// animations.js — Anime.js choreography (decorative; never gates any content)
//   • intro      : crest line-drawing, hero title letter-by-letter, staggered tiles
//   • reveals    : IntersectionObserver section reveals, chip pop, gold rule drawing in
//   • pointer    : spotlight that follows the cursor over every card, button ripples
//   • ambient    : gently floating seals
//   • nav        : a gold indicator that glides between the active links
//   • interaction motion stays 250–450 ms, transform/opacity only; ambient loops are slow
//   • everything is off under prefers-reduced-motion: reduce, and if Anime.js fails to load
//     the page just renders without motion
// ============================================================================

const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ready = () => typeof window.anime === 'function' && !reduce();

/** Wrap every letter of the hero title in a span so they can be staggered. */
function splitTitle() {
  const out = [];
  document.querySelectorAll('.hero-title .split').forEach((w) => {
    const txt = w.textContent; w.textContent = '';
    [...txt].forEach((c) => { const s = document.createElement('span'); s.className = 'ch'; s.setAttribute('aria-hidden', 'true'); s.textContent = c; w.append(s); out.push(s); });
  });
  return out;
}

/** The opening sequence: ~1.4 s in total, played once. */
function intro() {
  const a = window.anime, hero = document.querySelector('.hero');
  const chars = splitTitle();
  const tiles = [...document.querySelectorAll('.hero-stats > *')];
  tiles.forEach((t) => { t.style.opacity = '0'; });
  const fin = () => { hero.classList.add('intro-done'); tiles.forEach((t) => { t.style.opacity = ''; t.style.transform = ''; }); chars.forEach((c) => { c.style.transform = ''; c.style.opacity = ''; }); };
  a.timeline({ easing: 'easeOutExpo', complete: fin })
    .add({ targets: '.crest-ring, .crest-crown, .crest-base', strokeDashoffset: [a.setDashoffset, 0], duration: 1000, delay: a.stagger(140), easing: 'easeInOutSine' }, 0)
    .add({ targets: '.hero .eyebrow', opacity: [0, 1], translateY: [14, 0], duration: 450 }, 80)
    .add({ targets: chars, opacity: [0, 1], translateY: [46, 0], rotateX: [-80, 0], duration: 720, delay: a.stagger(40) }, 160)
    .add({ targets: '.hero [data-intro]:not(.eyebrow)', opacity: [0, 1], translateY: [16, 0], duration: 450, delay: a.stagger(90) }, 640)
    .add({ targets: tiles, opacity: [0, 1], translateY: [26, 0], scale: [0.93, 1], duration: 450, delay: a.stagger(60) }, 780);
}

/** Slow floating of the standards "seals" under the hero title. */
function ambient() {
  window.anime({ targets: '.seals span', translateY: [-2, 3], duration: 2600, delay: window.anime.stagger(260), direction: 'alternate', loop: true, easing: 'easeInOutSine' });
}

/** Pointer spotlight for cards + gold ripple on buttons (event delegation → cheap). */
function pointerFx() {
  document.addEventListener('pointermove', (e) => {
    const c = e.target.closest && e.target.closest('.card');
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.btn');
    if (!b || b.disabled || !ready()) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 1.2;
    const dot = document.createElement('span'); dot.className = 'rip';
    Object.assign(dot.style, { width: `${d}px`, height: `${d}px`, left: `${e.clientX - r.left - d / 2}px`, top: `${e.clientY - r.top - d / 2}px` });
    b.append(dot);
    window.anime({ targets: dot, scale: [0, 1], opacity: [0.5, 0], duration: 450, easing: 'easeOutQuad', complete: () => dot.remove() });
  });
}

/** Call once after DOM + modules are built. */
export function initAnimations() {
  pointerFx();
  if (!ready()) return;                                   // no class added ⇒ nothing is ever hidden
  const root = document.documentElement;
  root.classList.add('js-anim');

  const reveal = (el) => {
    if (el.dataset.revealed) return;
    el.dataset.revealed = '1';
    // watchdog: if frames are starved (slow device / throttled tab) never leave a section half-hidden
    setTimeout(() => {
      const t = [el, ...el.querySelectorAll('.card, .sec-head .chip, .sec-head .rule')];
      window.anime.remove(t);
      t.forEach((n) => { n.style.opacity = ''; n.style.transform = ''; });
      el.classList.add('is-in'); el.querySelector(':scope > .sec-head')?.classList.add('rule-in');
    }, 2200);
    const kids = el.hasAttribute('data-stagger') ? [...el.children] : [];
    window.anime({
      targets: el, opacity: [0, 1], translateY: [22, 0], duration: 450, easing: 'easeOutCubic',
      complete: () => { el.style.transform = ''; el.style.opacity = ''; el.classList.add('is-in'); },
    });
    const head = el.querySelector(':scope > .sec-head');
    if (head) {
      const rule = head.querySelector('.rule'), chip = head.querySelector('.chip');
      window.anime({ targets: rule, scaleX: [0, 1], duration: 650, easing: 'easeOutCubic', complete: () => { rule.style.transform = ''; head.classList.add('rule-in'); } });
      window.anime({ targets: chip, scale: [0.4, 1], rotate: ['-90deg', '0deg'], opacity: [0, 1], duration: 450, easing: 'easeOutBack' });
    }
    const cards = [...el.querySelectorAll(':scope .card')].slice(0, 6);
    if (cards.length) {
      cards.forEach((k) => { k.style.opacity = '0'; });
      window.anime({ targets: cards, opacity: [0, 1], translateY: [26, 0], duration: 450, easing: 'easeOutCubic', delay: window.anime.stagger(90, { start: 140 }), complete: () => cards.forEach((k) => { k.style.opacity = ''; k.style.transform = ''; }) });
    }
    if (kids.length) {
      kids.forEach((k) => { k.style.opacity = '0'; });
      window.anime({
        targets: kids, opacity: [0, 1], translateY: [14, 0], duration: 380, easing: 'easeOutQuad', delay: window.anime.stagger(70, { start: 90 }),
        complete: () => kids.forEach((k) => { k.style.opacity = ''; k.style.transform = ''; }),
      });
    }
  };

  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { reveal(e.target); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.04 });
  document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

  intro(); ambient();

  // safety net: never leave content hidden if something goes wrong
  setTimeout(() => {
    const hero = document.querySelector('.hero');
    if (hero && !hero.classList.contains('intro-done')) {              // slow / throttled device: skip to the end state
      window.anime.remove('.hero .ch, .hero [data-intro], .hero-stats > *, .crest-ring, .crest-crown, .crest-base');
      hero.classList.add('intro-done');
      document.querySelectorAll('.hero .ch, .hero [data-intro], .hero-stats > *').forEach((k) => { k.style.opacity = ''; k.style.transform = ''; });
      document.querySelectorAll('.crest-ring, .crest-crown, .crest-base').forEach((p) => { p.style.strokeDashoffset = '0'; });
    }
    root.classList.remove('js-anim');
    document.querySelectorAll('.card, .hero-stats > *').forEach((k) => { if (k.style.opacity === '0') k.style.opacity = ''; });
    document.querySelectorAll('.sec-head').forEach((s) => s.classList.add('rule-in'));
  }, 8000);
}

/** A gold bar that glides under the active navigation link. */
export function navIndicator(nav) {
  const bar = document.createElement('span'); bar.className = 'nav-ind'; nav.append(bar);
  let first = true;
  return (link) => {
    if (!link) return;
    const x = link.offsetLeft + 8, w = Math.max(16, link.offsetWidth - 16);
    if (first || !ready()) { bar.style.transform = `translateX(${x}px)`; bar.style.width = `${w}px`; first = false; }
    else { window.anime.remove(bar); window.anime({ targets: bar, translateX: x, width: w, duration: 380, easing: 'easeOutCubic' }); }
    if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: Math.max(0, link.offsetLeft - 40), behavior: reduce() ? 'auto' : 'smooth' });
  };
}

/** Smooth transition when a preset is loaded: cards dip and rise with a short stagger (≈ 320 ms). */
export function presetSwitch() {
  if (!ready()) return;
  const cards = [...document.querySelectorAll('main .card')].filter((c) => {
    const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight * 1.2;   // only what is on screen
  });
  if (!cards.length) return;
  window.anime.remove(cards);
  window.anime({
    targets: cards, opacity: [0.3, 1], translateY: [12, 0], duration: 360, easing: 'easeOutQuad',
    delay: window.anime.stagger(36), complete: () => cards.forEach((c) => { c.style.opacity = ''; c.style.transform = ''; }),
  });
}

/** Brief golden highlight on a changed numeric result (≈ 450 ms). */
export function flash(el) {
  if (!ready() || !el) return;
  window.anime.remove(el);
  window.anime({ targets: el, backgroundColor: ['rgba(248,226,154,0.38)', 'rgba(248,226,154,0)'], scale: [1.04, 1], duration: 450, easing: 'easeOutQuad' });
}

/** Count-up for hero stat numbers (350 ms). */
export function tween(el, from, to, fmtFn) {
  if (!el) return;
  const set = (s) => { if (el.nodeType === 3) el.nodeValue = s; else el.textContent = s; };   // accepts an element or a bare text node
  if (!ready() || !Number.isFinite(from) || !Number.isFinite(to) || from === to) { set(fmtFn(to)); return; }
  const o = { v: from };
  window.anime({ targets: o, v: to, duration: 420, easing: 'easeOutCubic', round: 1000, update: () => set(fmtFn(o.v)), complete: () => set(fmtFn(to)) });
}
