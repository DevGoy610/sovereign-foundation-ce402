// ============================================================================
// p1_soil_profile.js — Module P1: layered soil profile, dual water tables
//   (Measured Oct vs Design Aug), effective-stress profile, graphic bore log.
// Pure maths first (importable in Node), UI (`init`) below.
// Units: m, kN/m³, kPa.
// ============================================================================
import { h, field, numInput, selectInput, textInput, checkInput, table, stat, badge, fmt, plot, theme, sub } from './ui.js';
import { buildState, makeLayer } from './presets.js';

export const LAYER_TYPES = [['fill', 'Fill'], ['granular', 'Granular'], ['cohesive', 'Cohesive'], ['gravel', 'Gravel / refusal']];
export const isGranular = (l) => l.type === 'granular' || l.type === 'gravel' || l.type === 'fill';
export const isCohesive = (l) => l.type === 'cohesive';

// ------------------------------------------------------------------ geometry
/** Running top/bottom of every layer; a non-monotonic bottom is clipped (zero-thickness layer). */
export function layerBounds(layers) {
  let t = 0;
  return layers.map((l) => { const top = t; const bottom = Math.max(top, Number(l.bottom) || 0); t = bottom; return { top, bottom }; });
}

/** Layer containing depth z (z at a boundary belongs to the layer *below*; below the last layer → last). */
export function layerAt(layers, z) {
  const b = layerBounds(layers);
  for (let i = 0; i < layers.length; i++) {
    if (z >= b[i].top && z < b[i].bottom) return { i, layer: layers[i], top: b[i].top, bottom: b[i].bottom };
  }
  const i = layers.length - 1;
  return { i, layer: layers[i], top: b[i].top, bottom: b[i].bottom };
}

// ---------------------------------------------------------- effective stress
/**
 * Vertical stresses at depth z (m bgl) for a given water-table depth `wt` (m bgl).
 *   σv = Σ γ_moist·Δz (above WT) + Σ γ_sat·Δz (below WT)
 *   u  = γw·(z − wt)  for z > wt
 *   σ'v = σv − u                                  (Terzaghi effective-stress principle)
 * Capillary rise is ignored (conservative, as in the Blueprint §4.1 tables).
 * Below the last layer the last layer's unit weights are extended.
 * @returns {{total:number,u:number,eff:number}}
 */
export function effectiveStress(layers, wt, z, gammaW = 9.81) {
  const w = Math.max(0, wt);                           // water table assumed not above ground level
  const b = layerBounds(layers);
  let total = 0;
  for (let i = 0; i < layers.length; i++) {
    const top = b[i].top;
    const bot = Math.min(i === layers.length - 1 ? Infinity : b[i].bottom, z);
    if (bot > top) {
      const dry = Math.max(0, Math.min(bot, w) - top);   // thickness above WT
      const wet = (bot - top) - dry;                     // thickness below WT
      total += dry * layers[i].gammaMoist + wet * layers[i].gammaSat;
    }
    if (b[i].bottom >= z) break;
  }
  const u = gammaW * Math.max(0, z - w);
  return { total, u, eff: total - u };
}

/** Effective stress at every layer boundary, WT depths and Df (Blueprint §4.1 table format). */
export function stressTable(site, df) {
  const b = layerBounds(site.layers);
  const marks = new Map();
  const add = (z, label) => { if (!(z >= 0)) return; const k = z.toFixed(4); marks.set(k, { z, labels: [...(marks.get(k)?.labels || []), label] }); };
  add(0, 'GL');
  site.layers.forEach((l, i) => add(b[i].bottom, i < site.layers.length - 1 ? `${l.sym}/${site.layers[i + 1].sym}` : `${l.sym} base`));
  add(site.wtAug, 'Aug WT (design)');
  add(site.wtOct, 'Oct WT (measured)');
  if (Number.isFinite(df)) add(df, 'Df');
  return [...marks.values()].sort((a, c) => a.z - c.z).map(({ z, labels }) => {
    const o = effectiveStress(site.layers, site.wtOct, z, site.gammaW);
    const a = effectiveStress(site.layers, site.wtAug, z, site.gammaW);
    return { z, label: labels.join(' · '), total: a.total, uAug: a.u, uOct: o.u, sOct: o.eff, sAug: a.eff, drop: o.eff - a.eff, totalOct: o.total };
  });
}

