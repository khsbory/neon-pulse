# Cloud9 Booth — Toolchain Check
Air Codex smoke test passed.
Junie Lite headless smoke test passed.

## Run Neon Pulse

Open `index.html` directly in a modern browser, or serve this folder locally:

```sh
python3 -m http.server 8000
```

Then visit <http://localhost:8000/>. The game has no build step, external scripts, or external assets; both `file://` and local HTTP are supported.

Press **Space**, **Enter**, any ordinary key, or click the arena to start. Match the **←**, **↓**, and **→** lanes when solid arrow targets reach the bright judgement line. Crossed diamond **DECOY** targets are dangerous—do not press. Lane audio cues use pitch and stereo direction; headphones help, and the same visual cues and keyboard controls work without audio. Use the Sound button to mute or enable cues. Each run lasts 90 seconds; your score, best combo, and local leaderboard appear at the end. The next-player screen restarts after 10 seconds of inactivity, or immediately on a key press or click.
