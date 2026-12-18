'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { advanceGameTo, isGameInPhase, readGameRecording, readGameSnapshot, readGameState, setGameSeed } = require('./game-hooks.cjs');

/** @typedef {import('../../types').GameState} GameState */
/** @typedef {import('../../types').PageGameHooks} PageGameHooks */
/** @typedef {import('../../types').NamedPageGameHooks} NamedPageGameHooks */

test('page hook DTO helpers expose typed state, recording, seed, and phase operations', () => {
  /** @type {GameState} */
  const state = {
    phase: 'playing', targets: [], score: 0, combo: 0, bestCombo: 0, leaderboard: [], storedRunCount: 0,
    metrics: { timingMaeMs: null, decoyCount: 0, decoysSuppressed: 0, decoyInhibitionRate: null },
    time: 0, elapsedMs: 0, roundDurationMs: 0,
    feel: { intensity: 'mid', reducedShake: false, grade: null, freezeRemainingMs: 0 },
  };
  const recording = [{ lane: 1, time: 250 }];
  let seed;
  let advancedTo;
  /** @type {PageGameHooks} */
  const game = {
    getState: () => state,
    getRecording: () => recording,
    setSeed: (value) => { seed = value; },
    advanceTo: (time) => { advancedTo = time; return state; },
  };
  /** @type {NamedPageGameHooks} */
  const hooks = { customGame: game };


  assert.equal(readGameState('customGame', hooks), state);
  assert.equal(readGameRecording('customGame', hooks), recording);
  assert.deepEqual(readGameSnapshot('customGame', hooks), { state, recording });
  assert.equal(isGameInPhase({ name: 'customGame', phase: 'playing' }, hooks), true);
  assert.equal(isGameInPhase({ name: 'customGame', phase: 'results' }, hooks), false);
  setGameSeed({ name: 'customGame', value: 42 }, hooks);
  assert.equal(seed, 42);
  assert.equal(advanceGameTo({ name: 'customGame', time: 90000 }, hooks), state);
  assert.equal(advancedTo, 90000);

  // Playwright evaluates the function source in the page, without Node closures.
  for (const callback of [readGameState, readGameRecording, readGameSnapshot, isGameInPhase, setGameSeed, advanceGameTo]) {
    const evaluate = runInNewContext(`(${callback.toString()})`, { window: hooks });
    const argument = callback === isGameInPhase ? { name: 'customGame', phase: 'playing' }
      : callback === setGameSeed ? { name: 'customGame', value: 43 }
        : callback === advanceGameTo ? { name: 'customGame', time: 89999 }
          : 'customGame';
    assert.doesNotThrow(() => evaluate(argument), callback.name);
  }
  assert.equal(seed, 43);
  assert.equal(advancedTo, 89999);
});