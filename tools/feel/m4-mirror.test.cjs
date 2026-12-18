'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { createM4GamePage, createMirrorPage, checkPlayingView, measureMetrics, checkScreenOffHistory } = require('./m4-view-helpers.cjs');

test('mirror scenario measures visible and hidden metrics without changing their text', async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
  try {
    const origin = 'http://127.0.0.1:49261';
    const width = 1280, height = 720;
    const { context, gamePage } = await createM4GamePage({ browser, origin, width, height, root: path.resolve(__dirname, '../..') });
    assert.equal(typeof createMirrorPage, 'function');
    const board = await createMirrorPage(context, origin);
    const { live } = await checkPlayingView(gamePage, board, width, height);
    assert.ok(live.width > width / 2);
    const metrics = board.locator('.mirror-metrics strong');
    const before = await metrics.allTextContents();
    assert.equal((await measureMetrics(board, false)).length, 4);
    assert.deepEqual((await measureMetrics(board, true)).map(item => item.id), ['mirror-score', 'mirror-combo', 'mirror-grade']);
    assert.deepEqual(await metrics.allTextContents(), before);
    assert.deepEqual(await checkScreenOffHistory(gamePage, board), ['PERFECT', 'GOOD', 'MISS', 'PERFECT', 'GOOD']);
  } finally {
    await browser.close();
  }
});
