# Cloud9 Booth — Toolchain Check
Air Codex smoke test passed.
Junie Lite headless smoke test passed.

## Run Neon Pulse

Open `index.html` directly in a modern browser; no server or service is needed for `file://`. To serve this folder locally:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then visit <http://127.0.0.1:8000/>. The game has no build step, external scripts, or external assets; both `file://` and local HTTP are supported.

For booth play, use foreground Chrome. Headless Chrome frame pacing is an environment comparison, not a foreground frame verdict. In the Safari reference run, frame-interval p95 was 18 ms, above the 16.7 ms target. Physical headphone output latency is unmeasured and requires a **MANUAL CHECK**.

For a booth, run the loopback server above and open `index.html` in foreground Chrome as the player display. Open `leaderboard.html` in a second window from the same origin for the public spectator view: it shows the top ten local scores and, while a run is active, a live mirror with score, combo, verdict, best-score comparison, and illustrative target motion. Keep the two windows on the same origin; the mirror uses a local BroadcastChannel and sends no network traffic. Press **H** on the game page to turn the player display black; the spectator continues to show score, combo, verdict, and comparison but receives no target data or target motion. Returning to the spectator page after browser Back/Forward requests the current state again.

## Display performance

- Fixed 60 Hz remains **FAIL** against p95 ≤16.7 ms. In the matched 90-second comparison, a minimal canvas drawing one rectangle reached p95 **18.7–19.6 ms**, and the adopted game renderer reached **18.6–18.8 ms**. Game frames over 25 ms stayed below **1%** in all three runs. The 60 Hz p95 miss is classified as a **60 Hz canvas-environment limit on this Mac**; the threshold is unchanged. The remaining p99 and missed-frame differences are improvement opportunities.
- Foreground Chrome at **120 Hz passed all three rounds**. The blank rAF-only page is unsuitable as a rendering control (suspected Chrome idle throttling); its original data is retained in `evidence/feel/m6-60hz-controls.json`.

## Booth check

Install the pinned development dependency with `npm ci` and ensure Google Chrome is installed, then run `npm run booth-check`. The default run uses a 10-minute soak; use `npm run booth-check -- --soak 2h` for a two-hour soak or add `--headless` when no display is available (frame results are then **MANUAL CHECK**). Results use exactly **PASS**, **FAIL**, or **MANUAL CHECK**; manual checks are never counted as passes. `--self-test` exercises the ten source-overlay fixtures without changing production or fixture files. An optional `--human-record PATH.json` adds sanitized human notes without changing any human-check status. Reports are written to `reports/` as timestamped JSON and Markdown files. The check uses only a temporary loopback server and requires dependencies/Chrome to be installed beforehand; it does not install software or access external assets.

Before opening the booth to players, complete each human check and record the result:

- Human play: play one complete 90-second round with a first-time tester; record input recognition and restart.
- Headphone physical delay: use wired headphones; measure key press to actual acoustic output with a recording rig, or record unavailable. Listening is not a latency measurement.
- VoiceOver: in macOS VoiceOver/Safari, check lane keys and the five-item result announcement.
- NVDA: in Windows NVDA/Chrome, check focus mode, arrows/J/K/L, and results.
- Readability: stand 3 meters away and read score, combo, verdict, and top ranks.

The public leaderboard has no editing or reset controls. For booth operations, open `leaderboard.html?operator=1` to enable optional three-letter initials and the Shift+Delete reset shortcut. Both views use the same local records. The spectator layout is sized for 1280×720 and 1920×1080 displays, and its idle board retains all ten rows at 720p; use the loopback server even without an internet connection (`file://` cross-window storage is not a booth requirement).

With focus outside a control, press **Space**, **Enter**, any ordinary key, or click the arena to start. Match the **←**, **↓**, and **→** lanes (or **J**, **K**, and **L**) when solid arrow targets reach the bright judgement line. Each target has a preview cue as it starts moving and a precise cue at the line; time solid-arrow presses with the second cue. Crossed diamond **DECOY** targets have a distinct sound and shape—do not press. Both cues use pitch and stereo direction to identify their lane; headphones help, and the same visual cues and keyboard controls work without audio. VoiceOver users can turn Quick Nav off (Left+Right arrows together) or play with J, K, L. Use the Sound button to mute or enable cues. Each run lasts 90 seconds; your score, best combo, and local leaderboard appear at the end. The next-player screen restarts after 20 seconds of inactivity, with one “Resetting in 5 seconds” announcement at 15 seconds, or immediately on a key press or click.

**M4h sound: partial pass.** The +2 dB beat, fourth-beat snare, 8 dB ducking, 0 percentage-point classification difference, and unchanged replay/bot outcomes passed. **Countdown gap: FAIL, improved from 1.95 s to 0.81 s in headed Chrome.** The unchanged target is 0.5–0.8 s; observed gaps were 809 ms headed and 855 ms headless. Sound changes are frozen pending Hyungseop’s listening feedback. See [M4h verification](notes/m4h-verification.md).

Successful presses within 35ms of the judgement line earn a **PERFECT** grade; other successful presses are **HIT**, while wrong presses and misses are **FAIL**. Result accents are cosmetic only. Add `?juice=low`, `?juice=mid`, or `?juice=high` to the URL to choose their visual intensity; use **Reduce shake** or your system's reduced-motion preference to disable the optional shake.
