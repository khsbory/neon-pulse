# Cloud9 Booth — Toolchain Check
Air Codex smoke test passed.
Junie Lite headless smoke test passed.

## Run Neon Pulse

Open `index.html` directly in a modern browser; no server or service is needed for `file://`. To serve this folder locally:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then visit <http://127.0.0.1:8000/>. The game has no build step, external scripts, or external assets; both `file://` and local HTTP are supported.

For booth play, use foreground Chrome. Headless lag has an unknown cause. In the Safari reference run, frame-interval p95 was 18 ms, above the 16.7 ms target. Physical headphone output latency is unmeasured.

Open `leaderboard.html` in a second window from the same local HTTP origin for shared offline booth standings. The default page is a public spectator view with the top ten rows and no editing or reset controls. For booth operations, open `leaderboard.html?operator=1` to enable optional three-letter initials and the Shift+Delete reset shortcut. Both views use the same local records; use the loopback server above even without an internet connection (`file://` cross-window storage is not a booth requirement).

With focus outside a control, press **Space**, **Enter**, any ordinary key, or click the arena to start. Match the **←**, **↓**, and **→** lanes (or **J**, **K**, and **L**) when solid arrow targets reach the bright judgement line. Each target has a preview cue as it starts moving and a precise cue at the line; time solid-arrow presses with the second cue. Crossed diamond **DECOY** targets have a distinct sound and shape—do not press. Both cues use pitch and stereo direction to identify their lane; headphones help, and the same visual cues and keyboard controls work without audio. VoiceOver users can turn Quick Nav off (Left+Right arrows together) or play with J, K, L. Use the Sound button to mute or enable cues. Each run lasts 90 seconds; your score, best combo, and local leaderboard appear at the end. The next-player screen restarts after 20 seconds of inactivity, with one “Resetting in 5 seconds” announcement at 15 seconds, or immediately on a key press or click.

Successful presses within 35ms of the judgement line earn a **PERFECT** grade; other successful presses are **HIT**, while wrong presses and misses are **FAIL**. Result accents are cosmetic only. Add `?juice=low`, `?juice=mid`, or `?juice=high` to the URL to choose their visual intensity; use **Reduce shake** or your system's reduced-motion preference to disable the optional shake.
