// ============================================================================
// p3_bearing_capacity.js — Module P3: IS 6403:1981 bearing capacity
//   strip / square / rectangular / circular footings, general & local shear with
//   linear interpolation (29°–36°), shape / depth / inclination factors,
//   water-table factor W' (design WT), Meyerhof effective area B'×L' for eccentric loads.
// Units: kN, kPa, m, kN/m³, degrees.
// ============================================================================
import { h, field, numInput, selectInput, checkInput, table, stat, badge, fmt, plot, theme } from './ui.js';
import { effectiveStress, layerAt } from './p1_soil_profile.js';
import { applyColumnType } from './presets.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const tanD = (d) => Math.tan(d * D2R);

// ------------------------------------------------------------------ factors
/**
 * Bearing capacity factors (general shear).  IS 6403:1981 Table 1 (Cl. 5.1.1).
 *   Nq = e^(π tanφ)·tan²(45° + φ/2)        Reissner (1924) / Prandtl (1921)
 *   Nc = (Nq − 1)·cotφ                      Prandtl (1921);  φ = 0 → Nc = π + 2 = 5.14
 *   Nγ = 2(Nq + 1)·tanφ                     Vesic (1973) — the Nγ tabulated in IS 6403:1981 Table 1
 * Check: φ = 30° → Nc 30.14, Nq 18.40, Nγ 22.40;  φ = 35° → 46.12 / 33.30 / 48.03 (IS 6403 Table 1).
 */
export function bearingFactors(phi) {
  if (phi < 1e-6) return { Nc: Math.PI + 2, Nq: 1, Ng: 0 };
  const Nq = Math.exp(Math.PI * tanD(phi)) * tanD(45 + phi / 2) ** 2;     // IS 6403:1981 Table 1
  const Nc = (Nq - 1) / tanD(phi);                                          // IS 6403:1981 Table 1
  const Ng = 2 * (Nq + 1) * tanD(phi);                                      // IS 6403:1981 Table 1 (Vesic 1973)
  return { Nc, Nq, Ng };
}

/** Local-shear friction angle:  tan φm = (2/3)·tan φ.   IS 6403:1981 Cl. 5.1.1 (Note to Table 1: φ' = tan⁻¹(0.67 tanφ)). */
export const localPhi = (phi) => Math.atan((2 / 3) * tanD(phi)) * R2D;

/** Shape factors — IS 6403:1981 Cl. 5.1.2.1, Table 2.
 *  strip 1/1/1 · rectangle sc = sq = 1+0.2B/L, sγ = 1−0.4B/L · square 1.3/1.2/0.8 · circle 1.3/1.2/0.6 */
export function shapeFactors(kind, B, L) {
  switch (kind) {
    case 'strip':  return { sc: 1, sq: 1, sg: 1 };
    case 'square': return { sc: 1.3, sq: 1.2, sg: 0.8 };
    case 'circle': return { sc: 1.3, sq: 1.2, sg: 0.6 };
    default: { const r = B / L; return { sc: 1 + 0.2 * r, sq: 1 + 0.2 * r, sg: 1 - 0.4 * r }; }
  }
}

/** Depth factors — IS 6403:1981 Cl. 5.1.2.2.
 *  dc = 1 + 0.2·(Df/B)·tan(45°+φ/2);  dq = dγ = 1 + 0.1·(Df/B)·tan(45°+φ/2) for φ > 10°, else 1. */
export function depthFactors(phi, Df, B) {
  const rootNphi = tanD(45 + phi / 2);                                     // √Nφ
  const dc = 1 + 0.2 * (Df / B) * rootNphi;                                // IS 6403:1981 Cl. 5.1.2.2
  const dq = phi > 10 ? 1 + 0.1 * (Df / B) * rootNphi : 1;                 // IS 6403:1981 Cl. 5.1.2.2
  return { dc, dq, dg: dq };
}

/** Inclination factors — IS 6403:1981 Cl. 5.1.2.3.  ic = iq = (1 − α/90°)²,  iγ = (1 − α/φ)². */
export function inclinationFactors(alpha, phi) {
  const ic = (1 - alpha / 90) ** 2;                                        // IS 6403:1981 Cl. 5.1.2.3
  const ig = phi > 0 ? Math.max(0, 1 - alpha / phi) ** 2 : (alpha > 0 ? 0 : 1);   // IS 6403:1981 Cl. 5.1.2.3
  return { ic, iq: ic, ig };
}

