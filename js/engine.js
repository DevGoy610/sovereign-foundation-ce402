// ============================================================================
// engine.js — DOM-free orchestration of P1 → P5 for one application state.
// Used by main.js (live UI) and by benchmarks.js / tests (Node).
// ============================================================================
import { effectiveStress } from './p1_soil_profile.js';
import { correctSPT, fitDirectShear, oedometerSummary } from './p2_parameters.js';
import { computeBearing, sizeFooting } from './p3_bearing_capacity.js';
import { computeSettlement } from './p5_settlement.js';

/** Which footing family to search when auto-sizing (eccentric loads need a rectangular footing). */
export function sizingKind(f) {
  if (f.shape === 'strip' || f.shape === 'circle') return f.shape === 'strip' ? 'square' : 'square';
  return f.shape === 'rect' || f.ML || f.MB ? 'rect' : 'square';
}

/** Footing definition for one column type of the load library, based on the active footing's other settings. */
export function footingForType(state, type) {
  const lambda = 1 + (state.project.group || 0) / 100;                        // Blueprint §1: λ = 1 + g/100
  const f = state.footing;
  const rect = type.M0 > 0 && f.shape !== 'strip' && f.shape !== 'circle';
  return { ...f, colType: type.id, P: Math.round(type.P0 * lambda * 100) / 100, ML: type.M0, MB: 0, shape: f.shape === 'strip' || f.shape === 'circle' ? f.shape : rect ? 'rect' : 'square' };
}

export function analyze(state) {
  const site = state.site, f = state.footing;
  if (f.shape !== 'rect') f.L = f.B;                                           // square / circle / strip: L is implied

  // ---- P2
  const p2 = correctSPT(site, state.spt);
  p2.ds = state.lab.ds.map((d) => fitDirectShear(d.points, d.c0));
  const sv0 = effectiveStress(site.layers, site.wtOct, state.lab.oed.depth, site.gammaW).eff;
  p2.oed = oedometerSummary(state.lab.oed, sv0);

  // ---- P3 + P5 for the active footing
  const bearing = computeBearing(site, f);
  const settle = computeSettlement(site, f, bearing, state.settle, p2.layerN2);
  const kind = sizingKind(f);
  const sizing = sizeFooting(site, f, kind);

  // ---- link P4 to the active footing
  if (state.p4.link) {
    const d = bearing.dims;
    state.p4.shape = f.shape === 'strip' ? 'strip' : f.shape === 'circle' ? 'circle' : 'rect';
    state.p4.B = Math.round(d.Bp * 1e4) / 1e4;
    state.p4.L = Number.isFinite(d.Lp) ? Math.round(d.Lp * 1e4) / 1e4 : state.p4.B;
    state.p4.q = Math.round(bearing.applied * 1e3) / 1e3;
  }

  // ---- auto-sized schedule for the borehole zone
  const schedule = state.loads.types
    .filter((t) => !t.appliesTo || t.appliesTo.includes(state.meta.baseBH))
    .map((type) => {
      const base = footingForType(state, type);
      const sz = sizeFooting(site, base, base.shape === 'rect' ? 'rect' : 'square');
      if (!sz) return { type, footing: base, bearing: null, settle: null };
      const b = computeBearing(site, sz.footing);
      return { type, footing: sz.footing, bearing: b, settle: computeSettlement(site, sz.footing, b, state.settle, p2.layerN2) };
    });

  return { p2, bearing, settle, sizing, schedule };
}
