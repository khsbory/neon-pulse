const { argv } = require('node:process');
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), {pathToFileURL}=require('node:url');
const {chromium,webkit}=require('playwright');
const root=path.resolve(__dirname,'../..'), url=pathToFileURL(path.join(root,'index.html')).href;
const warning='Resetting in 5 seconds';
const vo='VoiceOver users: turn Quick Nav off (Left+Right arrows together), or play with J, K, L.';
async function capture(page,name) {
  if(!argv.some(value=>value==='--capture'))return;
  const dir=path.join(root,'evidence/screens/m3c');fs.mkdirSync(dir,{recursive:true});
  await page.screenshot({path:path.join(dir,name+'.png')});
}
(async()=>{const isWebkit=argv.some(value=>value==='--webkit');const browser=await (isWebkit?webkit:chromium).launch(isWebkit?{}:{channel:'chrome',args:['--mute-audio']});const checks=[];
const test=async(name,run)=>{const context=await browser.newContext({viewport:{width:1280,height:720}});await context.addInitScript(()=>{const p=window.BaseAudioContext?.prototype,d=p&&Object.getOwnPropertyDescriptor(p,'destination');if(d?.get&&d.configurable)Object.defineProperty(p,'destination',{...d,/** @this {BaseAudioContext & { __m3cSilent?: GainNode }} */ get(){if(!this.__m3cSilent){const g=this.createGain();g.gain.value=0;g.connect(d.get.call(this));this.__m3cSilent=g;}return this.__m3cSilent;}});});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));try{const detail=await run(page);assert.deepEqual(errors,[]);checks.push({name,pass:true,detail});}catch(e){checks.push({name,pass:false,error:e.message});process.exitCode=1;}finally{await context.close();}};
const live=p=>p.locator('#game-announcer').textContent();
const phase=p=>p.evaluate(()=>window.__game.getState().phase);
async function start(p,seed=24681357){await p.evaluate(seed=>window.__game.setSeed(seed),seed);await p.locator('#start-button').press('Enter');assert.equal(await phase(p),'playing');}
async function hit(p,t,key,time=t.time){await p.evaluate(time=>window.__game.advanceTo(time),time);await p.keyboard.press(key);}
await test('J/K/L share every lane, judgement and deterministic replay',async p=>{await p.goto(url);
 const runs=[];
 for(const [i,keys] of [['ArrowLeft','ArrowDown','ArrowRight'],['j','k','l']].entries()){
  await start(p);const ts=await p.evaluate(()=>{const targets=window.__game.getState().targets;return [0,1,2].map(lane=>targets.find(t=>t.lane===lane&&!t.decoy)).sort((a,b)=>a.time-b.time);});
  if(i===1){await hit(p,ts[0],`Control+Alt+${keys[ts[0].lane]}`,ts[0].time+30);assert.equal(await p.evaluate(()=>window.__game.getRecording().length),0);}
  for(const t of ts)await hit(p,t,keys[t.lane],t.time+30);
  const r=await p.evaluate(()=>{const g=window.__game,liveScore=g.getState().score,s=g.advanceTo(90000),log=g.getRecording();return {liveScore,score:s.score,combo:s.bestCombo,log,replay:g.replay(log)};});
  assert.deepEqual(r.log.map(x=>x.lane).sort(),[0,1,2]);assert.ok(r.liveScore>0);assert.equal(r.replay.score,r.score);runs.push(r);await p.evaluate(()=>window.__game.advanceTo(110000));
 }
 assert.deepEqual(runs[0],runs[1]);return runs[1];});
await test('Results speak five values in order and preserve immediate advance',async p=>{await p.goto(url);await start(p);
 const {hits,count}=await p.evaluate(()=>{const targets=window.__game.getState().targets,b=targets.filter(t=>t.decoy);return {hits:[...targets.filter(t=>!t.decoy).slice(0,22),b[0]].sort((a,b)=>a.time-b.time),count:b.length};});
 for(const t of hits)await hit(p,t,['j','k','l'][t.lane],t.time+(t.decoy?0:30));
 await p.evaluate(()=>window.__game.advanceTo(90000));await p.waitForFunction(()=>document.querySelector('#game-announcer').textContent.startsWith('Score '));const msg=await live(p);const {score,bestCombo}=await p.evaluate(()=>window.__game.getState());assert.ok(score>0);assert.ok(msg.startsWith(`Score ${score}. Rank 1 of 1. Avg timing offset 30 ms. Decoys ignored ${count-1} of ${count}. Best combo ${bestCombo}. Press any key for next player.`),msg);
 assert.equal(await p.evaluate(()=>document.activeElement.id),'next-button');await capture(p,'results');await p.keyboard.press('x');assert.equal(await phase(p),'playing');assert.equal(await p.evaluate(()=>window.__game.getState().score),0);await p.evaluate(()=>window.__game.advanceTo(90000));await p.keyboard.press('ArrowDown');assert.equal(await phase(p),'playing','plain arrows should also start the next run when the button has focus');return msg;});
