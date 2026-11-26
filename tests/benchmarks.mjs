// Node self-check:  node tests/benchmarks.mjs   (exit code 1 if any benchmark fails)
import { runBenchmarks, summarize } from '../js/benchmarks.js';

const res = runBenchmarks();
let group = '';
for (const r of res) {
  if (r.group !== group) { group = r.group; console.log(`\n${group}`); }
  const mark = r.pass ? '  ✓' : '  ✗';
  console.log(`${mark} ${r.label.padEnd(58)} expected ${r.expected.toFixed(r.digits)} ${r.unit}  got ${Number.isFinite(r.actual) ? r.actual.toFixed(r.digits + 1) : 'NaN'}  (tol ±${r.tol})`);
}
const s = summarize(res);
console.log(`\n${s.pass}/${s.total} benchmarks passed${s.fail ? `  —  ${s.fail} FAILED` : ''}`);
process.exit(s.fail ? 1 : 0);
