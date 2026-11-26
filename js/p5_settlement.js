// ============================================================================
// p5_settlement.js — Module P5: settlement
//   • granular layers: Schmertmann, Hartman & Brown (1978) strain-influence method (C1, C2)
//   • clay: 1-D consolidation (Terzaghi 1943) in sublayers ≤ 0.5 m — NC, OC Case 1, OC Case 2
//   • Terzaghi time–settlement curve, single / double drainage, t50 / t90
//   • IS 1904:1986 Table 1 PASS/FAIL (total, differential, angular distortion)
// Units: kPa, m, mm, years, m²/yr.
// ============================================================================
import { h, field, numInput, selectInput, checkInput, table, stat, badge, fmt, plot, theme } from './ui.js';
import { effectiveStress, layerBounds, isCohesive, isGranular } from './p1_soil_profile.js';
import { centreFactor } from './p4_stress_increase.js';

export const Tv50 = 0.197;       // Terzaghi (1943): Tv at U = 50 %   (≈ π/4·0.5²)
export const Tv90 = 0.848;       // Terzaghi (1943): Tv at U = 90 %   (−0.9332·log10(1−U) − 0.0851)

// --------------------------------------------------------------- IS 1904 table
/** IS 1904:1986 Table 1 (Cl. 16.3.4/16.3.5) — limits by structure, foundation type and soil.
 *  `den` = angular-distortion denominator (1/den), `diff` = coefficient of L for differential settlement.
 *  The 2021 revision lists 125 mm (not 100 mm) for RC raft on plastic clay — see UI footnote. */
export const IS1904 = {
  rc:    { label: 'Reinforced concrete structure (Table 1, ii)',
    isolated: { sand: 50, clay: 75, diff: 0.0015, den: 666 }, raft: { sand: 75, clay: 100, diff: 0.0021, den: 500 } },
  steel: { label: 'Steel structure (Table 1, i)',
    isolated: { sand: 50, clay: 50, diff: 0.0033, den: 300 }, raft: { sand: 75, clay: 100, diff: 0.0033, den: 300 } },
  panel: { label: 'RC / steel frame with panel walls (Table 1, iii-a · 2021 rev. values)',
    isolated: { sand: 60, clay: 75, diff: 0.002, den: 500 }, raft: { sand: 75, clay: 125, diff: 0.0025, den: 400 } },
  custom: { label: 'Custom (edit limits below)', isolated: null, raft: null },
};

/** Fill the numeric limit inputs from the chosen table row / foundation type. */
export function applyLimitRow(limits) {
  const row = IS1904[limits.row];
  const v = row && row[limits.foundation];
  if (v) { limits.maxSand = v.sand; limits.maxClay = v.clay; limits.diffCoef = v.diff; limits.angDen = v.den; }
}

/** PASS/FAIL against the limits. Soil basis: 'auto' → plastic-clay limit if clay consolidation exceeds the granular settlement. */
export function checkIS1904(Se, Sc, limits) {
  const total = Se + Sc;
  const basis = limits.soil === 'auto' ? (Sc > Se ? 'clay' : 'sand') : limits.soil;
  const maxAllow = basis === 'clay' ? limits.maxClay : limits.maxSand;
  return { total, basis, maxAllow, ok: total <= maxAllow, diffAllow: limits.diffCoef * limits.bayL * 1000, angDen: limits.angDen };
}

/** Differential settlement & angular distortion between two adjacent columns (IS 1904:1986 Cl. 16.3.5). */
export function pairCheck(S1, S2, spanM, limits) {
  const delta = Math.abs(S1 - S2);                                     // mm
  const beta = spanM > 0 ? delta / (spanM * 1000) : NaN;               // δ/L (–)
  const diffAllow = limits.diffCoef * spanM * 1000;                    // mm
  return { delta, beta, den: beta > 0 ? 1 / beta : Infinity, diffAllow, okDiff: delta <= diffAllow, okAng: beta <= 1 / limits.angDen };
}

// --------------------------------------------------------------- Schmertmann
/**
 * Strain-influence diagram parameters.  Schmertmann, Hartman & Brown (1978):
 *   axisymmetric (L/B = 1): Iz = 0.1 at z=0, peak Izp at 0.5B, zero at 2B
 *   plane strain (L/B ≥ 10): Iz = 0.2 at z=0, peak at B, zero at 4B ; linear interpolation for 1 < L/B < 10.
 */
