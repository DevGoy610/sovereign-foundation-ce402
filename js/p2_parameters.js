// ============================================================================
// p2_parameters.js — Module P2: parameter tools
//   • SPT corrections per IS 2131 (overburden C_N, dilatancy) using the *Measured (Oct)* WT
//   • Direct-shear c', φ' by ordinary least squares + Mohr–Coulomb plot
//   • Clay laboratory helpers (UU triaxial c_u, oedometer Cc / Cr / cv, OCR)
// Units: kPa, m, blows/300 mm, degrees.
// ============================================================================
import { h, field, numInput, selectInput, textInput, table, stat, badge, fmt, plot, theme, sub } from './ui.js';
import { effectiveStress, layerAt, isGranular, isCohesive } from './p1_soil_profile.js';

const DEG = 180 / Math.PI;
export const KG_CM2_TO_KPA = 98.1;           // Blueprint §5.3: 1 kg/cm² = 98.1 kPa
export const CM2S_TO_M2YR = 3155.76;         // Blueprint §5.3: 1 cm²/s = 3155.76 m²/yr

// ------------------------------------------------------------ SPT corrections
/**
 * Overburden correction factor.
 *   C_N = 0.77 · log10(2000 / σ'v0),   0.40 ≤ C_N ≤ 2.0
 * Peck, Hanson & Thornburn (1974), Foundation Engineering;
 * IS 2131:1981 Cl. 3.6.1 / Fig. 1  (= IS 2131 rev. Cl. 5.6.3, C_N = 0.77·log10(20·pa/σ'0), pa = 100 kPa)
 * @param {number} sigmaEff  effective overburden at the test depth (kPa)
 */
export function peckCN(sigmaEff, { cnMax = 2.0, cnMin = 0.4, pa = 100 } = {}) {
  const raw = 0.77 * Math.log10((20 * pa) / sigmaEff);   // IS 2131:1981 Cl. 3.6.1; Peck et al. (1974)
  return { raw, used: Math.min(cnMax, Math.max(cnMin, raw)) };
}

/** Dilatancy correction for fine sand/silt below the water table when N' > 15.
 *  N'' = 15 + 0.5·(N' − 15)       IS 2131:1981 Cl. 3.6.2 (= IS 2131 rev. Cl. 5.6.4); Terzaghi & Peck (1948) */
export const dilatancyCorrection = (Np) => 15 + 0.5 * (Np - 15);

/**
 * Apply every correction step to the SPT rows.
 * @returns {{rows:Array, layerN2:number[]}}  layerN2[i] = mean design N'' (or raw N for cohesive) of valid tests in layer i
 */
export function correctSPT(site, spt) {
  const rows = spt.rows.map((q) => {
    const z = Number(q.z);
    const zEff = z + (spt.depthOffset || 0);                       // IS 2131 rev. Cl. 5.6.3: σ'0 at SPT depth + 0.30 m (optional; PDF basis = 0)
    const { i, layer } = layerAt(site.layers, z);
    const sOct = effectiveStress(site.layers, site.wtOct, zEff, site.gammaW).eff;   // Measured WT, Blueprint §3 Error 1
    const r = { z, N: q.N, status: q.status, layerIdx: i, sym: layer.sym, type: layer.type, sOct, CNraw: NaN, CN: NaN, Np: NaN, dil: false, N2: NaN, note: '' };
    if (q.status === 'refusal') { r.note = 'Refusal (N > 100) — not used'; return r; }
    if (q.status === 'discard') { r.note = 'Discarded (outlier / cobble strike)'; return r; }
    if (layer.type === 'granular') {
      const cn = peckCN(sOct, spt);
      r.CNraw = cn.raw; r.CN = cn.used;
      r.Np = r.CN * q.N;                                           // N' = C_N · N         (IS 2131:1981 Cl. 3.6.1)
      r.dil = !!layer.dil && z > site.wtOct && r.Np > 15;          // below MEASURED WT, N' > 15  (IS 2131:1981 Cl. 3.6.2)
      r.N2 = r.dil ? dilatancyCorrection(r.Np) : r.Np;
      r.note = r.dil ? 'Fine sand/silt below measured WT — dilatancy applied'
        : !layer.dil ? 'Free-draining / dilatancy not flagged' : z <= site.wtOct ? 'Above measured WT — no dilatancy' : "N′ ≤ 15 — no dilatancy";
    } else {
      r.N2 = q.N;                                                  // cohesive / fill / gravel: raw N retained (Blueprint §5.1)
      r.note = layer.type === 'cohesive' ? 'Cohesive — raw N retained' : 'No overburden correction (non-sand layer)';
    }
    return r;
  });
  const layerN2 = site.layers.map((_, i) => {
    const v = rows.filter((r) => r.layerIdx === i && Number.isFinite(r.N2)).map((r) => r.N2);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
  });
  return { rows, layerN2 };
}

