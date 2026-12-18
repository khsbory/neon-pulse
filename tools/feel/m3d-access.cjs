const { argv } = require('node:process');
const a=require('node:assert/strict');const {pathToFileURL}=require('node:url');const path=require('node:path');const {chromium,webkit}=require('playwright');
(async()=>{const wk=argv.some(value=>value==='--webkit'),b=await(wk?webkit.launch():chromium.launch({channel:'chrome',args:['--mute-audio']}));try{
 const p=await b.newPage();await p.addInitScript(()=>{const proto=window.BaseAudioContext?.prototype,d=proto&&Object.getOwnPropertyDescriptor(proto,'destination');if(d?.get&&d.configurable)Object.defineProperty(proto,'destination',{...d,
 /** @this {BaseAudioContext & {__testMute?: GainNode}} */
 get(){if(!this.__testMute){this.__testMute=this.createGain();this.__testMute.gain.value=0;this.__testMute.connect(d.get.call(this));}return this.__testMute;}});});
 await p.clock.install();await p.goto(pathToFileURL(path.resolve('index.html')).href);await p.clock.pauseAt(await p.evaluate(()=>Date.now()+500));
 const button=p.locator('#next-button'), live=p.locator('#game-announcer');
 await button.evaluate(el=>el.addEventListener('focus',()=>{const id=el.getAttribute('aria-describedby');window.resultNode=document.getElementById(id);window.resultText=window.resultNode?.firstChild;window.resultAtFocus=window.resultNode?.textContent;},{once:true}));
 async function finish(){await p.evaluate(()=>{const g=window.__game;g.setSeed(24681357);document.querySelector('#start-button').click();g.advanceTo(90000);});}
 await finish();const re=/^Score 0\. Rank unranked\. Avg timing offset unavailable\. Decoys ignored 11 of 11\. Best combo 0\. Press any key for next player\.$/;
 a.equal(await p.evaluate(()=>document.activeElement.id),'next-button');const description=await button.evaluate(el=>{const ids=(el.getAttribute('aria-describedby')||'').split(/\s+/);return ids.map(id=>document.getElementById(id)?.textContent||'').join(' ').trim();});a.match(description,re,'Next player needs the five values as computed description');a.equal(await p.getByRole('region',{name:'Run results',exact:true}).count(),1);
 // Native Chrome accessibility tree, rather than only inspecting the reference text.
 if(!wk){const c=await p.context().newCDPSession(p);const {nodes}=await c.send('Accessibility.getFullAXTree');const n=nodes.find(n=>n.role?.value==='button'&&/^next player/i.test(n.name?.value||''));a.equal(n?.description?.value,description);}
 a.equal(await p.evaluate(()=>window.resultAtFocus),description);a.doesNotMatch(await live.textContent(),/^Score /);await p.clock.runFor(399);a.doesNotMatch(await live.textContent(),/^Score /);await p.clock.runFor(1);a.equal((await live.textContent()).trim(),description);a.ok(await live.evaluate(el=>el.contains(window.resultNode)&&window.resultNode.firstChild===window.resultText),'focus description and live update must share the text node');
 await p.keyboard.press('h');a.match(await live.textContent(),/^Screen off\./);a.equal(await button.evaluate(el=>el.getAttribute('aria-describedby').split(/\s+/).map(id=>document.getElementById(id).textContent).join(' ').trim()),description);
 await p.keyboard.press('x');await p.evaluate(()=>window.__game.advanceTo(90000));await p.keyboard.press('x');await p.clock.runFor(450);a.doesNotMatch(await live.textContent(),/^Score /);a.equal(await p.evaluate(()=>window.__game.getState().phase),'playing');
 console.log(JSON.stringify({browser:b.version(),description,region:'Run results',chromeAxVerified:!wk,liveDelayMs:400,staleCanceled:true,hPreservesDescription:true}));
}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
