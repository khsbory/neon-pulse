# M2 verification — 2026-12-18 KST

**Original headless result: visual timing gate not met. Foreground Chrome games later passed; see the retest below.** No limits, scoring, target spacing, or timing windows were retuned. Junie Lite implemented the game changes in `004c2b9` (1 task, 0 task failures, reported cost 0.0, receipt `evidence/junie/2026-12-18-04.json`). The Chrome, bot and replay measurements are under `evidence/feel/`; `node tools/feel/verify-evidence.cjs` reads them back and checks source hashes. See `tools/feel/chrome-method.md` and `tools/feel/bot-model.md` for reproducibility and modeling assumptions.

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
- Effect regression checks: low/mid/high each produced 4,101 points and peak combo 24 for identical input; checked all three grades, 40 ms visual-only perfect freeze, unaffected clock, reduced shake setting, and accents at 5/10/20. Human fun, perceptual audio parity and actual VoiceOver speech were not measured. Booth-day check: record first-round impressions, compare listening modes, and check the VoiceOver result summary.
- WebStorm inspector exited 0, wrote `evidence/inspect/m2-webstorm.json`, and the same project reopened. The report preserves 111 static findings; inspector execution is not a clean static-analysis result.

## Foreground retest — 2026-12-18 KST

Company Mac internal main XDR display: native mode 120 Hz and AppKit maximum 120 Hz. Actual browser rAF intervals, not nominal refresh, are listed below. Chrome controls and game runs used the same build (159.0.8154.112), the same actual 1280×720 window geometry, and muted output. The native app and DOM page were foreground, visible and focused at the start and end of each case. Process argument readback showed no headless flag or anti-throttling/backgrounding overrides. The default limits remain frame p95 ≤16.7 ms, frame p99 ≤33 ms, and input → next rAF opportunity p95 ≤33 ms.

| Chrome run | Median rAF ms (effective Hz) | Frame p95 / p99 ms | Next frame p95 ms | Gate |
|---|---:|---:|---:|---|
| Foreground blank 1 | 10.7 (93.5) | 17.0 / 18.2 | — | p95 fail |
| Foreground blank 2 | 11.8 (84.7) | 17.1 / 18.3 | — | p95 fail |
| Foreground blank 3 | 10.5 (95.2) | 17.1 / 18.5 | — | p95 fail |
| Foreground game 1 | 8.3 (120.5) | 10.1 / 10.9 | 9.9 | Pass |
| Foreground game 2 | 8.3 (120.5) | 10.1 / 10.6 | 10.3 | Pass |
| Foreground game 3 | 8.3 (120.5) | 10.1 / 10.4 | 10.3 | Pass |
| Original headless game, 159.0.8154.60 (3 complete runs) | 66.7 (15.0) each | 133.4 / 150 each | 138.8 / 150.4 / 150.2 | Fail |
| Prior headless blank diagnostic, 159.0.8154.112 (2 short controls) | 16.8 / 83.3 (59.5 / 12.0) | 116.7 / 133.3; 116.7 / 149.9 | — | Fail |

All three foreground games passed; the blank-only p95 misses show that the environment can exceed the exact limit even without game code. Blank and animated pages do not necessarily request the same cadence. The headless/foreground game comparison also spans a Chrome patch-version change; it does not prove a fixed headless refresh rate or isolate every contributing cause. No game-only regression was observed, so no trace-driven remediation or additional Junie tasks were triggered. The original headless reports were preserved unchanged.

Native Safari 27.0.1 reference: the existing foreground window measured 1324×940 (not Chrome's 1280×720). One valid complete round, 90,017 ms wall time, 90,000 ms engine time, 57/57 measured inputs, no errors. Median rAF 15 ms (66.7 Hz effective); frame p95/p99 **18/18 ms** (p95 fails), next-rAF p95 **17 ms** (passes). Both endpoints were foreground, visible and focused. Game audio was off before play; system volume was not touched. The first Safari capture is retained as `m2-headed-safari-attempt1.json`: it used an invalid equality check on the final frame clock instead of the clamped engine clock. The retest fixed the measurement validity check, not any performance threshold or production code.

Verify both historical and foreground evidence with `node tools/feel/verify-evidence.cjs --headed`.
