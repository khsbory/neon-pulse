'use strict';
const { byteView } = require('../bytes.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {isDeepStrictEqual} = require('node:util');
const {createEngine} = require('../../engine.js');
const root = path.resolve(__dirname, '../..');
const sha = file => createHash('sha256').update(byteView(fs.readFileSync(file))).digest('hex');
const models = {
  novice: [225,95,65,.06,.07,.23], intermediate: [205,65,45,.03,.04,.11], expert: [190,46,30,.015,.018,.045],
};
function rng(seed) {
  // Separate bot noise from the engine schedule: hashed seed -> xorshift32.
  /** @type {import('node:buffer').Buffer} */
  const digest = createHash('sha256').update(`M2v1/noise/${seed}`).digest();
  let x = digest.readUInt32LE(0) || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) + .5) / 4294967296; };
}
function inputs(state, seed, group, audio=false) {
  const u = rng(seed), log = [];
  if (group === 'spam') {
    let lane = Math.floor(u()*3);
    for (let time=Math.floor(u()*100); time<90000; time+=100, lane=(lane+1)%3) log.push({lane,time});
    return log;
  }
  const [mu,sigma,tau,lapse,wrong,alarm] = models[group];
  for (const t of state.targets) {
    const response = u(), laneError = u(), alternate = 1 + Math.floor(u()*2);
    const z = Math.sqrt(-2*Math.log(u())) * Math.cos(2*Math.PI*u());
    const rt = mu - (audio ? 20 : 0) + sigma*z - tau*Math.log(u());
    if (t.decoy ? response >= alarm : response < lapse) continue;
    const lead = state.leadTimeMs, preview = t.time - lead;
    const time = Math.max(preview, Math.round(preview + lead - Math.min(210, lead) + rt));
    if (time < 90000) log.push({lane: (t.lane + (laneError < wrong ? alternate : 0)) % 3, time});
  }
  return log.sort((a,b)=>a.time-b.time);
}
function play(engine, log, firstIds) {
  let hits=0, firstHits=0;
  for (const {lane,time} of log) {
    const s = engine.input(lane,time);
    if (s.hits !== hits) {
      assert.equal(s.hits,hits+1); assert.equal(s.lastFeedback.type,'hit');
      if (firstIds?.has(s.lastFeedback.targetId)) firstHits++;
      hits = s.hits;
    }
  }
  const end=engine.advance(1e9); // query engine's clamped terminal clock, not an imposed 90s result
  assert.ok(end.finished); assert.equal(end.processed,end.targets.length);
  return {end,firstHits};
}
function median(scores) {
  const a=[...scores].sort((x,y)=>x-y), n=a.length;
  assert.ok(n); return (a[(n-1)>>1]+a[n>>1])/2;
}
function main() {
  const enginePath=require.resolve('../../engine.js'), engineSha=sha(enginePath);
  const scores={}, totals={}, perfectScores=[], replayFailures=[];
  const fingerprint=createHash('sha256');
  let replayCount=0, firstHits=0, firstTargets=0, nearMax=0, minMs=Infinity, maxMs=0;
  function run(seed, label, model, audio=false) {
    const engine=createEngine(seed), initial=engine.state(), log=inputs(initial,seed,model,audio);
    const real=initial.targets.filter(t=>!t.decoy), first=new Set(real.slice(0,10).map(t=>t.id));
    const {end,firstHits:h}=play(engine,log,first);
    minMs=Math.min(minMs,end.time); maxMs=Math.max(maxMs,end.time);
    (scores[label]??=[]).push(end.score);
    const sum=totals[label]??={hits:0,wrongLanes:0,decoys:0,misses:0};
    for (const k of Object.keys(sum)) sum[k]+=end[k];
    if (label==='novice') { assert.equal(first.size,10); firstTargets+=first.size; firstHits+=h; }
    if (label==='expert') {
      const perfect=play(createEngine(seed),real.map(({lane,time})=>({lane,time}))).end;
      assert.equal(perfect.hits,real.length); assert.equal(perfect.misses,0); assert.ok(perfect.score>=end.score);
      perfectScores.push(perfect.score); if (end.score*100>=95*perfect.score) nearMax++;
    }
    const wire=JSON.stringify(log); fingerprint.update(JSON.stringify([label,seed,end.score,wire])+'\n');
    const replay=createEngine(seed);
    for (const {lane,time} of JSON.parse(wire)) replay.input(lane,time);
    const replayEnd=replay.advance(1e9); replayCount++;
    if (!isDeepStrictEqual(end,replayEnd)) replayFailures.push({label,seed});
  }
  for (let i=0;i<10000;i++) { const label=['novice','intermediate','expert'][i%3]; run(100001+i,label,label); }
  for (let i=0;i<1000;i++) {
    run(200001+i,'spam','spam'); run(300001+i,'visual','intermediate'); run(300001+i,'audio','intermediate',true);
  }
  const cohorts=Object.fromEntries(Object.entries(scores).map(([label,v])=>[label,{rounds:v.length,medianScore:median(v),...totals[label]}]));
  const n=cohorts.novice, e=cohorts.expert, v=cohorts.visual.medianScore, a=cohorts.audio.medianScore;
  const zeros=scores.novice.filter(x=>x===0).length;
  const gates={};
  function gate(key,threshold,value,pass,details={}) { gates[key]={threshold,value,pass,...details}; }
  gate('noviceFirstTen','[0.70,0.90]',firstHits/firstTargets,firstHits>=.7*firstTargets && firstHits<=.9*firstTargets,{hits:firstHits,targets:firstTargets});
  gate('noviceZero','<0.01',zeros/n.rounds,zeros<.01*n.rounds,{zeros,rounds:n.rounds});
  gate('expertNearMax','<0.05',nearMax/e.rounds,nearMax<.05*e.rounds,{atLeast95PctOfOwnPerfect:nearMax,rounds:e.rounds,perfectScoreRange:[Math.min(...perfectScores),Math.max(...perfectScores)]});
  gate('expertNoviceMedianRatio','>=2',e.medianScore/n.medianScore,e.medianScore>=2*n.medianScore);
  gate('spamMedian','< novice median',cohorts.spam.medianScore,cohorts.spam.medianScore<n.medianScore,{noviceMedian:n.medianScore});
  gate('modalityMedianDifference','<=0.10',Math.abs(a-v)/v,v>0 && Math.abs(a-v)<=.1*v,{visualMedianDenominator:v,audioMedian:a,pairs:cohorts.visual.rounds});
  gate('roundDurationMs','[89000,91000]',[minMs,maxMs],minMs>=89000 && maxMs<=91000,{rounds:replayCount});
  const replay={attempted:replayCount,exact:replayCount-replayFailures.length,failures:replayFailures,pass:replayCount>=1000 && !replayFailures.length};
  const exitCode=Object.values(gates).every(g=>g.pass) && replay.pass ? 0 : 1;
  assert.equal(sha(enginePath),engineSha,'engine changed during trial');
  const result={modelVersion:'M2v1',node:process.version,engineSha256:engineSha,engineLastCommit:execFileSync('git',['log','-1','--format=%H','--','engine.js'],{cwd:root,encoding:'utf8'}).trim(),botSha256:sha(__filename),humanRounds:10000,cohorts,gates,replay,trialSha256:fingerprint.digest('hex'),exitCode};
  const json=JSON.stringify(result,null,2)+'\n', dst=path.join(root,'evidence/feel/m2-bots-baseline.json');
  fs.mkdirSync(path.dirname(dst),{recursive:true}); fs.writeFileSync(dst,json); console.log(json.trimEnd()); process.exitCode=exitCode;
}
module.exports={play,inputs,median};
if (require.main===module) main();
