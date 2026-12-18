# M3 verification — 2026-12-18 KST

The advisory decision is preserved in `notes/design-board-v3.md`. Calendar correction: 2026-12-23 is Wednesday; the explicit 18:00 KST date is unchanged.

## First-ten tuning: rejected and rolled back

- `6ccc1cd` tried slower pacing only in the first ten seconds and no decoys among the first three. The new opening-structure test passed in that candidate, but the fixed-model novice gate did not pass. `e3189bb` restored the original `engine.js` byte-for-byte, including original pacing and first-three decoy behavior. Spoken/screen instructions were retained, as they do not alter scoring or the schedule.
- Existing seeds: first-ten 70.92% → 70.89%; expert/novice medians 2.1094× → 2.1106×; near-maximum experts 3.15% → 3.24%; synthetic modality difference 4.09% → 3.62%.
- Independent held-out panel: first-ten 71.47% → 71.37%; expert/novice medians 2.1290× → 2.1173×; near-maximum experts 2.79% → 3.03%; synthetic modality difference 4.34% → 4.45%.
- Novice zero-score and spam medians stayed zero. Every suite completed exactly 90,000 engine ms and replay matched 13,000/13,000. Evidence includes the raw baseline/candidate JSON for both panels, each with 10,000 human-style synthetic rounds plus controls. No human parity inferred. Booth-day check: compare gameplay with and without the screen.

## Booth operations and visual evidence

- Foreground operation requires a common local origin for player and scoreboard. The test uses an offline browser after loading local assets. Virtual-clock replay through production browser paths completed 100 rounds with 100 unique persisted records, no loss or duplicates, no unexpected requests, 10 display rows, and no accidental reset in 20 negative trials. Reset and update timing are in the raw `m3-booth.json` (per-update timing recorded for visible row growth). No claim of 100 real-time rounds.
- Maximum observed leaderboard update bound: 162 ms; reset 3.50 ms in the instrumented Chrome browser. Optional initials are implemented. `m3-access.json`: nine-word visual/spoken sentence, start-blocking callback while a test local voice is speaking, focused-button H and start/result live-region state, 30 ms average absolute timing error and 10/11 (91%) decoys suppressed in a known-input fixture. This did not validate real audible TTS or VoiceOver speech. `m3-cue-regression.json`: the scheduled marker appeared at 8,515 ms with 0 and 4 prior perfect hits (two matching strokes each).
- `evidence/screens/m3/`: `start.png`, `play-high-combo.png`, `results.png`, `leaderboard.png`, all 1280×720. These screenshots are illustrative, not measured human play. These screenshots demonstrate the visual layout. Booth-day check: play one round and verify restart.
- Audio: actual production cue graph rendered offline, then SNR +12/+6/0 dB synthetic crowd mix with PCM-only classification. Joint lane/decoy classification 100%, 99.74% (766/768), and 97.53%, respectively. The +6 dB 95% gate passed. This isolated known-onset model is not a physical sound-pressure test or a human hearing test.

## IDE evidence

- `notes/inspect-triage.md` classifies all 111 original records: 5 real occurrences (same test-tool resolution problem), 97 false positives, 9 style. The investigation separately reproduced a player-facing cue flash timing bug; Junie fixed the scheduled visual marker clock in `ff23ad8` without changing engine timing.
- `evidence/webstorm/m3-breakpoint-*.png` captures a real WebStorm debugger pause and inspection: `hit`, lane 2, 30 ms timing error, score 142, combo 1. `m3-engine.cpuprofile` is a genuine Node V8 CPU recording, not a WebStorm-made recording. A WebStorm configuration was created, but its built-in CPU recording was not verified; opening the raw profile JSON in WebStorm is not equivalent to using the IDE profiler.
- Final WebStorm reinspection `evidence/inspect/m3-final-webstorm.json`: exit code 0 and 234 diagnostics from the expanded project scope, including testing and evidence files. Count is not a confirmed production defect count. The earlier M3 inspection is retained separately; the IDE reopened the same project.

## Display

Chrome 60 Hz evidence is separate from the immutable 120 Hz and headless M2 files. The M2 baseline foreground recheck (`31256ca`) at fixed 60 Hz recorded frame p95 19.0 / 18.9 / 18.8 ms (fails ≤16.7), p99 20.6 / 20.9 / 20.8 ms (passes ≤33), and next-frame p95 19.2 / 19.2 / 19.5 ms (passes ≤33), with median rAF 16.7 ms. Settings readback showed ProMotion 120 Hz → fixed 60 Hz → ProMotion 120 Hz. No sleep, permissions or volume settings were modified.

The M3 booth build (`ff23ad8`, `m3-60hz-final.json`) produced frame p95 18.1 / 18.6 / 18.8 ms (all fail), p99 20.4 / 20.8 / 20.6 ms (all pass), and next-frame p95 17.8 / 18.2 / 19.7 ms (all pass); median rAF 16.7 ms in all three. The later commit `619e6b3` changes H focus handling and announcement text, not the render/engine timing; this specific later commit was not rebenchmarked at 60 Hz. The original threshold was not changed. After both runs, `ProMotion` and 120 Hz were read back.

Junie Lite: three completed attempts (`05`, `06`, `07`), zero CLI failures; one rejected tuning candidate. All recorded model cost fields were zero. Game code: `6ccc1cd`, rollback `e3189bb`, `ff23ad8`, `619e6b3`.
