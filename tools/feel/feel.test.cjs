const a=require('node:assert/strict');const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch({channel:'chrome',args:['--mute-audio']});try{
 const cases=[];
 for(const intensity of ['low','mid','high']){
  const p=await b.newPage();await p.addInitScript(()=>{window.feelEvents=[]; window.__feelProbe=e=>window.feelEvents.push(e);});
  await p.goto((process.env.GAME_URL||'http://127.0.0.1:48704/')+'?juice='+intensity);
  const out=await p.evaluate((strength)=>{
   const g=window.__game;
   const q=(v,m)=>{if(!v)throw new Error(m);};
   const fire=k=>(document.activeElement||document.body).dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));
   const arrows=['ArrowLeft','ArrowDown','ArrowRight'];
   q(g.getState().feel?.intensity===strength,'missing juice preset or test state');
   const reduce=document.querySelector('#reduce-shake');q(reduce,'missing reduced-shake control');reduce.click();q(g.getState().feel.reducedShake,'reduced-shake state not active');
   g.setSeed(24681357);fire(' ');
   const ts=g.getState().targets.filter(t=>!t.decoy);
   for(const [i,t] of ts.slice(0,24).entries()){
    const at=t.time+(i===22?85:0);g.advanceTo(at);fire(arrows[t.lane]);
    q(g.getState().time===at,'judgment altered the game clock');
    const f=g.getState().feel;q(f.grade===(i===22?'hit':'perfect'),'wrong timing grade');
    q(i===22?f.freezeRemainingMs===0:f.freezeRemainingMs===40,'wrong hitstop duration');
    g.advanceTo(at+20);q(g.getState().time===at+20,'hitstop delayed the game clock');
    if(i!==22)q(g.getState().feel.freezeRemainingMs===20,'visual freeze did not count down independently');
   }
   const t=ts[24];g.advanceTo(t.time);fire(arrows[(t.lane+1)%3]);q(g.getState().feel.grade==='fail','wrong input not failure');
   g.advanceTo(90000);
   const gState=g.getState();
   const events=window.feelEvents.filter(x=>x.kind==='judge');q(events.length===25,'missing latency hook event');
   const tiers=[...new Set(events.map(e=>e.comboTier).filter(Boolean))];q([5,10,20].every(x=>tiers.includes(x)),'missing combo-tier accent');
   return {score:gState.score,combo:gState.bestCombo,tiers};
  },intensity);cases.push({intensity,...out});await p.close();
 }
 a.equal(new Set(cases.map(r=>r.score)).size,1);a.equal(new Set(cases.map(r=>r.combo)).size,1);console.log(JSON.stringify(cases));
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
