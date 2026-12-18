'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = /** @type {import('../types').GameEngineApi} */ (/** @type {unknown} */ (require('../../engine.js')));
const noise = require('./noise.cjs');
const { makeFixtures, injectBridge, makeWav, parseArgs } = require('./render.cjs');

const fixtures = makeFixtures(engine);
assert.equal(fixtures.length, 7);
assert.equal(JSON.stringify(makeFixtures(engine)), JSON.stringify(fixtures), 'fixture descriptions must be deterministic');
assert.deepEqual(fixtures.map(fixture => fixture.name), [
  '01-true-three-lanes',
  '02-decoy-three-lanes',
  '03-center-true-decoy-alternation',
  '04-overlapping-results',
  '05-nonoverlapping-results',
  '06-combo-tier-progression',
  '07-deterministic-engine-round',
]);
assert(fixtures[6].selectedTargets.some(target => target.decoy));
assert(fixtures[6].events.some(event => event.type === 'result'));

const source = fs.readFileSync(path.resolve(__dirname, '../../game.js'), 'utf8');
const instrumented = injectBridge(source);
assert(instrumented.includes('playCue(event.target, event.time, event.judgement)'));
assert(instrumented.includes('playResultSound(event.grade, event.lane, event.comboTier, event.id, null)'));
assert(instrumented.includes('window.__soundPreview ='));

const pcm = Buffer.alloc(8);
const wav = makeWav(pcm, 2, 48000);
assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
assert.equal(wav.readUInt32LE(24), 48000);
assert.equal(wav.readUInt16LE(22), 2);
assert.equal(wav.readUInt16LE(34), 16);
assert.equal(wav.readUInt32LE(40), 8);
assert.deepEqual(parseArgs(['--out', 'tools/sound-preview/test-output', '--skip-noise']), {
  out: path.resolve('tools/sound-preview/test-output'),
  withNoise: false,
  currentLabel: 'm4c',
});
assert.equal(parseArgs(['--out', 'example', '--current-label', 'm4d']).currentLabel, 'm4d');
assert.throws(() => parseArgs(['--out', 'example', '--current-label', '../m4d']), /milestone label/);

const cleanTemplates = [];
for (let lane = 0; lane < 3; lane += 1) {
  for (let decoy = 0; decoy < 2; decoy += 1) {
    const pcmChannels = [new Float32Array(noise.frames), new Float32Array(noise.frames)];
    const frequency = [330, 440, 554][lane];
    for (let index = 0; index < noise.frames; index += 1) {
      const time = index / noise.rate;
      const value = Math.sin(2 * Math.PI * frequency * time)
        + decoy * Math.sin(2 * Math.PI * 3 * frequency * time) / 9;
      const pan = lane === 0 ? [1, 0] : lane === 1 ? [Math.SQRT1_2, Math.SQRT1_2] : [0, 1];
      pcmChannels[0][index] = value * pan[0];
      pcmChannels[1][index] = value * pan[1];
    }
    cleanTemplates.push(pcmChannels, pcmChannels);
  }
}
const classify = noise.createTemplateClassifier(cleanTemplates);
for (const [i, pcm] of cleanTemplates.entries()) assert.equal(classify(pcm), Math.floor(i / 2));
const hasOverlap = (result, events) => events.some(cue => cue.type === 'cue' && Math.abs(result.time - cue.time) <= 0.165);
assert(fixtures[3].events.filter(x => x.type === 'result').every(result => hasOverlap(result, fixtures[3].events)));
assert(fixtures[4].events.filter(x => x.type === 'result').every(result => !hasOverlap(result, fixtures[4].events)));
assert.equal(fixtures[6].events.filter(x => x.judgement === 'tick').length, 5);
assert.deepEqual(Array.from(noise.crowd(12345)[0].slice(0, 16)), Array.from(noise.crowd(12345)[0].slice(0, 16)));
assert.throws(() => parseArgs([]), /Usage:/);
console.log('sound-preview unit checks passed');