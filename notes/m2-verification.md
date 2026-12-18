# M2 verification — 2026-12-18 KST

**Result: measured, but the visual timing gate is not met.** No limits, scoring, target spacing, or timing windows were retuned. Junie Lite implemented the game changes in `23c4d86` (1 task, 0 task failures, reported cost 0.0, receipt `evidence/junie/2026-12-18-04.json`). The Chrome, bot and replay measurements are under `evidence/feel/`; `node tools/feel/verify-evidence.cjs` reads them back and checks source hashes. See `tools/feel/chrome-method.md` and `tools/feel/bot-model.md` for reproducibility and modeling assumptions.

## Chrome 159.0.8154.60, muted headless, three actual rounds

| Gate | Measured by round (ms) | Limit (ms) | Result |
|---|---:|---:|---|
| Input → judgement p50 | 0.6 / 0.5 / 0.5 | Diagnostic | — |
| Input → judgement p95 | 1.6 / 1.6 / 1.7 | ≤10 | Pass |
| Input → Canvas write p95 | 3.2 / 2.5 / 2.6 | Diagnostic | — |
| Input → next frame opportunity p95 | 138.8 / 150.4 / 150.2 | ≤33 | Fail |
| Input → Web Audio scheduling p95 | 3.4 / 2.8 / 2.9 | ≤10 | Pass |
| Frame interval p95 | 133.4 / 133.4 / 133.4 | ≤16.7 | Fail |
| Frame interval p99 | 150 / 150 / 150 | ≤33 | Fail |

All three runs had complete instrumentation coverage. The next rAF callback is a proxy for a display opportunity, not actual presentation. The first three rows and audio scheduling do not include physical input transport, compositor scanout, or audible speaker/headphone output. A separate bracketed diagnostic on the installed Chrome 159.0.8154.112 saw blank-screen rAF p95 116.7/116.7 ms, vs 116.6 ms while playing. It reproduces slow callbacks even without game code and points to headless/environment cadence as a contributor. It does not isolate the cause or replace a foreground kiosk retest; the installed build was different by the time the control ran.

## Rules, bot and endurance results

- 10,000 synthetic human-style rounds plus 1,000 blind-spam rounds and 1,000 paired visual/audio rounds (2,000 total). Novice first ten: 70.92% vs 70–90%; novice zero-score rate: 0/3,334 vs <1%; expert at least 95% of seed-specific maximum: 105/3,333 (3.15%) vs <5%; expert/novice median ratio: 2.109× vs ≥2×; spam median: 0 vs novice 4,890.5; audio/visual midpoint-score difference: 4.09% vs ≤10%; 13,000 rounds all 90,000 ms vs 90,000±1,000. All passed. Exact replay: 13,000/13,000 matched.
- Chrome endurance: 80 completed rounds over 7,237,384.826 ms (2 h 37.385 s); zero runtime errors, crashes, stale resets, reset failures, or activity failures. Post-GC JS heap went from 2,300,676 to 2,417,996 bytes (+5.10%, limit ≤10%). No volume change. This does not measure GPU/device memory or live public-booth conditions.
- Effect regression checks: low/mid/high each produced 4,101 points and peak combo 24 for identical input; checked all three grades, 40 ms visual-only perfect freeze, unaffected clock, reduced shake setting, and accents at 5/10/20. Human fun, perceptual audio parity and actual VoiceOver speech were not measured.
- WebStorm inspector exited 0, wrote `evidence/inspect/m2-webstorm.json`, and the same project reopened. The report preserves 111 static findings; inspector execution is not a clean static-analysis result.
