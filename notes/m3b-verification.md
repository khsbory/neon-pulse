# M3b — booth screen and timing follow-up

## What shipped

The gameplay intro collapses during a round. At 1280×720 and 1920×1080 the entire canvas, judgment band, three lanes/keycaps, current target, and result advance control fit without scrolling. The one-line ready rule is nine words at both sizes. Detailed instructions remain in visually hidden text and are included by the opt-in local-voice control; the browser test uses a fake local voice and does not validate actual speech or VoiceOver.

The end panel emphasizes final score and uses “Avg timing offset”. The spectator board shows all ten rows at 1280×720 with 28px row text (previously 13px). Initials entry, Save, reset shortcut, and operator copy are restricted to `leaderboard.html?operator=1`. The public page cannot execute that shortcut; the isolated same-origin test verifies initials persistence and operator reset. Readability at a physical distance of three meters was not measured. Booth-day check: read score, combo, verdict, and top ranks from three meters away.

`tools/feel/m3b-layout.cjs --capture` produces `evidence/feel/m3b-layout.json` and five images in `evidence/screens/m3b/`. Contrast values are sampled from the rendered canvas for the test frame, not a sitewide contrast audit. At 1280/1920 the bright judgment band is 13.88:1 / 14.28:1, lane separators 4.50:1 / 4.47:1, and lane text 14.88:1 / 14.94:1. Browser instrumentation observed PERFECT, HIT, and FAIL badges in the visible playfield. The two play images depict PERFECT and ×20. Audio and game engine code are unchanged from the retained M3 design.

## One tuning candidate; reverted

Junie changed the first-ten-seconds target window only, 180 → 220 ms. A focused test accepted a 210 ms error only for the early target. The test was removed with that candidate; its commit is `1c126a4`, the rollback is `0d68643`. Genuine bot comparisons use the same model on fixed M2 numeric seeds and a fresh `cloud9/M3b/heldout/v1` seed namespace, 10,000 human-model rounds per configuration/suite. Existing: 70.92% → 74.10%; fresh: 70.88% → 74.07%. Both miss the 80–85% gate; all other six gates and 13,000/13,000 exact replays passed in both variants and suites. No second window value was tried. See `evidence/feel/m3b-bots-*.json`.

## 60 Hz — no new measurement

Existing `evidence/feel/m3-60hz-final.json`: frame p95 18.1 / 18.6 / 18.8 ms; all miss the original ≤16.7 ms gate. The runner saved nearest-rank summaries rather than individual intervals. The exact percentage of observed intervals strictly over 25 ms is unrecoverable. Since p99 is below 25 ms and max is above 25 ms in all three rounds, the count is at least one and at most 53 in each round (5,391 / 5,390 / 5,391 intervals). The strict <1% gate thus passes by a conservative upper bound of 0.984%, rounded upward. This is not an observed exact rate. Reproduce with `node tools/feel/m3b-frame-bounds.cjs`; see `evidence/feel/m3b-60hz-bounds.json`.

## WebStorm V8 recording

The checked-in `M3b Bot V8` Node.js Run Configuration invokes `tools/feel/m3b-profile.cjs`, using Node 24.9.0 with `--cpu-prof --cpu-prof-dir=evidence/webstorm --cpu-prof-name=m3b-bots.cpuprofile`. Directly launched via WebStorm's Run menu, not a terminal simulation. The IDE console shows exit 0 (profiler execution), 10,000 human-model rounds, 13,000 exact replays, and the still-unmet novice gate. The V8 output has 2,738 samples, 183 call-tree nodes, and includes engine frames. The capture is `evidence/webstorm/m3b-bot-run.png`; the profile is `evidence/webstorm/m3b-bots.cpuprofile`. This verifies IDE-launched Node V8 sampling, not a separate WebStorm Performance dashboard or its legacy log viewer.
