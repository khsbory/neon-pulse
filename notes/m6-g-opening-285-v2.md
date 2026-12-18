# M6-G opening rule: 285 ms, attempt 2

The final rule is labeled `m6-g-opening-285-v2` in each engine snapshot's `rulesVersion`. This distinguishes the selected attempt 2 from attempt 1's `m6-g-opening-v1` (260 ms opening window); both use replay format 2 (`replayVersion: 2`). The label identifies the rule revision without changing replay serialization.

The first ten target windows are, in target order, **285, 285, 285, 285, 285, 264, 243, 222, 201, and 180 ms**. Targets after the opening ten remain at **180 ms**. The first ten targets are non-decoys and avoid repeating the immediately preceding lane; the seeded schedule and random draw sequence are preserved.

The three supplied M6-G evidence reports record these acceptance thresholds: novice first-ten hit rate **80–85%**; novice zero-score rate **<1%**; expert near-maximum rate **<5%**; expert/novice median-score ratio **≥2**; spam median below novice median; visual/audio median-score difference **≤10%**; and round duration **89,000–91,000 ms**. All three reports pass these gates and retain their original contents:

- `evidence/feel/m6-g/285-existing.json`
- `evidence/feel/m6-g/285-heldout.json`
- `evidence/feel/m6-g/285-independent.json`

The version-labeled deterministic 1,000-replay baseline is `evidence/feel/m6-g/m6-g-opening-285-v2-replay-1000.json`; regenerate its report with `node tools/feel/m6-g-replay.cjs`.