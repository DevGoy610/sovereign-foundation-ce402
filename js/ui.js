// ============================================================================
// ui.js — tiny DOM helpers shared by every module (no framework, no globals).
// Safe to import in Node: nothing touches `document` at import time.
// ============================================================================

// DOM's native replaceChildren()/append() stringify null/false and nested arrays ("null", "[object …]").
// Patch both once so every module can freely pass conditionals and arrays of nodes.
if (typeof Element !== 'undefined' && !Element.prototype.__cleanKids) {
  const clean = (kids) => kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
  for (const m of ['replaceChildren', 'append']) {
    const native = Element.prototype[m];
    Element.prototype[m] = function (...kids) { return native.apply(this, clean(kids)); };
  }
  Element.prototype.__cleanKids = true;
}

/** Hyperscript: h('div', {class:'x', onclick:fn, dataset:{a:1}}, child, ...) */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Number formatting — fixed decimals, em-dash for non-finite. */
export const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
export const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-US') : '—');
export const fmtSci = (v, d = 2) => (Number.isFinite(v) ? v.toExponential(d) : '—');
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Parse a numeric input string; returns NaN for ''/invalid. */
export const parseNum = (s) => (String(s).trim() === '' ? NaN : Number(s));

export function debounce(fn, ms = 60) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/**
 * Bare numeric <input> bound to an object field.
 *   bindNum(obj, 'B', {step:0.1, min:0, onInput:fn, w:'6.5rem'})
 * Invalid text keeps the previous model value and flags the field.
 */
export function numInput(obj, key, { step = 'any', min, max, onInput, cls = '', title, integer = false, disabled = false } = {}) {
  const inp = h('input', {
    type: 'number', inputmode: 'decimal', step, value: obj[key] ?? '', class: `num ${cls}`.trim(), title, disabled,
    'aria-label': title || key,
  });
  if (min !== undefined) inp.min = min;
  if (max !== undefined) inp.max = max;
  inp.addEventListener('input', () => {
    let v = parseNum(inp.value);
    if (integer && Number.isFinite(v)) v = Math.round(v);
    const bad = !Number.isFinite(v) || (min !== undefined && v < min) || (max !== undefined && v > max);
    inp.classList.toggle('invalid', bad);
    if (bad) return;
    obj[key] = v;
    onInput && onInput(v);
  });
  return inp;
}

/** Labelled field with a unit chip: field('Width B', numInput(...), 'm', 'hint') */
export function field(label, control, unit, hint) {
  return h('label', { class: 'fld' },
    h('span', { class: 'lbl' }, label),
    h('span', { class: 'inp' }, control, unit ? h('span', { class: 'unit' }, unit) : null),
    hint ? h('span', { class: 'hint' }, hint) : null);
}

/** <select> bound to obj[key]. options = [[value,label],...] */
export function selectInput(obj, key, options, { onInput, cls = '', title } = {}) {
  const sel = h('select', { class: `sel ${cls}`.trim(), 'aria-label': title || key, title },
    options.map(([v, l]) => h('option', { value: v, selected: String(obj[key]) === String(v) }, l)));
  sel.addEventListener('change', () => { obj[key] = sel.value; onInput && onInput(sel.value); });
  return sel;
}

export function textInput(obj, key, { onInput, cls = '', placeholder = '', title } = {}) {
  const inp = h('input', { type: 'text', class: `txt ${cls}`.trim(), value: obj[key] ?? '', placeholder, 'aria-label': title || key });
  inp.addEventListener('input', () => { obj[key] = inp.value; onInput && onInput(inp.value); });
  return inp;
}

export function checkInput(obj, key, label, { onInput } = {}) {
  const cb = h('input', { type: 'checkbox', checked: !!obj[key] });
  cb.addEventListener('change', () => { obj[key] = cb.checked; onInput && onInput(cb.checked); });
  return h('label', { class: 'chk' }, cb, h('span', null, label));
}

/** Status pill. kind: ok | warn | bad | info | mute */
export const badge = (text, kind = 'info') => h('span', { class: `badge ${kind}` }, text);

/** Build a table from header cells + rows (arrays of strings/nodes). */
export function table({ head, rows, cls = '', foot, align }) {
  const t = h('table', { class: `tbl ${cls}`.trim() });
  if (head) t.append(h('thead', null, h('tr', null, head.map((c, i) => h('th', { class: align?.[i] || '' }, c)))));
  const tb = h('tbody');
  for (const r of rows) {
    const row = r.cells ? r : { cells: r };
    tb.append(h('tr', { class: row.cls || '' }, row.cells.map((c, i) => h('td', { class: align?.[i] || '' }, c))));
  }
  t.append(tb);
  if (foot) t.append(h('tfoot', null, h('tr', null, foot.map((c, i) => h('td', { class: align?.[i] || '' }, c)))));
  return h('div', { class: 'tbl-wrap' }, t);
}

/** Key/value stat tile. */
export function stat(label, value, unit, { kind = '', sub = '' } = {}) {
  return h('div', { class: `stat ${kind}`.trim() },
    h('span', { class: 'stat-l' }, label),
    h('span', { class: 'stat-v mono' }, value, unit ? h('small', null, ` ${unit}`) : null),
    sub ? h('span', { class: 'stat-s' }, sub) : null);
}

/** Sub/superscript-aware label: sub('σ′', 'v0') -> σ′<sub>v0</sub> */
export const sub = (base, s) => h('span', null, base, h('sub', null, s));

/** Download a CSV (array of arrays). */
export function downloadCSV(filename, rows) {
  const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = rows.map(r => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Read CSS custom properties so Plotly / SVG follow the stylesheet palette. */
export function theme() {
  const cs = getComputedStyle(document.documentElement);
  const g = (n) => cs.getPropertyValue(n).trim();
  return {
    ink: g('--ink'), ink2: g('--ink-2'), muted: g('--muted'), line: g('--line'), paper: g('--surface'),
    terra: g('--terracotta'), steel: g('--steel'), ok: g('--ok'), warn: g('--warn'), bad: g('--bad'), sand: g('--sand'),
    mono: g('--font-mono'), sans: g('--font-sans'),
  };
}

/** Plotly wrapper: draws when the library has loaded, otherwise shows a hint. */
export function plot(el, traces, layout = {}, config = {}) {
  if (!el) return;
  if (!window.Plotly) {
    if (!el.dataset.noplotly) {
      el.dataset.noplotly = '1';
      el.replaceChildren(h('p', { class: 'note' }, 'Chart library (Plotly) is not loaded — check your internet connection. All numerical outputs above remain valid.'));
    }
    return;
  }
  const t = theme();
  const base = {
    margin: { l: 58, r: 16, t: 40, b: 48 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: t.sans, color: t.ink2, size: 12 },
    xaxis: { gridcolor: t.line, zerolinecolor: t.line, linecolor: t.line, automargin: true },
    yaxis: { gridcolor: t.line, zerolinecolor: t.line, linecolor: t.line, automargin: true },
    legend: { orientation: 'h', x: 0, y: 1.03, yanchor: 'bottom', font: { size: 11 } }, hovermode: 'closest',
  };
  const merged = { ...base, ...layout,
    xaxis: { ...base.xaxis, ...(layout.xaxis || {}) }, yaxis: { ...base.yaxis, ...(layout.yaxis || {}) },
    margin: { ...base.margin, ...(layout.margin || {}) } };
  if (el.dataset.noplotly) { delete el.dataset.noplotly; el.replaceChildren(); }
  window.Plotly.react(el, traces, merged, { displaylogo: false, responsive: true, modeBarButtonsToRemove: ['lasso2d', 'select2d'], ...config });
}
