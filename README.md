# Neon Pulse

A 90-second, three-lane booth game you can play by sight or by sound under the same rules and on the same local leaderboard.

## Quick start for judges

From the repository root, start the local static server (on Windows, use `python` if `python3` is not available). Python 3 and a browser are sufficient; the game needs no npm install, account, build step or internet access.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

1. Open the [player page](http://127.0.0.1:8000/) in foreground Chrome and select **Start Run**. Press **←**, **↓**, **→** or **J**, **K**, **L** when a solid arrow reaches the judgment line. With audio, the first cue identifies the lane and the second marks when to press. Ignore crossed decoys.
2. Open the [spectator page](http://127.0.0.1:8000/leaderboard.html) in a separate window using the same address and port. Press **H** in the player window to black out the player display. The spectator still shows score, combo and verdict, but no upcoming target motion in this mode.
3. At the end of the round, check the result and local leaderboard, then choose **Next Player**. Use **foreground Chrome on a 120 Hz display** for booth play; see the [operator checklist](notes/booth-operations.md).

The standalone player page can also be opened directly from disk, but use the local HTTP server for the two-window demo. Its mirror uses a local BroadcastChannel, not a network service. The spectator view shows the top ten local scores and, during play, score, combo, verdict and best-score comparison.

## Submission materials

[Playable demo](<https://khsbory.github.io/neon-pulse/>) · [Demo video](<https://youtu.be/TqY59xH_xTQ>) · [AI showcase](AI_SHOWCASE.md) · [Methodology](METHODOLOGY.md) · [Credits](CREDITS.md).

Original project material is covered by the [MIT license](LICENSE); see [CREDITS](CREDITS.md) for third-party attribution and the announcer audio release note.

## JetBrains tooling

WebStorm ran inspections using two versioned scopes: Scope A covers the eight deployed source files, and Scope B checks development and test tools separately.

Junie wrote the game code in bounded tasks, with changes recorded in `[junie]` commits; `.junie/guidelines.md` documents project constraints for subsequent tasks.

WebStorm was used instead of Rider because Neon Pulse is a browser game built with HTML, CSS, and JavaScript.

## Display performance

The frame-interval limits are p95 ≤16.7 ms and p99 ≤33 ms. These are browser `requestAnimationFrame` intervals, not GPU draw time or physical display latency.

| Foreground browser / display on test Mac | Game p95 | Blank-page p95 | Verdict |
| --- | ---: | ---: | --- |
| Chrome / 120 Hz | 10.2 ms | — | **PASS**; seven rounds, p99 15.4 ms |
| Chrome / fixed 60 Hz | ~19 ms (18.6–18.8 ms in the matched game runs) | — | **FAIL**; known limit on this setup |
| Safari / 120 Hz | 19 ms | 18 ms | **FAIL**; the blank page also missed the limit |
| Safari / fixed 60 Hz | 34 ms | 34 ms | **FAIL**; same result with no game or canvas |

The Safari fixed-60 Hz environment delivered about 30 rAF callbacks per second even on a blank page. Game code is not required to reproduce the result; the specific cause is unconfirmed. See [M6-K evidence](evidence/feel/m6k-diagnostic-summary.json) and the [booth report addendum](reports/booth-check-20261218T142332Z.md#m6-k-foreground-browser-follow-up).

In the Chrome fixed-60 Hz comparison, a minimal canvas drawing one rectangle reached p95 18.7–19.6 ms; fewer than 1% of game intervals exceeded 25 ms in each of the three runs. The Chrome blank rAF-only page is unsuitable as a comparative rendering control in that series (suspected idle throttling); original data: `evidence/feel/m6-60hz-controls.json`.

## Booth check

Install the pinned development dependency with `npm ci` and ensure Google Chrome is installed, then run `npm run booth-check`. The default run uses a 10-minute soak; use `npm run booth-check -- --soak 2h` for a two-hour soak or add `--headless` when no display is available (frame results are then **MANUAL CHECK**). Results use exactly **PASS**, **FAIL**, or **MANUAL CHECK**; manual checks are never counted as passes. `--self-test` exercises the ten source-overlay fixtures without changing production or fixture files. An optional `--human-record PATH.json` adds sanitized human notes without changing any human-check status. Reports are written to `reports/` as timestamped JSON and Markdown files. The check uses only a temporary loopback server and requires dependencies/Chrome to be installed beforehand; it does not install software or access external assets.

On December 21, 2026, three automated Windows 11 NVDA/Chrome runs recorded Arena focus and automatic result announcements in all three runs, with 171 of 171 game key presses delivered; audio overlap was not measured.

Before opening the booth to players, complete each human check and record the result:

- Human play: play one complete 90-second round with a first-time tester; record input recognition and restart.
- Headphone physical delay: use wired headphones; measure key press to actual acoustic output with a recording rig, or record unavailable. Listening is not a latency measurement.
- VoiceOver: in macOS VoiceOver/Safari, check lane keys and the five-item result announcement.
- NVDA: in Windows NVDA/Chrome, check focus mode, arrows/J/K/L, and results.
- Readability: stand 3 meters away and read score, combo, verdict, and top ranks.

The player-facing UI offers no editing or reset controls. Operators open `leaderboard.html?operator=1` to enable optional three-letter initials and the Shift+Delete reset shortcut. Both views use the same local records. The spectator layout is sized for 1280×720 and 1920×1080 displays, and its idle board retains all ten rows at 720p; use the loopback server even without an internet connection (`file://` cross-window storage is not a booth requirement).

With focus outside a control, press **Space**, **Enter**, any ordinary key, or click the arena to start. Match the **←**, **↓**, and **→** lanes (or **J**, **K**, and **L**) when solid arrow targets reach the bright judgment line. Each target has a preview cue as it starts moving and a precise cue at the line; time solid-arrow presses with the second cue. Crossed diamond **DECOY** targets have a distinct sound and shape—do not press. Both cues use pitch and stereo direction to identify their lane; headphones help, and the same visual cues and keyboard controls work without audio. VoiceOver users can turn Quick Nav off (Left+Right arrows together) or play with J, K, L. Use the Sound button to mute or enable cues. Each run lasts 90 seconds; your score, best combo, and local leaderboard appear at the end. The next-player screen restarts after 20 seconds of inactivity, with one “Resetting in 5 seconds” announcement at 15 seconds, or immediately on a key press or click.

Successful presses within 35ms of the judgment line earn a **PERFECT** grade; other successful presses are **HIT**, while wrong presses and misses are **FAIL**. Result accents are cosmetic only. Add `?juice=low`, `?juice=mid`, or `?juice=high` to the URL to choose their visual intensity; use **Reduce shake** or your system's reduced-motion preference to disable the optional shake.

## Appendix: Historical audio check

**Historical audio check:** M4h's countdown gap missed its target (809 ms headed, 855 ms headless). The offline listening approval in [M4h verification](notes/m4h-verification.md) concerns that sample only, not the current announcer, headphone latency or live play.