export function izDiagram(B, L) {
  const LB = Math.min(10, Math.max(1, L / B));
  const k = (LB - 1) / 9;
  return { zp: B * (0.5 + 0.5 * k), zmax: B * (2 + 2 * k), I0: 0.1 + 0.1 * k, LB };
}
const izAt = (z, d, Ip) => (z <= d.zp ? d.I0 + (Ip - d.I0) * z / d.zp : Math.max(0, Ip * (d.zmax - z) / (d.zmax - d.zp)));

/** Es of a granular layer: manual value, or k × mean N″ of the layer (auto). */
export function layerEs(layer, meanN2) {
  return layer.EsMode === 'auto' && Number.isFinite(meanN2) && layer.EsK > 0 ? layer.EsK * meanN2 : layer.Es;
}

/**
 * Se = C1·C2·Δq·Σ (Iz,i / Es,i)·Δz_i
 *   C1 = 1 − 0.5·(σ'v0/Δq) ≥ 0.5            (embedment correction)        Schmertmann et al. (1978)
 *   C2 = 1 + 0.2·log10(t / 0.1)             (creep, t in years)           Schmertmann et al. (1978)
 *   Izp = 0.5 + 0.1·√(Δq/σ'vp),  σ'vp = σ'v at depth of Izp              Schmertmann et al. (1978)
 */
export function schmertmann({ site, B, L, Df, dq, cfg, layerN2 }) {
  const out = { Se: 0, rows: [], C1: NaN, C2: NaN, Ip: NaN, svp: NaN, s0: NaN, diag: null, warn: [] };
  if (!(dq > 0) || !(B > 0)) return out;
  const d = izDiagram(B, L);
  const s0 = effectiveStress(site.layers, site.wtAug, Df, site.gammaW).eff;            // σ'v0 at foundation level (design WT)
  const svp = effectiveStress(site.layers, site.wtAug, Df + d.zp, site.gammaW).eff;    // σ'v at depth of the Iz peak
  const Ip = 0.5 + 0.1 * Math.sqrt(dq / svp);                                           // Schmertmann et al. (1978)
  const C1 = Math.max(0.5, 1 - 0.5 * s0 / dq);                                          // Schmertmann et al. (1978)
  const C2 = 1 + 0.2 * Math.log10(cfg.t / 0.1);                                         // Schmertmann et al. (1978)
  const bnd = layerBounds(site.layers);
  let zEnd = Df + d.zmax;
  if (cfg.truncateAtClay) {                                                              // Phase 4 §3.1: diagram truncated at top of the clay layer
    const ci = site.layers.findIndex((l, i) => isCohesive(l) && bnd[i].bottom > Df);
    if (ci >= 0) zEnd = Math.min(zEnd, Math.max(Df, bnd[ci].top));
  }
  const cuts = new Set([Df, zEnd]);
  bnd.forEach((b) => { if (b.bottom > Df && b.bottom < zEnd) cuts.add(b.bottom); });
  if (Df + d.zp > Df && Df + d.zp < zEnd) cuts.add(Df + d.zp);
  const zs = [...cuts].sort((a, b) => a - b);
  let sum = 0;
  for (let k = 0; k < zs.length - 1; k++) {
    const a = zs[k], b = zs[k + 1];
    if (b - a < 1e-9) continue;
    const mid = (a + b) / 2;
    const li = bnd.findIndex((bb, i) => mid >= bb.top && mid < bb.bottom);
    const layer = site.layers[li < 0 ? site.layers.length - 1 : li];
    if (isCohesive(layer)) continue;                                                     // consolidation handles clay
    const Es = layerEs(layer, layerN2?.[li]);
    if (!(Es > 0)) { out.warn.push(`Layer ${li + 1} (${layer.sym}) has no Es — skipped in Schmertmann sum.`); continue; }
    const n = Math.max(1, Math.ceil((b - a) / cfg.maxSlice - 1e-9)), dz = (b - a) / n;
    for (let j = 0; j < n; j++) {
      const z0 = a + j * dz, zm = z0 + dz / 2, zr = zm - Df;                              // zr = depth below footing base
      const Iz = izAt(zr, d, Ip);
      const term = Iz / Es * dz;                                                          // (Iz/Es)·Δz   [m/kPa]
      sum += term;
      out.rows.push({ layerIdx: li, sym: layer.sym, zTop: z0, zBot: z0 + dz, zr, dz, Iz, Es, term, contrib: C1 * C2 * dq * term * 1000 });
    }
  }
  Object.assign(out, { Se: C1 * C2 * dq * sum * 1000, C1, C2, Ip, svp, s0, diag: { ...d, Ip, zEnd: zEnd - Df } });
  return out;
}

