// ============================================================================
// presets.js — Verified Group 7 (lambda = 1.07) data from the uploaded PDFs
//   • CE 402 Project Blueprint, Technical Audit & Phase 1-2 Baseline
//   • CE 402 Phase 3 & 4 Design Calculations
//   • CE 402 Assignment (05.11.2026): borehole logs + BH-1 laboratory sheets
// Everything here is *data only*: nothing in the engine reads these constants
// directly — the UI copies a preset into the live `state` object, where every
// value is editable (no hard-coding of site values in the maths modules).
// Units: kN, kPa, m, mm, kN/m³  (SI).
// ============================================================================

let _uid = 0;
export const uid = (p = 'id') => `${p}${++_uid}`;

/** Default consolidation block attached to every layer (only used if type = 'cohesive'). */
export const emptyClay = () => ({
  e0: 0.9, Cc: 0.25, Cr: 0.04,
  state: 'NC',           // 'NC' | 'OC' (enter σ'p) | 'OCR' (enter OCR)
  sigmaP: 100, OCR: 1.0,
  cv: 1.0,               // m²/yr
  drainage: 'double',    // 'double' | 'single'
});

/** Factory for a layer; every field overridable. */
export function makeLayer(o = {}) {
  return {
    id: uid('L'),
    sym: 'SM', name: 'New layer', type: 'granular',   // fill | granular | cohesive | gravel
    bottom: 1, gammaMoist: 18, gammaSat: 20,
    c: 0, phi: 30, cu: 0,
    dil: false,                                         // dilatancy-susceptible fine sand / silt (IS 2131)
    EsMode: 'manual', Es: 10000, EsK: 750,              // 'manual' | 'auto' (= EsK × mean N'')
    ...o,
    clay: { ...emptyClay(), ...(o.clay || {}) },
  };
}

