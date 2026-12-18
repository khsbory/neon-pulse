'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const validation = require('../tools/shared-validate-loader.cjs');
const { readScoreTimeline } = validation;

const DURATION_MS = 90000;

test('score timelines retain only copied time and score fields in their original order', () => {
  const stored = [
    { time: 0, score: 0, extra: 'ignored' },
    { time: 45000, score: 17 },
    { time: DURATION_MS, score: 24 },
  ];

  const result = readScoreTimeline(stored, DURATION_MS);

  assert.deepEqual(Array.from(result, point => ({ ...point })), [
    { time: 0, score: 0 },
    { time: 45000, score: 17 },
    { time: DURATION_MS, score: 24 },
  ]);
  assert.notEqual(result, stored);
  assert.notEqual(result[0], stored[0]);
  assert.equal(stored[0].extra, 'ignored');
});

test('score timelines retain the existing size, bounds, ordering, and initial-point limits', () => {
  assert.equal(readScoreTimeline([], DURATION_MS), null);
  assert.equal(readScoreTimeline('not an array', DURATION_MS), null);
  assert.equal(readScoreTimeline(Array.from({ length: 1000 }, (_, time) => ({ time, score: time })), DURATION_MS).length, 1000);
  assert.equal(readScoreTimeline(Array.from({ length: 1001 }, (_, time) => ({ time, score: time })), DURATION_MS), null);
  assert.deepEqual(
    Array.from(readScoreTimeline([{ time: 0, score: 0 }], DURATION_MS), point => ({ ...point })),
    [{ time: 0, score: 0 }],
  );

  const invalidTimelines = [
    [{ time: 1, score: 0 }],
    [{ time: 0, score: 1 }],
    [{ time: 0, score: 0 }, { time: 0, score: 1 }],
    [{ time: 0, score: 0 }, { time: -1, score: 1 }],
    [{ time: 0, score: 0 }, { time: DURATION_MS + 1, score: 1 }],
    [{ time: 0, score: 0 }, { time: 1.5, score: 1 }],
    [{ time: 0, score: 0 }, { time: Number.MAX_SAFE_INTEGER + 1, score: 1 }],
    [{ time: 0, score: 0 }, { time: 1, score: -1 }],
    [{ time: 0, score: 0 }, { time: 1, score: 1.5 }],
    [{ time: 0, score: 0 }, { time: 1, score: Number.MAX_SAFE_INTEGER + 1 }],
    [{ time: 0, score: 0 }, null],
  ];

  for (const timeline of invalidTimelines) {
    assert.equal(readScoreTimeline(timeline, DURATION_MS), null);
  }
});

test('shared validation namespace is frozen', () => {
  assert.equal(Object.isFrozen(validation), true);
});