# Neon Pulse — Junie project guidelines

Created December 19, 2026 (KST). Applies to tasks started after this file was added; it does not describe what earlier tasks loaded.

## Before editing

- Read this file from the assigned checkout. The task brief must name the revision, allowed files, acceptance checks and retry budget. Work in the assigned isolated local checkout, not the live `main` working tree. Stop if the revision or allowed scope is unclear, or if instructions conflict.
- The supervising runner must check that this file exists and select it explicitly with `--guidelines-filename=<absolute path to this file>`. The task prompt must ask you to read the file and include its readback line. Do not claim application if the file was unavailable or if the check was not run.
- In the final task result, include this line only if you read and followed these guidelines: `Guidelines applied: Neon Pulse scoped checks (2026-12-19).` If any rule could not be followed, instead report the exact blocker and the affected check. The supervisor records this alongside the actual command, revision and verification results.

## Scope and acceptance

- The eight deployment source files in WebStorm scope A are `engine.js`, `game.js`, `index.html`, `styles.css`, `leaderboard.html`, `leaderboard.js`, `leaderboard.css`, and `shared-validate.js`. Scope B is the versioned tools scope. Do not edit deployment or media files in a tools-only task. Treat assets, test fixtures and inspection configuration as separate scope, not implicit permission to edit them.
- Keep the named scope, inspection profile, thresholds, seeds and pass criteria fixed. Do not disable inspections, add blanket suppressions, weaken assertions, relabel failures as passes, or change renderer, timing, input or audio behavior merely to pass a measurement. An inspection count is comparable only with the same rules and source inventory. Keep original failing evidence and report what the new run actually demonstrated.
- Preserve deterministic inputs, judgments and replay compatibility unless the task explicitly authorizes a versioned rule change. Normal play must remain offline with zero requests from Start through result publication. Keep intentional diagnostics opt-in. Preserve screenless controls, one automatic results announcement and the absence of upcoming target motion from the screenless spectator view. Never treat bot runs or browser instrumentation as physical headphone, screen-reader, readability or human-play evidence.
- Junie implements the scoped change. The supervisor independently inspects the diff, runs the specified gates and decides whether to commit or promote. Use a `[junie]` subject prefix for an approved implementation commit; do not commit or merge on your own unless the task explicitly delegates it. Keep sanitized prompt, results and failure evidence in a uniquely named dated `evidence/junie/` record. Stop after the assigned retry budget, and after two consecutive failures on the same task rather than attempting the same approach a third time.

## Verification

Use installed, pinned dependencies. Run the checks relevant to the task and preserve real exit statuses and report paths. Common commands:

```sh
git diff --check
node --test tests/engine.test.cjs tests/shared-validate.test.cjs
node tools/feel/m6-g-replay.cjs
npm run booth-check
npm run booth-check -- --self-test
```

Run browser and soak checks under the assigned foreground and display conditions, with audio muted when required. A headless or foreground-interrupted measurement is not a foreground pass. Use the versioned WebStorm scope/profile and a fresh, separate inspection index; coordinate normal IDE shutdown and reopen with the supervisor rather than interrupting an active editor. Report scope A/B findings separately, including duplicate groups, and verify the deployed source hashes against the inspected set. A fixture counts only when the intended check fails and the clean control does not.

## Prohibited actions

Do not push, create a remote, publish, upload recordings or drafts, or share credentials. Do not change plans, make purchases, add dependencies or software, grant permissions, disable macOS protections, change system audio settings, or operate other projects (`g002`, `g003`, or the night-train project). Do not copy their code. Do not touch unrelated edits or overwrite historical evidence. Stop at authentication, payment or permission prompts; report them without entering credentials or codes. The active task may impose tighter restrictions.
