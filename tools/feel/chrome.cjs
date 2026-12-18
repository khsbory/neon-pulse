#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../..');
const scratch = path.join(os.homedir(),'.hermes/cache/scratch');
const now = () => new Date().toISOString();
const sha = b => createHash('sha256').update(b).digest('hex');
const atomic = (file,obj) => { fs.mkdirSync(path.dirname(file),{recursive:true}); const temp=file+'.'+process.pid+'.tmp'; fs.writeFileSync(temp,JSON.stringify(obj,null,2)+'\n'); fs.renameSync(temp,file); };
const stats = a => {const s=a.slice().sort((x,y)=>x-y), q=p=>s.length?s[Math.ceil(s.length*p)-1]:null;return {n:s.length,p50:q(.50),p95:q(.95),p99:q(.99),max:q(1)};};

function install({compareCanvas}) {
  let r, firstCanvas, active=false, frame=0, origin=0, last=null;
  let byInput=new Map(), byId=new Map(), reset, enter=null;
  const btn=e=>e.target.id==='start-button'||e.target.id==='next-button';
  window.addEventListener('keydown',e=>{if(e.key==='Enter'&&btn(e))enter={trusted:e.isTrusted,t:e.timeStamp,id:e.target.id};},true);
  window.addEventListener('click',e=>{
    if(!btn(e))return;
    const g=window.__game,s=g.getState(), c=document.querySelector('#arena');
    // Synchronous after the target's click handler: still the first draw, before its first rAF.
    const t=performance.now();
    const image=compareCanvas?c.toDataURL():null;
    if(firstCanvas===undefined)firstCanvas=image;
    reset={phase:s.phase, trusted:!!(enter?.trusted&&e.isTrusted&&enter.id===e.target.id),button:e.target.id,
      enterToStartedMs:enter?t-enter.t:null,score:s.score,combo:s.combo,best:s.bestCombo,inputs:g.getRecording().length,
      canvasMatchesFirst:compareCanvas?image===firstCanvas:null,feel:s.feel||null,shake:c.classList.contains('feel-shake'),start:t,roundDurationMs:s.roundDurationMs};
    origin=t-s.elapsedMs; enter=null;
  });
  window.__feelProbe=p=>{
    if(!active || !p)return;
    const row=byInput.get(p.tInput), end={judge:'tJudge',visual:'tVisual',audio:'tAudio'}[p.kind];
    if(!row || !end || p.id==null || (byId.has(p.id)&&byId.get(p.id)!==row) ||
       (row.id!==undefined&&row.id!==p.id) || row[p.kind]!==undefined || !Number.isFinite(p[end]) ||
       p[end]<p.tInput || p[end]>performance.now()+0.01){r.invalid++;return;}
    byId.set(p.id,row); row.id=p.id;row[p.kind]=p[end]-p.tInput;
    if(p.kind==='judge'){row.grade=p.grade;row.comboTier=p.comboTier;}
    if(p.kind==='visual')requestAnimationFrame(()=>{row.nextRaf=performance.now()-p.tInput;});
  };
  window.__m2={reset:()=>reset,start(){
    const plan=window.__game.getState().targets.filter(a=>!a.decoy);
    let index=0;
    function tick(ts){
      if(!active)return;
      if(!document.querySelector('#results-content').hidden){active=false;return;}
      if(last===null){const s=window.__game.getState();if(s.elapsedMs>0)origin=ts-s.elapsedMs;}
      if(last!==null && r.frames.length<30000)r.frames.push(ts-last);last=ts;
      const elapsed=performance.now()-origin;
      while(index<plan.length && plan[index].time<=elapsed){const a=plan[index++];
        const key=['ArrowLeft','ArrowDown','ArrowRight'][a.lane];
        const event=new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true});
        const row={target:a.id,tInput:event.timeStamp};byInput.set(event.timeStamp,row);r.inputs.push(row);
        document.querySelector('#arena').dispatchEvent(event);
      }
      frame=requestAnimationFrame(tick);
    }
    byInput.clear();byId.clear();
    last=null;active=true;r={frames:[],inputs:[],invalid:0,planned:plan.length};frame=requestAnimationFrame(tick);
  },take(){active=false;cancelAnimationFrame(frame);const s=window.__game.getState();
    const ret={...r,score:s.score,best:s.bestCombo,phase:s.phase,elapsedMs:s.elapsedMs,recorded:window.__game.getRecording().length};
    byInput.clear();byId.clear();r=null;return ret;
  }};
}
const limits={frameP95:16.7,frameP99:33,judgeP95:10,visualP95:33,audioP95:10};
async function main() {
const argv=process.argv.slice(2), headed=argv.includes('--headed');
const [mode, seconds, ...extra] = argv.filter(x=>x!=='--headed');
if (!['performance','endurance','smoke'].includes(mode) || extra.length ||
    (seconds !== undefined && (mode !== 'smoke' || !/^\d+$/.test(seconds) || +seconds < 4 || +seconds > 600))) {
  console.error('Usage: node tools/feel/chrome.cjs performance | endurance | smoke [4..600 seconds] [--headed]'); process.exit(2);
}
const smoke = mode === 'smoke', endurance = mode === 'endurance';
const targetMs = smoke ? Number(seconds || 8)*1000 : endurance ? 7200000 : 270000;
const stem = headed ? (mode==='performance'?'m2-headed-chrome':'m2-headed-chrome-'+mode) : smoke ? 'm2-chrome-smoke' : endurance ? 'm2-endurance' : 'm2-chrome';
const out = path.join(smoke ? scratch : path.join(root,'evidence/feel'),stem+'.json');
const progress = path.join(scratch, stem+'.'+process.pid+'.progress.json');
const report={mode,status:'running',startedAt:now(),targetMs,out:path.basename(out),progress:path.basename(progress),rounds:[],errors:0,errorExamples:[],crashes:0,
  config:{channel:'chrome',headless:!headed,args:['--mute-audio',...(headed?['--window-size=1280,720','--window-position=120,85']:[])],viewport:headed?null:{width:1280,height:720},scaleFactor:headed?null:1,limits,
  warmupRound:smoke?1:5,heapGrowthLimitPct:10,cadence:'one synthetic arena keydown at first rAF at/after each non-decoy target time; trusted focused Enter at start and after results; one continuous page',
  probe:'window.__feelProbe({kind,id,tInput,tJudge|tVisual|tAudio,grade?,comboTier?}); exact KeyboardEvent.timeStamp and id join',
  percentile:'nearest rank, ms; per-round gates; visualP95 uses the first rAF callback after the actual Canvas write as the next display opportunity proxy, not physical presentation',
  omissions:['physical keyboard transport, physical display/scanout and audible output not measured','Booth-day check: use a recording rig for physical input, display, and headphone latency','canvas reset compares rendered first frame, not hidden FX allocations'],
  heap:'CDP collectGarbage then getHeapUsage.usedSize; same results phase, after per-round samples released'},staleResets:0,resetFailures:0,activityFailures:0};
const error=x=>{report.errors++;if(report.errorExamples.length<12)report.errorExamples.push({at:now(),message:String(x)});};
await (async()=>{
  let browser, intentionalClose=false;
  const fail=e=>{error(e.stack||e);report.status='error';};
  try {
    const origin='http://127.0.0.1:49152', assets={};report.sha256={};
    for(const [f,type] of Object.entries({'index.html':'text/html','styles.css':'text/css','engine.js':'application/javascript','game.js':'application/javascript'})){
      const body=fs.readFileSync(path.join(root,f));assets['/'+f]={body,contentType:type};report.sha256[f]=sha(body);
    }
    report.sha256.runner=sha(fs.readFileSync(__filename));report.playwright=require('playwright/package.json').version;
    browser=await chromium.launch({channel:'chrome',headless:!headed,args:report.config.args,ignoreDefaultArgs:headed?noThrottleOverrides:undefined});
    browser.on('disconnected',()=>{if(!intentionalClose)error('browser disconnected');});
    report.chrome=browser.version();const ctx=await browser.newContext({viewport:report.config.viewport,...(!headed&&{deviceScaleFactor:1}),serviceWorkers:'block'});
    await ctx.route('**/*',route=>{const url=new URL(route.request().url());const a=url.origin===origin&&assets[url.pathname];if(a)return route.fulfill(a);error('unexpected request '+url.href);return route.abort();});
    await ctx.addInitScript(install,{compareCanvas:mode!=='performance'});
    const page=await ctx.newPage();page.on('pageerror',error);page.on('crash',()=>{report.crashes++;error('page crashed');});
    page.on('console',m=>{if(m.type()==='error')error(m.text());});
    await page.goto(origin+'/index.html');const cdp=await ctx.newCDPSession(page);
    const foreground=headed?await foregroundChrome(browser,page,cdp):null;
    if(headed)report.window=foreground.window;
    report.ua=await page.evaluate(()=>navigator.userAgent); report.product=await cdp.send('Browser.getVersion');
    const heap=async round=>{await cdp.send('HeapProfiler.collectGarbage');return {round,phase:'results',at:now(),...await cdp.send('Runtime.getHeapUsage')};};
    async function start(id){await page.locator('#'+id).focus();await page.keyboard.press('Enter');const z=await page.evaluate(()=>window.__m2.reset());
      if(!z?.trusted||z.phase!=='playing'||z.button!==id||z.roundDurationMs!==90000)throw Error('native transition failed: '+JSON.stringify(z));
      if(z.score!==0||z.combo!==0||z.best!==0||z.inputs!==0||z.canvasMatchesFirst===false||z.shake||
        (z.feel&&(z.feel.grade!==null||z.feel.freezeRemainingMs!==0)))report.staleResets++;
      if(endurance&&!z.feel)throw Error('FX reset state unavailable; cannot certify endurance');
      if(z.enterToStartedMs>2000)report.resetFailures++;return z;
    }
    const t0=performance.now();report.playStartedAt=now();let reset=await start('start-button');
    for(let n=1;;n++){
      const startedAt=now(), before=performance.now(), startFocus=headed?await foreground.sample():null;await page.evaluate(()=>window.__m2.start());
      const remaining=Math.max(0,targetMs-(performance.now()-t0));
      try{await page.locator('#results-content').waitFor({state:'visible',timeout:smoke?Math.max(1,Math.min(100000,remaining)):100000});}
      catch(e){if(!smoke||performance.now()-t0<targetMs-50||e.name!=='TimeoutError')return fail(e);}
      const data=await page.evaluate(()=>window.__m2.take());const full=data.phase==='results';
      const row={round:n,startedAt,endedAt:now(),wallMs:performance.now()-before,reset,full,phase:data.phase,gameMs:data.elapsedMs,score:data.score,bestCombo:data.best,
        planned:data.planned,dispatched:data.inputs.length,recorded:data.recorded,invalidProbes:data.invalid,frame:stats(data.frames),missing:{},metrics:{},grades:{},comboTiers:{}};
      if(headed){row.focus={start:startFocus,end:await foreground.sample()};row.medianRafHz=row.frame.p50?1000/row.frame.p50:null;}
      for(const i of data.inputs){if(i.grade)row.grades[i.grade]=(row.grades[i.grade]||0)+1;if(i.comboTier!=null)row.comboTiers[i.comboTier]=(row.comboTiers[i.comboTier]||0)+1;}
      for(const key of ['judge','visual','audio','nextRaf']){const a=data.inputs.map(i=>i[key]).filter(Number.isFinite);row.metrics[key]=stats(a);row.missing[key]=row.dispatched-a.length;}
      row.gates={};for(const [k,v] of Object.entries({frameP95:row.frame.p95,frameP99:row.frame.p99,judgeP95:row.metrics.judge.p95,visualP95:row.metrics.nextRaf.p95,audioP95:row.metrics.audio.p95})){
        row.gates[k]=v!==null&&v<=limits[k]+1e-8;
      }
      row.coverageOK=row.dispatched>0&&row.invalidProbes===0&&Object.values(row.missing).every(v=>v===0)&&(!headed||Object.values(row.focus).every(f=>f.visible&&f.focused&&f.nativeFrontmost));
      row.activityOK=row.recorded===row.dispatched&&row.score>0&&row.bestCombo>0&&(!full||row.planned===row.dispatched);
      if(!row.activityOK)report.activityFailures++;
      if(!smoke && (!full || data.elapsedMs<90000 || row.wallMs<88000))return fail(Error('incomplete real round'));
      report.rounds.push(row);report.wallMs=performance.now()-t0;
      const done=mode==='performance'?n===3:report.wallMs>=targetMs;
      if(full&&mode!=='performance'){
        if(n===report.config.warmupRound)report.heapBaseline=await heap(n);
        if(done&&report.heapBaseline&&n>report.heapBaseline.round){report.heapFinal=await heap(n);report.heapGrowthPct=100*(report.heapFinal.usedSize/report.heapBaseline.usedSize-1);}
      }
      if(full && (!done||mode!=='performance')){reset=await start('next-button');row.nextReset=reset;}
      atomic(progress,report);if(done)break;
    }
    const healthy=!report.errors&&!report.crashes&&!report.staleResets&&!report.resetFailures&&!report.activityFailures;
    report.status=smoke?(healthy?'smoke-exercised':'smoke-failed'):(healthy&&(endurance?(report.wallMs>=targetMs&&Number.isFinite(report.heapGrowthPct)&&report.heapGrowthPct<=10):report.rounds.every(r=>r.coverageOK&&Object.values(r.gates).every(Boolean)))?'passed':'failed');
  }catch(e){fail(e);}finally{
    intentionalClose=true;if(browser)await browser.close().catch(error);report.endedAt=now();if(report.errors && ['passed','smoke-exercised'].includes(report.status))report.status='error';atomic(out,report);atomic(progress,report);
    console.log(JSON.stringify({mode,status:report.status,out,progress,rounds:report.rounds.length,errors:report.errorExamples}));if(!['passed','smoke-exercised'].includes(report.status))process.exitCode=1;
  }
})();
}

