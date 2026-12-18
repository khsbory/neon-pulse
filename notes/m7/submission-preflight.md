# M7-e — local submission readiness

Revision tested: `af255f5`. This is an internal checklist, not a distribution authorization. Devpost requires a working demo link for a website and says, “The repository must be public and open source by including an open source license file.” A public demo with only a private source repository does not suffice. No repository or demo has been published.[12]

## Source and audio licensing

- The root `LICENSE` uses MIT with `Copyright (c) 2026 Hyongsop Kim` for original project material. It does not establish the rights status of the announcer MP3s. Preserve the copyright and permission notice in copies or substantial portions.[1]
- **Shipped audio:** all six committed `assets/announcer/*.mp3` hashes match `evidence/sound/m6/sarah-integration.json`: Kokoro-82M v1.0 `af_sarah`, not Piper. The pinned upstream card labels the model Apache-2.0, welcomes deployment and lists CC BY training inputs; the pinned voice list lists `af_sarah` but does not give a clip-level reuse grant.[4][5] The Apache redistribution terms govern distribution of the work or derivative works; keep the applicable license and notices if those materials are included. No weights, voice embeddings, training audio or inference executable are in the static package.[6] The model declarations do not, by themselves, prove a separate blanket MIT grant for generated MP3s or clear any underlying voice rights. Keep the exact credits and CC BY source attributions, and have the owner approve the asset notices or replacement before release. No new license restriction expressly forbidding these clips was found in the checked pinned card and voice list.
- **Historical Piper:** `29dc61b` used Piper with the `en_US-ljspeech-medium` voice; the model card identifies its dataset as public domain. Piper GPLv3 §2 makes output coverage content-dependent: “The output from running a covered work is covered by this License only if the output, given its content, constitutes a covered work.” The engine’s GPL does not automatically apply to every generated MP3. It does not remove source/voice rights or permit relabeling historical material; leave archived builds, clips and weights out of the hosted bundle.[2][3]

## Local test results

- New `git clone --no-local --no-hardlinks` of `af255f5`, no `node_modules`: launched the README command `python3 -m http.server 8000 --bind 127.0.0.1` and ran a real-clock Chrome round with trusted automated key presses. Browser automation dependencies came from an existing directory outside the clone and are not runtime dependencies. Results reached at 90,025.4 ms; score 12,954; all six clips decoded before Start; one result insertion; zero requests after Start and zero external requests. The clone stayed clean. This headless test is functional, not a frame benchmark or a human/screen-reader trial.
- Separate deployment-only folder: 8 app sources + 6 MP3s, with no Git metadata, project manifest or dependencies. Chrome started the direct-file player; the local HTTP player and spectator exchanged screen-off mode and a scored input (134 points), with zero external browser requests and no page errors. The direct-file leg tested start, not full-round audio or two-window behavior. Initial connection probe ran before the server was listening; the retry and browser check succeeded. No permissions, volume settings or production files changed.
- Local raw outputs: `~/.hermes/cache/scratch/g004-m7e.5RSMSH/{round.json,static-check.json,server.log,static-server.log}`.

## Hosting options — comparison only

- **First choice — GitHub Pages from the same public repository.** After the owner approves disclosure, publish a sanitized source export with its open-source license, and deploy only the static runtime and approved notices from that repository. Keep private working history, logs, raw recordings and review comments out of the export. Free Pages supports public repositories.[7][12]
- **Fallback — Cloudflare Workers Static Assets.** Deploy only the allowlisted demo files there if GitHub Pages is unavailable, while still providing the required public open-source repository link separately. The static asset requests are free and unlimited under published pricing; the game needs no Worker logic. Cloudflare directs new static deployments to Workers Static Assets; Pages Direct Upload is not the primary fallback.[8][9][12][13]
- **Netlify manual deploy:** upload only the static folder, without Git or a build step. The Free offering uses a shared usage-credit allowance, so check current plan limits and overage behavior before choosing it; do not enable billing.[10][11]
- **Only after the owner authorizes publication, planned just before submission:** finalize the audio notice and strip private material from the sanitized source export. Publish source and license to the approved public repository, then use GitHub Pages from that repository to deploy just the eight sources, six clips and approved public notices. Verify both public URLs without login, compare export hashes, test the HTTPS player and spectator paths on the same origin, finish a round, and add the links to Devpost only when authorized. Keep a loopback copy for the physical booth.[7][12]

## Sources

[1] https://opensource.org/license/mit
[2] https://github.com/OHF-Voice/piper1-gpl/blob/v1.4.1/COPYING
[3] https://huggingface.co/rhasspy/piper-voices/blob/890beba2eedb4aa016bdea94cd4f8b0b47dfd359/en/en_US/ljspeech/medium/MODEL_CARD
[4] https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/README.md
[5] https://huggingface.co/hexgrad/Kokoro-82M/blob/f3ff3571791e39611d31c381e3a41a3af07b4987/VOICES.md
[6] https://www.apache.org/licenses/LICENSE-2.0
[7] https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages
[8] https://developers.cloudflare.com/workers/static-assets
[9] https://developers.cloudflare.com/workers/platform/pricing
[10] https://docs.netlify.com/deploy/create-deploys
[11] https://www.netlify.com/pricing
[12] https://cloud9.devpost.com/rules
[13] https://developers.cloudflare.com/pages/get-started/direct-upload