/** Water-table correction W' — IS 6403:1981 Cl. 5.1.2.4.
 *  WT ≤ Df → 0.5 ; WT ≥ Df + B → 1.0 ; Df < WT < Df + B → linear interpolation. */
export function waterFactor(wtDepth, Df, B) {
  if (wtDepth <= Df) return 0.5;                                           // Cl. 5.1.2.4 (b)
  if (wtDepth >= Df + B) return 1.0;                                       // Cl. 5.1.2.4 (a)
  return 0.5 + 0.5 * (wtDepth - Df) / B;                                   // Cl. 5.1.2.4 (c)
}

// ----------------------------------------------------------- effective area
/**
 * Effective footing dimensions for eccentric loading.  IS 6403:1981 Cl. 5.0.1 (Meyerhof 1953):
 *   e = M/P ;  L' = L − 2e_L ;  B' = B − 2e_B ;  A' = B'·L'     (single or double eccentricity)
 */
export function effectiveDims({ shape, B, L, P, ML = 0, MB = 0 }) {
  const warn = [];
  const eL = P > 0 ? Math.abs(ML) / P : 0, eB = P > 0 ? Math.abs(MB) / P : 0;
  if (shape === 'circle') {
    const e = Math.hypot(eL, eB);
    const Bp = B - 2 * e;                                                  // equivalent-diameter approximation
    if (e > 0) warn.push('Circular footing: eccentricity handled as D′ = D − 2e (approximation).');
    if (e > B / 8) warn.push(`e = ${e.toFixed(3)} m exceeds D/8 — resultant outside the core of the circular base.`);
    return { Bp, Lp: Bp, eL, eB, A: Math.PI * Bp * Bp / 4, warn, kind: 'circle', Lfull: B };
  }
  const Lfull = shape === 'square' ? B : L;
  let Bp = B - 2 * eB, Lp = (shape === 'strip' ? Infinity : Lfull - 2 * eL);   // IS 6403:1981 Cl. 5.0.1
  if (shape === 'strip') {
    if (eL > 0) warn.push('Strip footing: only B-direction eccentricity (M_B) is meaningful.');
  } else {
    if (eL > Lfull / 6) warn.push(`e_L = ${eL.toFixed(3)} m > L/6 = ${(Lfull / 6).toFixed(3)} m — resultant outside the middle third (tension).`);
    if (eB > B / 6) warn.push(`e_B = ${eB.toFixed(3)} m > B/6 = ${(B / 6).toFixed(3)} m — resultant outside the middle third (tension).`);
  }
  if (!(Bp > 0) || !(Lp > 0)) warn.push('Eccentricity too large: effective dimension ≤ 0.');
  // IS 6403 defines B as the smaller side — swap if the eccentricity made B' > L'
  let kind = shape;
  if (shape !== 'strip' && Bp > Lp) [Bp, Lp] = [Lp, Bp];
  if (shape === 'square' && Math.abs(Bp - Lp) > 1e-9) kind = 'rect';       // loses its square shape under eccentricity
  const A = shape === 'strip' ? Bp * 1 : Bp * Lp;                          // strip: per metre run (kN/m, m²/m)
  return { Bp, Lp, eL, eB, A, warn, kind, Lfull };
}

// ----------------------------------------------------------- one-mode q_nu
/**
 * Net ultimate bearing capacity for one shear mode.  IS 6403:1981 Cl. 5.1.2 (general eq.):
 *   q_nu = c·Nc·sc·dc·ic + q·(Nq − 1)·sq·dq·iq + 0.5·B·γ·Nγ·sγ·dγ·iγ·W'
 * Local shear (Cl. 5.1.1(b)): c_m = (2/3)c, tanφm = (2/3)tanφ, factors N'c, N'q, N'γ evaluated at φm
 * (shape/depth/inclination also evaluated with φm — reproduces Phase 3 Table 2.3).
 */
