# CE 402 · Group 7 (λ = 1.07) — Foundation Design Platform

Client-side web app (HTML5 + CSS3 + vanilla-JS ES modules) for the IIT Mandi CE 402 students' hostel
assignment: IS 6403 bearing capacity, IS 2131 SPT corrections, Schmertmann + 1-D consolidation settlement,
IS 1904 serviceability checks. Presented as the "Sovereign Foundation" royal court: midnight-amethyst + gold theme,
a three.js hero model and star-dust backdrop (`js/scene3d.js`), Anime.js choreography (`js/animations.js`).
CDN libraries (all `defer`): Plotly *basic* bundle, Anime.js, three.js r128; fonts from Google Fonts (Cinzel, Cormorant Garamond, Inter, JetBrains Mono).
Without internet the maths and tables still work — only charts, 3-D and motion fall back.

**Live site:** <https://sovereign-foundation-ce402.vercel.app> (no installation needed).

## Team (Group 7)

| Member | Roll no. |
|---|---|
| Harshit Rawat | B24079 |
| Dilip Prajapat | B24072 |
| Ashish Kumar | B24064 |
| Devansh Goyal | B24070 |
| Ansuman Panda | B24061 |

Each member adds their own line to [CONTRIBUTORS.md](CONTRIBUTORS.md) in a commit from their own GitHub account.

## Run locally

ES modules cannot load from `file://`, so serve the folder (one line, run inside this folder):

```powershell
python serve.py
```

→ opens <http://localhost:8080>. (`serve.py` forces the JS MIME type and disables caching.)
Alternatives: `python -m http.server 8080` or `npx --yes http-server . -p 8080 -c-1`.

## Verify the maths (no browser needed)

```powershell
node tests/benchmarks.mjs
```

Runs 81 checks against the numbers printed in the two PDFs (P1 stress tables, P2 SPT + direct shear + oedometer,
P3 Table 2.3 incl. the two corrected cells, P4 Newmark factors, P5 Sc / t50 / t90 / Schmertmann, auto-sizer widths).
The same checks run live in the page (section **Self-check**).

## File map (one owner per file when you split work)

| File | Responsibility |
|---|---|
| `index.html`, `css/styles.css` | page shell, bespoke styling |
| `js/presets.js` | verified BH-1/2/3 profiles, water tables, SPT rows, BH-1 lab data, Group 7 loads |
| `js/p1_soil_profile.js` | layer editor, Oct/Aug water tables, effective-stress engine, SVG bore log |
| `js/p2_parameters.js` | IS 2131 C_N + dilatancy, OLS direct shear, UU / oedometer helpers |
| `js/p3_bearing_capacity.js` | IS 6403 factors, shear-mode interpolation, W′, effective area, sizing solver |
| `js/p4_stress_increase.js` | Newmark/Boussinesq, strip, circle, 2:1, plot + CSV |
| `js/p5_settlement.js` | Schmertmann, clay sublayers (NC / OC 1 / OC 2), Terzaghi time curve, IS 1904 |
| `js/engine.js` | DOM-free orchestration used by UI and tests |
| `js/benchmarks.js`, `tests/benchmarks.mjs` | self-check |
| `js/scene3d.js` | three.js: star-dust backdrop + hero model (soil slabs, footing sized from B·L·Df, verdict-coloured jewel) with a frame-rate governor |
| `js/animations.js`, `js/main.js`, `js/ui.js` | Anime.js intro / reveals / nav indicator, state/reactivity, DOM helpers |

## Notes on method choices

* **Shear mode interpolation** blends the *capacities* (q_nu) of the local and general solutions with a linear weight over φ′ = 29°–36°; this reproduces every row of Phase 3 Table 2.3.
* **Net applied pressure** = P/A′ (footing + backfill weight ≈ soil removed), as in Phase 3; an input corrects any imbalance.
* **Table 2.3 cross-check.** An AI cross-check claimed that q_ns and net P/A′ were swapped for BH-1 Interior and BH-3 Edge. The printed table does not have this error; the live calculator gives the same values (q_ns = 114.1 / 62.9 kPa, net P/A′ = 107.4 / 60.7 kPa).
* σ′v0 at Df is rounded to 0.01 kPa (the PDFs' tabulation convention) so headline results match the hand calculation (q_nu = 342.4 kPa).
* **Known differences vs Phase 4 Table 3.3** (all other rows match to ≤ 0.1 mm): BH-1 C4 sand settlement is 11.9 mm here (B′ × L′ basis) vs 12.5 mm in the PDF; BH-3 Corner / Edge clay Sc are 61.5 / 83.7 mm here vs 58.0 / 81.0 mm in the PDF — the same method reproduces BH-3 Interior (106.9 mm) and all BH-1/BH-2 rows exactly, so the PDF's round figures look like estimates. The PDF also applies the 50 mm limit to the BH-3 Corner but 75 mm to the other BH-3 footings; the app's “Auto” soil basis uses the plastic-clay limit (75 mm) whenever clay consolidation dominates — pick “Sand & hard clay” in P5 to reproduce the PDF's stricter reading. BH-3 still fails on the Edge/Interior footings and on differential settlement either way.
