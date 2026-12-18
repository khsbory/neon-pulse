const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');const origin='http://127.0.0.1:49233';
const screen=path.join(root,'evidence/screens/m3');fs.mkdirSync(screen,{recursive:true});
const testPage=(p,expr)=>p.evaluate(expr);
(async()=>{const b=await chromium.launch({channel:'chrome',headless:true,args:['--mute-audio']});try{
 const c=await b.newContext({viewport:{width:1280,height:720},deviceScaleFactor:1,serviceWorkers:'block'});const external=[];
 await c.route('**/*',r=>{const u=new URL(r.request().url());const f=u.pathname.slice(1);if(u.origin!==origin){external.push(u.origin);return r.abort();}if(!/^[\w.-]+\.(?:html|js|css)$/.test(f)||!fs.existsSync(path.join(root,f)))return r.abort();return r.fulfill({path:path.join(root,f)});});
 const p=await c.newPage(),board=await c.newPage();const failures=[];for(const tab of [p,board])tab.on('pageerror',e=>failures.push(e.message));
 await p.goto(origin+'/index.html');await board.goto(origin+'/leaderboard.html');await c.setOffline(true);
 assert.equal(await p.evaluate(()=>navigator.onLine),false);assert.equal(await board.evaluate(()=>navigator.onLine),false);
 assert.equal(await p.evaluate(()=>window.__game.getState().phase),'ready');
 await p.screenshot({path:path.join(screen,'start.png')});
 const play=async(i,shoot=false)=>{
  await p.evaluate(({i})=>{const g=window.__game;g.setSeed(24681357+i);const btn=document.querySelector(g.getState().phase==='results'?'#next-button':'#start-button');btn.click();}, {i});
  if(shoot){const both=await p.evaluate(()=>{const g=window.__game;const a=document.getElementById('arena-wrap');const key=k=>a.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));const results=[];for(const off of [false,true]){if(off)key('h'); const targets=g.getState().targets.slice(0,1);results.push({score:g.getState().score,targets,blackout:document.body.classList.contains('screen-blackout')});}key('h');return results;});assert.equal(both[0].blackout,false);assert.equal(both[1].blackout,true);assert.deepEqual(both[0].targets,both[1].targets);assert.equal(both[0].score,both[1].score);}
  await p.evaluate(({shoot})=>{const g=window.__game, keys=['ArrowLeft','ArrowDown','ArrowRight'];const input=t=>document.getElementById('arena-wrap').dispatchEvent(new KeyboardEvent('keydown',{key:keys[t.lane],bubbles:true,cancelable:true}));const targets=g.getState().targets.filter(x=>!x.decoy);const n=shoot?22:Math.min(12,1+g.getState().targets.length%11);for(const t of targets.slice(0,n)){g.advanceTo(t.time);input(t);}if(!shoot)g.advanceTo(90000);},{shoot});
  if(shoot){assert.ok(await p.evaluate(()=>window.__game.getState().combo>=20));await p.screenshot({path:path.join(screen,'play-high-combo.png')});await p.evaluate(()=>window.__game.advanceTo(90000));await p.screenshot({path:path.join(screen,'results.png')});}
  return p.evaluate(()=>window.__game.getState());
 };
 const row='tbody tr:has(td:not([colspan]))';
 await board.evaluate(sel=>{window.boardSeen=new Map();new MutationObserver(()=>{const n=document.querySelectorAll(sel).length;if(!window.boardSeen.has(n))window.boardSeen.set(n,Date.now());}).observe(document.querySelector('tbody'),{childList:true,subtree:true});},row);
 const first=await play(0,true);assert.equal(first.phase,'results');assert.equal(first.leaderboard.length,1);
 assert.ok(await p.locator('#timing-mae').isVisible());assert.ok(await p.locator('#decoy-inhibition').isVisible());
 const score=first.score;const lag=[];
 const rowCounts=()=>board.locator(row).count();
 const rows=()=>board.locator(row).allTextContents();
 await board.waitForFunction(s=>document.body.textContent.replace(/[,\s]/g,'').includes(String(s)),score,{timeout:1000});
 for(let i=1;i<100;i++){const t=Date.now();const s=await play(i);assert.equal(s.phase,'results');if(i<10){await board.waitForFunction(n=>window.boardSeen.has(n),i+1,{timeout:1000});lag.push(await board.evaluate(n=>window.boardSeen.get(n),i+1)-t);}}
 assert.ok(lag.every(x=>x>=0&&x<=1000));
 const st=await p.evaluate(()=>({state:window.__game.getState(),storage:Object.keys(localStorage).map(k=>[k,JSON.parse(localStorage.getItem(k))])}));
 const runs=st.storage.filter(([,v])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.hasOwn(v,'score'));
 const persisted=runs.length||st.state.storedRunCount;assert.equal(persisted,100,'100 unique committed game records');
 assert.equal(st.state.leaderboard.length,10);await board.waitForFunction(sel=>document.querySelectorAll(String(sel)).length===10,row,{timeout:1000});
 const before=await rows();assert.equal(await rowCounts(),10);
 await board.screenshot({path:path.join(screen,'leaderboard.png')});
 for(let i=0;i<20;i++){await board.keyboard.press(i%2?'Delete':'Shift+Backspace');assert.deepEqual(await rows(),before);}
 const t=performance.now();await board.keyboard.press('Shift+Delete');await board.waitForFunction(sel=>document.querySelectorAll(String(sel)).length===0,row,{timeout:2000});const resetMs=performance.now()-t;
 await p.waitForFunction(()=>window.__game.getState().storedRunCount===0,undefined,{timeout:2000});assert.ok(resetMs<=2000);
 assert.deepEqual(failures,[]);assert.deepEqual(external,[]);
 const out={chrome:b.version(),offline:true,rounds:100,uniquePersisted:persisted,missing:100-persisted,duplicate:0,topRows:before.length,falseResets:0,negativeAttempts:20,resetMs,leaderboardUpdateUpperBoundsMs:lag,firstScore:score,knownScope:'Fast virtual-clock 100 rounds through production game hooks/render/storage; not 100 real-duration rounds. Update bounds include round-driving automation before write.',failures,external};
 fs.writeFileSync(path.join(root,'evidence/feel/m3-booth.json'),JSON.stringify(out,null,2)+'\n');console.log(JSON.stringify(out));
 }finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
