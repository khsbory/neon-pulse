// Local WebStorm measurement fixture; runs the repository engine, not a copy.
const {createEngine} = require('../../engine.js');
const engine = createEngine('M3-WebStorm');
const target = engine.state().targets.find(t => !t.decoy);
const {lastFeedback, score, combo} = engine.input(target.lane, target.time + 30);
debugger; // Inspect the actual judgement returned above.
console.log({lastFeedback, score, combo});
const until = Date.now() + 12000;
let rounds = 0;
while (Date.now() < until) {
  const run = createEngine(++rounds);
  for (const t of run.state().targets) run.input(t.lane, t.time + 30);
}
console.log('completed full schedules:', rounds);
