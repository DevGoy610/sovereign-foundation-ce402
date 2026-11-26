// ============================================================================
// main.js — application state, preset binding and live reactivity.
//   state  : one plain object (see presets.buildState) — the single source of truth
//   ctx    : { state, results, touch(), restructure() } handed to every module
//   touch()       value edited   → recompute + refresh outputs (inputs keep focus)
//   restructure() rows added/removed, preset loaded → rebuild inputs + outputs
// ============================================================================
import { buildState, PRESET_LIST } from './presets.js';
import { analyze } from './engine.js';
import * as P1 from './p1_soil_profile.js';
import * as P2 from './p2_parameters.js';
import * as P3 from './p3_bearing_capacity.js';
import * as P4 from './p4_stress_increase.js';
import * as P5 from './p5_settlement.js';
import { initAnimations, presetSwitch, flash, tween, navIndicator } from './animations.js';
import { initScenes } from './scene3d.js';
import { runBenchmarks, summarize } from './benchmarks.js';
import { h, $, $$, fmt, table, badge, stat } from './ui.js';

const state = buildState('BH-1');
let results = analyze(state);
let scene3d = { update() {}, pulse() {} };      // replaced by the three.js scenes at boot (stays a no-op if three.js is unavailable)

const ctx = {
  state,
  get results() { return results; },
  touch, restructure,
};

// ---------------------------------------------------------------- modules
const mods = [P1, P2, P3, P4, P5].map((M, i) => M.init(ctx, document.getElementById(`mount-p${i + 1}`)));

// ---------------------------------------------------------------- preset bar
const presetSel = $('#preset');
PRESET_LIST.forEach((p) => presetSel.append(h('option', { value: p.id }, p.label)));
presetSel.addEventListener('change', () => loadPreset(presetSel.value));
$('#btn-reset').addEventListener('click', () => loadPreset(state.meta.baseBH));
$('#btn-export').addEventListener('click', exportJSON);
$('#file-import').addEventListener('change', importJSON);

function syncPresetUI() {
  const custom = presetSel.querySelector('option[value="custom"]');
  custom.textContent = state.meta.preset === 'custom' ? `Custom (edited from ${state.meta.baseBH})` : 'Custom';
  presetSel.value = state.meta.preset;
  $('#site-chip').textContent = `${state.site.name} · WT Oct ${fmt(state.site.wtOct, 1)} m · WT Aug ${fmt(state.site.wtAug, 1)} m`;
}

function markCustom() {
  if (state.meta.preset !== 'custom') { state.meta.preset = 'custom'; state.meta.modified = true; syncPresetUI(); }
}

function loadPreset(id) {
  if (id === 'custom') { markCustom(); return; }
  const fresh = buildState(id);
  Object.keys(state).forEach((k) => delete state[k]);
  Object.assign(state, fresh);
  restructure(true);
  presetSwitch();
  scene3d.pulse();
}

// ------------------------------------------------------------- reactivity
let pending = 0;
function touch() {                       // coalesce bursts of edits into one recompute (timer, not rAF: also runs in background tabs)
  markCustom();
  if (pending) return;
  pending = setTimeout(() => { pending = 0; recompute(); }, 0);
}
function recompute() {
  results = analyze(state);
  mods.forEach((m) => m.update(results));
  renderHero();
  syncPresetUI();
}
function restructure(fromPreset = false) {
  if (!fromPreset) markCustom();
  results = analyze(state);
  mods.forEach((m) => m.renderInputs());
  mods.forEach((m) => m.update(results));
  renderHero();
  syncPresetUI();
}

// ----------------------------------------------------------------- hero
const prevHero = {};
function renderHero() {
  const r = results, f = state.footing, b = r.bearing, s = r.settle;
  const type = state.loads.types.find((t) => t.id === f.colType);
  const size = f.shape === 'strip' ? `strip B = ${fmt(f.B, 2)} m` : f.shape === 'circle' ? `Ø ${fmt(f.B, 2)} m` : `${fmt(f.B, 2)} × ${fmt(f.L, 2)} m`;
  $('#hero-case').textContent = `${type && f.colType !== 'custom' ? type.name : 'Custom load'} · ${size} · P = ${fmt(f.P, 1)} kN${f.ML || f.MB ? ` · M = ${fmt(Math.max(f.ML, f.MB), 0)} kN·m` : ''} · Df = ${fmt(f.Df, 2)} m`;
  const items = [
    ['q_nu · ultimate might', fmt(b.qnu, 1), 'kPa', 'accent'], ['q_ns · safe might (FS ' + fmt(f.FS, 1) + ')', fmt(b.qns, 1), 'kPa', 'accent'],
    ["Net P/A′ · imposed load", fmt(b.applied, 1), 'kPa', b.ok ? 'ok' : 'bad'], ['Bearing verdict', b.ok ? 'SECURE' : 'BREACHED', '', b.ok ? 'ok' : 'bad'],
    ['Sand Se · granular', fmt(s.Se, 1), 'mm', ''], ['Clay Sc · consolidation', fmt(s.Sc, 1), 'mm', ''],
    ['Total S · the long reign', fmt(s.total, 1), 'mm', s.lim.ok ? 'ok' : 'bad'], [`IS 1904 assent (${fmt(s.lim.maxAllow, 0)} mm)`, s.lim.ok ? 'GRANTED' : 'DENIED', '', s.lim.ok ? 'ok' : 'bad'],
    ['t90 · clay settles', s.time ? fmt(s.time.t90, 2) : '—', 'yr', ''],
  ];
  const box = $('#hero-stats');
  box.replaceChildren(...items.map(([l, v, u, k]) => {
    const el = stat(l, v, u, { kind: k });
    const old = prevHero[l];
    if (old !== undefined && old !== v) {
      setTimeout(() => flash(el), 0);
      const a = parseFloat(String(old).replace(/,/g, '')), z = parseFloat(String(v).replace(/,/g, ''));
      const node = el.querySelector('.stat-v')?.firstChild;
      if (node && Number.isFinite(a) && Number.isFinite(z)) {            // count the figure up/down to its new value
        const dec = (String(v).split('.')[1] || '').length;
        node.nodeValue = fmt(a, dec); tween(node, a, z, (x) => fmt(x, dec));
      }
    }
    prevHero[l] = v;
    return el;
  }));
  scene3d.update(state, results);
}

