const assert=require('node:assert/strict');const {createHash}=require('node:crypto');const {createEngine}=require('../../engine.js');const {inputs,play}=require('./bots.cjs');
const manifest=createHash('sha256');const cases=1000;
for(let i=0;i<cases;i++){const seed=100001+i;const make=()=>createEngine(seed);const engine=make();const log=inputs(engine.state(),seed,['novice','intermediate','expert'][i%3],false);const {end}=play(engine,log,new Set());const replay=make();for(const {lane,time} of JSON.parse(JSON.stringify(log)))replay.input(lane,time);assert.deepEqual(replay.advance(1e9),end,`replay seed ${seed}`);manifest.update(JSON.stringify([seed,log,end])+'\n');}
console.log(JSON.stringify({attempted:cases,exact:cases,sha256:manifest.digest('hex')}));
