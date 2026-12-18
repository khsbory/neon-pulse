const {test} = require('node:test');
const a = require('node:assert/strict');
const path = require('node:path');
const enginePath = process.env.M6_G_ENGINE_PATH || path.resolve(__dirname, '../engine.js');
const {createEngine} = require(enginePath);

test('each opening window includes both endpoints for matching and expiry',()=>{
  const targets = createEngine(1).state().targets.slice(0,10);
  for (const target of targets) {
    const early = createEngine(1).input(target.lane,target.time-target.hitWindowMs);
    a.equal(early.hits,1,`early endpoint for target ${target.id+1}`);
    a.equal(early.lastFeedback.targetId,target.id);

    const late = createEngine(1).input(target.lane,target.time+target.hitWindowMs);
    a.equal(late.hits,1,`late endpoint for target ${target.id+1}`);
    a.equal(late.lastFeedback.targetId,target.id);

    const expired = createEngine(1).input(target.lane,target.time+target.hitWindowMs+1);
    a.equal(expired.hits,0,`window+1 for target ${target.id+1}`);
    a.equal(expired.misses,target.id+1,`expiry count for target ${target.id+1}`);
  }
});

test('inputs outside an opening window do not match and late targets expire',()=>{
  const target = createEngine(1).state().targets[0];
  const earlyEngine = createEngine(1);
  const early = earlyEngine.input(target.lane,target.time-target.hitWindowMs-1);
  a.equal(early.hits,0);
  a.equal(early.misses,0);
  a.equal(early.lastFeedback.type,'spam');
  a.equal(earlyEngine.input(target.lane,target.time).hits,1);

  const late = createEngine(1).input(target.lane,target.time+target.hitWindowMs+1);
  a.equal(late.hits,0);
  a.equal(late.misses,1);
  a.equal(late.processed,1);
});

test('timing bonus scales against each target window',()=>{
  const targets = createEngine(1).state().targets;
  for (const index of [0,4,5,8,9]) {
    const target = targets[index];
    const state = createEngine(1).input(target.lane,target.time+target.hitWindowMs/2);
    a.equal(state.lastFeedback.type,'hit',`target ${index+1}`);
    a.equal(state.lastFeedback.targetId,target.id);
    a.equal(state.lastFeedback.scoreDelta,125,`target ${index+1} half-window bonus`);
  }
});

test('terminal duration remains 90 seconds under the new replay version',()=>{
  const engine = createEngine(1);
  a.equal(engine.advance(89999).finished,false);
  const ended = engine.advance(90000);
  a.equal(ended.time,90000);
  a.equal(ended.finished,true);
});