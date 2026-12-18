const test = require('node:test');
const a = require('node:assert/strict');
const {createHash} = require('node:crypto');
const path = require('node:path');

const enginePath = process.env.M6_G_ENGINE_PATH || path.resolve(__dirname, '../engine.js');
const {createEngine} = require(enginePath);

const baseline = {
  1: {
    openingTimes: [2450, 3950, 5442, 6926, 8402, 9870, 11330, 12781, 14225, 15661],
    openingIntervals: [1500, 1492, 1484, 1476, 1468, 1460, 1451, 1444, 1436],
    timeHash: 'f00860b0bd37603867ddb19ae16bc1a71d09d78992db3e7c680183f79cfe2659',
    decoyHashAfterOpening: 'c0c0cc755df5e109ee25f1ec3709afedd15435f2ce9792d9ce7d4ea287f160ff',
  },
  2: {
    openingTimes: [2493, 4025, 5549, 7066, 8574, 10075, 11568, 13054, 14531, 16001],
    openingIntervals: [1532, 1524, 1517, 1508, 1501, 1493, 1486, 1477, 1470],
    timeHash: '026b106d93e6efbfa7aadeea55c3ac9c36c51457f2667961214374e5219b33a7',
    decoyHashAfterOpening: 'e018278772ac3e4e309de73ff1ed86e315645c372748270f0db16cbceff58192',
  },
};

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

for (const seed of [1, 2]) test(`M6-G opening schedule preserves seeded baseline ${seed}`, () => {
  const state = createEngine(seed).state();
  const opening = state.targets.slice(0, 10);
  const expected = baseline[seed];

  a.equal(opening.length, 10);
  a.deepEqual(opening.map((target) => target.time), expected.openingTimes);
  a.deepEqual(opening.slice(1).map((target, index) => target.time - opening[index].time), expected.openingIntervals);
  a.equal(hash(state.targets.map((target) => target.time)), expected.timeHash, 'complete seeded target-time schedule');
  a.equal(hash(state.targets.slice(10).map((target) => target.decoy)), expected.decoyHashAfterOpening, 'post-opening decoys retain baseline RNG sequence');
  a.equal(state.rulesVersion, 'm6-g-opening-285-v2');
  a.equal(state.replayVersion, 2);
  a.equal(state.leadTimeMs, 1200);

  const width = opening[0].hitWindowMs;
  a.equal(width, 285, `selected width ${width}ms`);
  const expectedWidths = [
    ...Array(4).fill(width),
    ...Array.from({length: 6}, (_, step) => width - ((width - 180) * step) / 5),
  ];
  a.deepEqual(opening.map((target) => target.hitWindowMs), expectedWidths);
  a.ok(expectedWidths.every(Number.isInteger), 'these three linear schedules have exact integer-ms steps');
  a.ok(opening.every((target) => !target.decoy), 'opening targets are not decoys');
  for (let index = 1; index < opening.length; index += 1) {
    a.notEqual(opening[index].lane, opening[index - 1].lane, `consecutive lane at target ${index + 1}`);
  }
  a.ok(state.targets.slice(10).every((target) => target.hitWindowMs === 180));
});