// ------------------------------------------------------- clay consolidation
/**
 * One-dimensional consolidation settlement by sublayers (ΔH ≤ maxSub, equal thickness per layer).
 *   NC  (σ'v0 ≥ σ'p):                 ΔSc = Cc·ΔH/(1+e0)·log10[(σ'v0+Δσz)/σ'v0]            Terzaghi (1943)
 *   OC Case 1 (σ'v0+Δσz ≤ σ'p):       ΔSc = Cr·ΔH/(1+e0)·log10[(σ'v0+Δσz)/σ'v0]            Terzaghi (1943)
 *   OC Case 2 (σ'v0 < σ'p < σ'v0+Δσz): ΔSc = Cr·ΔH/(1+e0)·log10(σ'p/σ'v0) + Cc·ΔH/(1+e0)·log10[(σ'v0+Δσz)/σ'p]
 * σ'v0 from the Design (Aug) water table; Δσz at the footing centre via Boussinesq/Newmark (P4).
 */
export function clayConsolidation({ site, shape, B, L, Df, dq, cfg }) {
  const bnd = layerBounds(site.layers);
  const layers = [];
  site.layers.forEach((layer, i) => {
    if (!isCohesive(layer) || !(bnd[i].bottom > Df)) return;
    const top = Math.max(bnd[i].top, Df), bot = bnd[i].bottom, H = bot - top;
    if (!(H > 1e-6)) return;
    const c = layer.clay;
    const n = Math.max(1, Math.ceil(H / cfg.maxSub - 1e-9)), dH = H / n;
    const rows = []; let Sc = 0;
    for (let k = 0; k < n; k++) {
      const z0 = top + k * dH, zm = z0 + dH / 2, zr = zm - Df;
      const s0 = effectiveStress(site.layers, site.wtAug, zm, site.gammaW).eff;                // σ'v0 at sublayer mid-depth
      const fac = dq > 0 ? centreFactor(shape, B, L, zr) : 0;                                   // Δσz/Δq (4·Ic for rectangles)
      const ds = dq * fac;                                                                      // Boussinesq (1885), Newmark (1935)
      const sp = c.state === 'NC' ? s0 : c.state === 'OCR' ? c.OCR * s0 : c.sigmaP;             // preconsolidation pressure
      const k1 = dH / (1 + c.e0) * 1000;                                                        // ΔH/(1+e0)  in mm
      let dS, stateTxt;
      if (s0 >= sp - 1e-9) { dS = c.Cc * k1 * Math.log10((s0 + ds) / s0); stateTxt = 'NC'; }                     // normally consolidated
      else if (s0 + ds <= sp) { dS = c.Cr * k1 * Math.log10((s0 + ds) / s0); stateTxt = 'OC · Case 1'; }  // OC Case 1: σ'f ≤ σ'p
      else { dS = c.Cr * k1 * Math.log10(sp / s0) + c.Cc * k1 * Math.log10((s0 + ds) / sp); stateTxt = 'OC · Case 2'; } // OC Case 2: σ'v0 < σ'p < σ'f
      Sc += dS;
      rows.push({ z0, z1: z0 + dH, dH, zr, s0, fac, ds, sf: s0 + ds, sp, stateTxt, dS });
    }
    layers.push({ layerIdx: i, layer, top, bot, H, n, dH, rows, Sc });
  });
  return { Sc: layers.reduce((a, l) => a + l.Sc, 0), layers };
}

// ------------------------------------------------------ time–settlement (Terzaghi)
/** Average degree of consolidation: U = 1 − Σ 2/M²·exp(−M²·Tv),  M = π(2m+1)/2.   Terzaghi (1943). */
export function degreeU(Tv) {
  if (Tv <= 0) return 0;
  let s = 0;
  for (let m = 0; m < 400; m++) { const M = PI_2 * (2 * m + 1); s += (2 / (M * M)) * Math.exp(-M * M * Tv); }
  return Math.min(1, Math.max(0, 1 - s));
}
const PI_2 = Math.PI / 2;

