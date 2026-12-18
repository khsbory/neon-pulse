# M2 live Chrome measurement

From the repository root, with the host's Google Chrome installed:

```sh
export NODE_PATH="$HOME/.hermes/cache/scratch/g004-m1.dNR7PC/pw/node_modules"
node tools/feel/chrome.cjs smoke 8      # 4–600 seconds; scratch output only
node tools/feel/chrome.cjs performance # 3 full 90-second rounds
node tools/feel/chrome.cjs endurance   # ≥2 hours; finish current round, restart once more
```

Performance and endurance atomically replace `evidence/feel/m2-chrome.json` and `evidence/feel/m2-endurance.json` respectively. Smoke writes `~/.hermes/cache/scratch/m2-chrome-smoke.json`. Each run checkpoints per completed round to `~/.hermes/cache/scratch/<stem>.<pid>.progress.json`. Check `status`, timestamps and source hashes; an interrupted run may leave an older final file. Run the formal modes separately on an awake, otherwise idle host. Smoke is not certification even when its instrumentation works.

The runner snapshots four local game assets and serves those bytes by intercepting Playwright requests to a loopback origin; no HTTP server, remote dependencies, volume changes or game edits. One fresh Chrome profile/page per command, headless Google Chrome channel, muted output, 1280×720 at DPR 1. A real keyboard Enter from Playwright activates the focused Start/Next button; both trusted keydown and click are checked. The bot reads the target schedule and dispatches an **untrusted** bubbling keydown at `#arena` on the first eligible rAF for each non-decoy. No `setSeed`, `advanceTo`, replay or virtual time. The report includes the snapshot hashes, browser/Playwright version and run configuration.

Per round, join hook ID and input `event.timeStamp`; record nearest-rank percentiles for judgment, post-Canvas writes, post-Web-Audio scheduling and next rAF callback after the visual hook. The first rAF callback after the visual hook is the conservative **next display opportunity** used for the 33 ms gate; the Canvas write alone is also reported, and neither measures physical presentation. A missing hook is a count and a null statistic when empty, never zero milliseconds. Formal performance requires full coverage in **each** round and p95 judge/visual/audio ≤10/33/10 ms; actual rAF timestamp intervals require p95 ≤16.7 ms and p99 ≤33 milliseconds. No human input latency, photons, audio-device latency or speaker output measured. Booth-day check: use a recording rig for physical input, display, and headphone latency. Headless rendering cadence is not kiosk display cadence.

Endurance checks positive activity, recording counts, trusted restarts, reset latency, zero score/combo/best/recording, exposed grade/freeze, shake class and first-render Canvas equality. This last check uses the same initial scene/seed; it does not inspect inaccessible FX internals. Errors/crashes or stale resets fail the gate. At round 5 and the final *results phase*, after clearing page-side sample buffers, CDP forces GC and samples `Runtime.getHeapUsage.usedSize`; ≤10% growth is required. This is JS heap, not Chrome RSS, GPU, or device memory. Bounded per-round raw samples are discarded; persisted round data are summaries. Smoke over 90 s exercises a real restart and baseline GC; shorter partial rounds cannot test those steps.

## Foreground retest

Run the following sequentially on an unlocked Mac with the built-in screen active. Don't overlap any of the browser runs, as foreground ownership is part of the experiment.

```sh
node tools/feel/frame-control.cjs --headed       # three 8 s about:blank controls
node tools/feel/chrome.cjs performance --headed  # three full 90 s rounds
node tools/feel/safari-headed.cjs                 # one native Safari reference round
```

Chrome uses a native 1280×720 window, no viewport emulation, `--mute-audio`, and `bringToFront()`. Remove Playwright's three default anti-throttling/backgrounding switches in this mode. The benchmark checks both native foreground PID and DOM visibility/focus at both endpoints of every case. The nominal display mode is independent of the rAF-derived effective cadence. Safari has no Chrome mute flag: the test turns off the game sound before launching the round in a separate loopback tab, records the actual native window geometry and leaves system volume unchanged. The next rAF is still a proxy, not a physical display measurement. Foreground evidence is separate from the original headless reports. The old reports' runner hash is verified against its historical Git blob.
