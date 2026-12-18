// Run: NODE_PATH=<playwright node_modules> node tools/feel/m3-noise.cjs
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../..');
const hash = x => createHash('sha256').update(x).digest('hex');
const rate = 24000, frames = 4800, reps = 64, snrs = [12, 6, 0];
const labels = ['left-target','left-decoy','center-target','center-decoy','right-target','right-decoy'];
const matrix = n => Array.from({length:n}, () => Array(n).fill(0));
const sum = xs => xs.reduce((a,b) => a+b, 0);
const hits = m => sum(m.map((row,k) => row[k]));
function random(seed) {
  return () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };
}
// Each diffuse stereo scene has independently panned voiced babble and filtered hiss.
function crowd(seed) {
  const r = random(seed), pcm = [new Float64Array(frames),new Float64Array(frames)];
  for (let v=0; v<8; v++) {
    const f=90+160*r(), pan=r()*Math.PI/2, phase=2*Math.PI*r(), flutter=2+5*r();
    const left=Math.cos(pan), right=Math.sin(pan);
    for (let i=0; i<frames; i++) {
      const t=i/rate, p=phase+2*Math.PI*f*t+0.8*Math.sin(phase+2*Math.PI*flutter*t);
      const amp=0.55+0.45*Math.sin(phase+2*Math.PI*flutter*t);
      const voice=amp*(Math.sin(p)+0.65*Math.sin(2*p)+0.48*Math.sin(3*p)+0.33*Math.sin(5*p)+0.18*Math.sin(8*p));
      pcm[0][i]+=left*voice; pcm[1][i]+=right*voice;
    }
  }
  for (const ch of pcm) { let low=0; for(let i=0;i<frames;i++) { low=0.78*low+0.22*(2*r()-1); ch[i]+=1.5*low; } }
  return pcm;
}
function energy(pcm,a,b) { let e=0; for(const ch of pcm) for(let i=a;i<b;i++) e+=ch[i]*ch[i]; return e; }
// Fixed, phase-independent detector. Nothing but the observed stereo PCM enters here.
const bins=[330,440,554].map(f => [f,3*f].map(h => {
  const a=Math.round(rate*0.018), n=Math.round(rate*0.055);
  return Array.from({length:n},(_,j)=>{
    const w=0.5-0.5*Math.cos(2*Math.PI*j/(n-1)), angle=2*Math.PI*h*j/rate;
    return [a+j,w*Math.cos(angle),w*Math.sin(angle)];
  });
}));
function classify(pcm) {
  const mags=bins.map((pair,lane)=>pair.map(bin=>{
    let x=0,y=0;
    for(const [i,c,s] of bin){const v=lane===1?(pcm[0][i]+pcm[1][i])*Math.SQRT1_2:pcm[lane===0?0:1][i]; x+=v*c; y+=v*s;}
    return Math.hypot(x,y);
  }));
  const lane=mags.reduce((k,m,i)=>m[0]>mags[k][0]?i:k,0);
  return 2*lane+Number(mags[lane][1]>mags[lane][0]/18); // midpoint: sine 0 vs triangle 1/9
}
async function main(){
  const source=fs.readFileSync(path.join(root,'game.js'),'utf8');
  const matches=[...source.matchAll(/^ {2}function playCue\(target, atTime, judgement\) \{[\s\S]*?^ {2}}/gm)];
  assert.equal(matches.length,1,'expected one playCue declaration');
  const cue=matches[0][0];
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});
  const version=browser.version(); let renders;
  try {
    const page=await browser.newPage();
    // Test-only lexical injection; the production function and its graph are verbatim.
    await page.addScriptTag({content:`window.renderCue = async (target, at, judgement, frames, rate) => {
      const ctx=new OfflineAudioContext(2,frames,rate), soundOn=true;
      // Offline scheduling happens before startRendering. Adapt only the live-state guard.
      const audioContext=new Proxy(ctx,{get(obj,k){if(k==='state')return 'running';const v=obj[k];return typeof v==='function'?v.bind(obj):v;}});
      ${cue}
      playCue(target,at,judgement);
      const out=await ctx.startRendering(); return [0,1].map(c=>Array.from(out.getChannelData(c)));
    };`});
    renders=await page.evaluate(async ({frames,rate})=>{
      const renderCue = window.renderCue;
      if (!renderCue) throw new Error('offline cue instrumentation did not load');
      const clips=[];
      /** @type {import('../types').Lane[]} */
      const lanes = [0, 1, 2];
      for (const lane of lanes) for (const decoy of [false, true]) for (const judgement of [false, true]) {
        clips.push(await renderCue({lane,decoy},0.012,judgement,frames,rate));
      } return clips;
    },{frames,rate});
  } finally { await browser.close(); }
  const results=snrs.map(snrDb=>({snrDb,joint:matrix(6),lane:matrix(3),decoy:matrix(2),maxSnrErrorDb:0}));
  const cleanHashes=[];
  renders.forEach((clip,k)=>{
    const id=k>>1, a=Math.round(0.012*rate), b=a+Math.round((k%2?0.16:0.10)*rate);
    const e=energy(clip,a,b); assert(e>0 && Number.isFinite(e)); assert.equal(classify(clip),id);
    cleanHashes.push(hash(Buffer.concat(clip.map(ch=>Buffer.from(Float32Array.from(ch).buffer)))));
    for(let j=0;j<reps;j++) {
      // Balanced repeated measures: the same scenes at every class, duration and SNR.
      const noise=crowd(0x4d330000+j);
      for(const row of results) {
        const scale=Math.sqrt(e/energy(noise,a,b))*10**(-row.snrDb/20);
        const mix=clip.map((ch,c)=>Float32Array.from(ch,(v,i)=>v+scale*noise[c][i]));
        const residual=mix.map((ch,c)=>ch.map((v,i)=>v-clip[c][i]));
        const measured=10*Math.log10(e/energy(residual,a,b));
        row.maxSnrErrorDb=Math.max(row.maxSnrErrorDb,Math.abs(measured-row.snrDb));
        const out=classify(mix); row.joint[id][out]++; row.lane[id>>1][out>>1]++; row.decoy[id%2][out%2]++;
      }
    }
  });
  assert.equal(new Set(cleanHashes).size,12);
  for(const row of results){
    row.trials=12*reps; assert(row.maxSnrErrorDb<0.0001);
    for(const name of ['joint','lane','decoy']) { assert.equal(sum(row[name].flat()),row.trials); row[name+'Accuracy']=hits(row[name])/row.trials; }
    assert(row.joint.every(r=>sum(r)===2*reps));
  }
  const evidence={chrome:version,mode:'installed Chrome, headless, --mute-audio; OfflineAudioContext only',source:'game.js:playCue verbatim; test-only running-state facade',cueSha256:hash(cue),rate,frames,labels,axes:'rows actual, columns predicted; lane left/center/right; decoy target/decoy',sceneSeeds:{first:0x4d330000,count:reps},cleanHashes,renderOrder:'label order, non-judgement then judgement for each label; planar float32 SHA-256',method:'SNR = 10 log10(stereo signal energy / added noise energy), scheduled onset through oscillator stop. Eight synthetic panned harmonic voices plus independent filtered hiss. The same 64 scenes are paired across classes and SNRs. Fixed-onset isolated cue detector: windowed quadrature fundamental/third harmonic on expected pan projection. Labels used for generating clips and scoring only; classifier sees mixed PCM only.',limits:'Synthetic digital SNR only, not physical SPL, human recognition, real crowd recordings, continuous-stream onset detection or device playback.',results,gate:{snrDb:6,minJointAccuracy:0.95,passed:results[1].jointAccuracy>=0.95}};
  fs.writeFileSync(path.join(root,'evidence/feel/m3-noise.json'),JSON.stringify(evidence,null,2)+'\n');
  console.table(results.map(({snrDb,trials,laneAccuracy,decoyAccuracy,jointAccuracy})=>({snrDb,trials,laneAccuracy,decoyAccuracy,jointAccuracy})));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
