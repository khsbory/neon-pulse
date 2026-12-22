# M6 E scope A shared score-timeline validator

## Dialect decision

The UI and accessibility copy follows American English, so all four active instances in `index.html` use “judgment.” The dictionary entry was removed rather than treating an editor dictionary as a resolution for the style suggestion. No document locale or inspection profile was changed; the controller's fresh scan remains pending.

The pages continue to declare generic English (`lang="en"`); no locale, Grazie configuration, or inspection rule was changed. No claim is made about the resulting inspector report; the controller's fresh scan remains pending.

## Duplicate extraction and unchanged semantics

The identical `readScoreTimeline` implementation was removed from `game.js` and `leaderboard.js` and extracted to `shared-validate.js` under the frozen `BoothValidation` namespace. Each caller passes its existing `DURATION_MS`; the function preserves the exact prior validation behavior:

- Accept only a nonempty array with at most 1,000 points.
- Require each point to have a safe-integer `time` in the inclusive range `0..DURATION_MS`, a safe-integer `score >= 0`, and a time strictly greater than its predecessor.
- Require the first point to be exactly `{ time: 0, score: 0 }`.
- Return a newly allocated timeline containing only `{ time, score }` in stored order, or `null` for invalid input. The decoded record and its other fields are otherwise untouched.

Both `index.html` and `leaderboard.html` load the local validator with `defer` before their dependent script. These pages still use only local files; no accessibility announcements or engine public API were changed. The `G004 A Deployment` scope now contains exactly the same seven roots plus `shared-validate.js`, and the loopback CLI adds only that exact path to `APP_FILES`; its unknown-asset 404 checks remain in place.

## Profile and validation limits

The supplied candidate evidence identifies base revision `08d8a8904587925bb2f3d0974d6fe62ab1cfe722` and inspection profile hash `f961a336d4e95e93f8e9593ca0a2279fdb46b34846ebee61f8694c2a498045bb`. Inspection thresholds and profile rules are unchanged; only the deployment file scope is extended. The prior candidate run recorded passing syntax checks, the isolated engine suite (3/3), validator tests (3/3), and local server test (1/1). For these final corrections, only Node syntax checks and `git diff --check` are run; browser, GUI, inspection, and behavior tests remain with the controller.