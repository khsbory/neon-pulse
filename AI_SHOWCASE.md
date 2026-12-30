# How AI helped build Neon Pulse

A booth game that depends on the screen leaves some fans watching from the line. Neon Pulse lets people play by sight or by sound under the same rules and on the same local leaderboard. The solo entrant, a blind accessibility consultant, directed the work in WebStorm and Junie. The solo entrant sets the goals and gives final approval. Junie implemented bounded changes, and the supervising AI directed testing and reviewed the evidence. The cases below describe decisions that a proposed patch or a plausible explanation could not settle on its own.

WebStorm deployment inspection: 0 findings on the 8 deployed source files. Booth-check: 10/10 injected defects detected in our own booth self-test, with 0 false positives in the clean control. The inspection count is not a claim that the game has no defects, and the mutation results cover the faults the project deliberately injected.

## Case One — A judgment line that had to fit on the actual screen

The booth needed a judgment line that players could see without scrolling. The early booth-check report failed at the smaller test viewport: it recorded the stripe outside the visible arena and could not measure its actual pixels. That result did not by itself distinguish a drawing bug from a measurement bug. Junie changed the verification to check geometry and contrast across both canvas layers, rather than treating coordinates or colors from one layer as the finished picture. The later report passed layout and contrast at both required viewports. It also rejected the deliberately clipped-line fixture, so a passing control did not mean the check had stopped looking for clipping. These were rendered-pixel checks, not a reading test from across a room.

The prior failure is in `reports/booth-check-20261218T093740Z.json`. The adopted check is in `b1249ae`. The later control and mutation are in `reports/booth-check-20261218T142332Z.md` under `browser.layout`, `browser.contrast` and `clipped-line`. In an isolated checkout with pinned dependencies, the browser and mutation checks run with `npm run booth-check -- --self-test`.

## Case Two — Moving focus from Start to Arena

Start needed to put the keyboard in the game without making players wait through a description. The supervising AI's analysis of the Home Mac round-six normal-mode recording reports that the focus speech overlapped the countdown and the first preview cue. That observation was distinct from the earlier Quick Nav input issue: arrow delivery and the timing of spoken focus were different problems. Junie moved focus from Start to Arena immediately and removed the later repeat focus. The browser checks verified the application role and short accessible name, and checked that the result summary was posted once. In the supervising AI’s analysis of the Home Mac round-eight ordinary-mode VoiceOver recording, the Arena focus speech ended just before the countdown. This observation is specific to that recording. The separate quiet-mode recording supplied a timing comparison for the first gameplay cue, not a normal-audio comparison or a measurement of physical headphone delay.

The implementation is in `ac05476`; `node tools/feel/m6-result.cjs` checks browser focus and results, not VoiceOver speech. `notes/m3c-verification.md` and `notes/m6-verification.md` preserve related checks. The speaking comparison depends on the Home Mac round-six and round-eight normal-mode recordings, with the overlap ascribed to the supervising AI's analysis. Those recordings are not bundled here; the browser command does not recreate them.

## Case Three — A more forgiving opening that was reverted

The project tried widening the early hit window from 180 to 220 ms so first-time players might score more often. The modeled novice rate improved, but it still missed the 80–85% first-ten-target gate in both the existing and held-out seed suites. The candidate also preserved deterministic replay, which showed that the implementation was consistent, not that the tuning met its goal. The project reverted the change rather than accepting it on the strength of a partial improvement. It was a historical experiment, not the timing rule that shipped later.

The candidate and revert are `03822dd` and `6092657`. In a checkout of the relevant historical revision, `node tools/feel/m3-bots.cjs engine.js existing` and `node tools/feel/m3-bots.cjs engine.js m3b-heldout` reproduce the modeled comparisons; a missed gate is an expected nonzero result. The four reports are under `evidence/feel/m3b-bots-*.json`, and `notes/m3b-verification.md` records the rollback and replay results.

## Case Four — The acceptance gates were fixed before the sweep

For the M6-G tuning pass, AI reviewers and a supervising AI agent settled the rule before comparing candidates: choose the smallest opening window that keeps modeled novice first-ten-target accuracy between 80% and 85% on both seed suites, keeps the modeled expert near-maximum rate below 5%, and passes the remaining checks. This prevented an AI-proposed patch from relaxing the gates after seeing the results.

The 270 ms candidate missed the novice floor, at 79.54% on the existing suite and 79.75% on the held-out suite. The 300 ms candidate cleared the novice floor but failed the expert cap: 5.07% of modeled expert runs on the existing suite reached at least 95% of their own seed-specific maximum. Passing on the other suite did not erase that failure. The 285 ms candidate was the smallest tested option that passed both suites. It also passed a third, previously unused seed suite and was adopted. The release recorded a versioned deterministic replay baseline. These rates describe simulated player cohorts and replay runs only.

The recorded sweep is auditable with `python3 -m json.tool evidence/feel/m6-g/270-existing.json` and the corresponding `270-heldout`, `285-existing`, `285-heldout`, `300-existing`, `300-heldout` and `285-independent` JSON files. `notes/m6-g-opening-285-v2.md` records the rule and the gates. `node tools/feel/m6-g-replay.cjs` reruns the adopted rule's deterministic replay check; it does not rerun the full candidate sweep.

## Case Five — When no AI renderer change was warranted

Safari's game-frame interval missed the fixed-60 Hz target on the test Mac. Before assigning a renderer patch, the supervising AI asked for a game run, a draw-skip control, a moving-rectangle control and a page without the game or a canvas. All of them produced a 34 ms p95 at that display setting. An expensive game draw was not needed to reproduce the failure, so the supervising AI did not ask AI to change the renderer. The result stayed a failure, the specific environmental cause remained unconfirmed, and the booth recommendation stayed foreground Chrome on a 120 Hz display (measured on the test Mac).

The retained comparison and raw-source hashes are available with `python3 -m json.tool evidence/feel/m6k-diagnostic-summary.json`. The separate foreground runs and display restoration are recorded in `reports/booth-check-20261218T142332Z.md`. A fresh cross-browser measurement requires a native Safari installation and the same foreground, window geometry and display modes; reading the summary is an evidence audit, not a new rendering test.

## What the project can claim

The tracked `.idea` inspection scopes and dated Junie work records make the implementation reviewable. The local announcer clips are synthesized assets; the gameplay cues are generated with Web Audio. `CREDITS.md` separates their attribution. An earlier listening approval covered one offline sample only, not the current voice. Validation used seeded automated players, injected-defect self-tests, recorded VoiceOver runs on macOS, and three automated NVDA runs. Physical headphone delay and readability at audience distance have not been measured; the operator checklist asks for both checks before the booth opens.

On Windows 11 with NVDA and Chrome, NVDA announced “Arena” when it received focus in all three automated 90-second runs. The game received 171 of 171 test key presses, and NVDA automatically read the full results summary through the live region in all three runs. The test did not measure whether NVDA speech overlapped the countdown or first cue.
