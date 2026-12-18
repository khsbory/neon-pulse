'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { startServer } = require('../booth-check/cli.cjs');

const fixture = process.argv.find((argument) => argument.startsWith('--source-dir='))?.slice(13);
const resultSummary = /^Score \d+\. (?:Not ranked\.|Rank \d+ of \d+\.) Avg timing offset (?:unavailable|\d+ ms)\. Decoys ignored \d+ of \d+\. Best combo \d+\. Press any key for next player\./;
const landmarkRoles = new Set(['banner', 'complementary', 'contentInfo', 'main', 'navigation', 'region', 'search']);
const runId = 'm6-comparison-best';

async function focusedArenaAccess(page, browserName) {
  const snapshot = await page.locator('body').ariaSnapshot();
  assert.match(snapshot, /application "Neon Pulse arena"/);
  if (browserName === 'chrome') {
    const client = await page.context().newCDPSession(page);
    try {
      const { root } = await client.send('DOM.getDocument', { depth: -1 });
      const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#arena-wrap' });
      const { node } = await client.send('DOM.describeNode', { nodeId });
      const { nodes } = await client.send('Accessibility.getFullAXTree');
      const byId = new Map(nodes.map((item) => [item.nodeId, item]));
      const application = nodes.find((item) => item.backendDOMNodeId === node.backendNodeId);
      assert.equal(application?.role?.value, 'application');
      assert.equal(application?.name?.value, 'Neon Pulse arena');
      const namedLandmarkAncestors = [];
      let parent = application;
      while (parent?.parentId) {
        parent = byId.get(parent.parentId);
        if (landmarkRoles.has(parent?.role?.value) && parent.name?.value) {
          namedLandmarkAncestors.push({ role: parent.role.value, name: parent.name.value });
        }
      }
      return { snapshot, namedLandmarkAncestors };
    } finally {
      await client.detach();
    }
  }

  const lines = snapshot.split('\n');
  const applicationLine = lines.findIndex((line) => /^\s*- application "Neon Pulse arena"/.test(line));
  assert.notEqual(applicationLine, -1, snapshot);
  const ancestors = [];
  for (const line of lines.slice(0, applicationLine + 1)) {
    const node = line.match(/^(\s*)- ([\w-]+)(?: "([^"]+)")?/);
    if (!node) continue;
    const indent = node[1].length;
    while (ancestors.length && ancestors.at(-1).indent >= indent) ancestors.pop();
    ancestors.push({ indent, role: node[2], name: node[3] });
  }
  const namedLandmarkAncestors = ancestors.slice(0, -1).filter(({ role, name }) => landmarkRoles.has(role) && name).map(({ role, name }) => ({ role, name }));
  return { snapshot, namedLandmarkAncestors };
}

function expectedComparison(delta) {
  if (delta === null) return '';
  if (delta > 0) return `New best by ${delta.toLocaleString()} points.`;
  if (delta < 0) return `${Math.abs(delta).toLocaleString()} points behind the best.`;
  return 'Tied with the best.';
}

function expectedNumericDelta(delta) {
  if (delta > 0) return `+${delta.toLocaleString()}`;
  if (delta < 0) return `−${Math.abs(delta).toLocaleString()}`;
  return '0';
}