// ---------------------------------------------------------- regression tools
/** Ordinary least-squares line y = a + b·x  (Legendre, 1805 / Gauss). */
export function olsLine(xs, ys) {
  const n = xs.length;
  if (n < 2) return { n, slope: NaN, intercept: NaN, r2: NaN };
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) ** 2; }
  if (sxx === 0) return { n, slope: NaN, intercept: NaN, r2: NaN };
  const slope = sxy / sxx;                    // b = Σ(x−x̄)(y−ȳ) / Σ(x−x̄)²
  const intercept = my - slope * mx;          // a = ȳ − b·x̄
  const r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  return { n, slope, intercept, r2 };
}

/** Mohr–Coulomb fit of direct-shear peak data:  τf = c' + σn·tanφ'   (Coulomb 1776; IS 2720 Part 13). */
export function fitDirectShear(points, adoptC0 = false) {
  const pts = points.filter((p) => Number.isFinite(p.sn) && Number.isFinite(p.tau));
  const f = olsLine(pts.map((p) => p.sn), pts.map((p) => p.tau));
  const phi = Math.atan(f.slope) * DEG;
  return { n: pts.length, tanPhi: f.slope, phi, c: f.intercept, r2: f.r2, adoptC: adoptC0 ? 0 : f.intercept, pts };
}

/** UU triaxial: c_u = Δσf,avg / 2   (φu = 0 analysis; IS 2720 Part 11). */
export function uuStrength(points) {
  const v = points.map((p) => p.dsf).filter(Number.isFinite);
  const avg = v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
  return { avg, cu: avg / 2, n: v.length };
}

/** Oedometer summary. Rows: p [kg/cm²], stage, e, cv [cm²/s]. */
export function oedometerSummary(oed, sigmaV0Insitu) {
  const rows = oed.rows;
  const L = rows.map((r, i) => [r, i]).filter(([r]) => r.stage === 'Loading').map(([, i]) => i);
  const U = rows.map((r, i) => [r, i]).filter(([r]) => r.stage === 'Unloading').map(([, i]) => i);
  const ccTo = oed.ccTo ?? L.at(-1), ccFrom = oed.ccFrom ?? L.at(-2);
  const crFrom = oed.crFrom ?? U[0], crTo = oed.crTo ?? U.at(-1);
  const slope = (a, b) => {
    const ra = rows[a], rb = rows[b];
    if (!ra || !rb || a === b || !(ra.p > 0) || !(rb.p > 0) || ra.p === rb.p) return NaN;
    return Math.abs(ra.e - rb.e) / Math.abs(Math.log10(rb.p / ra.p));   // Cc = Δe / Δlog10 σ'  (Terzaghi 1943)
  };
  const Cc = slope(ccFrom, ccTo), Cr = slope(crFrom, crTo);
  const skempton = 0.009 * (oed.LL - 10);                               // Skempton (1944): Cc = 0.009(LL − 10)
  const sp = oed.sigmaP;
  const OCR = sigmaV0Insitu > 0 ? sp / sigmaV0Insitu : NaN;
  // working-stress cv increment: first loading step ending above 1.5·σ'v0 (documented heuristic) unless the user picks one
  let cvRow = oed.cvRow;
  if (cvRow === undefined || cvRow === null) {
    cvRow = L.find((i) => rows[i].cv && rows[i].p * KG_CM2_TO_KPA >= 1.5 * sigmaV0Insitu) ?? L.filter((i) => rows[i].cv).at(-1);
  }
  const cvCm = rows[cvRow]?.cv;
  return { L, U, ccFrom, ccTo, crFrom, crTo, Cc, Cr, skempton, OCR, sigmaV0: sigmaV0Insitu, cvRow, cvM2yr: cvCm ? cvCm * CM2S_TO_M2YR : NaN,
    cvRows: rows.map((r) => (r.cv ? r.cv * CM2S_TO_M2YR : NaN)), pkPa: rows.map((r) => r.p * KG_CM2_TO_KPA) };
}

