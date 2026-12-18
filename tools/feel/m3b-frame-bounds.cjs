'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),path=require('node:path');
const base=path.resolve(__dirname,'../../evidence/feel');
const source='m3-60hz-final.json',raw=fs.readFileSync(path.join(base,source)),x=JSON.parse(raw.toString());
assert.equal(x.rounds.length,3);
assert.equal(x.config.headless,false);
assert.equal(x.displayTest.duringHz,60);
const rounds=x.rounds.map(({round,frame:{n,p95,p99,max}})=>{assert.ok(n>0 && p99<=25 && max>25);const lowerCount=1,upperCount=n-Math.ceil(.99*n);return {round,n,p95,p99,max,lowerCount,upperCount,lowerPercent:100*lowerCount/n,upperPercent:100*upperCount/n,originalGatePass:p95<=16.7,missRateGateProven:100*upperCount<n};});
console.log(JSON.stringify({source,sha256:crypto.createHash('sha256').update(Uint8Array.from(raw)).digest('hex'),rawIntervalsPreserved:false,method:'Nearest-rank p99, per tools/feel/chrome.cjs. Since p99 <=25 ms, at most n - ceil(0.99n) intervals are strictly >25 ms. Since max >25 ms, at least one was. Bounds only; exact counts are unrecoverable. No new measurement.',dropDefinition:'frame interval strictly >25 ms',originalP95LimitMs:16.7,additionalLimitPercentExclusive:1,rounds},null,2));
