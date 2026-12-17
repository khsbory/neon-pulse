const assert=require('node:assert/strict');
const scenario=require('./scenario.cjs');
const {chromium,webkit}=require('playwright');
(async()=>{
 const url=process.env.GAME_URL||'http://127.0.0.1:48704/';
 const browser=await (process.env.PW_ENGINE==='webkit'?webkit.launch():chromium.launch({channel:'chrome',args:['--mute-audio']}));
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   const starts=[];window.__m1Oscillators=starts;
   const scheduled=new WeakMap();const set=AudioParam.prototype.setValueAtTime;
   AudioParam.prototype.setValueAtTime=function(value,time){scheduled.set(this,value);return set.call(this,value,time);};
   const start=OscillatorNode.prototype.start;OscillatorNode.prototype.start=function(...a){starts.push({type:this.type,pitch:scheduled.get(this.frequency)||this.frequency.value});return start.apply(this,a);};
   for(const C of new Set([window.AudioContext,window.webkitAudioContext].filter(Boolean))){
    const p=C.prototype; const getter=Object.getOwnPropertyDescriptor(p,'destination')||Object.getOwnPropertyDescriptor(Object.getPrototypeOf(p),'destination');
    if(getter?.get) Object.defineProperty(p,'destination',{get(){if(!this.__qaSilent){this.__qaSilent=this.createGain();this.__qaSilent.gain.value=0;this.__qaSilent.connect(getter.get.call(this));}return this.__qaSilent;},configurable:true});
   }
  });
  const r=await page.goto(url);if(!url.startsWith('file:')) assert.equal(r.status(),200,'game home should return HTTP 200');
  await page.waitForFunction(()=>!!window.__game,undefined,{timeout:2500});
  // A genuine trusted input smoke before the deterministic full-run scenario.
  const sound=page.locator('#sound-button');await sound.focus();await page.keyboard.press('Space');
  assert.equal(await sound.getAttribute('aria-pressed'),'false','keyboard sound toggle should work without starting game');
  assert.equal(await page.evaluate(()=>window.__game.getState().phase),'ready');
  await page.keyboard.press('Space');assert.equal(await sound.getAttribute('aria-pressed'),'true');
  await page.locator('#start-button').focus();
  await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>window.__game.getState().phase),'playing');
  const defaultTargets=await page.evaluate(()=>window.__game.getState().targets);
  if(process.env.PW_REALTIME==='1') {
   const t=Date.now();await page.waitForFunction(()=>window.__game.getState().phase==='results',undefined,{timeout:96000});
   const ms=Date.now()-t;assert.ok(ms>=89000&&ms<=95000,`${ms}ms actual animation-driven run`);
   const sounds=await page.evaluate(()=>window.__m1Oscillators);
   const types=[...new Set(sounds.map(x=>x.type))];const pitches=[...new Set(sounds.map(x=>x.pitch))];
   assert.ok(sounds.length>=defaultTargets.length*1.8,'both preview and judgment audio cues must be scheduled');
   assert.ok(types.length>=2&&pitches.length>=3,'decoy waveform and distinct lane frequencies must be present');
   await page.locator('#next-button').focus();await page.keyboard.press('Enter');
   assert.equal(await page.evaluate(()=>window.__game.getState().phase),'playing','trusted keyboard activation on focused Next player must restart');
   console.log(JSON.stringify({realtimeWallMs:ms,oscillatorStarts:sounds.length,types,pitches}));
  }
  await page.reload();await page.keyboard.press('Space');
  assert.deepEqual(await page.evaluate(()=>window.__game.getState().targets),defaultTargets,'default rounds must share a fixed seed');
  await page.reload();
  if(process.env.PW_REALTIME==='1') await page.evaluate(()=>localStorage.clear());
  console.log(JSON.stringify({browser:browser.version(),...await page.evaluate(scenario)}));
  await page.reload();assert.ok(await page.evaluate(()=>window.__game.getState().leaderboard.length>0),'local standings must persist after reload');
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
