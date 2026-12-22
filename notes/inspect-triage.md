# M2 WebStorm triage

**111 findings reviewed: 5 real defects, 97 false positives, 9 style.** The five defect occurrences have one cause in test setup. None of the 111 identifies a player-facing scoring, timing, accessibility or crash defect. A separate visual timing defect surfaced during testing; it is not counted as an IDE finding.

## Actions

- **V1 — Visual timing, outside the 111.** After four perfect hits, the next target loses its lane-line flash at the moment the player should press. In `game.js:81–86, 594, 642–643, 667–672`, the renderer compares cosmetic time (which subtracts accumulated 40 ms freezes) against unshifted engine target times. The arrows and scoring clock still use actual elapsed time. In muted headless Chrome on M2, set seed `24681357` and advance to the fifth non-decoy at **8515 ms**. With no previous hits, the Canvas stroke probe observed `#4df4e1` at width 6; after perfect hits on the first four, the same draw produced **no** stroke of that color. Both clocks read 8515 ms. Use round time for schedule-aligned flashes and cosmetic time only for decorative effects. Regression check: the fifth target flashes on time in both runs without changing hitstop or score.
- **T1 — Test setup, five occurrences.** The documented `NODE_PATH` in `tools/feel/chrome-method.md` lets the harness resolve Playwright 1.66.0 from a host-specific scratch directory. With `NODE_PATH` unset, `node -p "require.resolve('playwright')"` in the checkout fails with `MODULE_NOT_FOUND`. This is one reproducibility defect, not five game crashes. Pin a test-only dependency and provide a clean-checkout bootstrap; check both `playwright` and `playwright/package.json` resolve without host-specific paths. No runtime dependency is needed for players.

## Checks and limits

- Source: `evidence/inspect/m2-webstorm.json`, as recorded at `7abfd53`. Locations below refer to that Git snapshot, not to newer harness or game lines. The report’s `.descriptions.json` is rule metadata, not a thirteenth findings file.
- Independent muted, headless Chrome 159.0.8154.112, serving the four original M2 asset blobs over loopback. `tests/m1-playwright.cjs`: 19 scenario checks passed; 56 inputs, score and replay both 12,950, spam 0. Trusted keyboard toggle/start, DOM live-region contents, leaderboard persistence and restart were checked. `tools/feel/feel.test.cjs`: all three presets scored 4,101, best combo 24; 40 ms hitstop did not pause the scoring clock. `node --test tests/engine.test.cjs`: 3/3 passed on the M2 assets.
- Separate one-hit controls: a perfect scored 150 with computed arena animation `feel-shake`, versus 150 and `none` with Reduce shake checked. Both a missing audio constructor and a simulated prefixed-only constructor reached results. All four cases had zero page errors/crashes; `Locator.waitFor` succeeded and CDP returned numeric `usedSize`. This tests graceful fallback, not actual audible cues, screen-reader speech, or native Safari.
- Existing measurements, **not rerun**: `node tools/feel/verify-evidence.cjs --headed` verified stored hashes/data in a scratch archive of `0806287` (readback only; no foreground browser). The live working tree had newer game assets and correctly failed the original hash check. Historical headless Chrome missed visual gates; all three foreground Chrome game runs passed, while native Safari’s frame p95 was 18 ms against 16.7 ms. The archived soak recorded no crashes in 80 rounds. These are separate from the inspection counts; the new deterministic probes do not measure real display latency or certify a new soak.

## Source-keyed ledger

Each heading is an exact `reports` key. `#` is the **one-based** position in that key’s `problems` array. `line:offset` copies the source fields unchanged; duplicate lines at different offsets are separate findings.