export function qnuMode({ mode, phi, c, q, gamma, Bp, Lp, Df, kind, alpha, Wp }) {
  const phiU = mode === 'local' ? localPhi(phi) : phi;                     // IS 6403:1981 Cl. 5.1.1 (b)
  const cU = mode === 'local' ? (2 / 3) * c : c;                           // IS 6403:1981 Cl. 5.1.1 (b)
  const { Nc, Nq, Ng } = bearingFactors(phiU);
  const { sc, sq, sg } = shapeFactors(kind, Bp, Lp);
  const { dc, dq, dg } = depthFactors(phiU, Df, Bp);
  const { ic, iq, ig } = inclinationFactors(alpha, phiU);
  const tc = cU * Nc * sc * dc * ic;                                       // cohesion term        (Cl. 5.1.2)
  const tq = q * (Nq - 1) * sq * dq * iq;                                  // surcharge term       (Cl. 5.1.2)
  const tg = 0.5 * Bp * gamma * Ng * sg * dg * ig * Wp;                    // self-weight term, W' (Cl. 5.1.2, 5.1.2.4)
  return { mode, phiU, cU, Nc, Nq, Ng, sc, sq, sg, dc, dq, dg, ic, iq, ig, tc, tq, tg, qnu: tc + tq + tg };
}

/** Weight of the *general* shear solution in the local↔general blend.
 *  φ ≥ φ_gen → 1 ; φ ≤ φ_loc → 0 ; between → linear   (IS 6403:1981 Cl. 5.2.1.1 / Table 3: interpolate for medium density;
 *  group window 29°–36° per Blueprint §5.4 & Phase 3 §2.1, which cites Cl. 5.1.2.3). */
export function generalWeight(phi, shearMode, lo = 29, hi = 36) {
  if (shearMode === 'general') return 1;
  if (shearMode === 'local') return 0;
  return Math.min(1, Math.max(0, (phi - lo) / (hi - lo)));
}

// ------------------------------------------------------------ full analysis
/**
 * Complete bearing-capacity evaluation of one footing.
 * @param site     state.site
 * @param f        state.footing
 */
export function computeBearing(site, f) {
  const { i: layerIdx, layer } = layerAt(site.layers, f.Df);
  const ov = f.override?.on;
  const phi = ov ? f.override.phi : layer.phi;
  const c = ov ? f.override.c : layer.c;
  const gamma = ov ? f.override.gamma : layer.gammaMoist;                  // bulk moist γ — W' handles buoyancy (Phase 3 §2.1)
  // σ'v0 at Df, Design (Aug) WT — rounded to 0.01 kPa exactly as tabulated in Blueprint §4.1 / Phase 3 (22.195 → 22.20),
  // so the live result matches the hand-calculation convention (q_nu = 342.4 kPa for BH-1 Interior).
  const q = Math.round(effectiveStress(site.layers, site.wtAug, f.Df, site.gammaW).eff * 100 + 1e-6) / 100;
  const dims = effectiveDims(f);
  const Wp = waterFactor(site.wtAug, f.Df, dims.Bp);                       // IS 6403:1981 Cl. 5.1.2.4
  const base = { phi, c, q, gamma, Bp: dims.Bp, Lp: dims.Lp, Df: f.Df, kind: dims.kind, alpha: f.alpha || 0, Wp };
  const general = qnuMode({ ...base, mode: 'general' });
  const local = qnuMode({ ...base, mode: 'local' });
  const t = generalWeight(phi, f.shearMode === 'auto' ? 'interp' : f.shearMode, f.phiLocalMax, f.phiGeneralMin);
  const qnu = local.qnu + t * (general.qnu - local.qnu);                   // linear interpolation of capacity between local & general shear
  const qns = qnu / f.FS;                                                  // net safe bearing capacity  q_ns = q_nu / FS   (IS 6403:1981 Cl. 5.1.1 / 9.1)
  const applied = f.P / dims.A + (f.dqExtra || 0);                         // net applied pressure P/A' (footing + backfill ≈ soil removed)
  const modeLabel = t >= 1 ? 'General shear' : t <= 0 ? 'Local shear' : `Interpolated (${(t * 100).toFixed(0)} % general / ${((1 - t) * 100).toFixed(0)} % local)`;
  return {
    layerIdx, layerSym: layer.sym, phi, c, gamma, q, dims, Wp, general, local, t, modeLabel,
    qnu, qns, applied, FSach: applied > 0 ? qnu / applied : Infinity, ok: applied <= qns + 1e-9,
    qs: qns + q,                                                            // safe bearing capacity q_s = q_ns + γDf (IS 6403:1981 Cl. 9.1.1)
    warn: dims.warn,
  };
}