export function validateSite(site, df) {
  const w = [];
  const b = layerBounds(site.layers);
  site.layers.forEach((l, i) => {
    if (!(Number(l.bottom) > b[i].top)) w.push(`Layer ${i + 1} (${l.sym}) has zero or negative thickness — its bottom must be deeper than ${b[i].top.toFixed(2)} m.`);
    if (!(l.gammaMoist > 0) || !(l.gammaSat > 0)) w.push(`Layer ${i + 1} (${l.sym}): unit weights must be positive.`);
    if (l.gammaSat < site.gammaW) w.push(`Layer ${i + 1} (${l.sym}): γ_sat is below γw — negative effective unit weight.`);
  });
  if (site.wtAug > site.wtOct) w.push('Design WT (Aug) is deeper than the measured WT (Oct): the design WT should be the seasonal high (shallowest).');
  if (Number.isFinite(df) && df > b[b.length - 1].bottom) w.push('Founding depth Df is below the deepest logged layer.');
  return w;
}

// ============================================================================
//  UI
// ============================================================================
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Hatch patterns for each soil class (colours come from CSS variables so the theme stays in one place). */
const SVG_DEFS = `
<defs>
  <pattern id="pat-fill" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="var(--soil-fill)"/><line x1="0" y1="0" x2="0" y2="8" stroke="var(--soil-line)" stroke-width="1.4"/></pattern>
  <pattern id="pat-sm" width="9" height="9" patternUnits="userSpaceOnUse"><rect width="9" height="9" fill="var(--soil-sm)"/><circle cx="2" cy="2" r=".8" fill="var(--soil-line)"/><circle cx="6.5" cy="5" r=".8" fill="var(--soil-line)"/><circle cx="3" cy="7.5" r=".8" fill="var(--soil-line)"/></pattern>
  <pattern id="pat-sp" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="var(--soil-sp)"/><circle cx="3" cy="3" r="1.3" fill="var(--soil-line)"/><circle cx="9" cy="7" r="1.1" fill="var(--soil-line)"/><circle cx="4" cy="10" r="1" fill="var(--soil-line)"/></pattern>
  <pattern id="pat-ci" width="10" height="7" patternUnits="userSpaceOnUse"><rect width="10" height="7" fill="var(--soil-ci)"/><line x1="0" y1="3.5" x2="10" y2="3.5" stroke="var(--soil-ci-line)" stroke-width="1.1"/></pattern>
  <pattern id="pat-gw" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="var(--soil-gw)"/><circle cx="4" cy="4" r="3" fill="none" stroke="var(--soil-line)" stroke-width="1"/><circle cx="11" cy="10" r="2.4" fill="none" stroke="var(--soil-line)" stroke-width="1"/></pattern>
  <marker id="arr" markerWidth="6" markerHeight="6" refX="3" refY="3"><circle cx="3" cy="3" r="1.5" fill="var(--ink-2)"/></marker>
</defs>`;

function patternFor(l) {
  if (l.type === 'fill') return 'pat-fill';
  if (l.type === 'cohesive') return 'pat-ci';
  if (l.type === 'gravel') return 'pat-gw';
  return /^SP|^GP|^SW/i.test(l.sym) ? 'pat-sp' : 'pat-sm';
}

/**
 * Graphic borehole log(s) as responsive SVG.
 * logs: [{title, sub, site, spt:[{z,label}], active:boolean}]
 */
