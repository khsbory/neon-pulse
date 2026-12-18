'use strict';

/** @typedef {import('../../types').PageGameHooks} PageGameHooks */
/** @typedef {import('../../types').NamedPageGameHooks} NamedPageGameHooks */

// Playwright serializes these callbacks independently, so they cannot close over helpers.

/**
 * @param {string} name
 * @param {NamedPageGameHooks} [hooks]
 * @returns {import('../../types').GameState}
 */
function readGameState(name, hooks) {
  const game = hooks ? hooks[name] : /** @type {PageGameHooks} */ (Reflect.get(window, name));
  return game.getState();
}

/**
 * @param {string} name
 * @param {NamedPageGameHooks} [hooks]
 * @returns {import('../../types').Recording}
 */
function readGameRecording(name, hooks) {
  const game = hooks ? hooks[name] : /** @type {PageGameHooks} */ (Reflect.get(window, name));
  return game.getRecording();
}

/**
 * @param {string} name
 * @param {NamedPageGameHooks} [hooks]
 * @returns {{ state: import('../../types').GameState, recording: import('../../types').Recording }}
 */
function readGameSnapshot(name, hooks) {
  const game = hooks ? hooks[name] : /** @type {PageGameHooks} */ (Reflect.get(window, name));
  return { state: game.getState(), recording: game.getRecording() };
}

/**
 * @param {{ name: string, phase: import('../../types').GameState['phase'] }} input
 * @param {NamedPageGameHooks} [hooks]
 */
function isGameInPhase({ name, phase }, hooks) {
  const game = hooks ? hooks[name] : /** @type {PageGameHooks} */ (Reflect.get(window, name));
  return game.getState().phase === phase;
}

/**
 * @param {{ name: string, value: unknown }} input
 * @param {NamedPageGameHooks} [hooks]
 */
function setGameSeed({ name, value }, hooks) {
  const game = hooks ? hooks[name] : /** @type {PageGameHooks} */ (Reflect.get(window, name));
  game.setSeed(value);
}

/**
 * @param {{ name: string, time: number }} input
 * @param {NamedPageGameHooks} [hooks]
 * @returns {import('../../types').GameState}
 */
function advanceGameTo({ name, time }, hooks) {
  const game = hooks ? hooks[name] : /** @type {PageGameHooks} */ (Reflect.get(window, name));
  return game.advanceTo(time);
}

module.exports = { readGameState, readGameRecording, readGameSnapshot, isGameInPhase, setGameSeed, advanceGameTo };