# M4-pre and M4 verification

## M4-pre — weekend test build

Use `382d411` to assess the original game plus the NVDA preparation, without the M4 audience feature. `tools/feel/m4-pre.cjs` confirmed that ready uses normal browsing, the canvas wrapper is the named, focused `application` only during play, and Next player is focused at results. The exact NVDA+Space hint is present in the visually hidden instructions. This is browser focus/role verification, not native NVDA testing or evidence of actual speech.

## Audience and the previous best

Open `leaderboard.html` in a second window on the same local HTTP origin as a single game window. The spectator follows targets, latest verdict, score and combo via BroadcastChannel. On H, the arena is not painted and the mirror message excludes target, lane, seed, and game-clock data; the audience still sees result metrics and comparison under plain `Screen-off run` text. The operator view remains separate. The 28px standings and all ten rows fit at 1280×720 during results.

Comparison uses the highest pre-round score recorded on this device, not account identity. New runs store their actual stepped score history. Old records without that history are used for final-score comparison only. On the first run there is no comparison. An automated fixture confirmed a −300 live comparison at a point when the saved best was 300, and a −800 final comparison; editing initials did not remove the timeline.

## Gates and evidence

- `tools/feel/m4-mirror.cjs --capture`: 100 fast-clock offline rounds, including 50 H rounds; no score/combo/grade mismatches. Input to spectator metric DOM update p95 0.60 ms (max 2.00 ms). Observe this through cross-window monotonic timestamps, not screen scanout or HDMI latency. Spectator window reopen restored current score/combo/grade 30/30 times, max 96 ms, measuring from before opening the new window.
- The same 100 browser input traces replayed to the same result. `tools/feel/m3d-replay.cjs`: 1,000/1,000 exact engine replays and the fingerprint matched M3d; `engine.js` is unchanged.
- `tools/feel/m4-display.sh`: six 10s samples per display configuration (three mirror-off, three mirror-on). Foreground Chrome game plus a distinct, visible same-display spectator popup when on. Final pooled p95 off → on: 120 Hz 10.0 → 10.0 ms (0.00%), 60 Hz 19.5 → 19.1 ms (−2.05%). Both pass the ≤10% overhead gate; the observed decrease is not claimed as a speedup. `m4-frames-*.json` preserves raw rAF intervals and measured display mode. The earlier absolute 60 Hz ≤16.7 ms gate remains unmet. Verified display restoration to original ProMotion 120 Hz.
- `evidence/screens/m4/normal-mirror.png`, `screen-off-mirror.png`, `results.png` are 1280×720. The results image uses the deterministic −800 fixture above; it is not a user trial.
- Playwright Chrome focus and M3b layout checks, plus M3d Chrome/Playwright WebKit result checks, passed. Two implementation-stage regressions (spectator startup not wired and reduced desktop row type) were diagnosed and fixed, not accepted by weakening tests.

A physical second display, Windows NVDA mode transitions, actual VoiceOver reading of the expanded result sentence and headphone output delay were not measured in this milestone. Booth-day check: connect the audience display, check NVDA and VoiceOver result reading, and time wired headphone output with a recording rig.
