// Shared acceptance scenario, usable both from Playwright and native Safari WebDriver.
async function milestoneScenario() {
 let checks=0;
 const ok=(value,label)=>{checks++;if(!value) throw new Error(label);};
 const game=window.__game;
 ok(game && typeof game.getState==='function','M1 game is not exposed');
 const keys=['ArrowLeft','ArrowDown','ArrowRight'];
 const key=(k,target=document.activeElement||document.body)=>target.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
 const state=()=>game.getState();
 const live=()=>[...document.querySelectorAll('[aria-live]')].map(x=>x.textContent.trim()).join(' ');
 ok(!!document.querySelector('canvas'),'canvas missing');
 for(let i=0;i<20&&state().phase==='ready'&&!/start|begin/i.test(live());i++)await new Promise(resolve=>setTimeout(resolve,75));
 ok(state().phase==='ready'&&/start|begin/i.test(live()),'start is not announced in live region');
 game.setSeed(24681357); key(' ');
 ok(state().phase==='playing','keyboard start failed');
 const played=state().targets.filter(t=>!t.decoy);
 ok(played.length>40,'schedule unavailable');
 const liveDuring=live();
 for(const t of played){game.advanceTo(t.time); key(keys[t.lane]);}
 ok(live()===liveDuring,'gameplay must not announce each target or score change');
 const log=game.getRecording();
 ok(log.length===played.length,'physical key event handler must record each real input');
 game.advanceTo(89999); ok(state().phase==='playing','ended before 90 seconds');
 game.advanceTo(90000);
 const done=state(); ok(done.phase==='results','game did not end at 90 seconds');
 ok(done.score>0&&done.bestCombo>1,'normal inputs did not score');
 for(let i=0;i<20&&!/^Score /i.test(document.getElementById('game-announcer').textContent);i++)await new Promise(resolve=>setTimeout(resolve,50));
 ok(live().replace(/[,\u00a0\u202f]/g,'').includes(String(done.score))&&/score/i.test(live()),'result score not announced');
 ok(done.leaderboard.some(row=>row.score===done.score),'score missing from local standings');
 ok(/player\s*#?\s*\d+/i.test(document.getElementById('leaderboard').textContent),'local standings need an identifiable automatic player number');
 const saved=done.leaderboard.length;
 const replay=game.replay(log);
 ok(replay.score===done.score,'replay diverged from keyboard score');
 const spam=game.replay(Array.from({length:1800},(_,i)=>({lane:i%3,time:50*i})));
 ok(spam.score<done.score,'blind spam ties or beats normal play');
 ok(state().leaderboard.length===saved,'replay polluted local standings');
 key('Enter',document.body); // Synthetic generic key; a real focused button uses browser activation.
 ok(state().phase==='playing'&&state().score===0&&state().combo===0&&state().bestCombo===0,'previous player state survived key reset');
 ok(state().leaderboard.length===saved,'reset lost local standings');
 game.advanceTo(90000); game.advanceTo(110000);
 ok(state().phase==='ready'&&state().score===0&&state().combo===0,'20-second idle reset failed');
 return {durationMs:90000,scheduled:done.targets.length,inputs:log.length,score:done.score,replay:replay.score,spam:spam.score,checks};
}
module.exports=milestoneScenario;
