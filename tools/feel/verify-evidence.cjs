#!/usr/bin/env node
'use strict';
// Independent M2 evidence readback; fails on missing or mismatched evidence, not on an honest failed gate.
const f=require('node:fs'), a=require('node:assert/strict'), p=require('node:path'), c=require('node:crypto');
const root=p.resolve(__dirname,'../..');
const read=s=>JSON.parse(f.readFileSync(p.join(root,s)));
const hash=s=>c.createHash('sha256').update(f.readFileSync(p.join(root,s))).digest('hex');
const base='evidence/feel/';
const perf=read(base+'m2-chrome.json'), soak=read(base+'m2-endurance.json'), bots=read(base+'m2-bots-baseline.json');
for(const x of [perf,soak]) {
 for(const file of ['index.html','styles.css','game.js','engine.js']) a.equal(x.sha256[file],hash(file),file+' snapshot hash');
 a.equal(x.sha256.runner,hash('tools/feel/chrome.cjs'));a.ok(x.endedAt&&x.status!=='running');
}
a.equal(perf.mode,'performance');a.equal(perf.rounds.length,3);a.equal(soak.mode,'endurance');a.equal(soak.targetMs,7200000);
a.equal(bots.engineSha256,hash('engine.js'));a.equal(bots.humanRounds,10000);a.ok(bots.replay.attempted>=1000);
a.equal(bots.replay.exact+bots.replay.failures.length,bots.replay.attempted);
const round=r=>({round:r.round,wallMs:r.wallMs,judgeP50:r.metrics.judge.p50,judgeP95:r.metrics.judge.p95,canvasP95:r.metrics.visual.p95,nextFrameP95:r.metrics.nextRaf.p95,audioP95:r.metrics.audio.p95,frameP95:r.frame.p95,frameP99:r.frame.p99,missing:r.missing,invalid:r.invalidProbes,gates:r.gates,coverageOK:r.coverageOK});
console.log(JSON.stringify({chrome:perf.chrome,perfStatus:perf.status,perf:perf.rounds.map(round),perfErrors:perf.errors,soak:{status:soak.status,wallMs:soak.wallMs,rounds:soak.rounds.length,errors:soak.errors,crashes:soak.crashes,staleResets:soak.staleResets,resetFailures:soak.resetFailures,activityFailures:soak.activityFailures,heapGrowthPct:soak.heapGrowthPct,baseline:soak.heapBaseline?.usedSize,final:soak.heapFinal?.usedSize},bots:bots.gates,replay:bots.replay},null,2));
