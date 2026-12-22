# M3c — VoiceOver follow-up

- The same lane handler accepts Left/Down/Right and J/K/L; modifiers used by VoiceOver are not captured as game input. The ready rule stays verbatim, with alternative keys in the diagrams and hidden/opt-in instructions. No application role was added.
- The result live region emits score, current run rank across all saved runs, average absolute timing offset or “unavailable”, decoy count ignored, and best combo, in that order. Immediate advance is still available when Next player has focus. At 15 seconds into results a polite 5-second warning is emitted once; at 20 seconds results reset. Cold-load Ready is scheduled after 500 ms when still applicable.
- The Hear instructions button attempts local voices only. If none are loaded, it listens for `voiceschanged` for up to 2 seconds, rejects stale callbacks, and emits the same full text in a visually hidden polite live region on timeout or playback error. The visual ready status remains short.

## Verification

- `node tools/feel/m3c-access.cjs --capture` and `node tools/feel/m3c-access.cjs --webkit`: 8 cases on each engine. Real Playwright keyboard events, virtual round and page clocks, and synthetic speech events. Both key sets recorded identical lane/time logs and achieved 441 points at the same three inputs in both engines; their end state/replays were equal. The larger result fixture announced score 2794, rank 1 of 1, avg offset 30 ms, decoys 10 of 11, best combo 14. The below-top-ten fixture announced rank 12 of 12.
- Shared browser acceptance scenario: 19 checks per engine; 12,950 points in both played/replayed runs, random spam 0. M3b layout, M3 H and cue regressions, and engine unit tests were rerun. Browser evidence: `evidence/feel/m3c-browser.json` and `evidence/feel/m3c-webkit.json`.
- `node tools/feel/m3-bots.cjs engine.js existing`: 10,000 modeled rounds, 13,000/13,000 exact replays. Byte-identical to `m3b-bots-baseline-existing.json`; existing first-ten novice gate still misses at 70.92%. Engine byte-identical to `41249f6`. The bot runner's exit 1 is that existing product gate, not a runner crash.
- Captures: `evidence/screens/m3c/start.png` and `results.png`, 1280×720.
- Junie tasks 13–14 exited 0. Task 15 wrote the exact original ready line but its CLI then exited 1 while generating the issue summary (provider rejected the summary request). The actual one-line diff and both browser suites were validated independently; there was no retry or hand edit to game code.

## Limits for the separate home-Mac run

Playwright WebKit is not the Safari app; live-region changes do not prove actual VoiceOver speech. Retest J/K/L delivery with Quick Nav on (and arrows with Quick Nav off), cold-load Ready, the spoken results sequence and its completion, the 15-second warning, and first-click Hear instructions. A successful `voiceschanged` fixture does not prove actual browser speech begins after the asynchronous wait; a playback-error fallback was exercised separately.
