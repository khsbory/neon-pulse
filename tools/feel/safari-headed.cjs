#!/usr/bin/env node
'use strict';
// Native Safari through a task-owned tab and a loopback-only QA page.
const { byteView } = require('../bytes.cjs');
const fs=require('node:fs'), http=require('node:http'), path=require('node:path');
const {randomFillSync,createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {install,samplePage,stats,limits}=require('./chrome.cjs');
const nonceBytes=Buffer.alloc(16);
randomFillSync(nonceBytes);
const root=path.resolve(__dirname,'../..'), nonce=nonceBytes.toString('hex');
const title=`Neon Pulse M2 Safari QA ${nonce.slice(0,8)}`;
const assets={}, sha256={};
for(const [f,type] of Object.entries({'index.html':'text/html','game.js':'application/javascript','engine.js':'application/javascript','styles.css':'text/css'})){
 const body=fs.readFileSync(path.join(root,f));assets['/'+f]={body,type};sha256[f]=createHash('sha256').update(byteView(body)).digest('hex');
}
/** @returns {Pick<import('../types').NativeAppFocusSample, 'nativeFrontmost'>} */
const state=()=>JSON.parse(execFileSync('/usr/bin/osascript',['-l','JavaScript','-e',`ObjC.import('AppKit'); const a=$.NSWorkspace.sharedWorkspace.frontmostApplication; JSON.stringify({nativeFrontmost:ObjC.unwrap(a.bundleIdentifier)==='com.apple.Safari'});`],{encoding:'utf8',timeout:5000}));

const script=`(${install.toString()})({compareCanvas:false});
const snap=${samplePage.toString()};
const send=(kind,value)=>fetch('/${nonce}/'+kind,{method:'POST',body:JSON.stringify(value)});
const errors=[];addEventListener('error',e=>errors.push(e.message));
addEventListener('load',async()=>{
 try {
  const deadline=Date.now()+12000;
  while((!document.hasFocus()||document.visibilityState!=='visible')&&Date.now()<deadline) await new Promise(r=>setTimeout(r,100));
  const start=snap();if(!(await send('start',start)).ok)throw Error('Safari window preflight failed');
  if(!start.visible||!start.focused)throw Error('DOM focus unavailable');
  // Safari has no Chrome mute flag; turn off game sound before any AudioContext is created.
  const sound=document.querySelector('#sound-button');if(sound.getAttribute('aria-pressed')==='true')sound.click();
  if(sound.getAttribute('aria-pressed')!=='false')throw Error('Could not mute game');
  document.querySelector('#start-button').click();
  const t=performance.now();window.__m2.start();
  await new Promise(function (resolve,reject) {
   function tick() {
    if(!document.querySelector('#results-content').hidden)resolve();
    else if(performance.now()-t>105000)reject(Error('Round timed out'));
    else requestAnimationFrame(tick);
   }
   requestAnimationFrame(tick);
  });
  const wallMs=performance.now()-t, end=snap();const data=window.__m2.take();
  data.engineMs=window.__game.getState().time;
  await send('result',{start,end,wallMs,data,errors,mute:sound.getAttribute('aria-pressed')==='false'});
 }catch(e){await send('result',{error:e.message,errors});}
});`;
const probeHead = '<base href="/"><script>' + script + '</script>';
let timer, nativeStart, done=false;
const server=http.createServer(
 /**
  * @param {import('node:http').IncomingMessage} req
  * @param {import('node:http').ServerResponse} res
  */
 (req,res)=>{
 const reply=(code,type,body)=>{res.writeHead(code,{'content-type':type,'cache-control':'no-store'});res.end(body);};
 if(req.method==='GET'&&req.url===`/${nonce}`) return reply(200,'text/html',assets['/index.html'].body.toString().replace(/<title>[^<]*<\/title>/,`<title>${title}</title>`).replace(/<head[^>]*>/i,x=>x+probeHead));
 if(req.method==='GET'&&assets[req.url]&&req.url!=='/index.html'){const a=assets[req.url];return reply(200,a.type,a.body);}
 if(req.method==='POST'&&[`/${nonce}/start`,`/${nonce}/result`].includes(req.url)){
  let body='';req.on('data',b=>{body+=b;if(body.length>2000000)req.destroy();});req.on('end',()=>{try{
   const x=JSON.parse(body);
   if(req.url.endsWith('/start')){nativeStart=state();return reply(nativeStart.nativeFrontmost?200:409,'text/plain','focus check');}
   const nativeEnd=state();reply(200,'text/plain','ok');
   if(x.error){console.error(String(x.error));return end(1);}
   const {data}=x, frame=stats(data.frames), nextFrame=stats(data.inputs.map(i=>i.nextRaf).filter(Number.isFinite));
   /** @type {Record<'start' | 'end', {visible: boolean, focused: boolean, nativeFrontmost: boolean}>} */
   const focus={start:{...x.start,...nativeStart},end:{...x.end,...nativeEnd}};
   const valid=Object.values(focus).every(f=>f.visible&&f.focused&&f.nativeFrontmost)&&x.mute&&!x.errors.length&&!data.invalid&&data.recorded===data.planned&&nextFrame.n===data.planned&&data.phase==='results'&&data.engineMs===90000&&data.elapsedMs>=90000&&data.elapsedMs<=91000&&x.wallMs>=88000&&x.wallMs<=105000;
   const gates={frameP95:frame.p95<=limits.frameP95,frameP99:frame.p99<=limits.frameP99,nextFrameP95:nextFrame.p95<=limits.visualP95};
   const out={browser:'native Safari',ua:req.headers['user-agent'],headless:false,wallMs:x.wallMs,engineMs:data.engineMs,elapsedMs:data.elapsedMs,focus,muted:x.mute,sha256,valid,gates,pass:valid&&Object.values(gates).every(Boolean),frame,nextFrame,medianRafHz:1000/frame.p50,planned:data.planned,recorded:data.recorded,invalidProbes:data.invalid,errors:x.errors,method:'Synthetic start and lane events on live clock. Game sound disabled before the round; only visual timing measured.'};
   fs.writeFileSync(path.join(root,'evidence/feel/m2-headed-safari.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));end(valid?0:1);
  }catch(e){if(!res.headersSent)reply(500,'text/plain','measurement failed');console.error(e.message);end(1);}});return;
 }
 reply(404,'text/plain','Not found');
});
function end(code){if(done)return;done=true;clearTimeout(timer);server.close();server.closeAllConnections();process.exitCode=code;}
server.listen(0,'127.0.0.1',()=>{try{
 const url=`http://127.0.0.1:${server.address().port}/${nonce}`;
 execFileSync('/usr/bin/open',['-a','/Applications/Safari.app',url],{timeout:5000});
 timer=setTimeout(()=>{console.error('Safari measurement callback timed out');end(1);},130000);
}catch(e){console.error(e.message);end(1);}});
