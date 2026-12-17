const {test} = require('node:test');
const a = require('node:assert/strict');
function engine(seed=123) { return require('../engine.js').createEngine(seed); }
function play(g, log) { for(const item of log) g.input(item.lane,item.time); return g.advance(90000); }
test('seeded schedule spans the 90-second run with three lanes and decoys',()=>{
  const x=engine(), y=engine(), z=engine(321), list=x.state().targets;
  a.deepEqual(list,y.state().targets); a.notDeepEqual(list,z.state().targets);
  a.deepEqual([...new Set(list.map(t=>t.lane))].sort(),[0,1,2]);
  a.ok(list.some(t=>t.decoy)); a.ok(list.length>40); a.ok(list.every(t=>t.time>0 && t.time<90000));
  a.equal(x.advance(89999).finished,false); a.equal(x.advance(90000).finished,true);
});
test('perfect inputs replay to the same score and beat blind spam',()=>{
  const g=engine(), targets=g.state().targets;
  const good=targets.filter(t=>!t.decoy).map(({lane,time})=>({lane,time}));
  const spam=Array.from({length:1800},(_,i)=>({lane:i%3,time:50*i}));
  const result=play(g,good);
  a.ok(result.score>0); a.ok(result.combo>0);
  a.equal(play(engine(),good).score,result.score);
  a.ok(play(engine(),spam).score<result.score);
});
test('wrong lane or decoy do not score and clear a combo',()=>{
  const g=engine(), {targets}=g.state(); const first=targets.find(t=>!t.decoy);
  g.input(first.lane,first.time); a.equal(g.state().combo,1);
  const decoy=targets.find(t=>t.decoy&&t.time>first.time); g.input(decoy.lane,decoy.time); a.equal(g.state().combo,0);
  const legit=targets.find(t=>!t.decoy&&t.time>decoy.time); const score=g.state().score;
  g.input((legit.lane+1)%3,legit.time); a.ok(g.state().score<=score);
});
