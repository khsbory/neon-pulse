# M7-f — local recording runbook and observed results

M7-f authorized local automated footage only. This does not alter the frozen video script or authorize publication, human gameplay, identity disclosure, or the Home Mac recordings. The M7-f recordings are preserved in `~/project/games/releases/neon-pulse-m7f-local/`; the adopted clips are listed below.

## 채택본 — final local source clips

- 01: `~/project/games/releases/neon-pulse-m7j-local/01-screen-off-and-mirror.mp4` — SHA-256 `dc8c67bd5d0d902475eee8bdac9d29298ba530f5980fe6b781610a9bf54b8c1a`
- 02: `~/project/games/releases/neon-pulse-m7l-local/02-results-and-next-player.mp4` — SHA-256 `74d4f884ef2c700dc83be7669c0195c2c8a1e080a742efb47cb5e23845703200`
- 03: `~/project/games/releases/neon-pulse-m7f-local/03-clipped-line-self-test.mp4` — SHA-256 `81eb1d400b2305c73edac0d5df6e770756060d205d4c4685e59b7a615c42e15b`

These are source clips, not the finished demo. The adopted edit is listed below.

## 데모 영상 채택본 v5

- Local file: `~/project/games/releases/neon-pulse-m7q-final-local/neon-pulse-v5.mp4`
- Duration: **2:00.188** (120.187667 s)
- SHA-256: `4ad62958972606996eab58e67cd14cefc41a40a423f3ec2f61777e0e728ca527`

The supervisor's copy matched the local SHA-256. The video stays outside Git. Video upload and repository publication require the entrant's approval immediately before submission.

## Recorded footage — historical M7-f takes

- `01-screen-off-and-mirror.mp4` — 15.800 s; player blackout and separate spectator window with live score and verdict. Game-audio peak −8.8 dBFS.
- `02-results-and-next-player.mp4` — 10.967 s; results and actual Next Player transition to a new round. Game-audio peak −9.7 dBFS.
- `03-clipped-line-self-test.mp4` — 9.967 s; a clearly labeled card rendered from saved evidence, not a new fixture run. Clean control PASS, targeted layout FAIL, detection PASS. No game audio on the evidence card.

The dedicated Chrome process and window count were checked at capture start, and the capture stopped if Chrome lost foreground during recording. Mac display mode read 120 Hz. This was a recording, not a frame-timing measurement. Output was cropped to remove browser controls and padded back to 1920×1080. Sample frames verified the automated-play labels, score/mirror, and next-round start. No microphone, upload or additional benchmark was used.

The initial take produced a silent system-audio track and the driver waited for the wrong state after Next Player. The replacement kept actual Chrome capture and tapped the game's live Web Audio output before the device, then aligned and muxed it locally. It did not replace the sounds with recreated audio or change system volume. Alignment used the capture-ready wall clock and the audio-tap start, not a calibrated latency measurement. The capture/trim command lines and timestamps are in the local `clip-report.json`; source scripts and logs are in `~/.hermes/cache/scratch/g004-m7f.U3TB2D/`.

```sh
r="$HOME/.hermes/cache/scratch/g004-m7f.U3TB2D"
repo="$HOME/project/games/g004-cloud9-booth"
# Commands used with the loopback server serving "$r/site" at port 8017:
NODE_PATH="$repo/node_modules" M7_TAKE_DIR="$r/take2" /usr/bin/caffeinate -di node "$r/record.cjs" game
NODE_PATH="$repo/node_modules" M7_TAKE_DIR="$r/take2" /usr/bin/caffeinate -di node "$r/record.cjs" fixture
# The harness invokes capture <Chrome PID> <window count> <seconds> <MP4> <ready-file>.
python3 "$r/export.py" "$r" "$HOME/project/games/releases/neon-pulse-m7f-local"
# Final post-process filter: crop=1920:900:0:180,pad=1920:1080:0:90:color=0x090f1c,format=yuv420p
```

## Shot list

1. Black player canvas and separate live spectator window side by side. Show the normal preview and timing sounds, followed by a hit and a score/combo/verdict update. Use the automated footage label throughout; do not claim this is a user playing.
2. One full clock round, result summary/local standings and the Next Player control. Capture the end before the idle restart. The edit may cut the run down but must not imply it played faster.
3. `clipped-line` self-test: clean layout beside the deliberate clip, intended browser check reported as `FAIL`; the mutation detecting that `FAIL` is itself `PASS`. Do not stage a terminal printout that mistakes one for the other. Use a focused terminal or a sanitized evidence card and label a saved report as saved evidence.
4. VoiceOver before/after is a separate, approval-gated asset: round 6 versus round 8 normal mode, same equipment and output route. Exclude quiet-mode diagnostics. Do not make new human footage or disclose identity without explicit approval.

## Earlier fallback capture plan, not used for the accepted takes

Serve only the allowlisted build folder with `python3 -m http.server 8000 --bind 127.0.0.1`. Use a clean Chrome profile and verify the two test windows really occupy the intended capture region; no personal tabs or notifications in frame. Use the already installed Playwright as **external** tooling. Launch the driver first, then start the recorder in another terminal and release the driver's start prompt. The driver opens two real Chrome windows, toggles H, sends deterministic trusted keyboard inputs, and waits at the results before closing; it does not record. The `NEON_CAPTURE_APPROVED` guard only prevents accidental invocation; it is not consent.

```sh
repo="$HOME/project/games/g004-cloud9-booth"
NODE_PATH="$repo/node_modules" NEON_CAPTURE_APPROVED=yes NEON_WAIT_FOR_CAPTURE=yes \
  node "$repo/notes/m7/probes/m7-static-check.cjs" --live-drive
```

Once the exact unobstructed test-window screen region is verified, use existing macOS recording permission only; stop if permission is missing. Set `RECT` to its verified coordinates, and `OUT` to a fresh private scratch folder. No microphone is selected. Do not change the Mac’s audio settings. These `screencapture` option forms were checked but not used for the accepted footage:

```sh
: "${RECT:?verified x,y,width,height required}" "${OUT:?private output dir required}"
test ! -e "$OUT/player-and-mirror.mov"
/usr/sbin/screencapture -x -v -A -R"$RECT" -V115 "$OUT/player-and-mirror.mov"
ffprobe -v error -show_entries stream=codec_type,width,height:format=duration \
  "$OUT/player-and-mirror.mov"
```

For the failure segment, after approval run the pinned booth self-test (`npm run booth-check -- --self-test`) in an isolated checkout with existing dependencies, or use the previously verified saved report below. Review the clean-control result and the targeted underlying `FAIL` before capture. Keep the source report unchanged.

```sh
python3 -c 'import json,sys; x=json.load(open(sys.argv[1]))["selfTest"]; print("Clean-control false positives:",x["normalBrowserFailCount"]); r=next(f for f in x["fixtures"] if f["id"]=="clipped-line"); print("Fixture:",r["id"],"| targeted check:",r["observedCheckStatus"],"| detection:",r["status"]); print(r["finding"]["detail"])' \
  "$repo/reports/booth-check-20261218T142332Z.json"
```

On an approved take, verify video and audio streams, compare the actual two windows and the labels, then keep the raw capture local. No publishing steps are part of this runbook.