(async () => {
  const overlays = fixture && new Map(['game.js', 'index.html'].map((file) => [file, fs.readFileSync(path.join(fixture, file))]));
  const site = await startServer(overlays);
  try {
    for (const browserName of ['chrome', 'webkit']) {
      const browser = browserName === 'chrome'
        ? await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
        : await webkit.launch();
      try {
        for (const scoring of ['zero', 'positive', 'ahead', 'behind', 'tie']) {
          const context = await browser.newContext();
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (error) => errors.push(error.message));
          await page.addInitScript(() => {
            const prototype = window.BaseAudioContext?.prototype;
            const destination = prototype && Object.getOwnPropertyDescriptor(prototype, 'destination');
            if (destination?.get && destination.configurable) {
              Object.defineProperty(prototype, 'destination', {
                ...destination,
                /** @this {BaseAudioContext & { __testMute?: GainNode }} */
                get() {
                  if (!this.__testMute) {
                    this.__testMute = this.createGain();
                    this.__testMute.gain.value = 0;
                    this.__testMute.connect(destination.get.call(this));
                  }
                  return this.__testMute;
                },
              });
            }
          });
          await page.clock.install();
          await page.goto(new URL('?voice=off', site.url).href);
          await page.clock.pauseAt(await page.evaluate(() => Date.now() + 500));
          const readySnapshot = await page.locator('body').ariaSnapshot();
          assert.doesNotMatch(readySnapshot, /region "Neon Pulse game"/);
          assert.match(readySnapshot, /heading "Lock in your focus\."/);
          assert.match(readySnapshot, /button "START RUN"/);
          assert.equal(await page.locator('#start-button').isVisible(), true);

          const allHitScore = await page.evaluate(() => {
            const engine = window.GameEngine.createEngine(24681357);
            for (const target of engine.state().targets.filter((item) => !item.decoy)) engine.input(target.lane, target.time);
            return engine.advance(90000).score;
          });
          const priorBestScore = scoring === 'ahead' ? 1
            : scoring === 'behind' ? 800
              : scoring === 'tie' ? allHitScore
                : null;
          if (priorBestScore !== null) {
            await page.evaluate(({ bestScore, id }) => {
              const best = {
                runId: id,
                score: bestScore,
                bestCombo: 1,
                playerNumber: 1,
                playedAt: '2026-12-18T00:00:00.000Z',
                initials: 'AAA',
                scoreTimeline: [{ time: 0, score: 0 }, { time: 90000, score: bestScore }],
              };
              localStorage.setItem(`neon-pulse-run-v1:${id}`, JSON.stringify(best));
              localStorage.setItem('neon-pulse-next-player-v1', '2');
            }, { bestScore: priorBestScore, id: runId });
          }

          await page.evaluate((hitTargets) => {
            const announcer = document.querySelector('#game-announcer');
            window.outputEvents = [];
            window.liveDuringPlay = [];
            new MutationObserver(() => {
              if (/^Score \d+\. (?:Rank|Not ranked)/.test(announcer.textContent)) window.outputEvents.push(announcer.textContent);
              if (window.__game?.getState().phase === 'playing' && announcer.textContent.trim()) window.liveDuringPlay.push(announcer.textContent.trim());
            }).observe(announcer, { childList: true, subtree: true, characterData: true });
            const game = window.__game;
            const arena = document.querySelector('#arena-wrap');
            game.setSeed(24681357);
            document.querySelector('#start-button').click();
            window.playingSnapshot = {
              role: arena.getAttribute('role'),
              name: arena.getAttribute('aria-label'),
              describedBy: arena.getAttribute('aria-describedby'),
              focused: document.activeElement === arena,
              canvasLabel: document.querySelector('#arena').getAttribute('aria-label'),
            };
            if (hitTargets) {
              for (const target of game.getState().targets.filter((item) => !item.decoy)) {
                game.advanceTo(target.time);
                arena.dispatchEvent(new KeyboardEvent('keydown', { key: ['j', 'k', 'l'][target.lane], bubbles: true }));
              }
            }
          }, scoring === 'positive' || scoring === 'ahead' || scoring === 'tie');

          const access = await focusedArenaAccess(page, browserName);
          assert.deepEqual(access.namedLandmarkAncestors, [], JSON.stringify(access));
          assert.doesNotMatch(access.snapshot, /region "Neon Pulse game"/);
          assert.equal(await page.evaluate(() => document.activeElement.id), 'arena-wrap');
          const playingEvidence = await page.evaluate(() => ({
            ...window.playingSnapshot,
            previewTiming: window.__game.getFirstPreviewTiming(),
            phase: window.__game.getState().phase,
          }));
          assert.equal(playingEvidence.role, 'application');
          assert.equal(playingEvidence.name, 'Neon Pulse arena');
          assert.equal(playingEvidence.describedBy, null);
          assert.equal(playingEvidence.focused, true);
          assert.equal(playingEvidence.canvasLabel, null);
          assert.equal(playingEvidence.previewTiming, null, 'the deterministic fast clock must not report audio scheduling');
          await page.evaluate(() => window.__game.advanceTo(90000));
          assert.equal(await page.evaluate(() => document.activeElement.id), 'next-button');

          const nextButton = page.locator('#next-button');
          const description = await nextButton.evaluate((element) => element.getAttribute('aria-describedby')
            ?.split(/\s+/).map((id) => document.getElementById(id)?.textContent).join(' '));
          assert.match(description, /Start the next player/);
          assert.doesNotMatch(description, /Score|Rank|Not ranked|Decoys|Best combo|points (?:behind|from) the best|New best by|Tied with the best/i);
          if (browserName === 'chrome') {
            const client = await context.newCDPSession(page);
            try {
              const { nodes } = await client.send('Accessibility.getFullAXTree');
              const button = nodes.find((node) => node.role?.value === 'button' && /^next player/i.test(node.name?.value || ''));
              assert.equal(button?.description?.value, description);
            } finally {
              await client.detach();
            }
          }

          const live = page.locator('#game-announcer');
          assert.equal(await live.getAttribute('aria-atomic'), 'true');
          assert.equal(await page.getByRole('region', { name: 'Run results', exact: true }).count(), 1);
          assert.doesNotMatch(await live.textContent(), resultSummary);
          await page.clock.runFor(399);
          assert.doesNotMatch(await live.textContent(), resultSummary);
          await page.clock.runFor(1);
          const speech = (await live.textContent()).trim();
          assert.match(speech, resultSummary);
          const baseSummary = speech.match(resultSummary)[0];
          const expectedDelta = priorBestScore === null ? null : await page.evaluate(() => window.__game.getState().score) - priorBestScore;
          const comparison = expectedComparison(expectedDelta);
          assert.equal(speech.slice(baseSummary.length).trim(), comparison);
          assert.deepEqual(await page.evaluate(() => window.outputEvents), [speech]);
          assert.deepEqual(await page.evaluate(() => window.liveDuringPlay), []);
          assert.equal(speech.startsWith('Score 0.'), scoring === 'zero' || scoring === 'behind');

          const numericDelta = page.locator('#best-delta-result');
          const comparisonDisplay = expectedDelta === null ? null : (await numericDelta.textContent()).trim();
          if (expectedDelta === null) {
            assert.equal(await page.locator('#best-delta-panel').isVisible(), false);
            assert.equal(comparison, '');
          } else {
            assert.equal(await page.locator('#best-delta-panel').isVisible(), true);
            assert.equal(comparisonDisplay, expectedNumericDelta(expectedDelta));
          }
          if (scoring === 'ahead') assert.ok(expectedDelta > 0);
          if (scoring === 'behind') assert.equal(expectedDelta, -800);
          if (scoring === 'tie') assert.equal(expectedDelta, 0);

          await page.keyboard.press('h');
          await page.clock.runFor(500);
          assert.equal(await live.textContent(), speech);
          assert.deepEqual(await page.evaluate(() => window.outputEvents), [speech]);
          await page.keyboard.press('x');
          await page.evaluate(() => window.__game.advanceTo(90000));
          await page.keyboard.press('x');
          await page.clock.runFor(450);
          assert.doesNotMatch(await live.textContent(), resultSummary);
          assert.equal(await page.evaluate(() => window.__game.getState().phase), 'playing');
          assert.deepEqual(await page.evaluate(() => window.outputEvents), [speech]);
          assert.deepEqual(errors, []);

          console.log(JSON.stringify({
            browser: browserName,
            scoring,
            readyPanel: { heading: true, startButton: true, namedOuterGameSection: readySnapshot.includes('region "Neon Pulse game"') },
            focusedArena: { role: playingEvidence.role, name: playingEvidence.name, namedLandmarkAncestors: access.namedLandmarkAncestors },
            description,
            liveAtMs: 400,
            comparison,
            numericDelta: comparisonDisplay,
            automaticInsertions: 1,
            noStaleSummary: true,
          }));
          await context.close();
        }
      } finally {
        await browser.close();
      }
    }
  } finally {
    await site.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
