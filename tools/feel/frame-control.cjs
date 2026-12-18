#!/usr/bin/env node
'use strict';
// Diagnostic only; do not replace the formal three-round gate with this short control.
const { argv } = require('node:process');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');const fs=require('node:fs');
const {foregroundChrome,noThrottleOverrides}=require('./chrome.cjs');
const headed=argv.some(value=>value==='--headed');
const root=path.resolve(__dirname,'../..');
const app=pathToFileURL(path.join(root,'index.html')).href;
const q=(s,p)=>s[Math.ceil(s.length*p)-1];
(async()=>{
 const args=['--mute-audio',...(headed?['--window-size=1280,720','--window-position=120,85']:[])];
 const browser=await chromium.launch({channel:'chrome',headless:!headed,args,ignoreDefaultArgs:headed?noThrottleOverrides:undefined});
 try {
  /** @type {import('playwright').BrowserContextOptions} */
  const options=headed?{viewport:null}:{viewport:{width:1280,height:720},deviceScaleFactor:1};
  const page=await browser.newPage(options);
  const fg=headed?await foregroundChrome(browser,page,await page.context().newCDPSession(page)):null;
  const results=[];
  // Repeat blank control after the game to bound time-dependent host scheduling.
  for(const phase of headed?['blank-1','blank-2','blank-3']:['blank-before','playing','blank-after']) {
   await page.goto(phase==='playing'?app:'about:blank');
   if(phase==='playing') await page.locator('#start-button').press('Enter');
   if(headed)await page.bringToFront();
   const startFocus=headed?await fg.sample():null;
   const values=await page.evaluate(()=>new Promise(resolve=>{
    const dt=[];let last, start;
    const tick=t=>{if(start===undefined)start=t;if(last!==undefined)dt.push(t-last);last=t;
     if(t-start>=8000)resolve({dt,visibility:document.visibilityState,focused:document.hasFocus(),phase:window.__game?.getState().phase??null}); else requestAnimationFrame(tick);};requestAnimationFrame(tick);
   }));
   const a=values.dt.sort((x,y)=>x-y);
   if(phase==='playing'&&values.phase!=='playing')throw Error('Control game did not start');
   const row={phase,n:a.length,p50:q(a,.50),p95:q(a,.95),p99:q(a,.99),visibility:values.visibility,focused:values.focused};
   if(headed){row.focus={start:startFocus,end:await fg.sample()};row.medianRafHz=1000/row.p50;row.valid=Object.values(row.focus).every(f=>f.visible&&f.focused&&f.nativeFrontmost);row.pass=row.valid&&row.p95<=16.7&&row.p99<=33;}
   results.push(row);
  }
  const out={diagnosticOnly:!headed,headless:!headed,args,chrome:browser.version(),durationPerCaseMs:8000,results};
  fs.writeFileSync(path.join(root,headed?'evidence/feel/m2-headed-control.json':'evidence/feel/m2-frame-control.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));
  if(headed&&!results.every(r=>r.valid))process.exitCode=1;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