/** t = Tv·Hd²/cv ;  t50 (Tv = 0.197) and t90 (Tv = 0.848).   Terzaghi (1943); IS 2720 (Part 15). */
export function timeParams(H, cv, drainage) {
  const Hd = drainage === 'single' ? H : H / 2;           // double drainage: Hd = H/2 (SP above, GW gravel below)
  return { Hd, t50: Tv50 * Hd * Hd / cv, t90: Tv90 * Hd * Hd / cv, Hd2: Hd * Hd };
}

// ------------------------------------------------------------- full settlement
export function computeSettlement(site, f, bearing, cfg, layerN2) {
  const d = bearing.dims;
  const shape = f.shape === 'strip' ? 'strip' : f.shape === 'circle' ? 'circle' : 'rect';
  const B = d.Bp, L = shape === 'strip' ? Infinity : shape === 'circle' ? d.Bp : d.Lp;
  const dq = bearing.applied;
  const sand = schmertmann({ site, B, L: Number.isFinite(L) ? L : 1e9, Df: f.Df, dq, cfg, layerN2 });
  const clay = clayConsolidation({ site, shape, B, L, Df: f.Df, dq, cfg });
  const Se = sand.Se, Sc = clay.Sc, total = Se + Sc;
  const lim = checkIS1904(Se, Sc, cfg.limits);
  // time-settlement for the controlling clay layer
  let tl = clay.layers.find((l) => l.layer.id === cfg.timeLayer);
  if (!tl) tl = clay.layers.reduce((a, l) => (!a || l.Sc > a.Sc ? l : a), null);
  let time = null;
  if (tl) {
    const drainage = cfg.drainageOverride === 'layer' ? tl.layer.clay.drainage : cfg.drainageOverride;
    const H = tl.layer.bottom - layerBounds(site.layers)[tl.layerIdx].top;           // full clay thickness (drainage path)
    const cv = tl.layer.clay.cv;
    time = { layer: tl, drainage, H, cv, Sc: tl.Sc, ...timeParams(H, cv, drainage),
      single: timeParams(H, cv, 'single'), double: timeParams(H, cv, 'double') };
    const Tchk = cv * cfg.tChk / time.Hd2;
    time.U = degreeU(Tchk); time.Schk = time.U * tl.Sc;
  }
  return { shape, B, L, dq, sand, clay, Se, Sc, total, lim, time };
}

