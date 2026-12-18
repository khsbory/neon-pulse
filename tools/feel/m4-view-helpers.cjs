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

async function readScreenOffGeometry(board) {
  return board.evaluate(() => {
    const stage = document.querySelector('#mirror-off-stage');
    const rect = element => {
      const { top, right, bottom, left, width, height } = element.getBoundingClientRect();
      return { top, right, bottom, left, width, height };
    };
    const stageRect = stage.getBoundingClientRect();
    const style = getComputedStyle(stage);
    const verdicts = [...document.querySelectorAll('#mirror-recent li')].map(item => {
      const range = document.createRange();
      range.selectNodeContents(item);
      const bounds = range.getBoundingClientRect();
      const rects = [...range.getClientRects()].map(({ top, right, bottom, left, width, height }) => ({ top, right, bottom, left, width, height }));
      return { text: item.textContent.trim(), bounds: { top: bounds.top, right: bounds.right, bottom: bounds.bottom, left: bounds.left, width: bounds.width, height: bounds.height }, rects };
    });
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      document: {
        clientWidth: document.documentElement.clientWidth,
        clientHeight: document.documentElement.clientHeight,
        scrollWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
        scrollHeight: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      },
      stage: rect(stage),
      stageInterior: {
        top: stageRect.top + parseFloat(style.borderTopWidth),
        right: stageRect.right - parseFloat(style.borderRightWidth),
        bottom: stageRect.bottom - parseFloat(style.borderBottomWidth),
        left: stageRect.left + parseFloat(style.borderLeftWidth),
      },
      verdicts,
    };
  });
}

function assertScreenOffGeometry(geometry, width, height) {
  const { viewport, document, stage } = geometry;
  assert.equal(viewport.width, width, `unexpected content viewport width ${viewport.width}`);
  assert.equal(viewport.height, height, `unexpected content viewport height ${viewport.height}`);
  assert.equal(geometry.verdicts.length, 5, `expected five actual verdicts, found ${geometry.verdicts.length}`);
  assert.ok(stage.left >= 0 && stage.top >= 0 && stage.right <= viewport.width && stage.bottom <= viewport.height,
    `screen-off #mirror-off-stage border box overflows viewport: ${JSON.stringify({ stage, viewport })}`);
  assertVerdictsInsideCardAndViewport(geometry);
  assert.equal(document.scrollX, 0, `page is horizontally scrolled ${document.scrollX}px`);
  assert.equal(document.scrollY, 0, `page is vertically scrolled ${document.scrollY}px`);
  assert.ok(document.scrollWidth <= document.clientWidth, `page requires horizontal scrolling: ${JSON.stringify(document)}`);
  assert.ok(document.scrollHeight <= document.clientHeight, `page requires vertical scrolling: ${JSON.stringify(document)}`);
}

function assertVerdictsInsideCardAndViewport(geometry) {
  const { stageInterior, viewport } = geometry;
  for (const verdict of geometry.verdicts) {
    assert.ok(verdict.text.length > 0 && verdict.rects.length > 0, `verdict has no rendered text: ${JSON.stringify(verdict)}`);
    for (const rect of verdict.rects) {
      assert.ok(rect.left >= stageInterior.left && rect.top >= stageInterior.top
        && rect.right <= stageInterior.right && rect.bottom <= stageInterior.bottom,
      `verdict text escapes #mirror-off-stage: ${JSON.stringify({ verdict: verdict.text, rect, stageInterior })}`);
      assert.ok(rect.left >= 0 && rect.top >= 0 && rect.right <= viewport.width && rect.bottom <= viewport.height,
        `verdict text escapes viewport: ${JSON.stringify({ verdict: verdict.text, rect, viewport })}`);
    }
  }
}

async function checkScreenOffGeometry(board, width, height) {
  const stage = board.locator('#mirror-off-stage');
  const originalTransform = await stage.evaluate(element => element.style.transform);
  const geometry = await readScreenOffGeometry(board);
  assertScreenOffGeometry(geometry, width, height);

  const borderOnlyOffset = geometry.viewport.height - geometry.stage.bottom + 1;
  assert.ok(borderOnlyOffset >= 0, `clean off-stage card already exceeds viewport: ${JSON.stringify(geometry.stage)}`);
  try {
    await stage.evaluate((element, offset) => { element.style.transform = `translateY(${offset}px)`; }, borderOnlyOffset);
    const injected = await readScreenOffGeometry(board);
    assert.ok(injected.stage.bottom > injected.viewport.height, `negative control did not breach the border: ${JSON.stringify(injected.stage)}`);
    assertVerdictsInsideCardAndViewport(injected);
    assert.throws(() => assertScreenOffGeometry(injected, width, height), {
      code: 'ERR_ASSERTION',
      message: /screen-off #mirror-off-stage border box overflows viewport/,
    });
  } finally {
    await stage.evaluate((element, transform) => { element.style.transform = transform; }, originalTransform);
  }

  const restored = await readScreenOffGeometry(board);
  assertScreenOffGeometry(restored, width, height);
  return restored;
}

function assertNoTargetPixels(pixels) {
  assert.equal(pixels.trueTarget + pixels.decoy, 0, `spectator target pixels: ${JSON.stringify(pixels)}`);
}

module.exports = { contrast, createM4GamePage, createMirrorPage, checkPlayingView, measureMetrics, checkMetricFit, checkScreenOffHistory, checkScreenOffGeometry, checkIsolatedDecoy, checkDecoyCheckpoint };
