'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/** @typedef {[number, number, number]} Rgb */

/**
 * @param {Rgb} rgb
 * @returns {number}
 */
function luminance(rgb) {
  return rgb.map((channel) => channel / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
}

/**
 * @param {Rgb} first
 * @param {Rgb} second
 * @returns {number}
 */
function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * @param {{ browser: import('playwright').Browser, root: string, origin: string, width: number, height: number }} options
 * @returns {Promise<{ context: import('playwright').BrowserContext, gamePage: import('playwright').Page }>}
 */
async function createM4GamePage({ browser, root, origin, width, height }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1);
    return url.origin === origin && /^[\w.-]+\.(html|css|js)$/.test(file) && fs.existsSync(path.join(root, file))
      ? route.fulfill({ path: path.join(root, file) })
      : route.abort();
  });
  const gamePage = await context.newPage();
  await installMirrorProbe(gamePage);
  await gamePage.goto(`${origin}/index.html`);
  await gamePage.evaluate(() => {
    for (let index = 0; index < 11; index += 1) {
      const runId = `fixture-${index}`;
      localStorage.setItem(`neon-pulse-run-v1:${runId}`, JSON.stringify({
        runId,
        playerNumber: index + 1,
        score: index === 10 ? 0 : (11 - index) * 876,
        bestCombo: 10 - index,
        playedAt: `2026-12-18T00:0${index}:00.000Z`,
        initials: '',
      }));
    }
  });
  return { context, gamePage };
}

function installMirrorProbe(page) {
  return page.addInitScript({ path: path.join(__dirname, 'page/m4-mirror.js') });
}

/**
 * @param {import('playwright').BrowserContext} context
 * @param {string} origin
 * @param {() => void} [init] Additional page instrumentation for this view revision.
 */
async function createMirrorPage(context, origin, init) {
  const page = await context.newPage();
  await installMirrorProbe(page);
  if (init) await page.addInitScript(init);
  await page.goto(`${origin}/leaderboard.html`);
  await page.locator('#leaderboard-rows td').first().waitFor();
  return page;
}

async function checkPlayingView(game, board, width, height) {
  await game.evaluate(() => window.m4Mirror.playOpening());
  await game.waitForTimeout(60);
  await game.evaluate(() => window.m4Mirror.previewNext());
  await board.waitForFunction(() => window.m4Mirror.hasScore());
  await board.waitForFunction(() => window.m4Mirror.hasPaint());
  const live = await board.evaluate(() => window.m4Mirror.readLive());
  assert.ok(live.width / width >= .65, `mirror too narrow ${live.width}`);
  assert.ok(live.canvasHeight >= height * .5 && live.canvasBottom <= height, `arena height or clipping ${live.canvasHeight}/${live.canvasBottom}`);
  assert.ok(live.text[0].size >= 84 && live.text[1].size >= 64);
  const ratios = { judgment: contrast(live.judgment, live.canvasBackground), lane: contrast(live.laneLine, live.canvasBackground),
    digits: live.text.map(({ rgb }) => contrast(rgb, [22, 40, 56])) };
  assert.ok(ratios.judgment >= 3 && ratios.lane >= 3, `canvas line contrast ${JSON.stringify(ratios)}`);
  assert.ok(ratios.digits.every(r => r >= 4.5));
  assert.ok(live.boardBounds.width > 0 && live.boardBounds.x > live.width);
  assert.ok(live.tableOverflow <= 1, `right standings clipped by ${live.tableOverflow}px`);
  return { live, ratios };
}

function measureMetrics(board, visibleOnly) {
  return board.evaluate(onlyVisible => window.m4Mirror.metricFit(onlyVisible), visibleOnly);
}

async function checkMetricFit(board, width) {
  const metrics = await measureMetrics(board, true);
  assert.ok(metrics.every(item => item.fits), `live metric overlaps its neighbour at ${width}: ${JSON.stringify(metrics)}`);
  return metrics;
}

async function checkFrozenTarget(game, board, kind) {
  const before = await game.evaluate(() => window.m4Mirror.previewState());
  assert.equal(before.phase, 'playing');
  assert.equal(before.time, before.targetTime - 220);
  assert.equal(before.decoy, kind === 'decoy');
  await board.waitForFunction(key => document.querySelector('#spectator-mirror').getAttribute('data-mode') === 'normal'
    && window.m4Mirror.targetPixels()[key] > 0, kind);
  const normal = await board.evaluate(() => window.m4Mirror.targetPixels());
  assert.ok(normal[kind] > 0, `normal render must paint ${kind}`);
  // Negative control: the exact screen-off assertion must fail on a real normal render.
  assert.throws(() => assertNoTargetPixels(normal), { code: 'ERR_ASSERTION', message: /spectator target pixels/ });

  await game.evaluate(() => window.m4Mirror.toggleScreen());
  await board.waitForFunction(() => document.querySelector('#spectator-mirror').getAttribute('data-mode') === 'screen-off');
  // Sample immediately, before advancing the game or generating any history/FX.
  const screenOff = await board.evaluate(() => window.m4Mirror.targetPixels());
  const after = await game.evaluate(() => window.m4Mirror.previewState());
  assert.deepEqual(after, before, 'H toggle must not advance or change the playing checkpoint');
  assertNoTargetPixels(screenOff);
  assert.deepEqual(await board.evaluate(() => window.m4Mirror.canvasLabels()), ['LEFT', 'CENTER', 'RIGHT']);
  return { before, after, normal, screenOff };
}

async function checkDecoyCheckpoint(game, board) {
  await game.evaluate(() => {
    window.m4Mirror.playOpening();
    window.m4Mirror.selectNextDecoy();
  });
  await game.waitForTimeout(60); // Allow the next normal-mode mirror motion packet.
  await game.evaluate(() => window.m4Mirror.previewNext());
  return checkFrozenTarget(game, board, 'decoy');
}

async function checkIsolatedDecoy(options) {
  const { context, gamePage } = await createM4GamePage(options);
  try {
    const board = await createMirrorPage(context, options.origin);
    return await checkDecoyCheckpoint(gamePage, board);
  } finally { await context.close(); }
}

async function checkScreenOffHistory(game, board) {
  const targetProof = await checkFrozenTarget(game, board, 'trueTarget');

  await game.evaluate(() => window.m4Mirror.playScreenOffHistory());
  await board.waitForFunction(() => window.m4Mirror.hasHistory());
  const history = await board.locator('#mirror-recent li').allTextContents();
  assert.ok(history.every(label => ['PERFECT', 'GOOD', 'MISS'].includes(label.trim())));
  assert.ok(await board.locator('#mirror-canvas').isVisible(), 'screen-off lanes must stay visible');
  const labels = await board.evaluate(() => window.m4Mirror.canvasLabels());
  assert.deepEqual(labels, ['LEFT', 'CENTER', 'RIGHT'], 'H canvas contains only static lane labels');
  assert.ok(await board.locator('#mirror-recent').isVisible(), 'screen-off history must be visible');
  return { history, targetProof };
}

function assertNoTargetPixels(pixels) {
  assert.equal(pixels.trueTarget + pixels.decoy, 0, `spectator target pixels: ${JSON.stringify(pixels)}`);
}

module.exports = { contrast, createM4GamePage, createMirrorPage, checkPlayingView, measureMetrics, checkMetricFit, checkScreenOffHistory, checkIsolatedDecoy, checkDecoyCheckpoint };