export function logSVG(logs, { df, scale = 38, showMay = true } = {}) {
  const maxD = Math.max(...logs.map((l) => Math.max(l.site.layers.at(-1).bottom, 1)));
  const top = 56, left = 44, colW = 66, gap = 128, bottomPad = 34;
  const W = left + logs.length * (colW + gap) + 24;
  const H = top + maxD * scale + bottomPad;
  const y = (z) => top + z * scale;
  let s = `<svg class="boreSvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Graphic borehole log" xmlns="http://www.w3.org/2000/svg">${SVG_DEFS}`;
  // depth axis
  s += `<text x="${left - 10}" y="${top - 10}" text-anchor="end" class="svg-t">z (m)</text>`;
  for (let z = 0; z <= maxD + 1e-9; z += 1) {
    s += `<line x1="${left - 6}" x2="${W - 12}" y1="${y(z)}" y2="${y(z)}" class="svg-grid"/>`;
    s += `<text x="${left - 10}" y="${y(z) + 4}" text-anchor="end" class="svg-ax">${z}</text>`;
  }
  const cols = [];
  logs.forEach((lg, k) => {
    const x0 = left + 14 + k * (colW + gap);
    const bnd = layerBounds(lg.site.layers);
    s += `<text x="${x0 + colW / 2}" y="${top - 32}" text-anchor="middle" class="svg-title">${esc(lg.title)}</text>`;
    s += `<text x="${x0 + colW / 2}" y="${top - 18}" text-anchor="middle" class="svg-sub">${esc(lg.sub || '')}</text>`;
    lg.site.layers.forEach((l, i) => {
      const t = bnd[i].top, b = bnd[i].bottom;
      if (b <= t) return;
      const tip = `${l.sym} · ${t.toFixed(2)}–${b.toFixed(2)} m · γ ${l.gammaMoist}/${l.gammaSat} kN/m³ · φ′ ${l.phi}°`;
      s += `<g class="lyr${lg.active ? ' act' : ''}" data-i="${i}" data-active="${lg.active ? 1 : 0}" data-tip="${esc(tip)}" data-log="${k}">
        <rect x="${x0}" y="${y(t)}" width="${colW}" height="${y(b) - y(t)}" fill="url(#${patternFor(l)})" stroke="var(--ink-2)" stroke-width="1"/>
        <rect class="hl" x="${x0}" y="${y(t)}" width="${colW}" height="${y(b) - y(t)}" fill="none"/>
        ${(y(b) - y(t)) > 17 ? `<g><rect x="${x0 + colW / 2 - 15}" y="${(y(t) + y(b)) / 2 - 9}" width="30" height="18" rx="3" class="svg-pill"/><text x="${x0 + colW / 2}" y="${(y(t) + y(b)) / 2 + 4}" text-anchor="middle" class="svg-sym">${esc(l.sym)}</text></g>` : ''}
      </g>`;
    });
    // water tables
    const wtMark = (z, label, cls, filled, dx) => {
      if (!Number.isFinite(z)) return '';
      const xm = x0 - 4 - dx;
      return `<g class="${cls}"><polygon points="${xm - 6},${y(z) - 8} ${xm + 6},${y(z) - 8} ${xm},${y(z)}" fill="${filled ? 'currentColor' : 'var(--surface)'}" stroke="currentColor" stroke-width="1.4"/>
        <line x1="${xm}" x2="${x0 + colW}" y1="${y(z)}" y2="${y(z)}" stroke="currentColor" stroke-width="1" stroke-dasharray="${filled ? '0' : '3 3'}"/>
        <text x="${xm - 8}" y="${y(z) - 1}" text-anchor="end" class="svg-wt">${label} ${z.toFixed(1)}</text></g>`;
    };
    s += wtMark(lg.site.wtAug, 'Aug', 'wt-aug', false, 0);
    s += wtMark(lg.site.wtOct, 'Oct', 'wt-oct', true, 0);
    if (showMay) s += wtMark(lg.site.wtMay, 'May', 'wt-may', false, 0);
    // SPT labels
    (lg.spt || []).forEach((r) => {
      s += `<line x1="${x0 + colW}" x2="${x0 + colW + 10}" y1="${y(r.z)}" y2="${y(r.z)}" stroke="var(--ink-2)"/>
            <text x="${x0 + colW + 14}" y="${y(r.z) + 4}" class="svg-spt${r.cls ? ' ' + r.cls : ''}">${esc(r.label)}</text>`;
    });
    cols.push({ x0, bnd, site: lg.site });
  });
  // inferred cohesive top / base dashed connectors (between adjacent logs)
  for (let k = 0; k < cols.length - 1; k++) {
    const a = cols[k], b = cols[k + 1];
    const ia = a.site.layers.findIndex(isCohesive), ib = b.site.layers.findIndex(isCohesive);
    if (ia < 0 || ib < 0) continue;
    for (const key of ['top', 'bottom']) {
      s += `<line x1="${a.x0 + colW}" y1="${y(a.bnd[ia][key])}" x2="${b.x0 - 52}" y2="${y(b.bnd[ib][key])}" class="svg-clay"/>`;
    }
  }
  // Df line
  if (Number.isFinite(df)) {
    s += `<line x1="${left - 6}" x2="${W - 12}" y1="${y(df)}" y2="${y(df)}" class="svg-df"/><text x="${W - 14}" y="${y(df) - 5}" text-anchor="end" class="svg-df-t">Df = ${df} m</text>`;
  }
  return s + '</svg>';
}

