'use strict';
const { test } = require('node:test');
const { deepEqual, equal } = require('node:assert/strict');
const { createHash } = require('node:crypto');

test('binary hash input preserves an offset Buffer slice without copying', () => {
  const { byteView } = require('./bytes.cjs');
  const input = Buffer.from([17, 255, 128, 0, 9]).subarray(1, 4);
  const view = byteView(input);
  deepEqual([...view], [255, 128, 0]);
  equal(view.buffer, input.buffer);
  equal(createHash('sha256').update(view).digest('hex'), createHash('sha256').update(input).digest('hex'));
});
