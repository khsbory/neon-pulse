'use strict';
// node tools/feel/m3-bots.cjs ENGINE.cjs existing|heldout > NEW-REPORT.json
// Both suites use identical bot code. Exit 1 means a measured gate failed;
// invalid inputs/measurement errors exit 2 without emitting a report.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {isDeepStrictEqual} = require('node:util');
const {createHash} = require('node:crypto');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const modelHash = 'badfc29b0cbfb16db5203c35c6560c80ba356851fa4165994dbcf70f31e69d43';
function measure(engineFile, suite) {
  assert.ok(['existing', 'heldout','m3b-heldout'].includes(suite));
  const namespace = suite==='m3b-heldout'?'cloud9/M3b/heldout/v1':'cloud9/M3/heldout/v1';
  const enginePath = require.resolve(path.resolve(engineFile));
  const engineHash = hash(fs.readFileSync(enginePath));
  const engineApi = require(enginePath);
  const modelPath = path.join(__dirname,'bots.cjs');
  // Restore the archival report variable spelling before checking the original bytes.
  const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/m2-v1-bots.cjs.txt'), 'utf8');
  const source = fixture.replaceAll(/\breportText\b/g, 'json');
  assert.equal(hash(source),modelHash,'M2 model changed');
  // Evaluate the unmodified CommonJS model in this realm, redirecting its
  // engine import so even loading the current worktree engine is unnecessary.
  const box = {exports:{}};
  const options = /** @type {import('node:vm').CompileFunctionOptions} */ ({filename:modelPath});
  vm.compileFunction(source.toString(), ['require','module','__dirname','__filename'],options)(
    key => key === '../../engine.js' ? engineApi : require(key),box,__dirname,modelPath);
  const {inputs,play,median} = box.exports;
  const seedBase = {human:100001,spam:200001,modality:300001};
  const seedFor = (group,i) => suite==='existing' ? seedBase[group]+i : `${namespace}/${group}/${i}`;
  const trial = createHash('sha256'), manifest = createHash('sha256');
  const scores={}, cohorts={}, failures=[], perfect=[];
  let targets=0,hits=0,near=0,count=0,minMs=Infinity,maxMs=0;
  function run(group,i,label,model=label,audio=false) {
    const seed=seedFor(group,i), make=()=>engineApi.createEngine(seed);
    const engine=make(), initial=engine.state();
    const real=initial.targets.filter(t=>!t.decoy), first=new Set(real.slice(0,10).map(t=>t.id));
    const log=inputs(initial,seed,model,audio), {end,firstHits}=play(engine,log,first);
    (scores[label]??=[]).push(end.score);
    const c=cohorts[label]??={rounds:0,hits:0,wrongLanes:0,decoys:0,misses:0}; c.rounds++;
    for (const k of ['hits','wrongLanes','decoys','misses']) c[k]+=end[k];
    minMs=Math.min(minMs,end.time); maxMs=Math.max(maxMs,end.time);
    if(label==='novice'){assert.equal(first.size,10); targets+=first.size; hits+=firstHits;}
    if(label==='expert'){
      const best=play(make(),real.map(({lane,time})=>({lane,time}))).end;
      assert.equal(best.hits,real.length); assert.equal(best.misses,0); assert.ok(best.score>=end.score);
      perfect.push(best.score); if(end.score*100>=95*best.score) near++;
    }
    const wire=JSON.stringify(log); trial.update(JSON.stringify([label,seed,end.score,wire])+'\n');
    manifest.update(JSON.stringify([label,seed])+'\n');
    const replay=make(); for(const {lane,time} of JSON.parse(wire)) replay.input(lane,time);
    if(!isDeepStrictEqual(end,replay.advance(1e9))) failures.push({label,seed}); count++;
  }
  for(let i=0;i<10000;i++) run('human',i,['novice','intermediate','expert'][i%3]);
  for(let i=0;i<1000;i++){run('spam',i,'spam');run('modality',i,'visual','intermediate');run('modality',i,'audio','intermediate',true);}
  for(const [k,c] of Object.entries(cohorts)) c.medianScore=median(scores[k]);
  const {novice:n,expert:e,visual:v,audio:a,spam:s}=cohorts;
  const zeros=scores.novice.filter(x=>x===0).length, delta=Math.abs(a.medianScore-v.medianScore);
  const gates={};
  function gate(k,threshold,value,pass,details={}){gates[k]={threshold,value,pass,...details};}
  gate('noviceFirstTen','[0.80,0.85]',hits/targets,hits*100>=80*targets && hits*100<=85*targets,{hits,targets});
  gate('noviceZero','<0.01',zeros/n.rounds,zeros*100<n.rounds,{zeros,rounds:n.rounds});
  gate('expertNearMax','<0.05',near/e.rounds,near*100<5*e.rounds,{atLeast95PctOfOwnPerfect:near,rounds:e.rounds,perfectScoreRange:[Math.min(...perfect),Math.max(...perfect)]});
  gate('expertNoviceMedianRatio','>=2',e.medianScore/n.medianScore,n.medianScore>0 && e.medianScore>=2*n.medianScore);
  gate('spamMedian','< novice median',s.medianScore,s.medianScore<n.medianScore,{noviceMedian:n.medianScore});
  gate('modalityMedianDifference','<=0.10',delta/v.medianScore,v.medianScore>0 && delta*10<=v.medianScore,{visualMedianDenominator:v.medianScore,audioMedian:a.medianScore,pairs:v.rounds});
  gate('roundDurationMs','[89000,91000]',[minMs,maxMs],minMs>=89000 && maxMs<=91000,{rounds:count});
  const replay={attempted:count,exact:count-failures.length,failures,pass:count===13000 && !failures.length};
  assert.equal(hash(fs.readFileSync(enginePath)),engineHash);
  return {suite,seedNamespace:suite==='existing'?'M2 numeric':namespace,seedManifestSha256:manifest.digest('hex'),modelVersion:'M2v1',node:process.version,engineSha256:engineHash,botSha256:modelHash,harnessSha256:hash(fs.readFileSync(__filename)),humanRounds:10000,cohorts,gates,replay,trialSha256:trial.digest('hex'),exitCode:Object.values(gates).every(g=>g.pass)&&replay.pass?0:1};
}
module.exports={measure};
if(require.main===module){try{assert.equal(process.argv.length,4,'expected ENGINE_FILE existing|heldout|m3b-heldout');const r=measure(...process.argv.slice(2));console.log(JSON.stringify(r,null,2));process.exitCode=r.exitCode;}catch(e){console.error(e);process.exitCode=2;}}