// -------------------------------------------------------------------- init
export function init(ctx, root) {
  const state = ctx.state;
  const siteBox = h('div', { class: 'card' });
  const layerBox = h('div', { class: 'card' });
  const warnBox = h('div', { class: 'warns' });
  const logCard = h('div', { class: 'card' });
  const stressCard = h('div', { class: 'card' });
  const chartEl = h('div', { class: 'chart tall' });
  const infoEl = h('div', { class: 'log-info mono' }, 'Hover a layer in the log for its properties · click to jump to its table row.');
  const logHost = h('div', { class: 'log-host' });
  const compare = { on: false };

  root.append(
    h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, siteBox, logCard),
    layerBox, warnBox,
    h('div', { class: 'grid-2 even', dataset: { stagger: '' } }, stressCard, h('div', { class: 'card' }, h('h3', null, "Effective vertical stress σ′v vs depth"), chartEl)));

  const change = () => ctx.touch();
  const struct = () => ctx.restructure();

  // ---------------------------------------------------------------- inputs
  function renderInputs() {
    const s = state.site;
    siteBox.replaceChildren(
      h('h3', null, 'The Estate & its Waters'),
      h('p', { class: 'lead' }, 'Two water tables drive the analysis: the ', h('b', null, 'measured (Oct)'), ' level normalises SPT data (IS 2131); the ', h('b', null, 'design (Aug high)'), ' level governs bearing capacity (W′, submerged γ) and settlement.'),
      h('div', { class: 'form-grid' },
        field('Borehole / site name', textInput(s, 'name', { onInput: change, cls: 'wide' })),
        field('Ground level RL', numInput(s, 'groundRL', { step: 0.01, onInput: change }), 'm'),
        field('Unit weight of water γw', numInput(s, 'gammaW', { step: 0.01, min: 0.1, onInput: change }), 'kN/m³'),
        field('Measured WT — Oct (SPT)', numInput(s, 'wtOct', { step: 0.1, min: 0, onInput: change }), 'm bgl'),
        field('Design WT — Aug high', numInput(s, 'wtAug', { step: 0.1, min: 0, onInput: change }), 'm bgl'),
        field('Lowest WT — May (info)', numInput(s, 'wtMay', { step: 0.1, min: 0, onInput: change }), 'm bgl')),
      h('div', { class: 'row-btns' },
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: compare.on, onchange: (e) => { compare.on = e.target.checked; drawLog(); } }), h('span', null, 'Show all three Group 7 boreholes side-by-side (W → E)'))));

    // ---- A: stratigraphy
    const bnd = layerBounds(s.layers);
    const rowsA = s.layers.map((l, i) => ({
      cls: 'lrow', cells: [
        h('span', { class: 'mono idx' }, i + 1),
        textInput(l, 'sym', { onInput: change, cls: 'sym', title: 'IS 1498 symbol' }),
        textInput(l, 'name', { onInput: change, cls: 'wide', title: 'Description' }),
        selectInput(l, 'type', LAYER_TYPES, { onInput: struct, title: 'Layer type' }),
        h('span', { class: 'mono ro', dataset: { top: i } }, fmt(bnd[i].top, 2)),
        numInput(l, 'bottom', { step: 0.1, min: bnd[i].top + 0.001, onInput: change, title: 'Bottom depth' }),
        h('span', { class: 'mono ro', dataset: { thk: i } }, fmt(bnd[i].bottom - bnd[i].top, 2)),
        numInput(l, 'gammaMoist', { step: 0.1, min: 0.1, onInput: change, title: 'γ moist' }),
        numInput(l, 'gammaSat', { step: 0.1, min: 0.1, onInput: change, title: 'γ sat' }),
        h('span', { class: 'acts' },
          h('button', { class: 'ibtn', title: 'Split this layer in two', type: 'button', onclick: () => splitLayer(i) }, '⎘'),
          h('button', { class: 'ibtn danger', title: 'Remove layer', type: 'button', disabled: s.layers.length < 2, onclick: () => { s.layers.splice(i, 1); struct(); } }, '×')),
      ],
    }));
    // ---- B: strength & stiffness
    const na = h('span', { class: 'muted small' }, 'n/a · clay (see C)');
    const rowsB = s.layers.map((l, i) => {
      const clay = isCohesive(l);                                    // clays settle by consolidation — no Es / k needed
      return {
        cls: 'lrow', cells: [
          h('span', { class: 'mono' }, `${i + 1} · ${l.sym}`),
          numInput(l, 'c', { step: 0.1, min: 0, onInput: change, title: "c′" }),
          numInput(l, 'phi', { step: 0.1, min: 0, max: 50, onInput: change, title: "φ′" }),
          numInput(l, 'cu', { step: 0.1, min: 0, onInput: change, title: 'cu' }),
          clay ? na.cloneNode(true) : selectInput(l, 'EsMode', [['manual', 'Manual'], ['auto', 'k × N″ (auto)']], { onInput: change, title: 'Es mode' }),
          clay ? '' : numInput(l, 'Es', { step: 100, min: 0, onInput: change, title: 'Es manual' }),
          clay ? '' : numInput(l, 'EsK', { step: 25, min: 0, onInput: change, title: 'k' }),
          h('span', { class: 'mono ro', dataset: { navg: i } }, '—'),
          clay ? '' : h('span', { class: 'mono ro', dataset: { esauto: i } }, '—'),
          l.type === 'granular' || l.type === 'fill' ? checkInput(l, 'dil', 'fine sand/silt', { onInput: change }) : h('span', { class: 'muted' }, 'n/a'),
        ],
      };
    });
    // ---- C: consolidation (cohesive only)
    const coh = s.layers.map((l, i) => [l, i]).filter(([l]) => isCohesive(l));
    const rowsC = coh.map(([l, i]) => {
      const c = l.clay;
      return {
        cls: 'lrow', cells: [
          h('span', { class: 'mono' }, `${i + 1} · ${l.sym}`),
          numInput(c, 'e0', { step: 0.001, min: 0.01, onInput: change, title: 'e0' }),
          numInput(c, 'Cc', { step: 0.001, min: 0, onInput: change, title: 'Cc' }),
          numInput(c, 'Cr', { step: 0.001, min: 0, onInput: change, title: 'Cr' }),
          selectInput(c, 'state', [['NC', 'NC  (σ′p = σ′v0)'], ['OC', 'OC  (enter σ′p)'], ['OCR', 'OC  (enter OCR)']], { onInput: struct, title: 'Stress state' }),
          c.state === 'OCR' ? numInput(c, 'OCR', { step: 0.01, min: 1, onInput: change, title: 'OCR' }) : c.state === 'OC' ? numInput(c, 'sigmaP', { step: 1, min: 0, onInput: change, title: "σ′p" }) : h('span', { class: 'muted' }, '= σ′v0'),
          numInput(c, 'cv', { step: 0.01, min: 0.0001, onInput: change, title: 'cv' }),
          selectInput(c, 'drainage', [['double', 'Double (H/2)'], ['single', 'Single (H)']], { onInput: change, title: 'Drainage' }),
        ],
      };
    });

    layerBox.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', null, 'The Strata of the Realm'), h('div', { class: 'row-btns' },
        h('button', { class: 'btn', type: 'button', onclick: addLayer }, '＋ Add layer at bottom'))),
      h('h4', null, 'A · Stratigraphy & unit weights'),
      table({ head: ['#', 'Symbol (IS 1498)', 'Description', 'Type', 'Top (m)', 'Bottom (m bgl)', 'Thickness (m)', 'γ moist (kN/m³)', 'γ sat (kN/m³)', ''], rows: rowsA, cls: 'edit' }),
      h('h4', null, 'B · Strength & stiffness'),
      table({ head: ["#", "c′ (kPa)", "φ′ (°)", 'cu (kPa)', 'Es mode', 'Es manual (kPa)', 'k = Es/N″ (kPa/blow)', 'mean N″ (blows)', 'Es auto (kPa)', 'Dilatancy (IS 2131 Cl. 3.6.2)'], rows: rowsB, cls: 'edit' }),
      h('h4', null, 'C · Consolidation parameters (cohesive layers)'),
      coh.length ? table({ head: ['Layer', 'e₀ (–)', 'Cc (–)', 'Cr (–)', 'Stress state', "σ′p (kPa) / OCR", 'cv (m²/yr)', 'Drainage'], rows: rowsC, cls: 'edit' })
        : h('p', { class: 'note' }, 'No cohesive layer defined — set a layer type to “Cohesive” to enter e₀, Cc, Cr, σ′p and cv.'));
  }

  function addLayer() {
    const last = state.site.layers.at(-1);
    state.site.layers.push(makeLayer({ sym: 'SM', name: 'New layer', type: 'granular', bottom: (last ? last.bottom : 0) + 2, gammaMoist: 18, gammaSat: 20, phi: 30 }));
    struct();
  }
  function splitLayer(i) {
    const L = state.site.layers, top = layerBounds(L)[i].top, l = L[i];
    const mid = Math.round(((top + l.bottom) / 2) * 100) / 100;
    if (!(mid > top && mid < l.bottom)) return;
    const copy = JSON.parse(JSON.stringify(l));
    copy.id = makeLayer().id;
    l.bottom = mid;
    L.splice(i + 1, 0, copy);
    struct();
  }

  // ----------------------------------------------------------------- outputs
  function drawLog() {
    const r = ctx.results;
    const f = state.footing;
    let logs;
    if (compare.on) {
      logs = ['BH-2', 'BH-1', 'BH-3'].map((id) => {
        const st = buildState(id);
        return { title: id, sub: id === 'BH-2' ? 'near A1' : id === 'BH-1' ? 'near C4' : 'near D7', site: st.site,
          spt: st.spt.rows.map((q) => ({ z: q.z, label: q.status === 'refusal' ? '>100' : String(q.N), cls: q.status === 'discard' ? 'strike' : '' })), active: false };
      });
    } else {
      const p2 = r?.p2?.rows || [];
      logs = [{ title: state.site.name.split('·')[0].trim() || 'BH', sub: `RL ${fmt(state.site.groundRL, 2)} m`, site: state.site,
        spt: state.spt.rows.map((q, k) => {
          const row = p2[k];
          const base = q.status === 'refusal' ? '>100' : String(q.N);
          const extra = row && Number.isFinite(row.N2) && q.status === 'valid' ? ` → ${fmt(row.N2, 1)}` : '';
          return { z: q.z, label: base + extra, cls: q.status === 'discard' ? 'strike' : '' };
        }), active: true }];
    }
    logHost.innerHTML = logSVG(logs, { df: f.Df });
    logHost.querySelectorAll('.lyr').forEach((g) => {
      g.addEventListener('mouseenter', () => { infoEl.textContent = g.dataset.tip; });
      g.addEventListener('click', () => {
        if (g.dataset.active !== '1') return;
        const row = layerBox.querySelectorAll('tr.lrow')[Number(g.dataset.i)];
        if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 900); }
      });
    });
  }

  function update(r) {
    const s = state.site, f = state.footing;
    // derived read-only cells
    const bnd = layerBounds(s.layers);
    layerBox.querySelectorAll('[data-top]').forEach((el) => { el.textContent = fmt(bnd[el.dataset.top].top, 2); });
    layerBox.querySelectorAll('[data-thk]').forEach((el) => { el.textContent = fmt(bnd[el.dataset.thk].bottom - bnd[el.dataset.thk].top, 2); });
    layerBox.querySelectorAll('[data-navg]').forEach((el) => { const v = r.p2.layerN2[el.dataset.navg]; el.textContent = Number.isFinite(v) ? fmt(v, 2) : '—'; });
    layerBox.querySelectorAll('[data-esauto]').forEach((el) => {
      const i = Number(el.dataset.esauto), v = r.p2.layerN2[i], l = s.layers[i];
      el.textContent = Number.isFinite(v) && l.EsK > 0 ? Math.round(v * l.EsK).toLocaleString('en-US') : '—';
    });
    // warnings
    const w = validateSite(s, f.Df);
    warnBox.replaceChildren(...w.map((t) => h('div', { class: 'warn' }, '⚠ ', t)));

    drawLog();

    // stress table
    const rows = stressTable(s, f.Df);
    const last = rows.filter((x) => x.z >= Math.max(s.wtOct, s.wtAug)).at(-1);
    stressCard.replaceChildren(
      h('h3', null, "Effective stress at layer boundaries — Oct (measured) vs Aug (design)"),
      table({
        head: ['Depth z (m)', 'Boundary / marker', 'σv total, Aug (kPa)', 'u Aug (kPa)', "σ′v Oct (kPa)", "σ′v Aug (kPa)", "Δσ′v = Oct − Aug (kPa)"],
        rows: rows.map((x) => ({ cls: /Df/.test(x.label) ? 'hi' : '', cells: [fmt(x.z, 2), x.label, fmt(x.total, 2), fmt(x.uAug, 2), fmt(x.sOct, 2), fmt(x.sAug, 2), fmt(x.drop, 2)] })),
        align: ['num', '', 'num', 'num', 'num', 'num', 'num'], cls: 'mono-tbl',
      }),
      h('div', { class: 'stats' },
        stat('Seasonal stress drop below both WTs', last ? fmt(last.drop, 2) : '—', 'kPa', { sub: `= γw × (WT_Oct − WT_Aug) = ${fmt(s.gammaW * (s.wtOct - s.wtAug), 2)} kPa` }),
        stat("σ′v at founding level, Aug (design)", fmt(r.bearing.q, 2), 'kPa', { sub: `Df = ${fmt(f.Df, 2)} m` }),
        stat("σ′v at founding level, Oct", fmt(effectiveStress(s.layers, s.wtOct, f.Df, s.gammaW).eff, 2), 'kPa')));

    // chart
    const zmax = Math.max(...s.layers.map((l) => l.bottom), 1);
    const zs = []; for (let z = 0; z <= zmax + 1e-9; z += 0.1) zs.push(Number(z.toFixed(3)));
    // include exact boundaries so kinks are drawn precisely
    [...bnd.map((b) => b.bottom), s.wtOct, s.wtAug, f.Df].forEach((z) => { if (z >= 0 && z <= zmax) zs.push(z); });
    zs.sort((a, b) => a - b);
    const t = theme();
    const oct = zs.map((z) => effectiveStress(s.layers, s.wtOct, z, s.gammaW).eff);
    const aug = zs.map((z) => effectiveStress(s.layers, s.wtAug, z, s.gammaW).eff);
    const xmax = Math.max(...oct, ...aug) * 1.05;
    const shapes = bnd.slice(0, -1).map((b) => ({ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: b.bottom, y1: b.bottom, line: { color: t.line, width: 1, dash: 'dot' } }));
    shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: f.Df, y1: f.Df, line: { color: t.terra, width: 1.4, dash: 'dash' } });
    plot(chartEl, [
      { x: oct, y: zs, mode: 'lines', name: "σ′v · Oct (measured WT)", line: { color: t.steel, width: 2.4 } },
      { x: aug, y: zs, mode: 'lines', name: "σ′v · Aug (design WT)", line: { color: t.terra, width: 2.4 } },
    ], {
      xaxis: { title: { text: "σ′v (kPa)" }, range: [0, xmax] }, yaxis: { title: { text: 'Depth z (m bgl)' }, autorange: 'reversed' }, shapes,
      annotations: [{ xref: 'paper', x: 1, y: f.Df, yanchor: 'bottom', xanchor: 'right', text: `Df = ${f.Df} m`, showarrow: false, font: { color: t.terra, size: 11 } }],
    });
  }

  logCard.append(h('h3', null, 'The Borehole Chronicle'), logHost, infoEl,
    h('div', { class: 'legend' },
      [['pat-fill', 'Fill'], ['pat-sm', 'SM'], ['pat-sp', 'SP'], ['pat-ci', 'CI clay'], ['pat-gw', 'GW gravel']].map(([p, t]) =>
        h('span', { class: 'lg', html: `<svg width="18" height="14" aria-hidden="true"><rect width="18" height="14" fill="url(#${p})" stroke="var(--ink-2)" stroke-width=".8"/></svg>${t}` })),
      h('span', { class: 'lg' }, h('b', { class: 'wt-oct-k' }, '▼'), 'Oct WT (measured)'), h('span', { class: 'lg' }, h('b', { class: 'wt-aug-k' }, '▽'), 'Aug WT (design)'),
      h('span', { class: 'lg' }, h('b', { class: 'df-k' }, '┄'), 'Df'), h('span', { class: 'lg' }, 'N → N″ = raw SPT N → IS 2131 corrected')));
  // shared pattern defs for legend chips (kept in a hidden svg so url(#…) resolves document-wide)
  const defsHost = h('div', { class: 'svg-defs', 'aria-hidden': 'true', html: `<svg width="0" height="0" style="position:absolute">${SVG_DEFS}</svg>` });
  root.append(defsHost);

  return { renderInputs, update };
}
