'use strict';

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

module.exports = { contrast, createM4GamePage };