// ------------------------------------------------------------ benchmarks
function renderBenchmarks() {
  const res = runBenchmarks(), sum = summarize(res);
  const host = $('#bench-body');
  const groups = [...new Set(res.map((r) => r.group))];
  $('#bench-badge').replaceChildren(sum.fail ? badge(`${sum.fail} of ${sum.total} failing`, 'bad') : badge(`${sum.pass} / ${sum.total} benchmarks reproduced`, 'ok'));
  host.replaceChildren(
    h('p', { class: 'lead' }, 'Computed live from the pristine Group 7 presets (independent of any edits you make above) and compared with the numbers printed in the two PDFs. Tolerances reflect the PDFs’ rounding.'),
    ...groups.map((g) => {
      const rows = res.filter((r) => r.group === g);
      const allOk = rows.every((r) => r.pass);
      return h('details', { class: 'bench', open: g.startsWith('P2 · SPT') || g.startsWith('P3 · BH-1 Interior') || g.startsWith('P5') ? true : null },
        h('summary', null, allOk ? badge('✓', 'ok') : badge('✗', 'bad'), h('span', null, g), h('span', { class: 'muted small' }, `${rows.filter((r) => r.pass).length}/${rows.length}`)),
        table({
          head: ['Check', 'PDF value', 'This app', 'Δ', 'Unit', ''],
          rows: rows.map((r) => [r.label, fmt(r.expected, r.digits), fmt(r.actual, r.digits + 1), fmt(r.actual - r.expected, r.digits + 2), r.unit || '', r.pass ? badge('PASS', 'ok') : badge('FAIL', 'bad')]),
          align: ['', 'num', 'num', 'num', 'unit', ''], cls: 'mono-tbl',
        }));
    }));
}
$('#btn-rerun').addEventListener('click', renderBenchmarks);

// -------------------------------------------------------------- JSON I/O
function exportJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `ce402_group7_${state.meta.baseBH}_${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function importJSON(e) {
  const file = e.target.files?.[0]; if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const d = JSON.parse(rd.result);
      if (!d.site?.layers?.length || !d.spt?.rows || !d.footing || !d.lab || !d.loads || !d.settle || !d.p4) throw new Error('Missing site / spt / footing / lab / loads / settle / p4 blocks');
      Object.keys(state).forEach((k) => delete state[k]);
      Object.assign(state, d);
      state.meta = { ...(d.meta || {}), preset: 'custom', baseBH: d.meta?.baseBH || 'BH-1', modified: true };
      restructure(true); presetSwitch();
    } catch (err) { alert(`Could not import file: ${err.message}`); }
    e.target.value = '';
  };
  rd.readAsText(file);
}

// ------------------------------------------------------------ scroll-spy
function initNav() {
  const links = $$('.nav a');
  const secs = links.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
  const glide = navIndicator($('.nav'));
  const setOn = (id) => links.forEach((a) => { const on = a.getAttribute('href') === `#${id}`; a.classList.toggle('on', on); if (on) glide(a); });
  const io = new IntersectionObserver((es) => {
    es.forEach((e) => { if (e.isIntersecting) setOn(e.target.id); });
  }, { rootMargin: '-45% 0px -50% 0px' });
  secs.forEach((s) => io.observe(s));
  setOn('summary');
  // web-fonts change link widths after first paint → re-seat the indicator
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { const on = links.find((a) => a.classList.contains('on')); if (on) glide(on); });
}

// ------------------------------------------------------------------ boot
function boot() {
  scene3d = initScenes($('#hero3d'));          // three.js: backdrop + hero model (no-op without WebGL)
  mods.forEach((m) => m.renderInputs());
  mods.forEach((m) => m.update(results));
  renderHero();
  syncPresetUI();
  renderBenchmarks();
  initNav();
  initAnimations();
  document.body.classList.add('ready');
  window.__app = { state, ctx, get results() { return results; } };    // handy for console debugging / tests
}
// Plotly is loaded with `defer` before this module; if it is still pending, redraw once it arrives.
boot();
window.addEventListener('load', () => { if (window.Plotly) recompute(); });
