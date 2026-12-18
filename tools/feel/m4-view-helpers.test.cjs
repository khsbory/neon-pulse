'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { contrast } = require('./m4-view-helpers.cjs');

test('shared m4 contrast calculation preserves white-on-black and identical-color results', () => {
  assert.equal(contrast([255, 255, 255], [0, 0, 0]), 21);
  assert.equal(contrast([24, 40, 56], [24, 40, 56]), 1);
  assert.equal(contrast([0, 255, 0], [10, 10, 10]), contrast([10, 10, 10], [0, 255, 0]));
});