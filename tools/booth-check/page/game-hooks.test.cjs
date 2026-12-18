'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { advanceGameTo, isGameInPhase, readGameRecording, readGameSnapshot, readGameState, setGameSeed } = require('./game-hooks.cjs');

test('page hook DTO helpers expose typed state, recording, seed, and phase operations', () => {
  const state = { phase: 'playing', score: 0 };
  const recording = [{ lane: 1, time: 250 }];
  let seed;
  let advancedTo;
  const game = {
    getState: () => state,
    getRecording: () => recording,
    setSeed: (value) => { seed = value; },
    advanceTo: (time) => { advancedTo = time; return state; },
  };
  const previousWindow = global.window;
  global.window = { customGame: game };

  try {
    assert.equal(readGameState('customGame'), state);
    assert.equal(readGameRecording('customGame'), recording);
    assert.deepEqual(readGameSnapshot('customGame'), { state, recording });
    assert.equal(isGameInPhase({ name: 'customGame', phase: 'playing' }), true);
    assert.equal(isGameInPhase({ name: 'customGame', phase: 'results' }), false);
    setGameSeed({ name: 'customGame', value: 42 });
    assert.equal(seed, 42);
    assert.equal(advanceGameTo({ name: 'customGame', time: 90000 }), state);
    assert.equal(advancedTo, 90000);
  } finally {
    if (previousWindow === undefined) delete global.window;
    else global.window = previousWindow;
  }
});