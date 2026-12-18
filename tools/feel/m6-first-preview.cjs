'use strict';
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
        const original = OscillatorNode.prototype.start;
        OscillatorNode.prototype.start = function (at) {
          const audioSecBeforeStart = this.context.currentTime;
          const result = original.apply(this, arguments);
          window.__previewOscillatorStarts.push({ at, audioSecBeforeStart, sampledAudioSec: this.context.currentTime, sampledPerformanceMs: performance.now() });
          return result;
        };
      });
      await page.goto(new URL(query, server.url).href);
      a.equal(await page.evaluate(() => window.__game.getFirstPreviewTiming()), null);
      await page.locator('#start-button').click();
      await page.waitForFunction(() => window.__game.getState().phase === 'playing' && window.__game.getFirstPreviewTiming() !== null, null, { timeout: 9000 });
      const row = await page.evaluate(() => {
        const result = window.__game.getFirstPreviewTiming();
        const oscillator = window.__previewOscillatorStarts[0];
        result.scheduledAudioContextTimeSec = -1;
        return { timing: window.__game.getFirstPreviewTiming(), oscillator, detached: window.__game.getFirstPreviewTiming().scheduledAudioContextTimeSec !== -1 };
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