// ---------------------------------------------------------------------------
// BH-1 laboratory data (assignment pp. 5-6) — identical for every preset
// because *all* tests were made on BH-1 samples (Blueprint §2.1).
// ---------------------------------------------------------------------------
export function labData() {
  return {
    ds: [
      { id: uid('DS'), name: 'DS-1 · SM · unsoaked (w = 10 %)', condition: 'Unsoaked', c0: false,
        points: [{ sn: 50, tau: 37.0 }, { sn: 100, tau: 67.0 }, { sn: 150, tau: 97.2 }] },
      { id: uid('DS'), name: 'DS-1 · SM · soaked 24 h', condition: 'Soaked', c0: true,
        points: [{ sn: 50, tau: 29.8 }, { sn: 100, tau: 58.9 }, { sn: 150, tau: 87.5 }] },
      { id: uid('DS'), name: 'SPT-3 · SP · soaked 24 h', condition: 'Soaked', c0: true,
        points: [{ sn: 50, tau: 34.9 }, { sn: 100, tau: 68.3 }, { sn: 150, tau: 103.4 }] },
    ],
    uu: [
      { id: uid('UU'), name: 'UDS-1 (7.00–7.45 m)', points: [{ s3: 50, dsf: 57.2 }, { s3: 100, dsf: 55.8 }, { s3: 150, dsf: 58.1 }] },
      { id: uid('UU'), name: 'UDS-2 (9.50–9.95 m)', points: [{ s3: 50, dsf: 71.0 }, { s3: 100, dsf: 73.4 }, { s3: 150, dsf: 72.2 }] },
    ],
    oed: {
      name: 'UDS-1 · 7.00–7.45 m', depth: 7.225, e0: 0.918, LL: 44, sigmaP: 122,
      rows: [
        { p: 0.10, stage: 'Loading',   e: 0.914, cv: null },
        { p: 0.25, stage: 'Loading',   e: 0.897, cv: 1.2e-3 },
        { p: 0.50, stage: 'Loading',   e: 0.882, cv: 1.1e-3 },
        { p: 1.00, stage: 'Loading',   e: 0.853, cv: 8.9e-4 },
        { p: 2.00, stage: 'Loading',   e: 0.779, cv: 6.3e-4 },
        { p: 4.00, stage: 'Loading',   e: 0.692, cv: 5.0e-4 },
        { p: 8.00, stage: 'Loading',   e: 0.603, cv: 4.4e-4 },
        { p: 2.00, stage: 'Unloading', e: 0.626, cv: null },
        { p: 0.50, stage: 'Unloading', e: 0.649, cv: null },
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// Group 7 column-load library (Blueprint §1; λ = 1 + g/100)
//   `trial` = the trial footing sizes adopted in Phase 3 Table 2.3 [B, L] (m)
// ---------------------------------------------------------------------------
export function loadTypes() {
  return [
    { id: 'corner',   name: 'Corner',                 grid: 'A1, A7, D1, D7',                       count: 4,  P0: 650,  M0: 0,
      appliesTo: ['BH-2', 'BH-3'], trial: { 'BH-2': [2.1, 2.1], 'BH-3': [3.5, 3.5] } },
    { id: 'edge',     name: 'Edge',                   grid: 'A2–A6, D2–D6, B1, C1, B7, C7',         count: 14, P0: 1000, M0: 0,
      appliesTo: ['BH-2', 'BH-1', 'BH-3'], trial: { 'BH-2': [2.6, 2.6], 'BH-1': [3.2, 3.2], 'BH-3': [4.2, 4.2] } },
    { id: 'interior', name: 'Interior',               grid: 'B2–B6, C2, C3, C5, C6',                count: 9,  P0: 1450, M0: 0,
      appliesTo: ['BH-2', 'BH-1', 'BH-3'], trial: { 'BH-2': [3.1, 3.1], 'BH-1': [3.8, 3.8], 'BH-3': [4.9, 4.9] } },
    { id: 'c4',       name: 'C4 (eccentric interior)', grid: 'C4 (M = 155 kN·m assumed, e < L/6)',  count: 1,  P0: 1450, M0: 155,
      appliesTo: ['BH-1'], trial: { 'BH-1': [3.8, 4.2] } },
  ];
}

// ---------------------------------------------------------------------------
// Borehole profiles
// Unit weights, φ', Es, clay parameters: Blueprint Table 5.4 + assignment logs.
// Items the brief marks "(est.)" are kept as given; values the brief does not
// provide (marked ‡ in comments) are explicit assumptions — all editable.
// ---------------------------------------------------------------------------
function siteBH1() {
  return {
    name: 'BH-1 · near C4, centre of footprint', groundRL: 100.00, gammaW: 9.81,
    wtOct: 2.6, wtAug: 1.0, wtMay: 3.6,
    layers: [
      makeLayer({ sym: 'Fill', type: 'fill', name: 'Fill: brown silty sand with gravel, brick bats, roots (est.)', bottom: 0.6,
        gammaMoist: 16.5, gammaSat: 16.5, c: 0, phi: 28, Es: 5000 }),                       // φ', Es ‡ assumed
      makeLayer({ sym: 'SM', type: 'granular', name: 'Medium dense brown silty fine–medium SAND (fines 18–21 %)', bottom: 3.4,
        gammaMoist: 18.0, gammaSat: 20.0, c: 0, phi: 30.0, dil: true, EsMode: 'manual', Es: 13600, EsK: 750 }),
      makeLayer({ sym: 'SP', type: 'granular', name: 'Medium dense–dense grey poorly graded SAND with gravel (fines 4 %)', bottom: 5.8,
        gammaMoist: 19.0, gammaSat: 20.4, c: 0, phi: 34.4, dil: false, EsMode: 'manual', Es: 30800, EsK: 1125 }),
      makeLayer({ sym: 'CI', type: 'cohesive', name: 'Soft–firm grey silty CLAY of intermediate plasticity', bottom: 10.6,
        gammaMoist: 18.6, gammaSat: 18.6, c: 0, phi: 0, cu: 28.5,
        clay: { e0: 0.918, Cc: 0.296, Cr: 0.038, state: 'OC', sigmaP: 122, OCR: 1.33, cv: 1.99, drainage: 'double' } }),
      makeLayer({ sym: 'GW', type: 'gravel', name: 'Very dense sandy GRAVEL with cobbles & boulders (N > 100)', bottom: 15.0,
        gammaMoist: 21.5, gammaSat: 21.5, c: 0, phi: 38, Es: 100000 }),                      // moist γ, φ', Es ‡ assumed
    ],
  };
}
const sptBH1 = () => [
  { z: 1.5, N: 13, status: 'valid' }, { z: 3.0, N: 16, status: 'valid' }, { z: 4.5, N: 24, status: 'valid' },
  { z: 6.0, N: 6, status: 'valid' }, { z: 7.5, N: 5, status: 'valid' }, { z: 9.0, N: 22, status: 'discard' },   // cobble strike (outlier)
  { z: 10.5, N: 8, status: 'valid' }, { z: 12.0, N: 100, status: 'refusal' }, { z: 13.5, N: 100, status: 'refusal' },
];

function siteBH2() {
  return {
    name: 'BH-2 · near A1, west end', groundRL: 100.20, gammaW: 9.81,
    wtOct: 3.2, wtAug: 1.7, wtMay: 4.2,
    layers: [
      makeLayer({ sym: 'Fill', type: 'fill', name: 'Fill: brown silty sand with gravel and roots (est.)', bottom: 0.5,
        gammaMoist: 16.5, gammaSat: 16.5, c: 0, phi: 28, Es: 5000 }),
      makeLayer({ sym: 'SM', type: 'granular', name: 'Medium dense brown silty fine–medium SAND (fines 16 %)', bottom: 3.8,
        gammaMoist: 18.2, gammaSat: 20.0, c: 0, phi: 31.0, dil: true, EsMode: 'manual', Es: 15300, EsK: 750 }),
      makeLayer({ sym: 'SP', type: 'granular', name: 'Dense grey poorly graded SAND with gravel (fines 3 %)', bottom: 7.6,
        gammaMoist: 19.3, gammaSat: 20.6, c: 0, phi: 35.5, dil: false, EsMode: 'manual', Es: 35700, EsK: 1125 }),
      makeLayer({ sym: 'CI', type: 'cohesive', name: 'Firm grey silty CLAY of intermediate plasticity (LL 42, PL 22)', bottom: 9.6,
        gammaMoist: 18.7, gammaSat: 18.7, c: 0, phi: 0, cu: 45,
        clay: { e0: 0.89, Cc: 0.285, Cr: 0.038, state: 'OC', sigmaP: 135, OCR: 1.2, cv: 1.99, drainage: 'double' } }),
      makeLayer({ sym: 'GW', type: 'gravel', name: 'Very dense sandy GRAVEL with cobbles & boulders (N > 100)', bottom: 15.0,
        gammaMoist: 21.5, gammaSat: 21.5, c: 0, phi: 38, Es: 100000 }),
    ],
  };
}
const sptBH2 = () => [
  { z: 1.5, N: 14, status: 'valid' }, { z: 3.0, N: 17, status: 'valid' }, { z: 4.5, N: 26, status: 'valid' },
  { z: 6.0, N: 31, status: 'valid' }, { z: 7.5, N: 34, status: 'valid' }, { z: 9.0, N: 9, status: 'valid' },
  { z: 10.5, N: 100, status: 'refusal' }, { z: 12.0, N: 100, status: 'refusal' },
];

function siteBH3() {
  return {
    name: 'BH-3 · near D7, east end (25 m from stream)', groundRL: 99.70, gammaW: 9.81,
    wtOct: 1.9, wtAug: 0.6, wtMay: 3.0,
    layers: [
      makeLayer({ sym: 'Fill', type: 'fill', name: 'Fill: dark brown silty sand, roots, brick bats, organics (est.)', bottom: 0.9,
        gammaMoist: 16.0, gammaSat: 16.0, c: 0, phi: 28, Es: 5000 }),              // γsat = γmoist ⇒ γ' = 6.19 (Blueprint §4.1 note)
      makeLayer({ sym: 'SM', type: 'granular', name: 'Loose brown silty fine SAND (fines 24 %)', bottom: 2.6,
        gammaMoist: 17.5, gammaSat: 19.5, c: 0, phi: 28.0, dil: true, EsMode: 'manual', Es: 6600, EsK: 750 }),
      makeLayer({ sym: 'SP', type: 'granular', name: 'Medium dense grey poorly graded fine–medium SAND (fines 6 %)', bottom: 4.4,
        gammaMoist: 18.6, gammaSat: 20.0, c: 0, phi: 31.5, dil: true, EsMode: 'manual', Es: 18600, EsK: 1125 }),
      makeLayer({ sym: 'CI', type: 'cohesive', name: 'Soft–firm grey silty CLAY of intermediate plasticity (LL 45, PL 23)', bottom: 11.2,
        gammaMoist: 18.5, gammaSat: 18.5, c: 0, phi: 0, cu: 24,
        clay: { e0: 0.945, Cc: 0.305, Cr: 0.038, state: 'NC', sigmaP: 100, OCR: 1.0, cv: 1.99, drainage: 'double' } }),
      makeLayer({ sym: 'GW', type: 'gravel', name: 'Very dense sandy GRAVEL with cobbles & boulders (N > 100)', bottom: 15.0,
        gammaMoist: 21.5, gammaSat: 21.5, c: 0, phi: 38, Es: 100000 }),
    ],
  };
}
const sptBH3 = () => [
  { z: 1.5, N: 6, status: 'valid' }, { z: 3.0, N: 14, status: 'valid' }, { z: 4.5, N: 4, status: 'valid' },
  { z: 6.0, N: 4, status: 'valid' }, { z: 7.5, N: 5, status: 'valid' }, { z: 9.0, N: 6, status: 'valid' },
  { z: 10.5, N: 8, status: 'valid' }, { z: 12.0, N: 100, status: 'refusal' }, { z: 13.5, N: 100, status: 'refusal' },
];

// ---------------------------------------------------------------------------
// Preset catalogue
// ---------------------------------------------------------------------------
export const PRESET_LIST = [
  { id: 'custom', label: 'Custom' },
  { id: 'BH-1',   label: 'BH-1 (Center, C4)' },
  { id: 'BH-2',   label: 'BH-2 (West, A1)' },
  { id: 'BH-3',   label: 'BH-3 (East, D7)' },
];

/** Default footing/column case adopted for each borehole when its preset loads. */
const DEFAULT_CASE = { 'BH-1': 'interior', 'BH-2': 'interior', 'BH-3': 'interior' };

export function defaultSettleConfig() {
  return {
    t: 10,                   // years — Schmertmann creep time (C2)
    maxSlice: 0.25,          // m — granular integration slice
    truncateAtClay: true,    // stop the Iz diagram at the top of the first cohesive layer (Phase 4 §3.1)
    maxSub: 0.5,             // m — clay sublayer limit
    timeLayer: 'auto',       // 'auto' = clay layer with largest Sc, else layer id
    drainageOverride: 'layer', // 'layer' = use layer setting | 'double' | 'single'
    tChk: 10,                // years — settlement read-out time
    limits: { row: 'rc', foundation: 'isolated', soil: 'auto', maxSand: 50, maxClay: 75, diffCoef: 0.0015, angDen: 666, bayL: 5.0 },
    pair: { S2: 113.6, span: 5.0 },
  };
}

/** Build a complete, fresh application state for a preset id. */
export function buildState(id = 'BH-1') {
  const bh = ['BH-1', 'BH-2', 'BH-3'].includes(id) ? id : 'BH-1';
  const site = { 'BH-1': siteBH1, 'BH-2': siteBH2, 'BH-3': siteBH3 }[bh]();
  const spt = { 'BH-1': sptBH1, 'BH-2': sptBH2, 'BH-3': sptBH3 }[bh]();
  const loads = { types: loadTypes() };
  const state = {
    meta: { preset: bh, baseBH: bh, modified: false },
    project: { group: 7 },
    site,
    spt: { depthOffset: 0, cnMax: 2.0, cnMin: 0.4, pa: 100, rows: spt },
    lab: labData(),
    loads,
    footing: {
      colType: 'interior', shape: 'square', B: 3.8, L: 3.8, Df: 1.5, P: 1551.5, ML: 0, MB: 0,
      alpha: 0, FS: 3.0, dqExtra: 0,
      shearMode: 'auto', phiLocalMax: 29, phiGeneralMin: 36,
      override: { on: false, phi: 30, c: 0, gamma: 18 },
      sizing: { step: 0.1, offsetL: 0.4, Bmin: 0.5, Bmax: 15 },
    },
    p4: { link: true, shape: 'rect', B: 3.8, L: 3.8, q: 107.4, probe: 'centre', x: 0, y: 0, zMax: 10, dz: 0.5 },
    settle: defaultSettleConfig(),
  };
  applyColumnType(state, DEFAULT_CASE[bh]);
  return state;
}

/** Copy the PDF load case + trial size of the active borehole into the footing block. */
export function applyColumnType(state, typeId, { useTrial = true } = {}) {
  const f = state.footing;
  const lambda = 1 + (state.project.group || 0) / 100;       // Blueprint §1: λ = 1 + g/100
  const t = state.loads.types.find(x => x.id === typeId);
  f.colType = typeId;
  if (!t) return state;
  f.P = round(t.P0 * lambda, 2);
  f.ML = t.M0;                                               // M applied about the short axis ⇒ eccentricity along L
  f.MB = 0;
  const tr = useTrial && t.trial && t.trial[state.meta.baseBH];
  if (tr) {
    f.B = tr[0]; f.L = tr[1];
    f.shape = (tr[0] === tr[1] && !t.M0) ? 'square' : 'rect';
  }
  return state;
}

export const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Expected results from the PDFs — used by benchmarks.js (never by the engine). */
export const PDF_TABLE_2_3 = [
  // [zone, type, P, B, L, W', q_nu, q_ns, netPA]   (printed Phase 3 values; BH-1 Interior & BH-3 Edge cross-checked)
  ['BH-2', 'corner',   695.5, 2.1, 2.1, 0.55, 484.2, 161.4, 157.7],
  ['BH-2', 'edge',    1070.0, 2.6, 2.6, 0.54, 499.2, 166.4, 158.3],
  ['BH-2', 'interior', 1551.5, 3.1, 3.1, 0.53, 516.6, 172.2, 161.4],
  ['BH-1', 'edge',    1070.0, 3.2, 3.2, 0.50, 326.3, 108.8, 104.5],
  ['BH-1', 'interior', 1551.5, 3.8, 3.8, 0.50, 342.4, 114.1, 107.4],
  ['BH-1', 'c4',      1551.5, 3.8, 4.2, 0.50, 312.7, 104.2, 102.1],
  ['BH-3', 'corner',   695.5, 3.5, 3.5, 0.50, 177.5, 59.2, 56.8],
  ['BH-3', 'edge',    1070.0, 4.2, 4.2, 0.50, 188.8, 62.9, 60.7],
  ['BH-3', 'interior', 1551.5, 4.9, 4.9, 0.50, 200.3, 66.8, 64.6],
];
