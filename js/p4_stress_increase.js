// ============================================================================
// p4_stress_increase.js — Module P4: vertical stress increase Δσz beneath a
//   uniformly loaded footing.  Boussinesq (1885) / Newmark (1935) corner factor
//   with 4-corner superposition (centre, any offset point) + the 2:1 method.
//   Strip (plane-strain) and circular footings are also supported.
// Units: kPa, m.
// ============================================================================
import { h, field, numInput, selectInput, checkInput, table, stat, fmt, plot, theme, downloadCSV } from './ui.js';

const PI = Math.PI;

/**
 * Newmark/Fadum influence factor Ic(m, n) for the vertical stress under ONE CORNER of a
 * uniformly loaded rectangle (m = B/z, n = L/z):  Δσz = q·Ic.
 * Boussinesq (1885) integrated by Newmark (1935):
 *   Ic = 1/(4π)·[ 2mn√(m²+n²+1)/(m²+n²+m²n²+1) · (m²+n²+2)/(m²+n²+1) + atan2(2mn√(m²+n²+1), m²+n²−m²n²+1) ]
 * atan2 keeps the arctangent on the correct branch when m²n² > m²+n²+1.
 */
export function newmarkIc(m, n) {
  const m2 = m * m, n2 = n * n, r = Math.sqrt(m2 + n2 + 1);
  const a = (2 * m * n * r / (m2 + n2 + m2 * n2 + 1)) * ((m2 + n2 + 2) / (m2 + n2 + 1));   // Newmark (1935)
  const b = Math.atan2(2 * m * n * r, m2 + n2 - m2 * n2 + 1);                                // Newmark (1935)
  return (a + b) / (4 * PI);
}

/** Signed corner contribution used for superposition about an arbitrary point (a, b measured from the point). */
const F = (a, b, z) => Math.sign(a) * Math.sign(b) * newmarkIc(Math.abs(a) / z, Math.abs(b) / z);

/**
 * Stress ratio Δσz/q at depth z for a rectangle B (y) × L (x) centred at the origin, at plan offset (px, py).
 * Superposition of four corner rectangles: I = F(x1,y1) − F(x0,y1) − F(x1,y0) + F(x0,y0)   (Newmark 1935).
 *   centre (0,0)  → 4·Ic(B/2z, L/2z)         corner (L/2, B/2) → Ic(B/z, L/z)
 */
export function rectFactor(B, L, z, px = 0, py = 0) {
  if (z <= 1e-9) {                                          // surface: 1 inside, ½ on an edge, ¼ at a corner, 0 outside
    const inx = Math.abs(px) < L / 2 - 1e-9 ? 1 : Math.abs(Math.abs(px) - L / 2) < 1e-9 ? 0.5 : 0;
    const iny = Math.abs(py) < B / 2 - 1e-9 ? 1 : Math.abs(Math.abs(py) - B / 2) < 1e-9 ? 0.5 : 0;
    return inx * iny;
  }
  const x0 = -L / 2 - px, x1 = L / 2 - px, y0 = -B / 2 - py, y1 = B / 2 - py;
  return F(x1, y1, z) - F(x0, y1, z) - F(x1, y0, z) + F(x0, y0, z);
}

/** Infinite strip of width B, point at horizontal offset x from the centre-line.
 *  Δσz/q = (1/π)·[(θ1 − θ2) + sinθ1·cosθ1 − sinθ2·cosθ2],  θ1 = atan((x+B/2)/z), θ2 = atan((x−B/2)/z)
 *  (Boussinesq line-load integration; Terzaghi/Poulos & Davis). */
export function stripFactor(B, z, x = 0) {
  if (z <= 1e-9) return Math.abs(x) < B / 2 ? 1 : Math.abs(x) === B / 2 ? 0.5 : 0;
  const t1 = Math.atan((x + B / 2) / z), t2 = Math.atan((x - B / 2) / z);
  return (t1 - t2 + Math.sin(t1) * Math.cos(t1) - Math.sin(t2) * Math.cos(t2)) / PI;
}

/** Circular footing, diameter D. Centre: closed form; other offsets: numerical Boussinesq integration (polar mid-point rule).
 *  Centre: Δσz/q = 1 − [1/(1 + (R/z)²)]^{3/2}   (Boussinesq 1885 / Love 1929). */
export function circleFactor(D, z, x = 0) {
  const R = D / 2;
  if (z <= 1e-9) return Math.abs(x) < R ? 1 : 0;
  if (Math.abs(x) < 1e-12) return 1 - (1 / (1 + (R / z) ** 2)) ** 1.5;
  const nr = 90, nt = 90;
  let s = 0;
  for (let i = 0; i < nr; i++) {
    const rho = ((i + 0.5) / nr) * R;
    for (let j = 0; j < nt; j++) {
      const th = ((j + 0.5) / nt) * 2 * PI;
      const dx = rho * Math.cos(th) - x, dy = rho * Math.sin(th);
      const Rr = Math.sqrt(dx * dx + dy * dy + z * z);
      s += (3 * z ** 3 / (2 * PI * Rr ** 5)) * rho * (R / nr) * (2 * PI / nt);        // Boussinesq point-load kernel
    }
  }
  return s;
}

