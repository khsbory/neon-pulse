const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const {noThrottleOverrides,foregroundChrome,stats}=require('./chrome.cjs');
const root=path.resolve(__dirname,'../..'),origin='http://127.0.0.1:49249';
const expected=Number(process.argv[2]);a.ok([60,120].includes(expected));
const hz=()=>Number(execFileSync('/usr/bin/swift',['-e','import CoreGraphics;print(CGDisplayCopyDisplayMode(CGMainDisplayID())!.refreshRate)'],{encoding:'utf8'}).trim());
(async()=>{a.equal(hz(),expected);const b=await chromium.launch({channel:'chrome',headless:false,args:['--mute-audio','--window-size=1280,720'],ignoreDefaultArgs:[...noThrottleOverrides.filter(a=>a!=='--disable-background-timer-throttling')]});try{
const rows=[],captureMs=10000;
for(const mirror of [false,true,true,false,false,true]){
 const c=await b.newContext({viewport:null});await c.route('**/*',route=>{const u=new URL(route.request().url()),f=u.pathname.slice(1);return u.origin===origin&&/^[\w.-]+\.(?:html|js|css)$/.test(f)&&fs.existsSync(path.join(root,f))?route.fulfill({path:path.join(root,f)}):route.abort();});
 const p=await c.newPage();await p.goto(origin+'/index.html');
 const rootSession=await c.newCDPSession(p);const proof=await foregroundChrome(b,p,rootSession);
 let q=null;if(mirror){const popup=p.waitForEvent('popup');await p.evaluate(url=>{open(url,'spectator','popup,width=900,height=660,left=690,top=190');},origin+'/leaderboard.html');q=await popup;await q.waitForLoadState();await proof.sample();await foregroundChrome(b,p,rootSession);}
 await p.locator('#start-button').press('Enter');if(q)await q.waitForFunction(()=>document.querySelector('#spectator-mirror')?.dataset.phase==='playing',undefined,{timeout:3000});
 const before=await proof.sample();a.ok(before.visible&&before.focused&&before.nativeFrontmost);
 const result=await p.evaluate(async duration=>{const samples=[];let prior;const start=performance.now();let inputs=0;const game=window.__game,arena=document.querySelector('#arena-wrap'),sent=new Set();const initial=game.getState(),targets=initial.targets.filter(t=>!t.decoy);return new Promise(resolve=>{const sample=now=>{if(prior!==undefined)samples.push(now-prior);prior=now;
 const elapsed=initial.elapsedMs+Math.max(0,now-start);for(const t of targets){if(Math.abs(elapsed-t.time)<26&&!sent.has(t.id)){sent.add(t.id);arena.dispatchEvent(new KeyboardEvent('keydown',{key:['j','k','l'][t.lane],bubbles:true}));inputs++;}}
 if(now-start<duration)requestAnimationFrame(sample);else resolve({samples,inputs,elapsed:game.getState().elapsedMs});};requestAnimationFrame(sample);});},captureMs);
 result.inputs>0||a.fail('no matched input exercised');const after=await proof.sample();a.ok(after.visible&&after.focused&&after.nativeFrontmost);
 let board=null;
 if(mirror){
  if (!q) throw new Error('mirror popup required');
  board=await q.locator('#spectator-mirror').evaluate(e=>({phase:e.dataset.phase,score:e.dataset.score,age:performance.timeOrigin+performance.now()-Number(e.dataset.renderedAt),visible:document.visibilityState}));
  a.ok(board.phase==='playing'&&board.age<1000,JSON.stringify(board));
 }
 rows.push({mirror,frame:stats(result.samples),intervals:result.samples,inputs:result.inputs,before,after,board});await c.close();
}
a.equal(hz(),expected);const p95=mirror=>stats(rows.filter(r=>r.mirror===mirror).flatMap(r=>r.intervals)).p95;const off=p95(false),on=p95(true),overheadPct=100*(on/off-1),out={refreshHz:expected,chrome:b.version(),captureMs,passes:overheadPct<=10,off,on,overheadPct,rows,method:'Foreground window and background spectator popup on same display, interleaved 10 s samples, pooled nearest rank p95 per mode. Same rAF sampling and synthetic scheduled inputs in both modes.'};fs.writeFileSync(path.join(root,`evidence/feel/m4-frames-${expected}hz.json`),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify({...out,rows:rows.map(r=>({mirror:r.mirror,frame:r.frame,inputs:r.inputs,board:r.board}))}));if(!out.passes)process.exitCode=1;
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=2;});
