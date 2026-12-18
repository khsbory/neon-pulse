'use strict';
const { byteView } = require('../bytes.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const {createEngine, RULES_VERSION, REPLAY_VERSION} = require('../../engine.js');
const {inputs, play} = require('./bots.cjs');

const enginePath = require.resolve('../../engine.js');
const botPath = require.resolve('./bots.cjs');
const sha = path => createHash('sha256').update(byteView(fs.readFileSync(path))).digest('hex');
const manifest = createHash('sha256');
const failures = [];
const cases = 1000;

for (let i=0;i<cases;i+=1) {
  const seed = 100001+i;
  const make = () => createEngine(seed);
  const engine = make();
  const initial = engine.state();
  assert.equal(initial.rulesVersion,RULES_VERSION);
  assert.equal(initial.replayVersion,REPLAY_VERSION);
  const log = inputs(initial,seed,['novice','intermediate','expert'][i%3],false);
  const {end} = play(engine,log,new Set());
  const wire = JSON.stringify(log);
  const replay = make();
  for (const {lane,time} of JSON.parse(wire)) replay.input(lane,time);
  const replayEnd = replay.advance(1e9);
  if (!isDeepStrictEqual(end,replayEnd)) failures.push(seed);
  manifest.update(JSON.stringify([RULES_VERSION,REPLAY_VERSION,seed,log,end])+'\n');
}

console.log(JSON.stringify({
  suite:'m6-g-deterministic-1000',
  rulesVersion:RULES_VERSION,
  replayFormatVersion:REPLAY_VERSION,
  node:process.version,
  engineSha256:sha(enginePath),
  botSha256:sha(botPath),
  attempted:cases,
  exact:cases-failures.length,
  failures,
  pass:failures.length===0,
  sha256:manifest.digest('hex'),
},null,2));
if (failures.length) process.exitCode = 1;