/** 2:1 approximate method (load spread at 1H:2V):  Δσz = q·B·L / ((B+z)(L+z)).  Terzaghi & Peck (1967), Soil Mechanics in Engineering Practice. */
export function approx21Factor(shape, B, L, z) {
  if (shape === 'strip') return B / (B + z);
  if (shape === 'circle') return (B * B) / ((B + z) * (B + z));
  return (B * L) / ((B + z) * (L + z));
}

/** Δσz/q at the centre of the footing under the chosen shape (used by P5 for sublayer stresses). */
export function centreFactor(shape, B, L, z) {
  if (shape === 'strip') return stripFactor(B, z, 0);
  if (shape === 'circle') return circleFactor(B, z, 0);
  return rectFactor(B, L, z, 0, 0);
}

/** Row builder for the depth table / plot. Probe points: centre, corner (or strip edge), custom offset. */
export function stressRows({ shape, B, L, q, x = 0, y = 0, zs }) {
  return zs.map((z) => {
    const zz = Math.max(z, 0);
    let fc, fk, fx = NaN, m = NaN, n = NaN, Icc = NaN, Ick = NaN;
    if (shape === 'strip') {
      fc = stripFactor(B, zz, 0); fk = stripFactor(B, zz, B / 2); fx = stripFactor(B, zz, x);
    } else if (shape === 'circle') {
      fc = circleFactor(B, zz, 0); fk = circleFactor(B, zz, B / 2); fx = circleFactor(B, zz, Math.hypot(x, y));
    } else {
      fc = rectFactor(B, L, zz, 0, 0);                                  // 4-corner superposition under the centre
      fk = rectFactor(B, L, zz, L / 2, B / 2);                          // single-corner factor Ic(B/z, L/z)
      fx = rectFactor(B, L, zz, x, y);
      if (zz > 0) { m = B / 2 / zz; n = L / 2 / zz; Icc = newmarkIc(m, n); Ick = newmarkIc(B / zz, L / zz); }
    }
    const f21 = approx21Factor(shape, B, L, zz);
    return { z, m, n, Icc, Ick, fc, fk, fx, f21, centre: q * fc, corner: q * fk, custom: q * fx, approx: q * f21 };
  });
}

