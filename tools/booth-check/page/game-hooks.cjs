'use strict';

/** @typedef {import('../../types').BrowserGameHooks} BrowserGameHooks */

/**
 * @param {string} name
 * @returns {import('../../types').GameState}
 */
function readGameState(name) {
  /** @type {Record<string, unknown>} */
  const namedHooks = /** @type {unknown} */ (window);
  const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
  return game.getState();
}

/**
 * @param {{ name: string, value: unknown }} input
 */
function setGameSeed({ name, value }) {
  /** @type {Record<string, unknown>} */
  const namedHooks = /** @type {unknown} */ (window);
  const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
  game.setSeed(value);
}

/**
 * @param {{ name: string, time: number }} input
 * @returns {import('../../types').GameState}
 */
function advanceGameTo({ name, time }) {
  /** @type {Record<string, unknown>} */
  const namedHooks = /** @type {unknown} */ (window);
  const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
  return game.advanceTo(time);
}

module.exports = { readGameState, setGameSeed, advanceGameTo };