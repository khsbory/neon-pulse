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
 * @param {string} name
 * @returns {import('../../types').Recording}
 */
function readGameRecording(name) {
  /** @type {Record<string, unknown>} */
  const namedHooks = /** @type {unknown} */ (window);
  const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
  return game.getRecording();
}

/**
 * @param {string} name
 * @returns {{ state: import('../../types').GameState, recording: import('../../types').Recording }}
 */
function readGameSnapshot(name) {
  /** @type {Record<string, unknown>} */
  const namedHooks = /** @type {unknown} */ (window);
  const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
  return { state: game.getState(), recording: game.getRecording() };
}

/**
 * @param {{ name: string, phase: import('../../types').GameState['phase'] }} input
 */
function isGameInPhase({ name, phase }) {
  /** @type {Record<string, unknown>} */
  const namedHooks = /** @type {unknown} */ (window);
  const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
  return game.getState().phase === phase;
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

module.exports = { readGameState, readGameRecording, readGameSnapshot, isGameInPhase, setGameSeed, advanceGameTo };