// ============================================================================
//  UI
// ============================================================================
export function init(ctx, root) {
  const state = ctx.state;
  const touch = () => ctx.touch();
  const struct = () => ctx.restructure();
  let selRow = 1;                                     // worked-example row index

  const sptIn = h('div', { class: 'card' });
  const sptOut = h('div', { class: 'card' });
  const stepsCard = h('div', { class: 'card' });
  const sptChart = h('div', { class: 'chart' });
  const dsHost = h('div', { class: 'card' });
  const dsPlot = h('div', { class: 'chart tall' });
  const clayHost = h('div', { class: 'card' });

  root.append(
    h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, sptIn, stepsCard),
    sptOut,
    h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, dsHost, h('div', { class: 'card' }, h('h3', null, 'Mohr–Coulomb envelopes (direct shear)'), dsPlot)),
    clayHost);

  // ------------------------------------------------------------- inputs
  function renderInputs() {
    const s = state.spt;
    sptIn.replaceChildren(
      h('h3', null, 'SPT Scrolls & Correction Decrees'),
      h('div', { class: 'form-grid' },
        field('Atmospheric pressure pa', numInput(s, 'pa', { step: 0.1, min: 1, onInput: touch }), 'kPa', 'C_N = 0.77 log₁₀(20 pa / σ′v0)'),
        field('C_N upper limit', numInput(s, 'cnMax', { step: 0.1, min: 0.5, onInput: touch }), '–', 'IS 2131: ≤ 2.0'),
        field('C_N lower limit', numInput(s, 'cnMin', { step: 0.05, min: 0, onInput: touch }), '–', 'IS 2131 rev.: ≥ 0.40'),
        field('σ′v0 depth offset', numInput(s, 'depthOffset', { step: 0.05, onInput: touch }), 'm', 'PDF basis = 0; IS 2131 rev. suggests +0.30 m')),
      table({
        head: ['Test depth z (m bgl)', 'Raw SPT N (blows/300 mm)', 'Status', ''],
        rows: s.rows.map((q, i) => ({ cells: [
          numInput(q, 'z', { step: 0.1, min: 0, onInput: touch, title: 'Depth' }),
          numInput(q, 'N', { step: 1, min: 0, onInput: touch, title: 'N' }),
          selectInput(q, 'status', [['valid', 'Valid'], ['discard', 'Discard (outlier)'], ['refusal', 'Refusal (>100)']], { onInput: touch, title: 'Status' }),
          h('button', { class: 'ibtn danger', type: 'button', title: 'Remove test', onclick: () => { s.rows.splice(i, 1); struct(); } }, '×')] })),
        cls: 'edit',
      }),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn', type: 'button', onclick: () => { const last = s.rows.at(-1); s.rows.push({ z: (last ? last.z : 0) + 1.5, N: 10, status: 'valid' }); struct(); } }, '＋ Add SPT test')));

    renderDS(); renderClay();
  }

  // ---- Direct shear editor
  function renderDS() {
    const ds = state.lab.ds;
    const gran = state.site.layers.map((l, i) => [l, i]).filter(([l]) => isGranular(l));
    dsHost.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'Direct shear → c′, φ′ (least squares)'),
        h('button', { class: 'btn', type: 'button', onclick: () => { ds.push({ id: 'DS' + Date.now(), name: `Test ${ds.length + 1}`, condition: 'Soaked', c0: true, points: [{ sn: 50, tau: 30 }, { sn: 100, tau: 60 }, { sn: 150, tau: 90 }] }); struct(); } }, '＋ Add test')),
      h('p', { class: 'lead' }, 'Fit τf = c′ + σn·tanφ′ to peak shear stress (kPa). Soaked tests govern the submerged design: apparent cohesion from suction is discarded (c′ → 0).'),
      ...ds.map((d, k) => {
        const sel = { layer: gran.length ? gran[Math.min(1, gran.length - 1)][1] : 0 };
        return h('div', { class: 'sub-card', dataset: { ds: k } },
          h('div', { class: 'sub-head' }, textInput(d, 'name', { onInput: touch, cls: 'wide' }),
            h('button', { class: 'ibtn danger', type: 'button', title: 'Remove test', onclick: () => { ds.splice(k, 1); struct(); } }, '×')),
          table({ head: ['σn (kPa)', 'τf (kPa)', ''], rows: d.points.map((p, i) => ({ cells: [
            numInput(p, 'sn', { step: 1, min: 0, onInput: touch }), numInput(p, 'tau', { step: 0.1, min: 0, onInput: touch }),
            h('button', { class: 'ibtn danger', type: 'button', disabled: d.points.length <= 2, onclick: () => { d.points.splice(i, 1); struct(); } }, '×')] })), cls: 'edit slim' }),
          h('div', { class: 'row-btns' },
            h('button', { class: 'btn ghost', type: 'button', onclick: () => { const l = d.points.at(-1); d.points.push({ sn: (l ? l.sn : 0) + 50, tau: (l ? l.tau : 0) + 30 }); struct(); } }, '＋ Point'),
            h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: !!d.c0, onchange: (e) => { d.c0 = e.target.checked; touch(); } }), h('span', null, 'Adopt c′ = 0 (neglect apparent cohesion)'))),
          h('div', { class: 'ds-out', dataset: { dsout: k } }),
          h('div', { class: 'row-btns apply' },
            h('span', { class: 'lbl' }, 'Apply adopted c′, φ′ to layer'),
            h('select', { class: 'sel', onchange: (e) => { sel.layer = Number(e.target.value); } }, state.site.layers.map((l, i) => h('option', { value: i, selected: i === sel.layer }, `${i + 1} · ${l.sym}`))),
            h('button', { class: 'btn', type: 'button', onclick: () => {
              const f = fitDirectShear(d.points, d.c0), L = state.site.layers[sel.layer];
              if (!L || !Number.isFinite(f.phi)) return;
              L.phi = Math.round(f.phi * 10) / 10; L.c = Math.round(f.adoptC * 100) / 100; struct();
            } }, 'Apply')));
      }));
  }

  // ---- Clay laboratory helpers (UU + oedometer)
  function renderClay() {
    const uu = state.lab.uu, oed = state.lab.oed;
    const clayLayers = state.site.layers.map((l, i) => [l, i]).filter(([l]) => isCohesive(l));
    const applySel = { layer: clayLayers.length ? clayLayers[0][1] : 0 };
    const rowOpt = (i) => `${fmt(oed.rows[i].p, 2)} kg/cm² (${oed.rows[i].stage})`;
    const auto = ctx.results.p2.oed;                          // auto-selected rows (last two loading / first→last unloading)
    const pick = (key, list) => h('select', { class: 'sel', onchange: (e) => { oed[key] = Number(e.target.value); touch(); } },
      list.map((i) => h('option', { value: i, selected: i === (oed[key] ?? auto[key]) }, rowOpt(i))));
    const loadIdx = oed.rows.map((r, i) => (r.stage === 'Loading' ? i : -1)).filter((i) => i >= 0);
    const unIdx = oed.rows.map((r, i) => (r.stage === 'Unloading' ? i : -1)).filter((i) => i >= 0);
    clayHost.replaceChildren(
      h('h3', null, 'Clay laboratory tools — UU triaxial & 1-D oedometer'),
      h('p', { class: 'lead' }, 'Unit conversions are applied exactly: 1 kg/cm² = 98.1 kPa and 1 cm²/s = 3155.76 m²/yr (units on the lab sheets are kg/cm² and cm²/s).'),
      h('div', { class: 'grid-2 even' },
        h('div', null,
          h('h4', null, 'UU triaxial → c', sub('', 'u'), ' = Δσf,avg / 2'),
          ...uu.map((u, k) => h('div', { class: 'sub-card' },
            h('div', { class: 'sub-head' }, textInput(u, 'name', { onInput: touch, cls: 'wide' }), h('button', { class: 'ibtn danger', type: 'button', onclick: () => { uu.splice(k, 1); struct(); } }, '×')),
            table({ head: ['σ₃ (kPa)', 'Δσf (kPa)', ''], rows: u.points.map((p, i) => ({ cells: [numInput(p, 's3', { step: 1, min: 0, onInput: touch }), numInput(p, 'dsf', { step: 0.1, min: 0, onInput: touch }),
              h('button', { class: 'ibtn danger', type: 'button', disabled: u.points.length < 2, onclick: () => { u.points.splice(i, 1); struct(); } }, '×')] })), cls: 'edit slim' }),
            h('div', { class: 'row-btns' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { u.points.push({ s3: 50, dsf: 50 }); struct(); } }, '＋ Point')),
            h('div', { class: 'uu-out mono', dataset: { uuout: k } }))),
          h('div', { class: 'row-btns' }, h('button', { class: 'btn', type: 'button', onclick: () => { uu.push({ id: 'UU' + Date.now(), name: `UDS-${uu.length + 1}`, points: [{ s3: 50, dsf: 50 }, { s3: 100, dsf: 50 }, { s3: 150, dsf: 50 }] }); struct(); } }, '＋ Add sample'))),
        h('div', null,
          h('h4', null, '1-D consolidation (oedometer)'),
          h('div', { class: 'form-grid' },
            field('Sample', textInput(oed, 'name', { onInput: touch, cls: 'wide' })),
            field('Sample mid-depth', numInput(oed, 'depth', { step: 0.05, min: 0, onInput: touch }), 'm bgl'),
            field('Initial void ratio e₀', numInput(oed, 'e0', { step: 0.001, min: 0.01, onInput: touch }), '–'),
            field('Liquid limit LL', numInput(oed, 'LL', { step: 0.5, min: 0, onInput: touch }), '%'),
            field("Casagrande σ′p (from e–log p)", numInput(oed, 'sigmaP', { step: 1, min: 0, onInput: touch }), 'kPa')),
          table({ head: ['p (kg/cm²)', 'Stage', 'e (–)', 'cv (cm²/s)', 'p (kPa)', 'cv (m²/yr)', ''], rows: oed.rows.map((r, i) => ({ cells: [
            numInput(r, 'p', { step: 0.05, min: 0.001, onInput: touch }),
            selectInput(r, 'stage', [['Loading', 'Loading'], ['Unloading', 'Unloading']], { onInput: struct }),
            numInput(r, 'e', { step: 0.001, min: 0, onInput: touch }),
            h('input', { type: 'text', class: 'num', value: r.cv ?? '', placeholder: '—', 'aria-label': 'cv cm2/s', onchange: (ev) => { const v = ev.target.value.trim(); r.cv = v === '' ? null : Number(v); touch(); } }),
            h('span', { class: 'mono ro', dataset: { oedp: i } }, '—'), h('span', { class: 'mono ro', dataset: { oedcv: i } }, '—'),
            h('button', { class: 'ibtn danger', type: 'button', disabled: oed.rows.length < 3, onclick: () => { oed.rows.splice(i, 1); oed.ccFrom = oed.ccTo = oed.crFrom = oed.crTo = oed.cvRow = null; struct(); } }, '×')] })), cls: 'edit slim' }),
          h('div', { class: 'row-btns' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => { oed.rows.push({ p: 16, stage: 'Loading', e: 0.5, cv: null }); struct(); } }, '＋ Row')),
          h('div', { class: 'form-grid' },
            field('Cc from', pick('ccFrom', loadIdx)), field('Cc to', pick('ccTo', loadIdx)),
            field('Cr from', pick('crFrom', unIdx)), field('Cr to', pick('crTo', unIdx)),
            field('cv increment', h('select', { class: 'sel', onchange: (e) => { oed.cvRow = Number(e.target.value); touch(); } }, loadIdx.filter((i) => oed.rows[i].cv).map((i) => h('option', { value: i, selected: i === (oed.cvRow ?? auto.cvRow) }, rowOpt(i)))), '', 'auto = first increment ending above 1.5·σ′v0')),
          h('div', { class: 'oed-out' }),
          h('div', { class: 'row-btns apply' },
            h('span', { class: 'lbl' }, 'Apply e₀, Cc, Cr, σ′p, cv to clay layer'),
            h('select', { class: 'sel', onchange: (e) => { applySel.layer = Number(e.target.value); } }, clayLayers.map(([l, i]) => h('option', { value: i, selected: i === applySel.layer }, `${i + 1} · ${l.sym}`))),
            h('button', { class: 'btn', type: 'button', disabled: !clayLayers.length, onclick: () => {
              const L = state.site.layers[applySel.layer]; if (!L || !isCohesive(L)) return;
              const r = ctx.results.p2.oed;
              L.clay.e0 = oed.e0; if (Number.isFinite(r.Cc)) L.clay.Cc = Math.round(r.Cc * 1000) / 1000; if (Number.isFinite(r.Cr)) L.clay.Cr = Math.round(r.Cr * 1000) / 1000;
              L.clay.state = 'OC'; L.clay.sigmaP = oed.sigmaP; if (Number.isFinite(r.cvM2yr)) L.clay.cv = Math.round(r.cvM2yr * 100) / 100;
              struct();
            } }, 'Apply')))));
  }

  // ------------------------------------------------------------- outputs
  function update(r) {
    const s = state.site, st = state.spt, p2 = r.p2;
    // SPT table
    const bad = (x) => (Number.isFinite(x) ? x : '—');
    sptOut.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'SPT corrections — every step (Measured Oct WT)'),
        h('span', { class: 'muted small' }, `WT_Oct = ${fmt(s.wtOct, 2)} m bgl · γw = ${fmt(s.gammaW, 2)} kN/m³`)),
      table({
        head: ['z (m)', 'Soil', "σ′v0,Oct (kPa)", 'Raw N', 'C_N raw (–)', 'C_N used (–)', "N′ = C_N·N", 'Dilatancy?', "Final N″", "N″ (rounded)", 'Engineering note'],
        rows: p2.rows.map((q, i) => ({ cls: i === selRow ? 'hi' : '', cells: [
          fmt(q.z, 2), q.sym, fmt(q.sOct, 2),
          q.status === 'refusal' ? '>100' : q.status === 'discard' ? h('s', null, String(q.N)) : String(q.N),
          fmt(q.CNraw, 3), fmt(q.CN, 2), fmt(q.Np, 2),
          q.type === 'granular' && q.status === 'valid' ? (q.dil ? badge('Yes', 'warn') : badge('No', 'mute')) : 'N/A',
          q.status === 'refusal' ? badge('Refusal', 'mute') : q.status === 'discard' ? badge('Discard', 'bad') : fmt(q.N2, 2),
          Number.isFinite(q.N2) ? String(Math.round(q.N2)) : '—', q.note] })),
        align: ['num', '', 'num', 'num', 'num', 'num', 'num', '', 'num', 'num', ''], cls: 'mono-tbl',
      }));

    // worked example
    if (selRow >= p2.rows.length) selRow = Math.max(0, p2.rows.length - 1);
    const q = p2.rows[selRow];
    const layer = q ? s.layers[q.layerIdx] : null;
    const steps = [];
    if (q) {
      steps.push(h('div', { class: 'step' }, h('span', { class: 'k' }, '1 · Effective overburden'),
        h('code', null, `σ′v0 = Σγ·Δz − u  =  ${fmt(q.sOct, 2)} kPa   (z = ${fmt(q.z + (st.depthOffset || 0), 2)} m, WT_Oct = ${fmt(s.wtOct, 2)} m)`)));
      if (q.type === 'granular' && q.status === 'valid') {
        steps.push(h('div', { class: 'step' }, h('span', { class: 'k' }, '2 · Overburden factor  (IS 2131 Cl. 3.6.1, Peck 1974)'),
          h('code', null, `C_N = 0.77·log₁₀(${fmt(20 * st.pa, 0)} / ${fmt(q.sOct, 2)}) = ${fmt(q.CNraw, 4)}  →  ${fmt(q.CN, 2)}   [${st.cnMin} ≤ C_N ≤ ${st.cnMax}]`)));
        steps.push(h('div', { class: 'step' }, h('span', { class: 'k' }, '3 · Normalised blow count'),
          h('code', null, `N′ = C_N·N = ${fmt(q.CN, 4)} × ${q.N} = ${fmt(q.Np, 2)}`)));
        steps.push(h('div', { class: 'step' }, h('span', { class: 'k' }, '4 · Dilatancy  (IS 2131 Cl. 3.6.2)'),
          h('code', null, q.dil ? `N″ = 15 + 0.5·(N′ − 15) = 15 + 0.5·(${fmt(q.Np, 2)} − 15) = ${fmt(q.N2, 2)}  ≈ ${Math.round(q.N2)}`
            : `Not applied (${q.note.toLowerCase()}) → N″ = N′ = ${fmt(q.N2, 2)} ≈ ${Math.round(q.N2)}`)));
      } else {
        steps.push(h('div', { class: 'step' }, h('span', { class: 'k' }, '2 · Correction'), h('code', null, q.note)));
      }
    }
    stepsCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'The Worked Proof'),
        h('select', { class: 'sel', 'aria-label': 'Choose SPT row', onchange: (e) => { selRow = Number(e.target.value); update(ctx.results); } },
          p2.rows.map((x, i) => h('option', { value: i, selected: i === selRow }, `z = ${fmt(x.z, 1)} m · N = ${x.status === 'refusal' ? '>100' : x.N} · ${x.sym}`)))),
      h('div', { class: 'steps' }, steps),
      layer ? h('p', { class: 'note' }, `Layer ${q.layerIdx + 1}: ${layer.sym} — ${layer.name}`) : null,
      h('div', { class: 'chart small', dataset: { host: 'spt' } }));
    const host = stepsCard.querySelector('[data-host="spt"]');
    const t = theme();
    const ok = p2.rows.filter((x) => x.status === 'valid');
    plot(host, [
      { x: ok.map((x) => x.N), y: ok.map((x) => x.z), mode: 'lines+markers', name: 'Raw N', line: { color: t.muted, dash: 'dot' }, marker: { size: 7 } },
      { x: ok.filter((x) => Number.isFinite(x.Np)).map((x) => x.Np), y: ok.filter((x) => Number.isFinite(x.Np)).map((x) => x.z), mode: 'markers', name: "N′", marker: { size: 8, color: t.steel, symbol: 'diamond' } },
      { x: ok.map((x) => x.N2), y: ok.map((x) => x.z), mode: 'lines+markers', name: "N″ (design)", line: { color: t.terra, width: 2.4 }, marker: { size: 7 } },
    ], { xaxis: { title: { text: 'N (blows / 300 mm)' }, rangemode: 'tozero' }, yaxis: { title: { text: 'z (m bgl)' }, autorange: 'reversed' } });

    // direct shear outputs
    const traces = [];
    const palette = [t.terra, t.steel, t.ok, t.warn, t.ink2];
    state.lab.ds.forEach((d, k) => {
      const f = fitDirectShear(d.points, d.c0);
      const out = dsHost.querySelector(`[data-dsout="${k}"]`);
      if (out) out.replaceChildren(
        h('div', { class: 'stats tight' },
          stat('tan φ′', fmt(f.tanPhi, 3), '–'), stat("φ′ (fit)", fmt(f.phi, 2), '°'), stat("c′ (fit)", fmt(f.c, 2), 'kPa'), stat('R²', fmt(f.r2, 4), '–'),
          stat('Adopted c′', fmt(f.adoptC, 2), 'kPa', { kind: 'accent' }), stat('Adopted φ′', fmt(f.phi, 1), '°', { kind: 'accent' })));
      const col = palette[k % palette.length];
      const xmax = Math.max(150, ...f.pts.map((p) => p.sn)) * 1.05;
      traces.push({ x: f.pts.map((p) => p.sn), y: f.pts.map((p) => p.tau), mode: 'markers', name: d.name, marker: { color: col, size: 9 }, legendgroup: `d${k}` });
      if (Number.isFinite(f.tanPhi)) traces.push({ x: [0, xmax], y: [f.c, f.c + f.tanPhi * xmax], mode: 'lines', showlegend: false, line: { color: col, width: 1.8, dash: d.c0 ? 'dash' : 'solid' }, legendgroup: `d${k}`, hoverinfo: 'skip' });
    });
    plot(dsPlot, traces, { xaxis: { title: { text: 'Normal stress σn (kPa)' }, rangemode: 'tozero' }, yaxis: { title: { text: 'Peak shear stress τf (kPa)' }, rangemode: 'tozero' } });

    // UU
    state.lab.uu.forEach((u, k) => {
      const o = clayHost.querySelector(`[data-uuout="${k}"]`); if (!o) return;
      const x = uuStrength(u.points);
      o.textContent = `Δσf,avg = ${fmt(x.avg, 2)} kPa  →  cu = ${fmt(x.cu, 1)} kPa`;
    });
    // oedometer
    const o = p2.oed;
    clayHost.querySelectorAll('[data-oedp]').forEach((el) => { el.textContent = fmt(o.pkPa[el.dataset.oedp], 1); });
    clayHost.querySelectorAll('[data-oedcv]').forEach((el) => { const v = o.cvRows[el.dataset.oedcv]; el.textContent = Number.isFinite(v) ? fmt(v, 2) : '—'; });
    const oo = clayHost.querySelector('.oed-out');
    if (oo) oo.replaceChildren(h('div', { class: 'stats tight' },
      stat('Cc (virgin)', fmt(o.Cc, 3), '–', { sub: `Skempton 0.009(LL−10) = ${fmt(o.skempton, 3)} (${fmt((o.Cc / o.skempton - 1) * 100, 1)} %)` }),
      stat('Cr (unload)', fmt(o.Cr, 3), '–'),
      stat("σ′v0 in-situ (Oct WT)", fmt(o.sigmaV0, 1), 'kPa', { sub: `${fmt(o.sigmaV0 / KG_CM2_TO_KPA, 2)} kg/cm²` }),
      stat('OCR = σ′p/σ′v0', fmt(o.OCR, 2), '–', { kind: 'accent' }),
      stat('cv (working stress)', fmt(o.cvM2yr, 2), 'm²/yr')));
  }

  return { renderInputs, update };
}
