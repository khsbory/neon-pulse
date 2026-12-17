// Native Safari fallback: run the shared test in the actual Safari app over loopback.
// No Developer setting or global audio change. Leaves only a task-owned results tab.
const fs=require('node:fs'); const http=require('node:http');
const {randomBytes}=require('node:crypto');const {execFile}=require('node:child_process');
const path=require('node:path');const scenario=require('./scenario.cjs');
const project=path.resolve(__dirname,'..');const nonce=randomBytes(12).toString('hex');
const files={'/engine.js':'text/javascript','/game.js':'text/javascript','/styles.css':'text/css'};
const app=fs.readFileSync(path.join(project,'index.html'),'utf8');
const opts=process.env.SAFARI_REALTIME==='1';
const script=`
let errors=[]; addEventListener('error',e=>errors.push(e.message));
for(const C of new Set([window.AudioContext,window.webkitAudioContext].filter(Boolean))){
 const p=C.prototype; const getter=Object.getOwnPropertyDescriptor(p,'destination')||Object.getOwnPropertyDescriptor(Object.getPrototypeOf(p),'destination');
 if(getter&&getter.get) Object.defineProperty(p,'destination',{get(){if(!this.__qaSilent){this.__qaSilent=this.createGain();this.__qaSilent.gain.value=0;this.__qaSilent.connect(getter.get.call(this));}return this.__qaSilent;},configurable:true});
}
const startTest=async()=>{let value;
 try {
  if(location.hash==='#persist') {if(!window.__game.getState().leaderboard.length) throw Error('local standings did not persist');value={persist:true};}
  else {
   if(${opts}&&location.hash!=='#scenario'){
    (document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
    const t=Date.now();
    while(window.__game.getState().phase!=='results'&&Date.now()-t<105000) await new Promise(r=>setTimeout(r,250));
    const ms=Date.now()-t;if(window.__game.getState().phase!=='results'||ms<88000||ms>105000) throw Error('Actual 90-second frame-loop failed: '+ms);
    await fetch('/${nonce}/wall',{method:'POST',body:JSON.stringify({realtimeWallMs:ms})});
    localStorage.clear();location.hash='#scenario';location.reload();return;
   }
   value=await (${scenario.toString()})();
  }
 } catch(e){value={error:e.message};}
 await fetch('/${nonce}/result',{method:'POST',body:JSON.stringify({value,errors})});
 if(!value.error&&!value.persist&&!errors.length){location.hash='#persist';location.reload();}
}; addEventListener('load',startTest);`;
let base=null, report=null, wall=null;
const server=http.createServer((req,res)=>{
 const finish=(status,type,body)=>{res.writeHead(status,{'content-type':type,'cache-control':'no-store'});res.end(body);};
 if(req.method==='POST'&&(req.url===`/${nonce}/result`||req.url===`/${nonce}/wall`)){
  let data='';req.on('data',b=>{data+=b;if(data.length>8192)req.destroy();});req.on('end',()=>{
   let x;try{x=JSON.parse(data);}catch{return finish(400,'text/plain','invalid');}
   finish(200,'text/plain','ok');if(req.url.endsWith('/wall')){wall=x;return;}
   if(x.value?.persist&&!x.errors.length&&report){console.log(JSON.stringify({userAgent:req.headers['user-agent'],...wall,...report,persistence:true}));end(0);}
   else if(x.value?.error||x.errors.length){console.error(JSON.stringify(x));end(1);}else report=x.value;
  });return;
 }
 if(req.method==='GET'&&req.url===`/${nonce}`) return finish(200,'text/html',app.replace(/<head[^>]*>/i,x=>x+`<base href="/"><script>${script}</script>`));
 if(req.method==='GET'&&files[req.url])return finish(200,files[req.url],fs.readFileSync(path.join(project,req.url.slice(1))));
 finish(404,'text/plain','Not found');
});
let timer;function end(code){clearTimeout(timer);server.close(()=>process.exitCode=code);server.closeAllConnections();}
server.listen(0,'127.0.0.1',()=>{base=`http://127.0.0.1:${server.address().port}/${nonce}`; execFile('/usr/bin/open',['-g','-a','/Applications/Safari.app',base],err=>{if(err){console.error(err.message);end(1);}});timer=setTimeout(()=>{console.error('Native Safari test callback timed out');end(1);},opts?125000:25000);});
