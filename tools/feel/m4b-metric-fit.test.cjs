'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { createM4GamePage, createMirrorPage, checkPlayingView, checkMetricFit } = require('./m4-view-helpers.cjs');

const root = path.resolve(__dirname, '../..');
const origin = 'http://127.0.0.1:49261';
const regular = ['mirror-score', 'mirror-combo', 'mirror-grade'];

for (const [width, height] of [[1280, 720], [1920, 1080]]) {
  for (const comparison of [false, true]) {
    test(`${width}×${height}: ${comparison ? 'visible delta fits and rejects overflow' : 'hidden delta is omitted'}`, async () => {
      const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
      try {
        const { context, gamePage } = await createM4GamePage({ browser, root, origin, width, height });
        if (comparison) await gamePage.evaluate(() => {
          const key = 'neon-pulse-run-v1:fixture-0';
          const record = JSON.parse(localStorage.getItem(key));
          record.scoreTimeline = [{ time: 0, score: 0 }, { time: 45000, score: 4000 }, { time: 90000, score: record.score }];
          localStorage.setItem(key, JSON.stringify(record));
        });
        const board = await createMirrorPage(context, origin);
        await checkPlayingView(gamePage, board, width, height);
        const delta = board.locator('#mirror-delta');
        assert.equal(await delta.isVisible(), comparison);
        if (comparison) assert.equal(await delta.innerText(), '+800');
        const metrics = await checkMetricFit(board, width);
        assert.deepEqual(metrics.map(item => item.id), comparison ? [...regular, 'mirror-delta'] : regular);
        if (comparison) {
          await board.addStyleTag({ content: '#mirror-delta { font-size: 400px !important; }' });
          await assert.rejects(checkMetricFit(board, width), {
            code: 'ERR_ASSERTION',
            message: /live metric overlaps its neighbour.*"id":"mirror-delta"[^}]*"fits":false/,
          });
        }
      } finally { await browser.close(); }
    });
  }
}
