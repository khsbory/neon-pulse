'use strict';
const path = require('node:path');
const {measure} = require('./m3-bots.cjs');
const r = measure(path.resolve(__dirname, '../../engine.js'), 'existing');
console.log(`Neon Pulse – ${r.humanRounds.toLocaleString('en-US')} human-model bot rounds, ${r.replay.exact.toLocaleString('en-US')}/${r.replay.attempted.toLocaleString('en-US')} exact replays`);
console.log(`First ten – novice ${(100*r.gates.noviceFirstTen.value).toFixed(2)}%; target ${r.gates.noviceFirstTen.threshold}; ${r.gates.noviceFirstTen.pass?'PASS':'NOT MET'}`);
console.log(`Remaining gates – ${Object.entries(r.gates).filter(([k,v])=>k!=='noviceFirstTen'&&v.pass).length}/6 passed`);
console.log('V8 CPU profiling: '+process.execArgv.filter(a=>a.startsWith('--cpu-prof')).join(' '));
process.exitCode = r.replay.pass ? 0 : 1;
