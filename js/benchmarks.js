// ============================================================================
// benchmarks.js — MANDATORY self-check: reproduces the benchmark numbers of the
// two uploaded PDFs from *fresh* preset data (independent of whatever the user
// has edited in the UI).  Pure; runs in the browser and in Node (tests/benchmarks.mjs).
// ============================================================================
import { buildState, applyColumnType, PDF_TABLE_2_3 } from './presets.js';
import { analyze } from './engine.js';
import { effectiveStress } from './p1_soil_profile.js';
import { fitDirectShear } from './p2_parameters.js';
import { computeBearing } from './p3_bearing_capacity.js';
import { newmarkIc } from './p4_stress_increase.js';

const chk = (group, label, expected, actual, tol, unit = '', digits = 2) =>
  ({ group, label, expected, actual, tol, unit, digits, pass: Number.isFinite(actual) && Math.abs(actual - expected) <= tol });

/** Fresh state for a borehole with a given column case + trial size already applied. */
function caseState(bh, type, B, L) {
  const s = buildState(bh);
  applyColumnType(s, type);
  if (B) { s.footing.B = B; s.footing.L = L ?? B; s.footing.shape = (L ?? B) === B && !s.footing.ML ? 'square' : 'rect'; }
  return s;
}

export function runBenchmarks() {
  const out = [];

  // ---------------------------------------------------------------- P1 stress tables
  {
    const s = buildState('BH-1'), L = s.site.layers;
    const at = (wt, z) => effectiveStress(L, wt, z, 9.81).eff;
    out.push(chk('P1 · effective stress', "BH-1 σ′v,Oct @ 3.0 m", 49.98, at(2.6, 3.0), 0.01, 'kPa'));
    out.push(chk('P1 · effective stress', "BH-1 σ′v,Oct @ 10.6 m", 121.66, at(2.6, 10.6), 0.01, 'kPa'));
    out.push(chk('P1 · effective stress', "BH-1 σ′v,Aug @ 1.5 m (Df)", 22.20, at(1.0, 1.5), 0.01, 'kPa'));
    out.push(chk('P1 · effective stress', "BH-1 seasonal drop below WTs", 12.50, at(2.6, 10.6) - at(1.0, 10.6), 0.02, 'kPa'));
    const s3 = buildState('BH-3');
    out.push(chk('P1 · effective stress', "BH-3 σ′v,Aug @ 1.5 m (Df)", 17.27, effectiveStress(s3.site.layers, 0.6, 1.5, 9.81).eff, 0.01, 'kPa'));
    out.push(chk('P1 · effective stress', "BH-3 σ′v,Oct @ 11.2 m", 116.12, effectiveStress(s3.site.layers, 1.9, 11.2, 9.81).eff, 0.01, 'kPa'));
  }

  // ---------------------------------------------------------------- P2
  {
    const st = buildState('BH-1');
    const r = analyze(st).p2.rows.find((x) => x.z === 3.0);
    out.push(chk('P2 · SPT (BH-1 @ 3.0 m, Oct WT 2.6 m)', "σ′v0", 49.98, r.sOct, 0.01, 'kPa'));
    out.push(chk('P2 · SPT (BH-1 @ 3.0 m, Oct WT 2.6 m)', 'C_N (N = 16)', 1.23, r.CN, 0.005, '–'));
    out.push(chk('P2 · SPT (BH-1 @ 3.0 m, Oct WT 2.6 m)', "N′ = C_N·N", 19.74, r.Np, 0.01, ''));
    out.push(chk('P2 · SPT (BH-1 @ 3.0 m, Oct WT 2.6 m)', "N″ (dilatancy)", 17.4, r.N2, 0.05, ''));
    const ds = st.lab.ds.map((d) => fitDirectShear(d.points, d.c0));
    out.push(chk('P2 · Direct shear (BH-1 SM soaked)', "c′ (fit)", 1.03, ds[1].c, 0.005, 'kPa'));
    out.push(chk('P2 · Direct shear (BH-1 SM soaked)', "φ′ (fit) → 30.0°", 30.0, ds[1].phi, 0.05, '°'));
    out.push(chk('P2 · Direct shear (BH-1 SM unsoaked)', "c′ = 6.87 kPa", 6.87, ds[0].c, 0.005, 'kPa'));
    out.push(chk('P2 · Direct shear (BH-1 SM unsoaked)', "φ′ = 31.05°", 31.05, ds[0].phi, 0.05, '°'));
    out.push(chk('P2 · Direct shear (BH-1 SP soaked)', "c′ = 0.37 kPa", 0.37, ds[2].c, 0.005, 'kPa'));
    out.push(chk('P2 · Direct shear (BH-1 SP soaked)', "φ′ = 34.41°", 34.41, ds[2].phi, 0.05, '°'));
    const rr = analyze(st).p2;
    out.push(chk('P2 · Clay lab (BH-1 UDS-1)', 'Cc (4→8 kg/cm²)', 0.296, rr.oed.Cc, 0.001, ''));
    out.push(chk('P2 · Clay lab (BH-1 UDS-1)', 'Cr (2→0.5 kg/cm²)', 0.038, rr.oed.Cr, 0.001, ''));
    out.push(chk('P2 · Clay lab (BH-1 UDS-1)', "σ′v0 in-situ (Oct)", 92.0, rr.oed.sigmaV0, 0.1, 'kPa', 1));
    out.push(chk('P2 · Clay lab (BH-1 UDS-1)', 'cv working stress', 1.99, rr.oed.cvM2yr, 0.01, 'm²/yr'));
  }

  // ---------------------------------------------------------------- P3
  {
    const st = caseState('BH-1', 'interior', 3.8, 3.8);
    const b = analyze(st).bearing;
    out.push(chk('P3 · BH-1 Interior 3.8×3.8, Aug WT 1.0 m, φ′ 30° interpolated', 'q_nu', 342.4, b.qnu, 0.1, 'kPa', 1));
    out.push(chk('P3 · BH-1 Interior 3.8×3.8, Aug WT 1.0 m, φ′ 30° interpolated', 'q_ns = q_nu/3', 114.1, b.qns, 0.05, 'kPa', 1));
    out.push(chk('P3 · BH-1 Interior 3.8×3.8, Aug WT 1.0 m, φ′ 30° interpolated', "Net P/A′ (corrected cell)", 107.4, b.applied, 0.05, 'kPa', 1));
    out.push(chk('P3 · Nq / Nγ (general, φ′ 30°)', 'Nq = 18.40', 18.40, b.general.Nq, 0.01, ''));
    out.push(chk('P3 · Nq / Nγ (general, φ′ 30°)', 'Nγ = 22.40', 22.40, b.general.Ng, 0.01, ''));
    out.push(chk('P3 · Nq′ / Nγ′ (local, φm 21.05°)', "N′q = 7.11", 7.11, b.local.Nq, 0.01, ''));
    out.push(chk('P3 · Nq′ / Nγ′ (local, φm 21.05°)', "N′γ = 6.24", 6.24, b.local.Ng, 0.01, ''));
    // Table 2.3 — all rows
    for (const [zone, type, P, B, L, Wp, qnu, qns, net] of PDF_TABLE_2_3) {
      const s = caseState(zone, type, B, L);
      const bb = computeBearing(s.site, s.footing);
      const lab = `Table 2.3 · ${zone} ${type} ${B}×${L}`;
      out.push(chk('P3 · Phase 3 Table 2.3 (typos corrected)', `${lab} — q_nu`, qnu, bb.qnu, 0.2, 'kPa', 1));
      out.push(chk('P3 · Phase 3 Table 2.3 (typos corrected)', `${lab} — q_ns`, qns, bb.qns, 0.1, 'kPa', 1));
      out.push(chk('P3 · Phase 3 Table 2.3 (typos corrected)', `${lab} — Net P/A′`, net, bb.applied, 0.1, 'kPa', 1));
    }
  }

  // ---------------------------------------------------------------- P4
  {
    out.push(chk('P4 · Newmark factor', '4·Ic(m = n = 0.4185) → BH-1 first sublayer', 0.259, 4 * newmarkIc(1.9 / 4.54, 1.9 / 4.54), 0.0006, '', 3));
    out.push(chk('P4 · Newmark factor', '4·Ic(m = n = 0.778) → BH-3 first sublayer (z′ = 3.15)', 0.569, 4 * newmarkIc(2.45 / 3.15, 2.45 / 3.15), 0.0006, '', 3));
    out.push(chk('P4 · Newmark factor', 'Ic(1,1) = 0.1752 (textbook)', 0.1752, newmarkIc(1, 1), 0.0001, '', 4));
  }

  // ---------------------------------------------------------------- P5
  {
    const a = analyze(caseState('BH-1', 'interior', 3.8, 3.8)), tm = a.settle.time;
    out.push(chk('P5 · BH-1 Interior 3.8×3.8 · OC clay', 'Sc', 7.2, a.settle.Sc, 0.05, 'mm', 1));
    out.push(chk('P5 · BH-1 Interior 3.8×3.8 · OC clay', 't50 (double drainage)', 0.57, tm.t50, 0.005, 'yr'));
    out.push(chk('P5 · BH-1 Interior 3.8×3.8 · OC clay', 't90 (double drainage)', 2.45, tm.t90, 0.005, 'yr'));
    out.push(chk('P5 · BH-1 Interior 3.8×3.8 · OC clay', 'Sand Se (Schmertmann)', 12.7, a.settle.Se, 0.1, 'mm', 1));
    out.push(chk('P5 · BH-1 Interior 3.8×3.8 · OC clay', 'Total S', 19.9, a.settle.total, 0.2, 'mm', 1));
    out.push(chk('P5 · BH-1 Interior 3.8×3.8 · OC clay', 'Single-drainage t90 = 4 × t90', 9.8, tm.single.t90, 0.05, 'yr', 1));
    const nc = caseState('BH-1', 'interior', 3.8, 3.8); nc.site.layers[3].clay.state = 'NC';
    out.push(chk('P5 · BH-1 sensitivity (NC instead of OC)', 'Sc → 56.2 mm', 56.2, analyze(nc).settle.Sc, 0.1, 'mm', 1));
    const b = analyze(caseState('BH-3', 'interior', 4.9, 4.9)), tb = b.settle.time;
    out.push(chk('P5 · BH-3 Interior 4.9×4.9 · NC clay', 'Sc', 106.9, b.settle.Sc, 0.05, 'mm', 1));
    out.push(chk('P5 · BH-3 Interior 4.9×4.9 · NC clay', 't50 (double drainage)', 1.14, tb.t50, 0.005, 'yr'));
    out.push(chk('P5 · BH-3 Interior 4.9×4.9 · NC clay', 't90 (double drainage)', 4.93, tb.t90, 0.005, 'yr'));
    out.push(chk('P5 · BH-3 Interior 4.9×4.9 · NC clay', 'Sand Se', 6.7, b.settle.Se, 0.1, 'mm', 1));
    out.push(chk('P5 · BH-3 Interior 4.9×4.9 · NC clay', 'Total S', 113.6, b.settle.total, 0.2, 'mm', 1));
    const c = analyze(caseState('BH-2', 'corner', 2.1, 2.1));
    out.push(chk('P5 · BH-2 Corner 2.1×2.1 (Table 3.3)', 'Sand Se', 17.1, c.settle.Se, 0.15, 'mm', 1));
    out.push(chk('P5 · BH-2 Corner 2.1×2.1 (Table 3.3)', 'Clay Sc', 1.1, c.settle.Sc, 0.1, 'mm', 1));
    // auto-sizing reproduces the PDF trial widths
    const sizes = [['BH-2', 'corner', 2.1], ['BH-2', 'edge', 2.6], ['BH-2', 'interior', 3.1], ['BH-1', 'edge', 3.2], ['BH-1', 'interior', 3.8], ['BH-3', 'corner', 3.5], ['BH-3', 'edge', 4.2], ['BH-3', 'interior', 4.9]];
    for (const [z, ty, B] of sizes) {
      const r = analyze(buildState(z));
      const row = r.schedule.find((x) => x.type.id === ty);
      out.push(chk('P3 · Auto-sizer reproduces Table 2.3 widths', `${z} ${ty}: minimum B`, B, row?.footing.B ?? NaN, 0.001, 'm', 1));
    }
    const c4 = analyze(buildState('BH-1')).schedule.find((x) => x.type.id === 'c4');
    out.push(chk('P3 · Auto-sizer reproduces Table 2.3 widths', 'BH-1 C4 (M = 155 kN·m): B', 3.8, c4?.footing.B ?? NaN, 0.001, 'm', 1));
    out.push(chk('P3 · Auto-sizer reproduces Table 2.3 widths', 'BH-1 C4: L (= B + 0.4)', 4.2, c4?.footing.L ?? NaN, 0.001, 'm', 1));
  }
  return out;
}

export function summarize(results) {
  const pass = results.filter((r) => r.pass).length;
  return { pass, fail: results.length - pass, total: results.length };
}