// ============================================================================
//  UI
// ============================================================================
export function init(ctx, root) {
  const state = ctx.state;
  const touch = () => ctx.touch();
  const struct = () => ctx.restructure();
  const logTime = { on: true };
  const setCard = h('div', { class: 'card' });
  const sumCard = h('div', { class: 'card' });
  const sandCard = h('div', { class: 'card' });
  const clayCard = h('div', { class: 'card' });
  const timeCard = h('div', { class: 'card' });
  const pairCard = h('div', { class: 'card' });
  const schedCard = h('div', { class: 'card' });
  const izChart = h('div', { class: 'chart' });
  const timeChart = h('div', { class: 'chart tall' });

  root.append(
    h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, setCard, sumCard),
    sandCard, clayCard, timeCard, pairCard, schedCard);

  function renderInputs() {
    const c = state.settle, lm = c.limits;
    const coh = state.site.layers.filter(isCohesive);
    setCard.replaceChildren(
      h('h3', null, 'Decrees of Settlement'),
      h('h4', null, 'Granular layers — Schmertmann et al. (1978)'),
      h('div', { class: 'form-grid' },
        field('Time for creep term t', numInput(c, 't', { step: 1, min: 0.1, onInput: touch }), 'years', 'C₂ = 1 + 0.2·log₁₀(t/0.1)'),
        field('Max integration slice', numInput(c, 'maxSlice', { step: 0.05, min: 0.01, onInput: touch }), 'm')),
      h('div', { class: 'row-btns' }, checkInput(c, 'truncateAtClay', 'Truncate Iz diagram at top of first cohesive layer (Phase 4 §3.1)', { onInput: touch })),
      h('h4', null, 'Clay — 1-D consolidation'),
      h('div', { class: 'form-grid' },
        field('Max sublayer thickness ΔH', numInput(c, 'maxSub', { step: 0.05, min: 0.05, onInput: touch }), 'm', 'equal sublayers ≤ this')),
      h('h4', null, 'IS 1904:1986 serviceability limits'),
      h('div', { class: 'form-grid' },
        field('Structure (Table 1 row)', selectInput(lm, 'row', Object.entries(IS1904).map(([k, v]) => [k, v.label]), { onInput: () => { applyLimitRow(lm); struct(); } })),
        field('Foundation type', selectInput(lm, 'foundation', [['isolated', 'Isolated footings'], ['raft', 'Raft']], { onInput: () => { applyLimitRow(lm); struct(); } })),
        field('Soil governing the limit', selectInput(lm, 'soil', [['auto', 'Auto (clay if Sc > Se)'], ['sand', 'Sand & hard clay'], ['clay', 'Plastic clay']], { onInput: touch })),
        field('Max total — sand / hard clay', numInput(lm, 'maxSand', { step: 5, min: 0, onInput: touch }), 'mm'),
        field('Max total — plastic clay', numInput(lm, 'maxClay', { step: 5, min: 0, onInput: touch }), 'mm'),
        field('Differential coefficient × L', numInput(lm, 'diffCoef', { step: 0.0001, min: 0, onInput: touch }), '–'),
        field('Angular distortion 1 /', numInput(lm, 'angDen', { step: 10, min: 1, onInput: touch }), '–'),
        field('Column spacing L (bay)', numInput(lm, 'bayL', { step: 0.5, min: 0.1, onInput: touch }), 'm')),
      h('p', { class: 'note' }, 'Limits per IS 1904:1986 Cl. 16.3.4/16.3.5, Table 1 (as adopted in the Blueprint). The 2021 revision lists 125 mm for RC raft on plastic clay; adjust the values above if your instructor specifies the newer edition. “Auto” takes the plastic-clay limit when clay consolidation exceeds granular settlement (the PDF uses 50 mm for the BH-3 corner footing — set “Sand & hard clay” to reproduce that conservative reading).'));
    // time-curve controls live in the time card (rendered in update)
  }

  const statusBadge = (ok, a, b) => (ok ? badge(a, 'ok') : badge(b, 'bad'));

  function update(r) {
    const s = r.settle, c = state.settle, lm = c.limits, t = theme();
    const lim = s.lim;
    sumCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'Settlement summary — active footing'),
        statusBadge(lim.ok, `PASS · ${fmt(lim.total, 1)} ≤ ${fmt(lim.maxAllow, 0)} mm`, `FAIL · ${fmt(lim.total, 1)} > ${fmt(lim.maxAllow, 0)} mm`)),
      h('div', { class: 'stats' },
        stat('Net pressure Δq (P/A′)', fmt(s.dq, 1), 'kPa'),
        stat('Granular Se (Schmertmann)', fmt(s.Se, 1), 'mm', { kind: 'accent' }),
        stat('Clay Sc (consolidation)', fmt(s.Sc, 1), 'mm', { kind: 'accent' }),
        stat('Total S = Se + Sc', fmt(s.total, 1), 'mm', { kind: lim.ok ? 'ok' : 'bad' }),
        stat('IS 1904 total limit', fmt(lim.maxAllow, 0), 'mm', { sub: lim.basis === 'clay' ? 'plastic clay' : 'sand / hard clay' }),
        stat('Allowed differential', fmt(lim.diffAllow, 1), 'mm', { sub: `${lm.diffCoef}·L, L = ${fmt(lm.bayL, 1)} m` })),
      s.sand.warn.length ? h('div', { class: 'warns' }, s.sand.warn.map((w) => h('div', { class: 'warn' }, '⚠ ', w))) : null,
      h('p', { class: 'note' }, 'Total settlement combines granular elastic/creep settlement and clay consolidation. Differential settlement and angular distortion are checked between adjacent columns below.'));

    // ---- sand
    const sd = s.sand;
    sandCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'Granular settlement — Schmertmann (1978)'), badge(`S_e = ${fmt(s.Se, 2)} mm`, 'info')),
      h('div', { class: 'grid-2 wide-left' },
        h('div', null,
          h('div', { class: 'stats tight' },
            stat('C₁ = 1 − 0.5·σ′v0/Δq', fmt(sd.C1, 4), '–', { sub: `σ′v0 = ${fmt(sd.s0, 2)} kPa` }),
            stat('C₂ = 1 + 0.2 log₁₀(t/0.1)', fmt(sd.C2, 4), '–', { sub: `t = ${c.t} yr` }),
            stat('I_zp = 0.5 + 0.1√(Δq/σ′vp)', fmt(sd.Ip, 4), '–', { sub: `σ′vp = ${fmt(sd.svp, 2)} kPa` }),
            sd.diag ? stat('z at peak / zero', `${fmt(sd.diag.zp, 2)} / ${fmt(sd.diag.zmax, 2)}`, 'm', { sub: `L/B = ${fmt(sd.diag.LB, 2)}; used to ${fmt(sd.diag.zEnd, 2)} m` }) : null),
          sd.rows.length ? table({
            head: ['Layer', 'z bgl top–bot (m)', "z′ mid below Df (m)", 'Δz (m)', 'Iz (–)', 'Es (kPa)', '(Iz/Es)·Δz (m/MPa)', 'ΔSe (mm)'],
            rows: sd.rows.map((x) => [x.sym, `${fmt(x.zTop, 2)}–${fmt(x.zBot, 2)}`, fmt(x.zr, 3), fmt(x.dz, 3), fmt(x.Iz, 4), Math.round(x.Es).toLocaleString('en-US'), fmt(x.term * 1000, 4), fmt(x.contrib, 3)]),
            foot: ['Σ', '', '', fmt(sd.rows.reduce((a, x) => a + x.dz, 0), 2), '', '', fmt(sd.rows.reduce((a, x) => a + x.term, 0) * 1000, 4), fmt(s.Se, 2)],
            align: ['', 'num', 'num', 'num', 'num', 'num', 'num', 'num'], cls: 'mono-tbl scroll-y',
          }) : h('p', { class: 'note' }, 'No granular layer lies in the influence zone (or Δq = 0).')),
        h('div', null, h('h4', null, 'Strain-influence diagram'), izChart)));
    if (sd.diag) {
      const d = sd.diag;
      const xs = [d.I0, sd.Ip, 0], ys = [0, d.zp, d.zmax];
      plot(izChart, [
        { x: xs, y: ys, mode: 'lines', name: 'Iz diagram', line: { color: t.line, width: 2, dash: 'dash' }, fill: 'tozerox', fillcolor: 'rgba(127,147,255,0.10)' },
        { x: sd.rows.map((x) => x.Iz), y: sd.rows.map((x) => x.zr), mode: 'markers', name: 'Slices used', marker: { color: t.terra, size: 6 } },
      ], { xaxis: { title: { text: 'Iz (–)' }, rangemode: 'tozero' }, yaxis: { title: { text: "z′ below base (m)" }, autorange: 'reversed' } });
    }

    // ---- clay
    clayCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'Clay consolidation — sublayers ≤ ' + fmt(c.maxSub, 2) + ' m (Design Aug WT)'), badge(`S_c = ${fmt(s.Sc, 2)} mm`, 'info')),
      s.clay.layers.length ? s.clay.layers.map((L) => {
        const cl = L.layer.clay;
        return h('div', { class: 'sub-card' },
          h('div', { class: 'sub-head' }, h('b', null, `Layer ${L.layerIdx + 1} · ${L.layer.sym}`), h('span', { class: 'muted mono small' },
            `${fmt(L.top, 2)}–${fmt(L.bot, 2)} m · H = ${fmt(L.H, 2)} m → ${L.n} × ${fmt(L.dH, 3)} m · e₀ = ${cl.e0} · Cc = ${cl.Cc} · Cr = ${cl.Cr} · ${cl.state === 'NC' ? 'NC (σ′p = σ′v0)' : cl.state === 'OCR' ? `OC (OCR = ${cl.OCR})` : `OC (σ′p = ${cl.sigmaP} kPa)`}`)),
          table({
            head: ['Sublayer (m bgl)', 'ΔH (m)', 'Mid z′ below Df (m)', "σ′v0,Aug (kPa)", '4·Ic (Boussinesq)', 'Δσz (kPa)', "σ′f (kPa)", "σ′p (kPa)", 'Stress state', 'ΔSc (mm)'],
            rows: L.rows.map((x) => [`${fmt(x.z0, 2)}–${fmt(x.z1, 2)}`, fmt(x.dH, 3), fmt(x.zr, 2), fmt(x.s0, 2), fmt(x.fac, 3), fmt(x.ds, 2), fmt(x.sf, 2), fmt(x.sp, 1), x.stateTxt, fmt(x.dS, 2)]),
            foot: [h('b', null, 'Total'), fmt(L.H, 2), '', '', '', '', '', '', '', h('b', null, fmt(L.Sc, 1))],
            align: ['', 'num', 'num', 'num', 'num', 'num', 'num', 'num', 'nowrap', 'num'], cls: 'mono-tbl scroll-y',
          }));
      }) : h('p', { class: 'note' }, 'No cohesive layer lies below the founding level — no consolidation settlement.'),
      s.clay.layers.length ? h('p', { class: 'note' }, 'Stress state — NC: σ′v0 ≥ σ′p (Cc only) · OC Case 1: σ′v0 + Δσz ≤ σ′p (Cr only) · OC Case 2: σ′v0 < σ′p < σ′v0 + Δσz (Cr up to σ′p, then Cc).') : null);

    // ---- time-settlement
    const tm = s.time;
    const coh = state.site.layers.filter(isCohesive);
    if (!tm) { timeCard.replaceChildren(h('h3', null, 'Time–settlement'), h('p', { class: 'note' }, 'No consolidating clay layer under the footing.')); }
    else {
      const dispT = (y) => (y < 1 ? `${fmt(y * 12, 1)} months` : `${fmt(y, 2)} yr`);
      const seg = (key, label) => h('button', { class: `seg${c.drainageOverride === key ? ' on' : ''}`, type: 'button', onclick: () => { c.drainageOverride = key; touch(); } }, label);
      timeCard.replaceChildren(
        h('div', { class: 'card-head' }, h('h3', null, 'Time–settlement — Terzaghi 1-D consolidation'),
          h('div', { class: 'segs', role: 'group', 'aria-label': 'Drainage' }, seg('layer', 'As layer'), seg('double', 'Double drainage (Hd = H/2)'), seg('single', 'Single drainage (Hd = H)'))),
        h('div', { class: 'grid-2 wide-right' },
          h('div', null,
            h('div', { class: 'form-grid' },
              field('Clay layer', h('select', { class: 'sel', onchange: (e) => { c.timeLayer = e.target.value; touch(); } },
                [h('option', { value: 'auto', selected: c.timeLayer === 'auto' }, 'Auto (largest Sc)'), ...coh.map((l) => h('option', { value: l.id, selected: c.timeLayer === l.id }, `${state.site.layers.indexOf(l) + 1} · ${l.sym}`))])),
              field('Read-out time t', numInput(c, 'tChk', { step: 0.5, min: 0, onInput: touch }), 'years')),
            h('div', { class: 'stats' },
              stat('Clay thickness H', fmt(tm.H, 2), 'm'), stat('Drainage path Hd', fmt(tm.Hd, 2), 'm', { sub: tm.drainage === 'single' ? 'single drainage' : 'double drainage' }),
              stat('cv', fmt(tm.cv, 2), 'm²/yr'),
              stat('t50  (Tv = 0.197)', fmt(tm.t50, 2), 'yr', { kind: 'accent', sub: dispT(tm.t50) }),
              stat('t90  (Tv = 0.848)', fmt(tm.t90, 2), 'yr', { kind: 'accent', sub: dispT(tm.t90) }),
              stat(`S(t = ${c.tChk} yr)`, fmt(tm.Schk, 1), 'mm', { sub: `U = ${fmt(tm.U * 100, 1)} % of ${fmt(tm.Sc, 1)} mm` })),
            h('p', { class: 'note' }, `t = Tv·Hd²/cv.  Switching to single drainage multiplies every time by ${fmt(tm.single.Hd2 / tm.double.Hd2, 0)} (t90 = ${fmt(tm.single.t90, 2)} yr vs ${fmt(tm.double.t90, 2)} yr).`),
            h('div', { class: 'row-btns' }, checkInput(logTime, 'on', 'Logarithmic time axis', { onInput: () => update(ctx.results) }))),
          timeChart));
      // curve
      const tmax = Math.max(tm.single.t90, tm.t90) * 1.5, tmin = Math.min(tm.double.t50, tm.t50) / 50;
      const N = 140, ts = [];
      for (let i = 0; i <= N; i++) ts.push(logTime.on ? tmin * (tmax / tmin) ** (i / N) : (tmax * i) / N);
      const curve = (tp) => ts.map((x) => degreeU(tp.Hd2 ? (tm.cv * x) / tp.Hd2 : 0) * tm.Sc);
      const sel = tm.drainage === 'single' ? tm.single : tm.double, oth = tm.drainage === 'single' ? tm.double : tm.single;
      plot(timeChart, [
        { x: ts, y: curve(sel), mode: 'lines', name: `${tm.drainage === 'single' ? 'Single' : 'Double'} drainage (selected)`, line: { color: t.terra, width: 3 } },
        { x: ts, y: curve(oth), mode: 'lines', name: `${tm.drainage === 'single' ? 'Double' : 'Single'} drainage`, line: { color: t.steel, width: 2, dash: 'dash' } },
        { x: [sel.t50, sel.t90], y: [0.5 * tm.Sc, 0.9 * tm.Sc], mode: 'markers+text', name: 't50 / t90', text: ['t50', 't90'], textposition: 'top center', marker: { size: 10, color: t.ink } },
        { x: [c.tChk], y: [tm.Schk], mode: 'markers', name: 'Read-out', marker: { size: 11, symbol: 'diamond', color: t.ok } },
      ], { xaxis: { title: { text: 'Time t (years)' }, type: logTime.on ? 'log' : 'linear' }, yaxis: { title: { text: 'Consolidation settlement S(t) (mm)' }, autorange: 'reversed', rangemode: 'tozero' } });
    }

    // ---- differential / angular distortion
    const pr = c.pair;
    const pc = pairCheck(s.total, pr.S2, pr.span, lm);
    pairCard.replaceChildren(
      h('h3', null, 'Differential settlement & angular distortion between adjacent columns'),
      h('p', { class: 'lead' }, 'S₁ is the total settlement of the active footing; enter S₂ of the neighbouring column (e.g. from another borehole zone).'),
      h('div', { class: 'form-grid' },
        field('S₂ (neighbour)', numInput(pr, 'S2', { step: 1, min: 0, onInput: touch }), 'mm'),
        field('Centre-to-centre spacing', numInput(pr, 'span', { step: 0.5, min: 0.1, onInput: touch }), 'm')),
      h('div', { class: 'stats' },
        stat('S₁ (active footing)', fmt(s.total, 1), 'mm'),
        stat('Differential δ = |S₁ − S₂|', fmt(pc.delta, 1), 'mm', { kind: pc.okDiff ? 'ok' : 'bad', sub: `limit ${fmt(lm.diffCoef * pr.span * 1000, 1)} mm` }),
        stat('Angular distortion β = δ/L', Number.isFinite(pc.den) && pc.den !== Infinity ? `1/${fmt(pc.den, 0)}` : '0', '', { kind: pc.okAng ? 'ok' : 'bad', sub: `limit 1/${lm.angDen}` }),
        stat('Verdict', pc.okDiff && pc.okAng ? 'PASS' : 'FAIL', '', { kind: pc.okDiff && pc.okAng ? 'ok' : 'bad' })));

    // ---- schedule
    const sch = r.schedule;
    schedCard.replaceChildren(
      h('h3', null, `Settlement of the auto-sized footings — ${state.meta.baseBH} zone`),
      sch.length ? table({
        head: ['Column', 'Size B × L (m)', 'Δq (kPa)', 'Sand Se (mm)', 'Clay Sc (mm)', 'Total S (mm)', 'Limit (mm)', 'IS 1904 total'],
        rows: sch.map((x) => [h('b', null, x.type.name), x.bearing ? `${fmt(x.footing.B, 1)} × ${fmt(x.footing.L, 1)}` : '—',
          x.settle ? fmt(x.settle.dq, 1) : '—', x.settle ? fmt(x.settle.Se, 1) : '—', x.settle ? fmt(x.settle.Sc, 1) : '—',
          x.settle ? h('b', null, fmt(x.settle.total, 1)) : '—', x.settle ? fmt(x.settle.lim.maxAllow, 0) : '—',
          x.settle ? statusBadge(x.settle.lim.ok, 'PASS', 'FAIL') : '—']),
        align: ['', 'num', 'num', 'num', 'num', 'num', 'num', ''], cls: 'mono-tbl',
      }) : h('p', { class: 'note' }, 'No column type is flagged for this borehole zone.'));
  }

  return { renderInputs, update };
}
