'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { createM4GamePage, createMirrorPage, checkPlayingView, measureMetrics, checkScreenOffHistory, checkDecoyCheckpoint } = require('./m4-view-helpers.cjs');

test('mirror measures metrics without changing text and suppresses target pixels only in H mode', async () => {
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
    const { history, targetProof } = await checkScreenOffHistory(gamePage, board);
    assert.ok(targetProof.normal.trueTarget > 0, 'normal negative control needs a painted true target');
    assert.deepEqual(targetProof.screenOff, { trueTarget: 0, decoy: 0 });
    assert.deepEqual(history, ['PERFECT', 'GOOD', 'MISS', 'PERFECT', 'GOOD']);
  } finally {
    await browser.close();
  }
});

test('H gate rejects an unlabeled decoy-color leak before history advances', async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    const origin = 'http://127.0.0.1:49261', width = 1280, height = 720;
    const root = path.resolve(__dirname, '../..');
    const { context, gamePage } = await createM4GamePage({ browser, origin, width, height, root });
    // Serve a spectator-only defect in memory. Keep game state, labels and packets untouched.
    const source = require('node:fs').readFileSync(path.join(root, 'leaderboard.js'), 'utf8');
    const anchor = "ctx.textBaseline = 'alphabetic';";
    assert.equal(source.split(anchor).length, 2, 'fixture needs exactly one end-of-draw anchor');
    const body = source.replace(anchor, `if (mirrorState.screenOff) {
      ctx.fillStyle = '#392f17';
      ctx.fillRect(100, 100, 48, 48);
    }
    ${anchor}`);
    await context.route('**/leaderboard.js', route => route.fulfill({ contentType: 'application/javascript', body }));
    const board = await createMirrorPage(context, origin);
    await checkPlayingView(gamePage, board, width, height);
    await assert.rejects(checkScreenOffHistory(gamePage, board), {
      code: 'ERR_ASSERTION', message: /^spectator target pixels: .*"trueTarget":0,"decoy":2304\b/,
    });
  } finally { await browser.close(); }
});

test('H gate rejects the real decoy retained from the last visible packet', async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    const origin = 'http://127.0.0.1:49261', width = 1280, height = 720;
    const root = path.resolve(__dirname, '../..');
    const { context, gamePage } = await createM4GamePage({ browser, origin, width, height, root });
    let body = require('node:fs').readFileSync(path.join(root, 'leaderboard.js'), 'utf8');
    for (const [anchor, replacement] of [
      ['      targets,', '      targets: screenOff ? previousState?.targets.filter(t => t.decoy) || [] : targets,'],
      ['if (!mirrorState.screenOff) {', 'if (mirrorState.targets.length) {'],
    ]) {
      assert.equal(body.split(anchor).length, 2, `fixture requires one match for ${anchor}`);
      body = body.replace(anchor, replacement);
    }
    await context.route('**/leaderboard.js', route => route.fulfill({ contentType: 'application/javascript', body }));
    const board = await createMirrorPage(context, origin);
    await assert.rejects(checkDecoyCheckpoint(gamePage, board), {
      code: 'ERR_ASSERTION', message: /^spectator target pixels: .*"trueTarget":0,"decoy":[1-9][0-9]*/,
    });
  } finally { await browser.close(); }
});