### `JSMismatchedCollectionQueryUpdate.json` — 1

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/chrome.cjs:27:54` | `plan` | false positive | start() replaces plan with filtered non-decoys; tick() consumes it by index. In-place writes are unnecessary. |

### `NpmUsedModulesInstalled.json` — 5

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/feel.test.cjs:1:63` | `'playwright'` | real defect | T1: runner resolves only with an external Playwright installation, not from the checkout alone. |
| 2 | `tools/feel/frame-control.cjs:4:25` | `'playwright'` | real defect | T1: runner resolves only with an external Playwright installation, not from the checkout alone. |
| 3 | `tests/m1-playwright.cjs:3:32` | `'playwright'` | real defect | T1: runner resolves only with an external Playwright installation, not from the checkout alone. |
| 4 | `tools/feel/chrome.cjs:7:29` | `'playwright'` | real defect | T1: runner resolves only with an external Playwright installation, not from the checkout alone. |
| 5 | `tools/feel/chrome.cjs:91:84` | `'playwright/package.json'` | real defect | T1: runner resolves only with an external Playwright installation, not from the checkout alone. |

### `ExceptionCaughtLocallyJS.json` — 2

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/chrome.cjs:114:84` | `throw` | false positive | Unexpected timeout/error propagates to the outer report writer; only an expected smoke timeout is accepted. |
| 2 | `tools/feel/chrome.cjs:126:71` | `throw` | false positive | An incomplete real round must stop measurement; the outer catch records an error and the runner exits nonzero. |

### `CssUnusedSymbol.json` — 1

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `styles.css:110:6` | `.feel-shake` | false positive | game.js:113–116 adds the class after a perfect hit unless shake is reduced; computed animation verified. |

### `UnnecessaryLocalVariableJS.json` — 1

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `game.js:405:10` | `nextTime` | style | Single-use alias for the monotonic elapsed time; inlining does not change the engine clamp or score. |

### `JSUnusedGlobalSymbols.json` — 2

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/bots.cjs:104:16` | `play` | style | Unused export in M2, not dead logic: the bot calls this function internally. Remove only the export if desired. |
| 2 | `tools/feel/bots.cjs:104:28` | `median` | style | Unused export in M2, not dead logic: the bot calls this function internally. Remove only the export if desired. |

### `BadExpressionStatementJS.json` — 1

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tests/m1-safari-local.cjs:45:133` | `script` | false positive | Template interpolation inserts the test harness into returned HTML. `${script}` is a value, not a stray statement; node --check passes. |

### `JSCheckFunctionSignatures.json` — 5

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/verify-evidence.cjs:7:82` | `('hex')` | false positive | Node Hash.digest('hex') returns a hex string; no second argument is required. |
| 2 | `tools/feel/chrome.cjs:21:54` | `('hex')` | false positive | Node Hash.digest('hex') returns a hex string; no second argument is required. |
| 3 | `tools/feel/bots.cjs:10:77` | `('hex')` | false positive | Node Hash.digest('hex') returns a hex string; no second argument is required. |
| 4 | `tools/feel/bots.cjs:16:66` | `()` | false positive | Node Hash.digest() returns a Buffer; readUInt32LE() reads its first word. |
| 5 | `tools/feel/bots.cjs:100:290` | `('hex')` | false positive | Node Hash.digest('hex') returns a hex string; no second argument is required. |

