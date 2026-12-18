'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright');
const {startServer}=require('../booth-check/cli.cjs');
const fixture=process.argv.find(x=>x.startsWith('--source-dir='))?.slice(13);
const summary=/^Score \d+\. (?:Not ranked\.|Rank \d+ of \d+\.) Avg timing offset (?:unavailable|\d+ ms)\. Decoys ignored \d+ of \d+\. Best combo \d+\. Press any key for next player\./;
(async()=>{
 const overlays=fixture&&new Map(['game.js','index.html'].map(x=>[x,fs.readFileSync(path.join(fixture,x))]));
 const site=await startServer(overlays);try{for(const name of ['chrome','webkit']){
  const b=await(name==='chrome'?chromium.launch({channel:'chrome',args:['--mute-audio']}):webkit.launch());
  try{for(const scoring of ['zero','positive','best']){
   const context=await b.newContext(),p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.addInitScript(()=>{const proto=window.BaseAudioContext?.prototype,desc=proto&&Object.getOwnPropertyDescriptor(proto,'destination');if(desc?.get&&desc.configurable)Object.defineProperty(proto,'destination',{...desc,get(){if(!this.__testMute){this.__testMute=this.createGain();this.__testMute.gain.value=0;this.__testMute.connect(desc.get.call(this));}return this.__testMute;}});});
   if(scoring==='best')await p.addInitScript(()=>{const best={runId:'m6-known-best',score:999999,bestCombo:1,playerNumber:1,playedAt:'2026-12-18T00:00:00.000Z',initials:'AAA',scoreTimeline:[{time:0,score:0},{time:90000,score:999999}]};localStorage.setItem('neon-pulse-run-v1:m6-known-best',JSON.stringify(best));localStorage.setItem('neon-pulse-next-player-v1','2');});
   await p.clock.install();await p.goto(new URL('?voice=off',site.url).href);await p.clock.pauseAt(await p.evaluate(()=>Date.now()+500));
   await p.evaluate(()=>{const region=document.querySelector('#game-announcer');window.outputEvents=[];window.liveDuringPlay=[];new MutationObserver(()=>{if(/^Score \d+\. (?:Rank|Not ranked)/.test(region.textContent))window.outputEvents.push(region.textContent);if(window.__game?.getState().phase==='playing'&&region.textContent.trim())window.liveDuringPlay.push(region.textContent.trim());}).observe(region,{childList:true,subtree:true,characterData:true});window.finishRound=(positive)=>{const g=window.__game,arena=document.querySelector('#arena-wrap');g.setSeed(24681357);document.querySelector('#start-button').click();window.playingSnapshot={role:arena.getAttribute('role'),name:arena.getAttribute('aria-label'),describedBy:arena.getAttribute('aria-describedby'),focused:document.activeElement===arena,canvasLabel:document.querySelector('#arena').getAttribute('aria-label')};if(positive)for(const t of g.getState().targets.filter(t=>!t.decoy)){g.advanceTo(t.time);arena.dispatchEvent(new KeyboardEvent('keydown',{key:['j','k','l'][t.lane],bubbles:true}));}g.advanceTo(90000);};});
   await p.evaluate(scoring=>window.finishRound(scoring!=='zero'),scoring);
   const live=p.locator('#game-announcer'),button=p.locator('#next-button');a.equal(await p.evaluate(()=>document.activeElement.id),'next-button');
   const description=await button.evaluate(el=>el.getAttribute('aria-describedby')?.split(/\s+/).map(id=>document.getElementById(id)?.textContent).join(' '));
   a.match(description,/Start the next player/);a.doesNotMatch(description,/Score|Rank|Not ranked|Decoys|Best combo|best|points from the best/i);
   if(name==='chrome'){const c=await p.context().newCDPSession(p);const {nodes}=await c.send('Accessibility.getFullAXTree');const n=nodes.find(n=>n.role?.value==='button'&&/^next player/i.test(n.name?.value||''));a.equal(n?.description?.value,description);}
   a.equal(await live.getAttribute('aria-atomic'),'true');a.equal(await p.getByRole('region',{name:'Run results',exact:true}).count(),1);
   a.doesNotMatch(await live.textContent(),summary);await p.clock.runFor(399);a.doesNotMatch(await live.textContent(),summary);await p.clock.runFor(1);
   const speech=await live.textContent();a.match(speech,summary);a.equal(speech.startsWith('Score 0.'),scoring==='zero');
   let bestDelta=null;if(scoring==='best'){bestDelta=await p.evaluate(()=>999999-window.__game.getState().score);a.ok(bestDelta>0);a.match(speech,/Rank 2 of 2\./);a.ok(speech.includes(`Behind the best: ${(await p.evaluate(()=>999999-window.__game.getState().score)).toLocaleString()} points from the best.`),speech);}
   const evidence=await p.evaluate(()=>({playing:window.playingSnapshot,liveDuringPlay:window.liveDuringPlay,summary:document.querySelector('#game-announcer').textContent.trim()}));
   a.ok(evidence.playing?.role==='application'&&evidence.playing.name==='Neon Pulse arena'&&!evidence.playing.describedBy&&evidence.playing.focused&&!evidence.playing.canvasLabel&&!evidence.liveDuringPlay.length&&(!scoring?evidence.summary.startsWith('Score 0. Not ranked.'):true),JSON.stringify(evidence));
   await p.keyboard.press('h');await p.clock.runFor(500);a.equal(await live.textContent(),speech);a.deepEqual(await p.evaluate(()=>window.outputEvents),[speech]);
   await p.keyboard.press('x');await p.evaluate(()=>window.__game.advanceTo(90000));await p.keyboard.press('x');await p.clock.runFor(450);
   a.doesNotMatch(await live.textContent(),summary);a.equal(await p.evaluate(()=>window.__game.getState().phase),'playing');a.deepEqual(await p.evaluate(()=>window.outputEvents),[speech]);a.deepEqual(errors,[]);
   console.log(JSON.stringify({browser:name,scoring,description,liveAtMs:400,automaticInsertions:1,noStaleSummary:true,bestDelta}));await context.close();
  }}finally{await b.close();}
 }}finally{await site.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
