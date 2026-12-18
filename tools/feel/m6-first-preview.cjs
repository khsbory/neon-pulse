'use strict';

/** @typedef {{ scheduledAudioContextTimeSec: number, sampledAudioContextTimeSec: number, sampledPerformanceNowMs: number, scheduledPerformanceNowMs: number }} PreviewTiming */
/** @typedef {import('../types').BrowserGameHooks & { getFirstPreviewTiming(): PreviewTiming | null }} PreviewGameHooks */

const a = require('node:assert/strict');
const { chromium } = require('playwright');
const { startServer } = require('../booth-check/cli.cjs');

(async () => {
  const server = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
    for (const query of ['?music=off', '?music=off&voice=off']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript(() => {
        window.__previewOscillatorStarts = [];
        /** @type {OscillatorNode['start']} */
        const original = OscillatorNode.prototype.start;
        /** @this {OscillatorNode} */
        OscillatorNode.prototype.start = function (at) {
          const audioSecBeforeStart = this.context.currentTime;
          original.apply(this, arguments);
          window.__previewOscillatorStarts.push({ at, audioSecBeforeStart, sampledAudioSec: this.context.currentTime, sampledPerformanceMs: performance.now() });
        };
      });
      await page.goto(new URL(query, server.url).href);
      a.equal(await page.evaluate(() => {
        const game = /** @type {PreviewGameHooks} */ (window.__game);
        return game.getFirstPreviewTiming();
      }), null);
      await page.locator('#start-button').click();
      await page.waitForFunction(() => {
        const game = /** @type {PreviewGameHooks} */ (window.__game);
        return game.getState().phase === 'playing' && game.getFirstPreviewTiming() !== null;
      }, null, { timeout: 9000 });
      const row = await page.evaluate(() => {
        const game = /** @type {PreviewGameHooks} */ (window.__game);
        const result = game.getFirstPreviewTiming();
        const oscillator = window.__previewOscillatorStarts[0];
        result.scheduledAudioContextTimeSec = -1;
        return { timing: game.getFirstPreviewTiming(), oscillator, detached: game.getFirstPreviewTiming().scheduledAudioContextTimeSec !== -1 };
      });
      a.ok(row.detached);
      a.ok(Object.values(row.timing).every(Number.isFinite));
      a.ok(Number.isFinite(row.oscillator?.at));
      a.equal(row.timing.scheduledAudioContextTimeSec, row.oscillator.at);
      // A post-start clock sample can advance past the requested onset.
      a.ok(row.timing.sampledAudioContextTimeSec >= row.oscillator.audioSecBeforeStart);
      a.ok(Math.abs(row.timing.scheduledPerformanceNowMs - (row.timing.sampledPerformanceNowMs + (row.oscillator.at - row.timing.sampledAudioContextTimeSec) * 1000)) < 0.001);
      a.deepEqual(errors, []);
      console.log(JSON.stringify({ query, ...row }));
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
