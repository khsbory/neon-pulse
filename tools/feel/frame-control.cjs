#!/usr/bin/env node
'use strict';
// Diagnostic only; do not replace the formal three-round gate with this short control.
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');const fs=require('node:fs');
const root=path.resolve(__dirname,'../..');
const app=pathToFileURL(path.join(root,'index.html')).href;
const q=(s,p)=>s[Math.ceil(s.length*p)-1];
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
 try {
  const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
  const results=[];
  // Repeat blank control after the game to bound time-dependent host scheduling.
  for(const phase of ['blank-before','playing','blank-after']) {
   await page.goto(phase==='playing'?app:'about:blank');
   if(phase==='playing') await page.locator('#start-button').press('Enter');
   const values=await page.evaluate(()=>new Promise(resolve=>{
    const dt=[];let last, start;
    const tick=t=>{if(start===undefined)start=t;if(last!==undefined)dt.push(t-last);last=t;
     if(t-start>=8000)resolve({dt,visibility:document.visibilityState,focused:document.hasFocus(),phase:window.__game?.getState().phase??null}); else requestAnimationFrame(tick);};requestAnimationFrame(tick);
   }));
   const a=values.dt.sort((x,y)=>x-y);
   if(phase==='playing'&&values.phase!=='playing')throw Error('Control game did not start');
   results.push({phase,n:a.length,p50:q(a,.50),p95:q(a,.95),p99:q(a,.99),visibility:values.visibility,focused:values.focused});
  }
  const out={diagnosticOnly:true,chrome:browser.version(),durationPerCaseMs:8000,results};
  fs.writeFileSync(path.join(root,'evidence/feel/m2-frame-control.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
