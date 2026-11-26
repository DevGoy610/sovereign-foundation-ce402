# Contributors — CE 402 Group 7

Five-member split (Option B of our contribution statement, 20% each). Each member makes their own commits
from their own GitHub account, so that the repository history shows who did what.

| Member | Roll no. | GitHub | Role |
|---|---|---|---|
| Harshit Rawat | B24079 | [@fallEnGod-soul](https://github.com/fallEnGod-soul) | Site modelling and parameter calibration (Phases 1–2) |
| Dilip Prajapat | B24072 | [@dilip-prajapat-001](https://github.com/dilip-prajapat-001) | Bearing capacity and footing sizing (Phase 3) |
| Ashish Kumar | B24064 | [@ashish-not-your-avg-coder-below-avg](https://github.com/ashish-not-your-avg-coder-below-avg) | Settlement and alternative foundation (Phase 4) |
| Ansuman Panda | B24061 | [@Ansuman11055](https://github.com/Ansuman11055) | Web platform core (P1–P3) |
| Devansh Goyal | B24070 | [@DevGoy610](https://github.com/DevGoy610) | Web platform (P4–P5), deployment and compliance |

## What each role covers

| Role | Work | Files |
|---|---|---|
| Site modelling and parameter calibration | Group 7 loads (λ = 1.07) and column zoning; σ′v profiles for the October and August water tables; IS 2131 SPT corrections for all three boreholes; BH-1 laboratory parameters; anomaly filtering; master parameter table | `js/presets.js` (data), `js/p2_parameters.js` (check against hand calculation) |
| Bearing capacity and footing sizing | IS 6403 net ultimate and net safe bearing capacity (FS = 3.0) for BH-1, BH-2 and BH-3; local, general and interpolated shear; square footing sizing; eccentric rectangular footing for C4; overlap check on the 5 m grid | `js/p3_bearing_capacity.js` |
| Settlement and alternative foundation | Schmertmann sand settlement; clay consolidation in sublayers of 0.5 m (OC and NC); time–settlement benchmarks; IS 1904 total, differential and angular distortion checks; partially compensated raft at 3.5 m | `js/p5_settlement.js` |
| Web platform core (P1–P3) | Browser interface for the soil profile, SPT corrections and direct shear fit, and bearing capacity for all four footing shapes, with IS-clause comments and benchmark cross-checks | `js/p1_soil_profile.js`, `js/p2_parameters.js`, `js/p3_bearing_capacity.js` |
| Web platform (P4–P5), deployment and compliance | Stress plots (Boussinesq and 2:1); settlement interface and time curves; GitHub repository, README and public URL; unseen-data check; AI log, AI audit and final report | `js/p4_stress_increase.js`, `js/p5_settlement.js`, `README.md`, `vercel.json`, `tests/benchmarks.mjs` |

## How to add your commit

1. Clone the repository and create a branch for your part, for example `git switch -c feat/my-part`.
2. Check your files against your own hand calculation, then commit your result: a fix, a test case, or a short note in this file.
3. Add a line about what you did to the table below, commit it from your own account, and push (or open a pull request).

## What each member worked on

| Member | What I worked on |
|---|---|
| Harshit Rawat | |
| Dilip Prajapat | |
| Ashish Kumar | |
| Ansuman Panda | |
| Devansh Goyal | |