// ============================================================================
//  UI
// ============================================================================
export function init(ctx, root) {
  const state = ctx.state;
  const touch = () => ctx.touch();
  const struct = () => ctx.restructure();
  const inCard = h('div', { class: 'card' });
  const outCard = h('div', { class: 'card' });
  const chartEl = h('div', { class: 'chart tall' });
  const refs = {};
  root.append(h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, inCard, h('div', { class: 'card' }, h('h3', null, 'Δσz vs depth below founding level'), chartEl)), outCard);

  function renderInputs() {
    const p = state.p4;
    const lock = !!p.link;
    refs.B = numInput(p, 'B', { step: 0.1, min: 0.05, onInput: touch, disabled: lock });
    refs.L = numInput(p, 'L', { step: 0.1, min: 0.05, onInput: touch, disabled: lock || p.shape !== 'rect' });
    refs.q = numInput(p, 'q', { step: 1, min: 0, onInput: touch, disabled: lock });
    inCard.replaceChildren(
      h('h3', null, 'The Loaded Court & Probe Point'),
      h('div', { class: 'row-btns' }, checkInput(p, 'link', 'Link to the active P3 footing (B′ × L′ and net pressure)', { onInput: struct })),
      h('div', { class: 'form-grid' },
        field('Shape', selectInput(p, 'shape', [['rect', 'Rectangle / square'], ['strip', 'Strip (plane strain)'], ['circle', 'Circle']], { onInput: struct }), '', lock ? 'linked' : ''),
        field(p.shape === 'circle' ? 'Diameter D' : 'Width B', refs.B, 'm'),
        field('Length L', refs.L, 'm'),
        field('Uniform net pressure Δq', refs.q, 'kPa'),
        field('Custom probe offset x (along L)', numInput(p, 'x', { step: 0.1, onInput: touch }), 'm', 'from footing centre'),
        field('Custom probe offset y (along B)', numInput(p, 'y', { step: 0.1, onInput: touch, disabled: p.shape === 'strip' }), 'm'),
        field('Depth range z max', numInput(p, 'zMax', { step: 0.5, min: 0.5, onInput: touch }), 'm'),
        field('Depth step Δz', numInput(p, 'dz', { step: 0.1, min: 0.05, onInput: touch }), 'm')),
      h('p', { class: 'note' }, 'z is measured below the founding level. “Corner” is the stress below one corner of the rectangle (Newmark factor Ic(B/z, L/z)); “centre” sums four quarter-rectangles, 4·Ic(B/2z, L/2z).'));
  }

  function update() {
    const p = state.p4;
    if (p.link) { refs.B.value = p.B; refs.L.value = p.L; refs.q.value = p.q; }   // engine pushes P3 values into the linked fields
    const n = Math.max(1, Math.round(p.zMax / p.dz));
    const zs = []; for (let i = 0; i <= n; i++) zs.push(Number((i * p.dz).toFixed(6)));
    const rows = stressRows({ shape: p.shape, B: p.B, L: p.shape === 'rect' ? p.L : p.B, q: p.q, x: p.x, y: p.y, zs });
    const t = theme();
    const showCustom = Math.abs(p.x) > 1e-9 || Math.abs(p.y) > 1e-9;
    const cutoff = rows.find((r) => r.z > 0 && r.centre <= 0.1 * p.q);
    const at = (zv) => stressRows({ shape: p.shape, B: p.B, L: p.shape === 'rect' ? p.L : p.B, q: p.q, zs: [zv] })[0];
    const rB = at(p.B), r2B = at(2 * p.B);

    plot(chartEl, [
      { x: rows.map((r) => r.centre), y: rows.map((r) => r.z), mode: 'lines', name: 'Boussinesq · centre', line: { color: t.steel, width: 2.6 } },
      { x: rows.map((r) => r.corner), y: rows.map((r) => r.z), mode: 'lines', name: p.shape === 'strip' ? 'Boussinesq · edge' : 'Boussinesq · corner', line: { color: t.terra, width: 2.4 } },
      { x: rows.map((r) => r.approx), y: rows.map((r) => r.z), mode: 'lines', name: '2:1 method', line: { color: t.muted, width: 2, dash: 'dash' } },
      ...(showCustom ? [{ x: rows.map((r) => r.custom), y: rows.map((r) => r.z), mode: 'lines', name: `Offset (${fmt(p.x, 1)}, ${fmt(p.y, 1)}) m`, line: { color: t.ok, width: 2, dash: 'dot' } }] : []),
    ], {
      xaxis: { title: { text: 'Δσz (kPa)' }, rangemode: 'tozero' }, yaxis: { title: { text: 'Depth z below base (m)' }, autorange: 'reversed' },
      shapes: [{ type: 'line', x0: 0.1 * p.q, x1: 0.1 * p.q, yref: 'paper', y0: 0, y1: 1, line: { color: t.line, dash: 'dot', width: 1.2 } }],
      annotations: [{ x: 0.1 * p.q, yref: 'paper', y: 1, text: '10 % Δq', showarrow: false, xanchor: 'left', yanchor: 'top', font: { size: 10, color: t.muted } }],
    });

    const csvRows = () => [['z (m)', 'm=B/2z', 'n=L/2z', 'Ic centre (quarter)', 'Delta_sigma_z centre (kPa)', 'Ic corner', 'Delta_sigma_z corner (kPa)', 'Delta_sigma_z 2:1 (kPa)', `Delta_sigma_z offset(${p.x},${p.y}) (kPa)`],
      ...rows.map((r) => [r.z, r.m, r.n, r.Icc, r.centre, r.Ick, r.corner, r.approx, r.custom])];

    outCard.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'Ledger of Stress'),
        h('button', { class: 'btn', type: 'button', onclick: () => downloadCSV('stress_increase_vs_depth.csv', csvRows()) }, '⬇ Export CSV')),
      h('div', { class: 'stats' },
        stat('Δσz centre @ z = B', fmt(rB.centre, 2), 'kPa', { sub: `${fmt(rB.fc * 100, 1)} % of Δq` }),
        stat('Δσz centre @ z = 2B', fmt(r2B.centre, 2), 'kPa', { sub: `${fmt(r2B.fc * 100, 1)} % of Δq` }),
        stat('Δσz corner @ z = B', fmt(rB.corner, 2), 'kPa'),
        stat('2:1 method @ z = B', fmt(rB.approx, 2), 'kPa'),
        stat('Depth where centre Δσz = 10 % Δq', cutoff ? `≈ ${fmt(cutoff.z, 2)}` : `> ${fmt(p.zMax, 1)}`, 'm')),
      table({
        head: ['z (m)', 'm = B/2z', 'n = L/2z', 'Ic (quarter, centre)', 'Δσz centre (kPa)', 'Ic corner', 'Δσz corner (kPa)', 'Δσz 2:1 (kPa)', showCustom ? 'Δσz offset (kPa)' : null].filter(Boolean),
        rows: rows.map((r) => [fmt(r.z, 2), fmt(r.m, 3), fmt(r.n, 3), fmt(r.Icc, 4), fmt(r.centre, 2), fmt(r.Ick, 4), fmt(r.corner, 2), fmt(r.approx, 2), showCustom ? fmt(r.custom, 2) : null].filter((v) => v !== null)),
        align: ['num', 'num', 'num', 'num', 'num', 'num', 'num', 'num', 'num'], cls: 'mono-tbl scroll-y',
      }));
  }

  return { renderInputs, update };
}
