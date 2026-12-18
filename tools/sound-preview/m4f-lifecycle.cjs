'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),{createServer}=require('./render.cjs');
const m4g=process.argv.includes('--m4g');
(async()=>{
 const rng=path.resolve(__dirname,'../..'),server=await createServer(fs.readFileSync(path.join(rng,'game.js'),'utf8'));
 try{const b=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  async function test(query,isVoice,recordRun,isMusic){
   const p=await b.newPage();const errors=[];p.on('pageerror',err=>errors.push(err.message));
   await p.addInitScript(()=>{
    window.m4fTrace=[];
    const add=(kind,detail,at=Date.now())=>window.m4fTrace.push({kind,detail,at});
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(...args){
      const clip=(this.currentSrc||this.src).split('/').pop();add('voice-start',clip);
      this.addEventListener('playing',()=>add('voice-playing',clip),{once:true,capture:true});
      this.addEventListener('ended',()=>add('voice-end',clip),{once:true,capture:true});
      return play.apply(this,args);
    };
    const scheduled=new WeakMap();const set=AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime=function(value,...args){scheduled.set(this,value);return set.call(this,value,...args);};
    const start=OscillatorNode.prototype.start;
    OscillatorNode.prototype.start=function(...args){const frequency=scheduled.get(this.frequency),at=Date.now()+Math.max(0,1000*((args[0]??this.context.currentTime)-this.context.currentTime));if(frequency===72&&window.m4fTrace.filter(x=>x.kind==='beat-kick').length<5)add('beat-kick',72,at);if(frequency!==72&&!window.m4fSawTone){window.m4fSawTone=true;add('first-tone',this.type,at);}return start.apply(this,args);};
    document.addEventListener('focusin',e=>{if(e.target.id==='next-button')add('results-focus','next-button');});
    document.addEventListener('DOMContentLoaded',()=>{const live=document.getElementById('game-announcer');new MutationObserver(()=>{if(/Score \d+\. Rank /.test(live.textContent))add('results-live',live.textContent);}).observe(live,{subtree:true,childList:true,characterData:true});});
    if(window.speechSynthesis){const speak=speechSynthesis.speak.bind(speechSynthesis);speechSynthesis.speak=function(utterance){add('instruction-speech','synthesis');return speak(utterance);};}
    const rawNow=performance.now.bind(performance),rawRaf=requestAnimationFrame.bind(window),rawCancel=cancelAnimationFrame.bind(window);
    let frozen=null,id=2e8;const frames=new Map();
    performance.now=()=>frozen===null?rawNow():frozen;
    window.requestAnimationFrame=fn=>{const key=++id;const entry={fn,native:null};frames.set(key,entry);if(frozen===null)entry.native=rawRaf(t=>{if(!frames.delete(key))return;fn(t);});return key;};
    window.cancelAnimationFrame=key=>{const entry=frames.get(key);if(!entry)return;frames.delete(key);if(entry.native!==null)rawCancel(entry.native);};
    window.m4fStep=(time)=>{
      const current=window.__game.getState().time||0;
      const now=frozen??rawNow();frozen=now+Math.max(0,time-current);
      const jobs=[...frames.values()];frames.clear();for(const {fn,native} of jobs){if(native!==null)rawCancel(native);fn(frozen);}
    };
   });
   await p.goto(new URL(query,server.url).href);
   await p.locator('#start-button').click();
   if(isVoice){const ready=await p.evaluate(()=>{const button=document.getElementById('hear-instructions-button');button.dispatchEvent(new MouseEvent('click',{bubbles:true}));return {disabled:button.disabled,phase:window.__game.getState().phase};});a.equal(ready.phase,'ready');a.equal(ready.disabled,true);}
   await p.waitForFunction(()=>window.m4fTrace.some(x=>x.kind==='first-tone'),null,{timeout:7500});
   await p.evaluate(async recordRun=>{
    const g=window.__game;
    // Freeze rAF after a genuine muted countdown and first cue. From here advance normal production frames, not hook clock mode.
    const ar=document.querySelector('#arena-wrap');
    const begin=g.getState().time;window.m4fStep(begin);
    await new Promise(resolve=>setTimeout(resolve,35));
    const targets=g.getState().targets.filter(t=>!t.decoy&&t.time>begin+100);
    if(recordRun)for(const t of targets){window.m4fStep(t.time);ar.dispatchEvent(new KeyboardEvent('keydown',{key:['j','k','l'][t.lane],bubbles:true}));}
    window.m4fStep(90150);
    if(g.getState().phase==='playing')window.m4fStep(90500);
   },recordRun);
   try { await p.waitForFunction(()=>window.m4fTrace.some(x=>x.kind==='results-focus')&&window.m4fTrace.some(x=>x.kind==='results-live'),null,{timeout:11000,polling:25}); }
   catch(error) { throw new Error(JSON.stringify(await p.evaluate(()=>({trace:window.m4fTrace,phase:window.__game.getState().phase,time:window.__game.getState().time,elapsed:window.__game.getState().elapsedMs}))),{cause:error}); }
   const {trace,score}=await p.evaluate(()=>({trace:window.m4fTrace,score:window.__game.getState().score}));
   a.deepEqual(errors,[]);a.ok(!trace.some(x=>x.kind==='instruction-speech'));const starts=trace.filter(x=>x.kind==='voice-start'),ends=trace.filter(x=>x.kind==='voice-end');
   if(isVoice){
    const words=m4g?['three.mp3','two.mp3','one.mp3','go.mp3']:['countdown.mp3'];
    a.deepEqual(starts.map(x=>x.detail),[...words,'time.mp3',...(recordRun?['record.mp3']:[])]);a.equal(ends.length,starts.length);
    const tone=trace.find(x=>x.kind==='first-tone'),ended=ends.find(x=>x.detail===words.at(-1));a.ok(ended&&tone.at-ended.at>=(m4g?600:0),JSON.stringify(trace));
    if(m4g){const kicks=trace.filter(x=>x.kind==='beat-kick'),playing=trace.filter(x=>x.kind==='voice-playing');a.deepEqual(playing.map(x=>x.detail),starts.map(x=>x.detail));for(let i=0;i<words.length;i++){
      a.ok(playing[i].at>= (ends[i-1]?.at??0),JSON.stringify(trace));
      if(i>0)a.ok(Math.abs((playing[i].at-playing[i-1].at)-600)<=85,JSON.stringify(trace));
      if(isMusic)a.ok(Math.abs(kicks[i].at-playing[i].at)<=85,JSON.stringify(trace));
    }}
    a.ok(trace.findLastIndex(x=>x.kind==='voice-end')<trace.findIndex(x=>x.kind==='results-focus'),JSON.stringify(trace));
   }
   else a.equal(starts.length,0);
   a.equal(trace.some(x=>x.kind==='beat-kick'),isMusic);
   a.ok(trace.findIndex(x=>x.kind==='results-live')>trace.findIndex(x=>x.kind==='results-focus'));
   a.equal(score>0,recordRun);await p.close();return {query,isVoice,isMusic,recordRun,score,trace};
  }
  const r=[];r.push(await test(m4g?'':'?voice=on&music=on',true,true,true));r.push(await test('?voice=on&music=off',true,false,false));r.push(await test('?voice=off&music=off',false,false,false));r.push(await test(m4g?'?voice=off':'',false,false,true));console.log(JSON.stringify(r,null,2));
 }finally{await b.close();}}finally{await new Promise(resolve=>server.server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
