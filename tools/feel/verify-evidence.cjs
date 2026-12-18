#!/usr/bin/env node
'use strict';
// Independent M2 evidence readback; fails on missing or mismatched evidence, not on an honest failed gate.
const { argv } = require('node:process');
const { byteView } = require('../bytes.cjs');
const f=require('node:fs'), a=require('node:assert/strict'), p=require('node:path'), c=require('node:crypto');
const root=p.resolve(__dirname,'../..');
const read=s=>JSON.parse(f.readFileSync(p.join(root,s),'utf8'));
const hash=s=>c.createHash('sha256').update(byteView(f.readFileSync(p.join(root,s)))).digest('hex');
const historicRunner=c.createHash('sha256').update(byteView(require('node:child_process').execFileSync('git',['show','cc915e6:tools/feel/chrome.cjs'],{cwd:root}))).digest('hex');
const base='evidence/feel/';
const perf=read(base+'m2-chrome.json'), soak=read(base+'m2-endurance.json'), bots=read(base+'m2-bots-baseline.json');
for(const x of [perf,soak]) {
 for(const file of ['index.html','styles.css','game.js','engine.js']) a.equal(x.sha256[file],hash(file),file+' snapshot hash');
 a.equal(x.sha256.runner,historicRunner);a.ok(x.endedAt&&x.status!=='running');
}
a.equal(perf.mode,'performance');a.equal(perf.rounds.length,3);a.equal(soak.mode,'endurance');a.equal(soak.targetMs,7200000);
a.equal(bots.engineSha256,hash('engine.js'));a.equal(bots.humanRounds,10000);a.ok(bots.replay.attempted>=1000);
a.equal(bots.replay.exact+bots.replay.failures.length,bots.replay.attempted);
const round=r=>({round:r.round,wallMs:r.wallMs,judgeP50:r.metrics.judge.p50,judgeP95:r.metrics.judge.p95,canvasP95:r.metrics.visual.p95,nextFrameP95:r.metrics.nextRaf.p95,audioP95:r.metrics.audio.p95,frameP95:r.frame.p95,frameP99:r.frame.p99,missing:r.missing,invalid:r.invalidProbes,gates:r.gates,coverageOK:r.coverageOK});
if(argv.some(value=>value==='--headed')){
 const game=read(base+'m2-headed-chrome.json'), blank=read(base+'m2-headed-control.json'), safari=read(base+'m2-headed-safari.json');
 const focused=(pair,checkSize)=>Object.values(pair).every(s=>s.visible&&s.focused&&s.nativeFrontmost&&(!checkSize||s.outer[0]===1280&&s.outer[1]===720));
 const gate=(p95,p99)=>p95<=16.7&&p99<=33;
 a.equal(game.chrome,blank.chrome);a.equal(game.config.headless,false);a.equal(blank.headless,false);a.equal(game.rounds.length,3);a.equal(blank.results.length,3);
 for(const r of blank.results){a.ok(focused(r.focus,true));a.equal(r.pass,gate(r.p95,r.p99));}
 for(const r of game.rounds){a.ok(focused(r.focus,true)&&r.full&&r.coverageOK);a.equal(r.gates.frameP95&&r.gates.frameP99,gate(r.frame.p95,r.frame.p99));a.equal(r.gates.visualP95,r.metrics.nextRaf.p95<=33);}
 for(const file of ['index.html','styles.css','game.js','engine.js']) for(const x of [game,safari]) a.equal(x.sha256[file],hash(file));
 a.equal(game.sha256.runner,hash('tools/feel/chrome.cjs'));a.ok(safari.valid&&focused(safari.focus,false)&&safari.muted);
 a.equal(safari.pass,gate(safari.frame.p95,safari.frame.p99)&&safari.nextFrame.p95<=33);
 console.log(JSON.stringify({blank:blank.results.map(r=>[r.p50,r.p95,r.p99,r.pass]),games:game.rounds.map(round),safari:{frame:safari.frame,nextFrame:safari.nextFrame,pass:safari.pass}},null,2));
}
console.log(JSON.stringify({chrome:perf.chrome,perfStatus:perf.status,perf:perf.rounds.map(round),perfErrors:perf.errors,soak:{status:soak.status,wallMs:soak.wallMs,rounds:soak.rounds.length,errors:soak.errors,crashes:soak.crashes,staleResets:soak.staleResets,resetFailures:soak.resetFailures,activityFailures:soak.activityFailures,heapGrowthPct:soak.heapGrowthPct,baseline:soak.heapBaseline?.usedSize,final:soak.heapFinal?.usedSize},bots:bots.gates,replay:bots.replay},null,2));
