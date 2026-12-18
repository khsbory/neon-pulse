'use strict';
const a=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), {createHash}=require('node:crypto');
const { chromium }=require('playwright'), engine=require('../../engine.js'), n=require('./noise.cjs');
const {makeFixtures,createServer,renderSpec,renderSource,floatsFromBase64}=require('./render.cjs');
const root=path.resolve(__dirname,'../..'), src=fs.readFileSync(path.join(root,'game.js'),'utf8');
const hash=b=>createHash('sha256').update(b).digest('hex');
const cue=(time,target,judgement)=>({type:'cue',time,target:{lane:target.lane,decoy:target.decoy},judgement});
const voice=(time,clip)=>({type:'voice',time,clip});
const seed=0x4c0ffee, state=engine.createEngine(seed).state();
function roundEvents(first,last,offset){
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
 const m4g=process.argv.includes('--m4g'),label=m4g?'m4g':'m4f';
 const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
 try{
  const fixtures=makeFixtures(engine);
  if(m4g){
   fixtures.splice(0,6);
   fixtures[0].beat=true;
   const clock=.6, offset=3, words=['three','two','one','go'];
   const count=words.flatMap((word,index)=>[{type:'count-beat',time:.04+index*clock},voice(.04+index*clock,word)]);
   fixtures.push({name:'08-countdown-first-10s',title:'Four countdown beats then the first ten clock seconds',duration:offset+10,beat:true,roundSeed:seed,events:[...count,...roundEvents(0,10,offset)]});
  } else {
   fixtures.push({name:'08-countdown-first-10s',title:'Opt-in countdown then the first ten clock seconds with beat',duration:11.6,beat:true,roundSeed:seed,events:[voice(.04,'countdown'),...roundEvents(0,10,1.55)]});
  }
  fixtures.push({name:'09-last-10s-results-record',title:'Last ten clock seconds with beat, then Time and New record on a record run',duration:12,beat:true,roundSeed:seed,events:[...roundEvents(80,90,0),voice(10.15,'time'),voice(10.86,'record')]});
  const result=await renderSource(browser,src,label,out,fixtures,false); a.equal(result.waves.length,m4g?3:9);
  for(const w of result.waves){a.equal(w.prerenderSamplesAtOrAbove1,0);a.ok(w.prerenderFloatPeakDbfs<=-1);a.equal(hash(fs.readFileSync(path.join(out,w.file))),w.sha256);}
  const server=await createServer(src);
  try{
   const p=await browser.newPage();await p.goto(new URL('?music=on',server.url).href);
   const duck=[];
   for(const stage of [false,'tick',true]){
    const r=await renderSpec(p,{events:[cue(.02,{lane:1,decoy:false},stage)],beat:true,duckTelemetry:true},n.rate,n.frames);
    a.equal(r.beatTelemetry.length,1);
    const t=r.beatTelemetry[0], min=Math.min(...t.commands.map(k=>k.value)),attenuationDb=-20*Math.log10(min);
    a.ok(attenuationDb>=6); if(m4g)a.ok(Math.abs(attenuationDb-8)<.05);const points=t.commands.filter(c=>c.value===min);a.equal(points.length,2);
    const heldMs=(points[1].time-points[0].time)*1000; a.ok(Math.abs(heldMs-(stage===true?120:stage==='tick'?30:50))<1e-6);
    duck.push({stage,attenuationDb,heldMs});
   }
   const clips={off:[],on:[]};
   for(let lane=0;lane<3;lane++)for(const decoy of [false,true])for(const stage of [false,true]){
    const e=cue(.012,{lane,decoy},stage);
    for(const key of ['off','on']){
     const r=await renderSpec(p,{events:[e],beat:key==='on'},n.rate,n.frames,true);
     clips[key].push(floatsFromBase64(r.float32,n.frames));
    }
   }
   const mixedClips=clips.on.reduce((sum,clip,i)=>sum + Number(clip.some((ch,c)=>ch.some((x,j)=>Math.abs(x-clips.off[i][c][j])>1e-6))),0);
   a.equal(mixedClips,clips.off.length,'Every music-on isolated cue must include a rendered production beat, not a no-op');
   const off=n.runNoise(clips.off,hash(src),browser.version(),clips.off),on=n.runNoise(clips.on,hash(src),browser.version(),clips.off);
   const pair=off.results.map((r,i)=>({snrDb:r.snrDb,trials:r.trials,off:r.jointAccuracy,on:on.results[i].jointAccuracy,dropPp:100*(r.jointAccuracy-on.results[i].jointAccuracy)}));
   const evidence={...result,duck,beatNoise:{paired:pair,gate:pair.every(x=>m4g?Math.abs(x.dropPp)<=1:x.dropPp<1),limitPp:1,inclusive:m4g,mixedClips,method:'Same cue-only templates and noise energy for both versions, aligned synthetic stereo classification; actual production cue and beat graphs offline, not human recognition or physical playback.'},voices:{sampleMode:'Offline montage of actual MP3 assets at representative sequence boundaries, not runtime timing trace.',hashes:Object.fromEntries((m4g?['three','two','one','go','time','record']:['countdown','time','record']).map(v=>[v,hash(fs.readFileSync(path.join(root,'assets/announcer',v+'.mp3')))]))}};
   fs.writeFileSync(path.join(out,label,'manifest.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({WAV:result.waves.length,maxPeakDbFS:Math.max(...result.waves.map(x=>x.prerenderFloatPeakDbfs)),noise:evidence.beatNoise}));
  } finally{await new Promise(resolve=>server.server.close(resolve));}
 } finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