/** Footing geometry for a trial width (square, or rectangular with L = B + offset). */
export function trialFooting(f, B, kind, offsetL) {
  const rect = kind === 'rect';
  return { ...f, B, L: rect ? B + offsetL : B, shape: f.shape === 'strip' ? 'strip' : f.shape === 'circle' ? 'circle' : rect ? 'rect' : 'square' };
}

/** Smallest width B (stepped) satisfying P/A' ≤ q_ns. Returns null if none ≤ Bmax. */
export function sizeFooting(site, f, kind = 'square', opts = {}) {
  const { step = 0.1, offsetL = 0.4, Bmin = 0.5, Bmax = 15 } = { ...f.sizing, ...opts };
  const n = Math.round((Bmax - Bmin) / step);
  for (let k = 0; k <= n; k++) {
    const B = Math.round((Bmin + k * step) * 1e6) / 1e6;
    const tf = trialFooting(f, B, kind, offsetL);
    const r = computeBearing(site, tf);
    if (r.ok && r.dims.Bp > 0) return { B, L: tf.L, footing: tf, result: r };
  }
  return null;
}

// ============================================================================
//  UI
// ============================================================================
const SHAPES = [['square', 'Square (isolated)'], ['rect', 'Rectangular'], ['strip', 'Strip (per metre run)'], ['circle', 'Circular']];

