'use strict';
const { argv } = require('node:process');
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), {createHash}=require('node:crypto');
const { chromium }=require('playwright'), n=require('./noise.cjs');
// The UMD factory exports the same API in Node and the browser.
const engine = /** @type {import('../types').GameEngineApi} */ (/** @type {unknown} */ (require('../../engine.js')));
const {makeFixtures,createServer,renderSpec,renderSource,floatsFromBase64}=require('./render.cjs');
const root=path.resolve(__dirname,'../..'), src=fs.readFileSync(process.argv.find(x=>x.startsWith('--source='))?.slice(9)??path.join(root,'game.js'),'utf8');
const announcerDir=process.argv.find(x=>x.startsWith('--announcer-dir='))?.slice(16)??path.join(root,'assets/announcer');
const hash=b=>createHash('sha256').update(b).digest('hex');
/**
 * @param {number} time
 * @param {{lane: number, decoy: boolean}} target
 * @param {boolean | 'tick'} judgement
 * @returns {import('./render.cjs').PreviewCueEvent}
 */
const cue=(time,target,judgement)=>({type:'cue',time,target:{lane:target.lane,decoy:target.decoy},judgement});
/** @returns {import('./render.cjs').PreviewVoiceEvent} */
const voice=(time,clip)=>({type:'voice',time,clip});
const m6=argv.some(value=>value==='--m6'),m4h=m6||argv.some(value=>value==='--m4h'), seed=m4h?0x4e50554c:0x4c0ffee, state=engine.createEngine(seed).state();
/** @param {import('../types').EngineState} s */
function indexedCues(s){
 return s.targets.flatMap(t=>[
  {...cue((t.time-s.leadTimeMs)/1000,t,false),id:t.id},
  {...cue((t.time-600)/1000,t,'tick'),id:t.id},
  {...cue(t.time/1000,t,true),id:t.id},
 ]).sort((a,b)=>a.time-b.time).map((c,i)=>({...c,target:{...c.target,id:c.id},beatIndex:i}));
}
/** @returns {import('./render.cjs').PreviewEvent[]} */
function roundEvents(first,last,offset){
 if(m4h)return [...indexedCues(state).filter(x=>x.time>=first&&x.time<last).map(x=>({...x,time:x.time-first+offset})),...state.targets.filter(t=>!t.decoy&&t.time/1000>=first&&t.time/1000<last).map(t=>({type:'result',time:t.time/1000-first+offset+.012,lane:t.lane,grade:t.lane===1?'hit':'perfect',id:t.id}))];
 /** @type {import('./render.cjs').PreviewEvent[]} */
 const events=[];
 for(const t of state.targets){
  const judge=t.time/1000;
  for(const [time,kind] of [[judge-state.leadTimeMs/1000,false],[judge-.6,'tick'],[judge,true]])if(time>=first&&time<last)events.push(cue(time-first+offset,t,kind));
  if(!t.decoy&&judge>=first&&judge<last)events.push({type:'result',time:judge-first+offset+.012,lane:t.lane,grade:t.lane===1?'hit':'perfect',id:t.id});
 }
 return events;
}
async function main(){
 const out=path.resolve(process.argv[2]||'');a.ok(process.argv[2],'specify output root');
 const m4g=m4h||argv.some(value=>value==='--m4g'),label=m6?'m6':m4h?'m4h':m4g?'m4g':'m4f';
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  const fixtures=makeFixtures(engine);
  // Archived M4f calls the single clip directly. Missing modern assets must fail.
  const legacyCountdown=!m4g && src.includes("playBoothVoice('countdown',");
  const words=['three','two','one','go'];
  if(!legacyCountdown){
   if(m4g&&!m6)fixtures.splice(0,6);
   const roundFixture=fixtures.at(-1);
   if(!roundFixture || typeof roundFixture.roundSeed !== 'number') throw new Error('Missing deterministic round fixture');
   if(m4g)roundFixture.beat=true;
   if(m6)for(const f of fixtures.slice(0,-1)){let beatIndex=0;f.beat=true;f.events=f.events.map(e=>e.type==='cue'?{...e,beatIndex:beatIndex++}:e);}
   let goSeconds=.423401;
   if(m6||!m4g){
    const probe=await createServer(src,announcerDir);
    try{const p=await browser.newPage();try{await p.goto(probe.url);goSeconds=await p.evaluate(async()=>{const a=new OfflineAudioContext(1,24000,24000);const r=await fetch('/assets/announcer/go.mp3');if(!r.ok)throw Error('Go asset unavailable');return (await a.decodeAudioData(await r.arrayBuffer())).duration;});}finally{await p.close();}}
    finally{await new Promise(resolve=>probe.server.close(resolve));}
    a.ok(goSeconds>0&&goSeconds<=.6);
   }
   const clock=.6, offset=m4h ? .04+3*clock+goSeconds+(m6 ? .65 : .6)-(state.targets[0].time-state.leadTimeMs)/1000 : 3;
   const firstWord=m4g ? .04 : offset+(state.targets[0].time-state.leadTimeMs)/1000-.65-goSeconds-3*clock;
   const count=words.flatMap((word,index)=>{
    const time=firstWord+index*clock;
    /** @type {import('./render.cjs').PreviewCountBeatEvent} */
    const beat={type:'count-beat',time,...(m4h||!m4g?{beatIndex:index}:{})};
    return [beat,voice(time,word)];
   });
   if(m4h){const full=indexedCues(engine.createEngine(roundFixture.roundSeed).state());roundFixture.events=roundFixture.events.map(e=>e.type==='cue'?full.find(x=>Math.abs(x.time-e.time)<1e-8&&x.judgement===e.judgement&&x.target.lane===e.target.lane&&x.target.decoy===e.target.decoy)??e:e);a.ok(roundFixture.events.filter(e=>e.type==='cue').every(e=>Number.isInteger(e.beatIndex)));}
   fixtures.push({name:'08-countdown-first-10s',title:'Four countdown beats then the first ten clock seconds',duration:offset+10,beat:true,roundSeed:seed,events:[...count,...roundEvents(0,10,offset)]});
  } else {
   fixtures.push({name:'08-countdown-first-10s',title:'Opt-in countdown then the first ten clock seconds with beat',duration:11.6,beat:true,roundSeed:seed,events:[voice(.04,'countdown'),...roundEvents(0,10,1.55)]});
  }
  fixtures.push({name:'09-last-10s-results-record',title:'Last ten clock seconds with beat, then Time and New record on a record run',duration:12,beat:true,roundSeed:seed,events:[...roundEvents(80,90,0),voice(10.15,'time'),voice(10.86,'record')]});
  const result=await renderSource(browser,src,label,out,fixtures,false,announcerDir); a.equal(result.waves.length,m6?9:m4g?3:9);
  for(const w of result.waves){a.equal(w.prerenderSamplesAtOrAbove1,0);a.ok(w.prerenderFloatPeakDbfs<=-1);a.equal(hash(fs.readFileSync(path.join(out,w.file))),w.sha256);}
  const server=await createServer(src,announcerDir);
  let p;
  try{
   p=await browser.newPage();await p.goto(new URL('?music=on',server.url).href);
   const duck=[];
   for(const stage of [false,'tick',true]){
    const r=await renderSpec(p,{events:[cue(.02,{lane:1,decoy:false},stage)],beat:true,duckTelemetry:true},n.rate,n.frames);
    a.equal(r.beatTelemetry.length,1);
    const t=r.beatTelemetry[0], min=Math.min(...t.commands.map(k=>k.value)),attenuationDb=-20*Math.log10(min);
    a.ok(attenuationDb>=6); if(m4g)a.ok(Math.abs(attenuationDb-8)<.05);const points=t.commands.filter(c=>c.value===min);a.equal(points.length,2);
    const heldMs=(points[1].time-points[0].time)*1000; a.ok(Math.abs(heldMs-(stage===true?120:stage==='tick'?30:50))<1e-6);
    duck.push({stage,attenuationDb,heldMs});
   }
   let snare=null;
   if(m4h){
    const events=Array.from({length:8},(_,beatIndex)=>({...cue(.05+.18*beatIndex,{lane:1,decoy:false},false),beatIndex}));
    const r=await renderSpec(p,{events,beat:true,duckTelemetry:true},n.rate,Math.ceil(1.55*n.rate));
    const gain=(actions,base)=>20*Math.log10(Math.max(...actions.map(x=>x.value))/base);
    a.equal(r.beatTelemetry.length,8);
    snare=r.beatTelemetry.map((t,i)=>{const kickDeltaDb=gain(t.kickGain,.024*10**(3/20)),hatDeltaDb=gain(t.hatGain,.008*10**(3/20));a.ok(Math.abs(kickDeltaDb-2)<.001&&Math.abs(hatDeltaDb-2)<.001);a.equal(t.snare,i%4===3);const cutoffHz=t.snareCutoff[t.snareCutoff.length-1]?.value??null;if(t.snare){a.equal(t.snareFilter,'highpass');a.ok(cutoffHz>=1800);a.ok(Math.max(...t.snareGain.map(x=>x.value))>.0001);}return {beat:i+1,snare:t.snare,cutoffHz,kickDeltaDb,hatDeltaDb};});
   }
   let fill=null;
   if(m6){const actions=await renderSpec(p,{events:[14,15,16,31].map((beatIndex,i)=>({...cue(.06+i*.55,{lane:1,decoy:false},false),beatIndex})),beat:true,duckTelemetry:true},n.rate,2*n.rate+6000);a.equal(actions.beatTelemetry.length,4);fill=actions.beatTelemetry.map((x,i)=>({beat:[15,16,17,32][i],actualOffsetsMs:x.fillOffsetsMs}));for(const x of fill){a.equal(x.actualOffsetsMs.length,x.beat%16?0:4);x.actualOffsetsMs.forEach((ms,i)=>a.ok(Math.abs(ms-i*150)<.001));}}
   const clips={off:[],on:[]};
   for(let lane=0;lane<3;lane++)for(const decoy of [false,true])for(const stage of [false,true]){
    const e={...cue(.012,{lane,decoy},stage),...(m4h?{beatIndex:m6?15:3}:{})};
    for(const key of ['off','on']){
     const r=await renderSpec(p,{events:[e],beat:key==='on'},n.rate,n.frames,true);
     clips[key].push(floatsFromBase64(r.float32,n.frames));
    }
   }
   const mixedClips=clips.on.reduce((sum,clip,i)=>sum + Number(clip.some((ch,c)=>ch.some((x,j)=>Math.abs(x-clips.off[i][c][j])>1e-6))),0);
   a.equal(mixedClips,clips.off.length,'Every music-on isolated cue must include a rendered production beat, not a no-op');
   const off=n.runNoise(clips.off,hash(src),browser.version(),clips.off),on=n.runNoise(clips.on,hash(src),browser.version(),clips.off);
   const pair=off.results.map((r,i)=>({snrDb:r.snrDb,trials:r.trials,off:r.jointAccuracy,on:on.results[i].jointAccuracy,dropPp:100*(r.jointAccuracy-on.results[i].jointAccuracy)}));
   const evidence={...result,duck,...(m4h?{snare}:{}),...(m6?{fill}:{}),beatNoise:{paired:pair,gate:pair.every(x=>m4g?Math.abs(x.dropPp)<=1:x.dropPp<1),limitPp:1,inclusive:m4g,mixedClips,method:'Same cue-only templates and noise energy for both versions, aligned synthetic stereo classification; actual production cue and beat graphs offline, not human recognition or physical playback.'+(m6?' Music-on samples use the fourth-bar beat, including its concurrent snare and fill onset.':m4h?' All music-on samples include a fourth-beat snare.':'')},voices:{sampleMode:'Offline montage of actual MP3 assets at representative sequence boundaries, not runtime timing trace.',hashes:Object.fromEntries([...(legacyCountdown?['countdown']:words),'time','record'].map(v=>[v,hash(fs.readFileSync(path.join(announcerDir,v+'.mp3')))]))}};
   fs.writeFileSync(path.join(out,label,'manifest.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({WAV:result.waves.length,maxPeakDbFS:Math.max(...result.waves.map(x=>x.prerenderFloatPeakDbfs)),noise:evidence.beatNoise}));
   if(m4h)a.ok(evidence.beatNoise.gate,'Music-on classification differs by over 1 percentage point');
  } finally{
   try{await p?.close();}finally{await new Promise(resolve=>server.server.close(resolve));}
  }
 } finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
