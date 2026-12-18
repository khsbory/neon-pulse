# Sound preview and offline regression

Render the requested Git baseline and the current `game.js` using matching fixtures:

```sh
node tools/sound-preview/render.cjs --out "$TMPDIR/cloud9-sound-preview"
```

The command writes `manifest.json`, seven 48 kHz stereo 16-bit PCM WAV files in each of `m3/` and `m4c/`, and a noise report per source. Use `--skip-noise` to render only the WAV packs. The baseline comes from `08a67c529ef885515d1aee9fde2f2cd54a30e587:game.js`; the current pack reads the working-tree `game.js` at invocation.

The local page uses the repository's real `index.html`, `engine.js`, and styles. An in-memory bridge is inserted inside the game IIFE and exported only as `window.__soundPreview`; it invokes production `initAudioFromGesture`, `playCue`, and `playResultSound`. A bound native OfflineAudioContext facade provides a virtual running state and current time. No production files are changed by the renderer. Chrome is headless and muted, and browser requests are limited to the exact loopback origin.

Fixtures cover true and decoy cues across lanes, alternating center cues, overlapping and separated results, combo tiers, and five moments from a deterministic engine schedule including a decoy and judged results. `manifest.json` records fixture inputs, source and WAV SHA-256 digests, prerender float peaks, full-scale sample counts, converted peaks, sample format, and optional classifier data.

The optional synthetic classifier is importable from `noise.cjs` (`crowd`, `energy`, `createTemplateClassifier`, and `runNoise`). It uses six isolated lane/decoy labels for preview and judgement cues, the paired seeded +12/+6/0 dB synthetic scenes, and 64 replicates per label/cue type. The +6 dB gate is 95% joint accuracy. This is a phase-aligned digital template detector with known onset and clean reference clips for each source against synthetic noise, not human listening, real crowd audio, acoustic SPL, or hardware playback.

Run the isolated tests with:

```sh
node tools/sound-preview/test.cjs
```