export function init(ctx, root) {
  const state = ctx.state;
  const touch = () => ctx.touch();
  const struct = () => ctx.restructure();
  const loadCard = h('div', { class: 'card' });
  const footCard = h('div', { class: 'card' });
  const resultCard = h('div', { class: 'card' });
  const factorCard = h('div', { class: 'card' });
  const sideCol = h('div', { class: 'stack' });
  const schedCard = h('div', { class: 'card' });
  let inpL = null, inpB = null, inpP = null;

  root.append(
    h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, loadCard, footCard),
    resultCard,
    h('div', { class: 'grid-2 wide-left', dataset: { stagger: '' } }, factorCard, sideCol),
    schedCard);

  function syncDims() {                                       // keep derived dimensions consistent with the shape
    const f = state.footing;
    if (f.shape !== 'rect') f.L = f.B;
  }

  function renderInputs() {
    const f = state.footing, P = state.project, T = state.loads.types;
    const lambda = 1 + (P.group || 0) / 100;                  // Blueprint §1: λ = 1 + g/100
    loadCard.replaceChildren(
      h('h3', null, 'The Royal Loads & Column Cases'),
      h('div', { class: 'form-grid' },
        field('Group number g', numInput(P, 'group', { step: 1, min: 0, integer: true, onInput: () => {
          if (f.colType !== 'custom') applyColumnType(state, f.colType, { useTrial: false });   // P = λ·P0 follows g
          renderFooting(); touch();
        } }), '–'),
        field('Load multiplier λ = 1 + g/100', h('span', { class: 'mono big', dataset: { lambda: '' } }, fmt(lambda, 2)), '–')),
      table({
        head: ['Column type', 'Grid positions', 'No.', 'Unfactored P (kN)', 'Moment M (kN·m)', 'Group P = λ·P (kN)', ''],
        rows: T.map((t) => ({ cls: t.id === f.colType ? 'hi' : '', cells: [
          h('b', null, t.name), h('span', { class: 'small' }, t.grid), h('span', { class: 'mono' }, t.count),
          numInput(t, 'P0', { step: 5, min: 0, onInput: () => { applyColumnType(state, f.colType, { useTrial: false }); ctx.touch(); renderFooting(); } }),
          numInput(t, 'M0', { step: 5, min: 0, onInput: () => { applyColumnType(state, f.colType, { useTrial: false }); ctx.touch(); renderFooting(); } }),
          h('span', { class: 'mono', dataset: { gp: t.id } }, fmt(t.P0 * lambda, 1)),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => { applyColumnType(state, t.id); struct(); } }, 'Use + trial size')] })),
        cls: 'edit slim',
      }),
      h('p', { class: 'note' }, 'Pressing “Use + trial size” loads P, M and the Phase 3 trial footing for the current borehole. Moments are not scaled by λ (assumed service moment).'));
    renderFooting();
  }

  function renderFooting() {
    const f = state.footing, ov = f.override;
    syncDims();
    const isRect = f.shape === 'rect';
    inpB = numInput(f, 'B', { step: 0.1, min: 0.05, onInput: () => { syncDims(); if (inpL && f.shape !== 'rect') inpL.value = f.L; touch(); } });
    inpL = numInput(f, 'L', { step: 0.1, min: 0.05, onInput: touch, disabled: !isRect });
    let colSelEl = null;
    inpP = numInput(f, 'P', { step: 5, min: 0, onInput: () => { f.colType = 'custom'; if (colSelEl) colSelEl.value = 'custom'; touch(); } });
    const colSel = selectInput(f, 'colType', [['custom', 'Custom'], ...state.loads.types.map((t) => [t.id, t.name])], { onInput: (v) => { if (v !== 'custom') { applyColumnType(state, v); } struct(); } });
    colSelEl = colSel;
    footCard.replaceChildren(
      h('h3', null, 'The Footing, its Burden & Shear Mode'),
      h('div', { class: 'form-grid' },
        field('Column case', colSel),
        field('Footing shape', selectInput(f, 'shape', SHAPES, { onInput: () => { syncDims(); struct(); } })),
        field(f.shape === 'circle' ? 'Diameter D' : 'Width B', inpB, 'm'),
        field('Length L', inpL, 'm', isRect ? '' : 'auto'),
        field('Founding depth Df', numInput(f, 'Df', { step: 0.1, min: 0, onInput: touch }), 'm bgl'),
        field(f.shape === 'strip' ? 'Line load P (service)' : 'Vertical load P (service)', inpP, f.shape === 'strip' ? 'kN/m' : 'kN'),
        field('Moment M_L (e along L)', numInput(f, 'ML', { step: 5, min: 0, onInput: touch }), 'kN·m'),
        field('Moment M_B (e along B)', numInput(f, 'MB', { step: 5, min: 0, onInput: touch }), 'kN·m'),
        field('Load inclination α', numInput(f, 'alpha', { step: 1, min: 0, max: 60, onInput: touch }), '°'),
        field('Factor of safety FS', numInput(f, 'FS', { step: 0.1, min: 1, onInput: touch }), '–'),
        field('Extra net pressure', numInput(f, 'dqExtra', { step: 1, onInput: touch }), 'kPa', 'self-weight/backfill ≠ soil removed')),
      h('h4', null, 'Shear-failure mode (IS 6403:1981)'),
      h('div', { class: 'form-grid' },
        field('Mode', selectInput(f, 'shearMode', [['auto', 'Auto (local ≤ φ_lo · interpolate · general ≥ φ_hi)'], ['general', 'General shear only'], ['local', 'Local shear only']], { onInput: touch })),
        field('Local-shear limit φ_lo', numInput(f, 'phiLocalMax', { step: 0.5, onInput: touch }), '°'),
        field('General-shear limit φ_hi', numInput(f, 'phiGeneralMin', { step: 0.5, onInput: touch }), '°')),
      h('h4', null, 'Founding-stratum strength'),
      h('div', { class: 'row-btns' }, checkInput(ov, 'on', "Override c′, φ′, γ (otherwise taken from the layer at Df)", { onInput: struct })),
      ov.on ? h('div', { class: 'form-grid' },
        field("φ′", numInput(ov, 'phi', { step: 0.1, min: 0, max: 50, onInput: touch }), '°'),
        field("c′", numInput(ov, 'c', { step: 0.1, min: 0, onInput: touch }), 'kPa'),
        field('γ bulk (moist)', numInput(ov, 'gamma', { step: 0.1, min: 0.1, onInput: touch }), 'kN/m³')) : null);
  }

  // ---------------------------------------------------------------- outputs
  const row = (label, g, l, adopt, unit, d = 3) => ({ cells: [h('span', { html: label }), fmt(g, d), fmt(l, d), adopt === undefined ? '—' : adopt, unit] });

  function update(r) {
    const f = state.footing, b = r.bearing, g = b.general, l = b.local, d = b.dims, t = b.t;
    const wrap = (v) => (v === Infinity ? '∞' : fmt(v, 2));
    const lam = 1 + (state.project.group || 0) / 100;                       // keep derived load cells live
    loadCard.querySelectorAll('[data-lambda]').forEach((el) => { el.textContent = fmt(lam, 2); });
    state.loads.types.forEach((tp) => { const el = loadCard.querySelector(`[data-gp="${tp.id}"]`); if (el) el.textContent = fmt(tp.P0 * lam, 1); });
    if (inpL && f.shape !== 'rect') inpL.value = f.L;                       // L follows B for square / circle / strip
    if (inpP && document.activeElement !== inpP) inpP.value = f.P;          // P follows column-type edits (not while typing)
    resultCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'Bearing-capacity result — IS 6403:1981'),
        h('div', { class: 'row-btns' }, b.ok ? badge('SAFE · P/A′ ≤ q_ns', 'ok') : badge('UNSAFE · P/A′ > q_ns', 'bad'), badge(b.modeLabel, 'info'))),
      h('div', { class: 'stats' },
        stat('q_nu  net ultimate', fmt(b.qnu, 1), 'kPa', { kind: 'accent' }),
        stat(`q_ns = q_nu / ${fmt(f.FS, 1)}`, fmt(b.qns, 1), 'kPa', { kind: 'accent' }),
        stat("Net applied P/A′", fmt(b.applied, 1), 'kPa', { kind: b.ok ? 'ok' : 'bad' }),
        stat('FS achieved', fmt(b.FSach, 2), '–'),
        stat('Safe bearing q_s = q_ns + σ′v0', fmt(b.qs, 1), 'kPa'),
        stat("Utilisation (P/A′)/q_ns", fmt(b.applied / b.qns * 100, 0), '%', { kind: b.ok ? '' : 'bad' })),
      b.warn.length ? h('div', { class: 'warns' }, b.warn.map((w) => h('div', { class: 'warn' }, '⚠ ', w))) : null);

    // factor breakdown
    const tbl = table({
      head: ['Quantity', 'General shear', 'Local shear', 'Adopted', 'Unit'],
      rows: [
        row("φ′ used (φm = tan⁻¹(⅔ tanφ′) for local)", g.phiU, l.phiU, '—', '°'),
        row("c′ used (⅔ c′ for local)", g.cU, l.cU, '—', 'kPa'),
        row('N<sub>c</sub>', g.Nc, l.Nc, undefined, '–', 2), row('N<sub>q</sub>', g.Nq, l.Nq, undefined, '–', 2), row('N<sub>γ</sub>', g.Ng, l.Ng, undefined, '–', 2),
        row('s<sub>c</sub>', g.sc, l.sc, undefined, '–'), row('s<sub>q</sub>', g.sq, l.sq, undefined, '–'), row('s<sub>γ</sub>', g.sg, l.sg, undefined, '–'),
        row('d<sub>c</sub>', g.dc, l.dc, undefined, '–'), row('d<sub>q</sub>', g.dq, l.dq, undefined, '–'), row('d<sub>γ</sub>', g.dg, l.dg, undefined, '–'),
        row('i<sub>c</sub>', g.ic, l.ic, undefined, '–'), row('i<sub>q</sub>', g.iq, l.iq, undefined, '–'), row('i<sub>γ</sub>', g.ig, l.ig, undefined, '–'),
        { cls: 'sep', cells: [h('span', { html: 'Term 1: c′·N<sub>c</sub>·s<sub>c</sub>·d<sub>c</sub>·i<sub>c</sub>' }), fmt(g.tc, 2), fmt(l.tc, 2), fmt(l.tc + t * (g.tc - l.tc), 2), 'kPa'] },
        { cells: [h('span', { html: 'Term 2: q(N<sub>q</sub>−1)·s<sub>q</sub>·d<sub>q</sub>·i<sub>q</sub>' }), fmt(g.tq, 2), fmt(l.tq, 2), fmt(l.tq + t * (g.tq - l.tq), 2), 'kPa'] },
        { cells: [h('span', { html: 'Term 3: ½·B′·γ·N<sub>γ</sub>·s<sub>γ</sub>·d<sub>γ</sub>·i<sub>γ</sub>·W′' }), fmt(g.tg, 2), fmt(l.tg, 2), fmt(l.tg + t * (g.tg - l.tg), 2), 'kPa'] },
        { cls: 'tot', cells: [h('b', { html: 'q<sub>nu</sub> (net ultimate)' }), fmt(g.qnu, 1), fmt(l.qnu, 1), h('b', null, fmt(b.qnu, 1)), 'kPa'] },
        { cells: [h('span', { html: 'q<sub>ns</sub> = q<sub>nu</sub> / FS' }), fmt(g.qnu / f.FS, 1), fmt(l.qnu / f.FS, 1), h('b', null, fmt(b.qns, 1)), 'kPa'] },
      ],
      align: ['', 'num', 'num', 'num', 'unit'], cls: 'mono-tbl',
    });
    factorCard.replaceChildren(h('h3', null, 'The Full Reckoning of Factors'),
      h('p', { class: 'lead' }, `q_nu = q_local + t·(q_general − q_local) with t = ${fmt(t, 4)}  ·  adopted column = weighted terms.`), tbl);

    // side cards
    const hasCircle = d.kind === 'circle';
    sideCol.replaceChildren(
      h('div', { class: 'card' }, h('h3', null, 'Effective area (Meyerhof) · IS 6403 Cl. 5.0.1'),
        table({ head: ['Quantity', 'Value', 'Unit'], rows: [
          [h('span', { html: 'e<sub>L</sub> = M<sub>L</sub>/P' }), fmt(d.eL, 4), 'm'], [h('span', { html: 'e<sub>B</sub> = M<sub>B</sub>/P' }), fmt(d.eB, 4), 'm'],
          [h('span', { html: 'B′ = B − 2e<sub>B</sub>' }), fmt(d.Bp, 3), 'm'], [h('span', { html: "L′ = L − 2e<sub>L</sub>" }), wrap(d.Lp), 'm'],
          [h('b', { html: "A′ = B′·L′" }), h('b', null, fmt(d.A, 3)), f.shape === 'strip' ? 'm²/m' : 'm²'],
          ['Shape used in factors', d.kind === 'rect' && f.shape === 'square' ? 'rectangular (B′ ≠ L′)' : d.kind, ''],
        ], align: ['', 'num', 'unit'], cls: 'mono-tbl' })),
      h('div', { class: 'card' }, h('h3', null, 'Overburden, γ & water table (Design Aug WT)'),
        table({ head: ['Quantity', 'Value', 'Unit'], rows: [
          ['Founding layer', `${b.layerIdx + 1} · ${b.layerSym}`, ''],
          [h('span', { html: "φ′ · c′ adopted" }), `${fmt(b.phi, 1)} · ${fmt(b.c, 1)}`, '° · kPa'],
          [h('span', { html: "q = σ′<sub>v0</sub> at D<sub>f</sub>" }), fmt(b.q, 2), 'kPa'],
          [h('span', { html: 'γ (bulk moist, 3rd term)' }), fmt(b.gamma, 2), 'kN/m³'],
          [h('span', { html: 'WT<sub>design</sub>' }), fmt(state.site.wtAug, 2), 'm bgl'],
          [h('b', { html: "W′ (Cl. 5.1.2.4)" }), h('b', null, fmt(b.Wp, 3)), '–'],
        ], align: ['', 'num', 'unit'], cls: 'mono-tbl' })));

    // sensitivity & sizing (live)
    const kind = f.shape === 'rect' || ((f.ML || f.MB) && f.shape !== 'strip' && f.shape !== 'circle') ? 'rect' : 'square';
    const sens = ['general', 'auto', 'local'].map((m) => {
      const ff = { ...f, shearMode: m };
      const rr = computeBearing(state.site, ff);
      const sz = sizeFooting(state.site, ff, kind);
      return { m, rr, sz };
    });
    const names = { general: 'General shear only', auto: 'As selected / auto', local: 'Local shear only' };
    const minNow = r.sizing;
    sideCol.append(
      h('div', { class: 'card' }, h('h3', null, 'Trial by Shear Mode'),
        table({ head: ['Mode', 'q_nu (kPa)', 'q_ns (kPa)', `Min ${kind === 'rect' ? 'B (L = B + ' + fmt(f.sizing.offsetL, 1) + ')' : 'B'} (m)`], rows: sens.map((s) => [
          s.m === 'auto' ? h('b', null, `${names[s.m]} (${f.shearMode})`) : names[s.m], fmt(s.rr.qnu, 1), fmt(s.rr.qns, 1), s.sz ? fmt(s.sz.B, 2) : '> Bmax']),
        align: ['', 'num', 'num', 'num'], cls: 'mono-tbl' }),
        h('div', { class: 'form-grid tight' },
          field('Search step', numInput(f.sizing, 'step', { step: 0.05, min: 0.01, onInput: touch }), 'm'),
          field('L − B (rect.)', numInput(f.sizing, 'offsetL', { step: 0.1, min: 0, onInput: touch }), 'm')),
        minNow ? h('div', { class: 'row-btns' },
          h('span', { class: 'note' }, `Minimum safe trial size at FS = ${fmt(f.FS, 1)}: `, h('b', { class: 'mono' }, `${fmt(minNow.B, 2)}${minNow.L !== minNow.B ? ' × ' + fmt(minNow.L, 2) : ''} m`)),
          h('button', { class: 'btn', type: 'button', onclick: () => { f.B = minNow.B; f.L = minNow.L; if (f.shape !== 'strip' && f.shape !== 'circle') f.shape = minNow.L !== minNow.B ? 'rect' : 'square'; struct(); } }, 'Apply size')) : h('p', { class: 'note' }, 'No safe size found up to B max.')));

    // schedule
    const sch = r.schedule;
    schedCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, `Auto-sized column schedule — ${state.meta.baseBH} zone (minimum ${fmt(f.sizing.step, 2)} m-stepped width, FS = ${fmt(f.FS, 1)})`)),
      sch.length ? table({
        head: ['Column', 'P (kN)', 'M (kN·m)', 'Size B × L (m)', 'W′', 'q_nu (kPa)', 'q_ns (kPa)', "Net P/A′ (kPa)", 'Status', ''],
        rows: sch.map((s) => ({ cells: [h('b', null, s.type.name), fmt(s.footing.P, 1), fmt(s.footing.ML, 0),
          s.bearing ? `${fmt(s.footing.B, 1)} × ${fmt(s.footing.L, 1)}` : '—',
          s.bearing ? fmt(s.bearing.Wp, 2) : '—', s.bearing ? fmt(s.bearing.qnu, 1) : '—', s.bearing ? fmt(s.bearing.qns, 1) : '—', s.bearing ? fmt(s.bearing.applied, 1) : '—',
          s.bearing ? (s.bearing.ok ? badge('Safe', 'ok') : badge('Unsafe', 'bad')) : badge('No size ≤ Bmax', 'bad'),
          s.bearing ? h('button', { class: 'btn ghost', type: 'button', onclick: () => { Object.assign(state.footing, { colType: s.type.id, P: s.footing.P, ML: s.footing.ML, MB: s.footing.MB, B: s.footing.B, L: s.footing.L, shape: s.footing.shape }); struct(); } }, 'Load') : ''] })),
        align: ['', 'num', 'num', 'num', 'num', 'num', 'num', 'num', '', ''], cls: 'mono-tbl',
      }) : h('p', { class: 'note' }, 'No column type is flagged for this borehole zone.'),
      h('p', { class: 'note' }, 'Sizes are re-computed live for the active borehole profile; the Phase 3 PDF trial sizes are reproduced when the PDF data are loaded. A “zone” can never be confirmed adequate by bearing alone — see P5 for settlement and IS 1904 checks.'));
  }

  return { renderInputs, update };
}
