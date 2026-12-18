'use strict';
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { injectBridge } = require('./render.cjs');
const root = path.join(__dirname, '../..');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://127.0.0.1:48247') return route.abort();
      const file = { '/': 'index.html', '/game.js': 'game.js', '/engine.js': 'engine.js', '/styles.css': 'styles.css' }[url.pathname];
      if (!file) return route.fulfill({ status: 404 });
      const body = fs.readFileSync(path.join(root, file), 'utf8');
      return route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body: file === 'game.js' ? injectBridge(body) : body });
    });
    await page.addInitScript(() => {
      const params = new WeakMap();
      window.trace = [];
      const nodes = new WeakMap();
      for (const [method, param] of [['createOscillator', 'frequency'], ['createGain', 'gain'], ['createBiquadFilter', 'frequency']]) {
        const original = BaseAudioContext.prototype[method];
        BaseAudioContext.prototype[method] = function (...args) {
          const node = original.apply(this, args);
          const record = { method, params: [] };
          window.trace.push(record);
          nodes.set(node, record);
          params.set(node[param], record);
          return node;
        };
      }
      for (const method of ['setValueAtTime', 'linearRampToValueAtTime']) {
        const original = AudioParam.prototype[method];
        AudioParam.prototype[method] = function (...args) {
          params.get(this)?.params.push([method, ...args]);
          return original.apply(this, args);
        };
      }
      for (const method of ['start', 'stop']) {
        const original = OscillatorNode.prototype[method];
        OscillatorNode.prototype[method] = function (at) {
          const record = nodes.get(this);
          if (record) { record[method] = at; record.type = this.type; }
          return original.call(this, at);
        };
      }
    });
    await page.goto('http://127.0.0.1:48247/');
    const render = event => page.evaluate(async event => {
      window.trace.length = 0;
      if (!window.__soundPreview) throw new Error('sound preview instrumentation did not load');
      await window.__soundPreview.render({ events: [event], frames: 24000, sampleRate: 48000 });
      return window.trace;
    }, { ...event, time: 0.1 });
    const tick = await render({ type: 'cue', judgement: 'tick', target: { lane: 1, decoy: false } });
    const fail = await render({ type: 'result', grade: 'fail', lane: 0 });
    const good = await render({ type: 'result', grade: 'hit', lane: 2 });
    const osc = rows => rows.find(x => x.method === 'createOscillator');
    const close = (value, expected) => a.ok(Math.abs(value - expected) < 1e-9, `${value} != ${expected}`);
    const tickRamp = tick.find(x => x.method === 'createGain').params.find(x => x[0] === 'linearRampToValueAtTime');
    close(tickRamp[1], 0.15);
    close(osc(tick).stop - osc(tick).start - 0.005, 0.030);
    a.equal(osc(fail).type, 'square');
    a.equal(osc(fail).params[0][1], 196);
    const drop = osc(fail).params.find(x => x[0] === 'linearRampToValueAtTime');
    a.equal(drop[1], 130);
    close(drop[2] - osc(fail).start, 0.11);
    a.equal(fail.find(x => x.method === 'createBiquadFilter').params[0][1], 900);
    a.equal(osc(good).type, 'triangle');
    a.equal(osc(good).params[0][1], 880);
    close(osc(good).stop - osc(good).start - 0.005, 0.070);
    console.log(JSON.stringify({ middleTick: { peak: tickRamp[1], ms: 30 }, fail: { shape: osc(fail).type, Hz: [196, 130], ms: 110, lowpassHz: 900 }, good: { shape: osc(good).type, Hz: 880, ms: 70 } }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