await test('Positive rank covers all ranked runs, not just the displayed top ten',async p=>{await p.goto(url);
 const play=async n=>p.evaluate(n=>{const g=window.__game,arena=document.querySelector('#arena-wrap');for(const t of g.getState().targets.filter(x=>!x.decoy).slice(0,n)){g.advanceTo(t.time);arena.dispatchEvent(new KeyboardEvent('keydown',{key:['j','k','l'][t.lane],bubbles:true}));}g.advanceTo(90000);},n);
 for(let i=0;i<11;i++){await start(p,24681357+i);await play(100);await p.evaluate(()=>window.__game.advanceTo(110000));}
 await start(p);await play(26);await p.waitForFunction(()=>document.querySelector('#game-announcer').textContent.startsWith('Score '));const msg=await live(p);assert.match(msg,/^Score [1-9]\d*\. Rank 12 of 12\./);return msg;});
await test('Warn once at 15 seconds; reset at 20; no repeat on elapsed tick',async p=>{await p.goto(url);await start(p);await p.evaluate(()=>window.__game.advanceTo(90000));
 await p.evaluate(()=>{window.announcements=[];const observer=new MutationObserver(rs=>window.announcements.push(...rs.map(r=>({message:r.target.textContent,polite:r.target.closest('[aria-live]')?.getAttribute('aria-live')}))));observer.observe(document.body,{subtree:true,childList:true,characterData:true});});
 for(const t of [99999,104999]){await p.evaluate(t=>window.__game.advanceTo(t),t);assert.equal(await phase(p),'results');assert.equal(await p.evaluate(w=>window.announcements.some(x=>x.message?.includes(w)),warning),false);}
 for(const t of [105000,105100,109999]){await p.evaluate(t=>window.__game.advanceTo(t),t);assert.equal(await phase(p),'results');}
 const alerts=await p.evaluate(w=>window.announcements.filter(x=>x.message?.includes(w)),warning);assert.equal(alerts.length,1);assert.equal(alerts[0].polite,'polite');
 await p.evaluate(()=>window.__game.advanceTo(110000));assert.equal(await phase(p),'ready');return {warnedAtElapsedMs:105000,resetAtElapsedMs:110000};});
for(const mode of ['restored','timeout','error'])await test('First click speech: '+mode,async p=>{await p.clock.install();
 await p.addInitScript(mode=>{const s=new EventTarget();window.testSpeech={calls:[]};let list=mode==='error'?[{localService:true}]:[];s.getVoices=()=>list;s.speak=u=>{window.testSpeech.calls.push(u.text);if(mode==='error')u.onerror?.();else{u.onstart?.();window.testSpeech.end=()=>u.onend?.();}};window.testSpeech.load=()=>{list=[{localService:false},{localService:true}];s.dispatchEvent(new Event('voiceschanged'));};Object.defineProperty(window,'speechSynthesis',{value:s});window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};},mode);
 await p.goto(url);await p.locator('#hear-instructions-button').click();const calls=()=>p.evaluate(()=>window.testSpeech.calls);const regions=()=>p.locator('[aria-live]').allTextContents();
 if(mode==='restored'){assert.deepEqual(await calls(),[]);assert.ok(await p.locator('#start-button').isDisabled());await p.clock.runFor(750);await p.evaluate(()=>window.testSpeech.load());assert.ok((await calls())[0]?.includes(vo));assert.ok(await p.locator('#start-button').isDisabled());await p.evaluate(()=>window.testSpeech.end());assert.ok(await p.locator('#start-button').isEnabled());await p.clock.runFor(2500);assert.equal((await calls()).length,1);return {speechCalls:1};}
 if(mode==='timeout'){await p.clock.runFor(1700);assert.ok(!(await regions()).some(s=>s.includes(vo)));assert.ok(await p.locator('#start-button').isDisabled());await p.clock.runFor(400);assert.deepEqual(await calls(),[]);await p.evaluate(()=>window.testSpeech.load());assert.deepEqual(await calls(),[]);}
 assert.ok((await regions()).some(s=>s.includes(vo)&&s.includes('second cue')));assert.ok(await p.locator('#start-button').isEnabled());assert.ok(!(await p.locator('#instruction-status').innerText()).includes(vo),'full fallback text should not crowd the visible ready panel');return {liveFallback:true,speechCalls:(await calls()).length};});
await test('Delayed Ready and key diagrams',async p=>{await p.clock.install();await p.goto(url);assert.ok(!(await live(p)).startsWith('Ready'));await p.clock.runFor(650);assert.ok((await live(p)).startsWith('Ready'));const text=await p.locator('.ready-lane-guide').innerText();assert.match(text,/J/);assert.match(text,/K/);assert.match(text,/L/);assert.equal(await p.locator('#start-instruction').textContent(),'Press matching arrows at the line; ignore crossed decoys.');const range=await p.locator('#start-instruction').evaluate(e=>{const r=document.createRange();r.selectNodeContents(e);return [...r.getClientRects()].length;});assert.equal(range,1);await capture(p,'start');return {oneLine:true};});
try{const out={engine:isWebkit?'Playwright WebKit':'Chrome',version:browser.version(),checks};console.log(JSON.stringify(out,null,2));if(!process.exitCode&&argv.some(value=>value==='--capture'))fs.writeFileSync(path.join(root,'evidence/feel/m3c-browser.json'),JSON.stringify(out,null,2)+'\n');}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