// Playwright supplies these defaults unless explicitly removed; keep real foreground policy.
const noThrottleOverrides=['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-features=CalculateNativeWinOcclusion'];
const samplePage=()=>({visible:document.visibilityState==='visible',visibilityState:document.visibilityState,focused:document.hasFocus(),inner:[innerWidth,innerHeight],outer:[outerWidth,outerHeight],position:[screenX,screenY],screen:[screen.width,screen.height],dpr:devicePixelRatio});
/** @returns {import('../types').NativeAppFocusSample} */
function macApp(pid,activate=false){return JSON.parse(execFileSync('/usr/bin/osascript',['-l','JavaScript','-e',`ObjC.import('AppKit'); const a=$.NSRunningApplication.runningApplicationWithProcessIdentifier(${Number(pid)}); if(${activate}) a.activateWithOptions(2); const f=$.NSWorkspace.sharedWorkspace.frontmostApplication; JSON.stringify({nativeFrontmost:Number(f.processIdentifier)===${Number(pid)},pid:${Number(pid)}});`],{encoding:'utf8',timeout:5000}));}
async function foregroundChrome(browser,page,session){
 const global=await browser.newBrowserCDPSession();
 const pid=(await global.send('SystemInfo.getProcessInfo')).processInfo.find(p=>p.type==='browser')?.id;
 if(!Number.isSafeInteger(pid))throw Error('Chrome browser PID unavailable');
 const {windowId}=await session.send('Browser.getWindowForTarget');
 await session.send('Browser.setWindowBounds',{windowId,bounds:{left:120,top:85,width:1280,height:720}});
 macApp(pid,true);await page.bringToFront();
 const sample=async()=>({...await page.evaluate(samplePage),...macApp(pid)});
 const window=await sample();if(!window.visible||!window.focused||!window.nativeFrontmost)throw Error('Chrome not frontmost: '+JSON.stringify(window));
 return {window,sample};
}
module.exports={install,noThrottleOverrides,foregroundChrome,samplePage,stats,limits};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