### `GrazieInspection.json` — 3

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/chrome-method.md:16:644` | `ms` | false positive | ms denotes milliseconds, not an honorific. |
| 2 | `README.md:15:641` | `, best` | false positive | “your” applies to the coordinated list: score, best combo, and local leaderboard. |
| 3 | `notes/m1-verification.md:14:123` | `ms` | false positive | ms denotes milliseconds, not an honorific. |

### `GrazieStyle.json` — 6

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `index.html:29:49` | `judgement` | style | US spelling preference in display copy, a comment, or documentation; no change to judging. |
| 2 | `index.html:47:113` | `judgement` | style | US spelling preference in display copy, a comment, or documentation; no change to judging. |
| 3 | `engine.js:78:34` | `judgement` | style | US spelling preference in display copy, a comment, or documentation; no change to judging. |
| 4 | `tools/feel/chrome-method.md:16:89` | `judgement` | style | US spelling preference in display copy, a comment, or documentation; no change to judging. |
| 5 | `README.md:15:187` | `judgement` | style | US spelling preference in display copy, a comment, or documentation; no change to judging. |
| 6 | `README.md:17:38` | `judgement` | style | US spelling preference in display copy, a comment, or documentation; no change to judging. |

### `JSUnresolvedReference.json` — 78

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `tools/feel/feel.test.cjs:1:8` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 2 | `tools/feel/feel.test.cjs:1:55` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 3 | `tools/feel/feel.test.cjs:6:16` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 4 | `tools/feel/feel.test.cjs:33:58` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 5 | `tools/feel/frame-control.cjs:4:17` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 6 | `tools/feel/frame-control.cjs:5:22` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 7 | `tools/feel/frame-control.cjs:6:11` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 8 | `tools/feel/frame-control.cjs:6:41` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 9 | `tools/feel/frame-control.cjs:7:24` | `__dirname` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 10 | `tools/feel/frame-control.cjs:18:61` | `press` | false positive | Playwright Locator.press exists; trusted Enter activated Start in the probe. |
| 11 | `tools/feel/frame-control.cjs:31:32` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 12 | `tools/feel/verify-evidence.cjs:4:8` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 13 | `tools/feel/verify-evidence.cjs:4:30` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 14 | `tools/feel/verify-evidence.cjs:4:63` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 15 | `tools/feel/verify-evidence.cjs:4:87` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 16 | `tools/feel/verify-evidence.cjs:5:21` | `__dirname` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 17 | `tools/feel/verify-evidence.cjs:18:393` | `usedSize` | false positive | Archived CDP heap baseline contains numeric usedSize. |
| 18 | `tools/feel/verify-evidence.cjs:18:424` | `usedSize` | false positive | Archived CDP heap final contains numeric usedSize. |
| 19 | `tests/m1-safari-local.cjs:3:9` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 20 | `tests/m1-safari-local.cjs:3:40` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 21 | `tests/m1-safari-local.cjs:4:20` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 22 | `tests/m1-safari-local.cjs:4:60` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 23 | `tests/m1-safari-local.cjs:5:11` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 24 | `tests/m1-safari-local.cjs:5:47` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 25 | `tests/m1-safari-local.cjs:6:27` | `__dirname` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 26 | `tests/m1-safari-local.cjs:9:11` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 27 | `tests/m1-safari-local.cjs:49:66` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 28 | `engine.js:4:13` | `module` | false positive | Guarded UMD export: browser path does not require module; Node path uses module.exports. |
| 29 | `engine.js:4:36` | `module` | false positive | Guarded UMD export: browser path does not require module; Node path uses module.exports. |
| 30 | `engine.js:5:4` | `module` | false positive | Guarded UMD export: browser path does not require module; Node path uses module.exports. |
| 31 | `tests/scenario.cjs:42:0` | `module` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 32 | `tests/engine.test.cjs:1:15` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 33 | `tests/engine.test.cjs:2:10` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 34 | `tests/engine.test.cjs:3:35` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 35 | `tests/engine.test.cjs:3:59` | `createEngine` | false positive | engine.js exports createEngine; the engine tests instantiate it. |
| 36 | `tests/m1-playwright.cjs:1:13` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 37 | `tests/m1-playwright.cjs:2:15` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 38 | `tests/m1-playwright.cjs:3:24` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 39 | `tests/m1-playwright.cjs:5:11` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 40 | `tests/m1-playwright.cjs:6:22` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 41 | `tests/m1-playwright.cjs:14:54` | `webkitAudioContext` | false positive | Optional prefixed constructor is filtered when absent. |
| 42 | `tests/m1-playwright.cjs:16:107` | `createGain` | false positive | Getter receiver is an AudioContext; createGain builds the silent test output. |
| 43 | `tests/m1-playwright.cjs:29:5` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 44 | `tests/m1-playwright.cjs:43:5` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 45 | `tests/m1-playwright.cjs:48:32` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 46 | `tools/feel/chrome.cjs:3:11` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 47 | `tools/feel/chrome.cjs:4:13` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 48 | `tools/feel/chrome.cjs:5:11` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 49 | `tools/feel/chrome.cjs:6:23` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 50 | `tools/feel/chrome.cjs:7:21` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 51 | `tools/feel/chrome.cjs:8:26` | `__dirname` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 52 | `tools/feel/chrome.cjs:10:34` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 53 | `tools/feel/chrome.cjs:13:103` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 54 | `tools/feel/chrome.cjs:19:45` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 55 | `tools/feel/chrome.cjs:22:102` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 56 | `tools/feel/chrome.cjs:91:45` | `__filename` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 57 | `tools/feel/chrome.cjs:91:76` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 58 | `tools/feel/chrome.cjs:113:49` | `waitFor` | false positive | Playwright Locator.waitFor exists; results visibility probe passed. |
| 59 | `tools/feel/chrome.cjs:131:141` | `usedSize` | false positive | CDP Runtime.getHeapUsage supplies numeric usedSize on final sample. |
| 60 | `tools/feel/chrome.cjs:131:170` | `usedSize` | false positive | CDP Runtime.getHeapUsage supplies numeric usedSize on baseline sample. |
| 61 | `tools/feel/chrome.cjs:140:187` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 62 | `tools/feel/bots.cjs:2:15` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 63 | `tools/feel/bots.cjs:3:11` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 64 | `tools/feel/bots.cjs:4:13` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 65 | `tools/feel/bots.cjs:5:21` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 66 | `tools/feel/bots.cjs:6:23` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 67 | `tools/feel/bots.cjs:7:28` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 68 | `tools/feel/bots.cjs:8:23` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 69 | `tools/feel/bots.cjs:9:26` | `__dirname` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 70 | `tools/feel/bots.cjs:16:69` | `readUInt32LE` | false positive | Hash.digest() returns a Node Buffer; readUInt32LE() is its method. |
| 71 | `tools/feel/bots.cjs:57:19` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 72 | `tools/feel/bots.cjs:100:41` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 73 | `tools/feel/bots.cjs:100:209` | `__filename` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 74 | `tools/feel/bots.cjs:102:109` | `process` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 75 | `tools/feel/bots.cjs:104:0` | `module` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 76 | `tools/feel/bots.cjs:105:4` | `require` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 77 | `tools/feel/bots.cjs:105:19` | `module` | false positive | CommonJS runtime binding in a .cjs file; lack of IDE resolution is not a missing JavaScript binding. |
| 78 | `game.js:227:59` | `webkitAudioContext` | false positive | Feature-detected fallback; standard, prefixed-only, and missing-constructor paths reached results. |

### `HttpUrlsUsage.json` — 6

| # | File:line:offset | Highlight | Classification | Reason |
|---:|---|---|---|---|
| 1 | `evidence/inspect/m1-webstorm.json:120:773` | `http://` | false positive | Literal link in archived inspection-rule documentation, not a request or resource loaded by the game. |
| 2 | `evidence/inspect/m1-webstorm.json:212:83` | `http://` | false positive | Literal link in archived inspection-rule documentation, not a request or resource loaded by the game. |
| 3 | `evidence/inspect/m1-webstorm.json:2503:81` | `http://` | false positive | Literal link in archived inspection-rule documentation, not a request or resource loaded by the game. |
| 4 | `evidence/inspect/m1-webstorm.json:2514:81` | `http://` | false positive | Literal link in archived inspection-rule documentation, not a request or resource loaded by the game. |
| 5 | `evidence/inspect/m1-webstorm.json:2525:158` | `http://` | false positive | Literal link in archived inspection-rule documentation, not a request or resource loaded by the game. |
| 6 | `evidence/inspect/m1-webstorm.json:3411:94` | `http://` | false positive | Literal link in archived inspection-rule documentation, not a request or resource loaded by the game. |
