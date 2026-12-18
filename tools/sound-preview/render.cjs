'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const noise = require('./noise.cjs');

/** @typedef {import('../types').SoundPreviewResult} SoundPreviewResult */
/** @typedef {Window & Pick<import('../types').BrowserWindowHooks, '__soundPreview'>} SoundPreviewWindow */
/** @typedef {{type: 'cue', time: number, target: {lane: number, decoy: boolean, id?: number}, judgement: boolean | 'tick', beatIndex?: number}} PreviewCueEvent */
/** @typedef {{type: 'result', time: number, lane: number, grade: string, comboTier?: number | null, id: number}} PreviewResultEvent */
/** @typedef {{type: 'count-beat', time: number, beatIndex?: number}} PreviewCountBeatEvent */
/** @typedef {{type: 'voice', time: number, clip: string}} PreviewVoiceEvent */
/** @typedef {PreviewCueEvent | PreviewResultEvent | PreviewCountBeatEvent | PreviewVoiceEvent} PreviewEvent */
/** @typedef {{name: string, title: string, events: PreviewEvent[], roundSeed?: number, selectedTargets?: import('../types').EngineTarget[], beat?: boolean, duration?: number}} PreviewFixture */

const ROOT = path.resolve(__dirname, '../..');
const BASELINE_REF = '08a67c529ef885515d1aee9fde2f2cd54a30e587';
const hash = value => createHash('sha256').update(value).digest('hex');
const RATE = 48000;

/**
 * @param {import('../types').GameEngineApi} engine
 * @returns {PreviewFixture[]}
 */
function makeFixtures(engine) {
  /**
   * @param {number} time
   * @param {import('../types').Lane} lane
   * @param {boolean} [decoy=false]
   * @param {boolean | 'tick'} [judgement=false]
   * @returns {PreviewCueEvent}
   */
  const cue = (time, lane, decoy = false, judgement = false) => ({
    type: 'cue', time, target: { lane, decoy }, judgement,
  });
  const triplet = (at, lane, decoy = false) => [cue(at, lane, decoy), cue(at + 0.6, lane, decoy, 'tick'), cue(at + 1.2, lane, decoy, true)];
  /** @returns {PreviewResultEvent} */
  const result = (time, grade, lane, comboTier = null, id = 0) => ({ type: 'result', time, grade, lane, comboTier, id });
  /** @type {PreviewFixture[]} */
  const fixtures = [
    { name: '01-true-three-lanes', title: 'True targets across all three lanes', events: [...triplet(0.10, 0), ...triplet(1.65, 1), ...triplet(3.20, 2)] },
    { name: '02-decoy-three-lanes', title: 'Decoy targets across all three lanes', events: [...triplet(0.10, 0, true), ...triplet(1.65, 1, true), ...triplet(3.20, 2, true)] },
    { name: '03-center-true-decoy-alternation', title: 'Alternating true and decoy center-lane cues', events: [
      cue(0.10, 1), cue(0.34, 1, true), cue(0.58, 1), cue(0.82, 1, true), cue(1.06, 1),
    ] },
    { name: '04-overlapping-results', title: 'Overlapping Perfect, Good, and fail results', events: [
      cue(0.10, 0, false, true), result(0.10, 'perfect', 0), cue(0.42, 1, true, true), result(0.42, 'hit', 1), cue(0.74, 2, false, true), result(0.74, 'fail', 2),
    ] },
    { name: '05-nonoverlapping-results', title: 'Non-overlapping Perfect, Good, and fail results', events: [
      result(0.10, 'perfect', 0), result(0.42, 'hit', 1), result(0.74, 'fail', 2),
    ] },
    { name: '06-combo-tier-progression', title: 'Result tones at combo tiers 1, 5, 10, and 20', events: [
      result(0.10, 'perfect', 0), result(0.38, 'perfect', 1, 5),
      result(0.66, 'perfect', 2, 10), result(0.94, 'perfect', 1, 20),
    ] },
  ];
  const roundSeed = 0x4c0ffee;
  const state = engine.createEngine(roundSeed).state();
  const indices = [0, 2, 5, 8, 11];
  const selected = indices.map(index => state.targets[index]);
  assert(selected.every(Boolean), 'deterministic engine fixture needs five targets');
  assert(selected.some(target => target.decoy), 'deterministic engine fixture must include a decoy');
  const roundEvents = [];
  for (const [position, target] of selected.entries()) {
    const preview = (target.time - state.leadTimeMs) / 1000;
    const judgement = target.time / 1000;
    roundEvents.push(cue(preview, target.lane, target.decoy, false), cue(judgement - 0.6, target.lane, target.decoy, 'tick'), cue(judgement, target.lane, target.decoy, true));
    if (!target.decoy) roundEvents.push(result(judgement + 0.012, position % 2 ? 'hit' : 'perfect', target.lane, null, target.id));
  }
  fixtures.push({
    name: '07-deterministic-engine-round',
    title: 'Five moments from a deterministic production-engine round',
    roundSeed,
    selectedTargets: selected,
    events: roundEvents,
  });
  return fixtures;
}

function injectBridge(source) {
  const marker = '\n})();';
  const closing = source.lastIndexOf(marker);
  assert(closing >= 0 && source.indexOf(marker) === closing, 'expected a single terminal game IIFE');
  assert.match(source, /^ {2}function playCue\(target, atTime, judgement(?:, firstPreview = false)?\) \{/m, 'production playCue was not found');
  assert.match(source, /^ {2}function playResultSound\(grade, lane, comboTier, id, tInput\) \{/m, 'production playResultSound was not found');
  const bridge = `
  window.__soundPreview = {
    async render(spec) {
      const supportsTick = ${/^\s*\{ target, time: target\.time - 600, judgement: 'tick' },/m.test(source)};
      const hasCreateAudioContext = ${/^\s*function createAudioContext\(\) \{/m.test(source)};
      const context = new OfflineAudioContext(2, spec.frames, spec.sampleRate);
      let virtualTime = 0;
      const facade = new Proxy(context, {
        get(target, key) {
          if (key === 'state') return 'running';
          if (key === 'currentTime') return virtualTime;
          const value = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const oldAudioContext = Object.getOwnPropertyDescriptor(window, 'AudioContext');
      const oldWebkitAudioContext = Object.getOwnPropertyDescriptor(window, 'webkitAudioContext');
      const OfflineFacade = function () { return facade; };
      Object.defineProperty(window, 'AudioContext', { configurable: true, writable: true, value: OfflineFacade });
      Object.defineProperty(window, 'webkitAudioContext', { configurable: true, writable: true, value: OfflineFacade });
      audioContext = null;
      soundOn = true;
      try {
        const beatTelemetry = [];
        if (hasCreateAudioContext) createAudioContext();
        else initAudioFromGesture();
        if (audioContext !== facade) throw new Error('Production audio initialization did not use the offline facade');
        const events = spec.events.filter(event => supportsTick || event.judgement !== 'tick').sort((a, b) => a.time - b.time);
        audioEvents = events.filter(event => event.type === 'cue').map(event => ({
          time: event.time * 1000,
          target: event.target,
          judgement: event.judgement,
        }));
        for (const event of events) {
          virtualTime = event.time;
          roundElapsed = event.time * 1000;
          if (event.type === 'cue') {
            playCue(event.target, event.time, event.judgement);
            if (spec.beat) {
              if (!spec.duckTelemetry) playBoothBeat(event.target, event.time, event.judgement, false, event.beatIndex);
              else {
                const proto = AudioParam.prototype;
                const actions = [];
                const originals = {};
                for (const method of ['setValueAtTime','linearRampToValueAtTime','exponentialRampToValueAtTime']) {
                  originals[method] = proto[method];
                  proto[method] = function(value, time) { actions.push({param:this, method, value, time}); return originals[method].call(this,value,time); };
                }
                try {
                  const made = playBoothBeat(event.target, event.time, event.judgement, false, event.beatIndex);
                  if (!made || !made.duck) throw new Error('Missing scheduled ducking control');
                  const duckParam = made.duck.gain;
                  const read=param=>actions.filter(x=>x.param===param).map(({method,value,time})=>({method,value,time}));
                  beatTelemetry.push({judgement:event.judgement, lane:event.target.lane, commands:read(duckParam),kickGain:read(made.kickGain?.gain),hatGain:read(made.hatGain?.gain),snare:!!made.snare,snareFilter:made.snareFilter?.type??made.snareHighpass?.type??null,snareCutoff:read((made.snareFilter??made.snareHighpass)?.frequency),snareGain:read(made.snareGain?.gain),fillOffsetsMs:(made.fillHits??[]).map(hit=>(hit.atTime-made.start)*1000)});
                } finally {
                  for (const [method,fn] of Object.entries(originals)) proto[method]=fn;
                }
              }
            }
          } else if (event.type === 'count-beat') {
            const indexed=event.beatIndex!=null;
            playBoothBeat({id:indexed?'countdown-'+event.beatIndex:undefined,lane:1,decoy:false}, event.time, indexed?'countdown':'tick', true, event.beatIndex);
          } else if (event.type === 'voice') {
            if (!['countdown', 'three', 'two', 'one', 'go', 'time', 'record'].includes(event.clip)) throw new Error('Unexpected voice clip');
            const response = await fetch('/assets/announcer/' + event.clip + '.mp3');
            if (!response.ok) throw new Error('Missing voice clip: ' + event.clip);
            const voice = context.createBufferSource();
            voice.buffer = await context.decodeAudioData(await response.arrayBuffer());
            voice.connect(context.destination);
            voice.start(event.time);
          } else {
            playResultSound(event.grade, event.lane, event.comboTier, event.id, null);
          }
        }
        const rendered = await context.startRendering();
        const channels = [rendered.getChannelData(0), rendered.getChannelData(1)];
        let prerenderPeak = 0;
        let atOrAboveFullScale = 0;
        let pcm = new Uint8Array(spec.frames * 4);
        const view = new DataView(pcm.buffer);
        let postPeak = 0;
        for (let frame = 0; frame < spec.frames; frame += 1) {
          for (let channel = 0; channel < 2; channel += 1) {
            const value = channels[channel][frame];
            const magnitude = Math.abs(value);
            if (magnitude > prerenderPeak) prerenderPeak = magnitude;
            if (magnitude >= 1) atOrAboveFullScale += 1;
            const clipped = Math.max(-1, Math.min(1, value));
            const sample = clipped < 0 ? Math.round(clipped * 32768) : Math.round(clipped * 32767);
            view.setInt16((frame * 2 + channel) * 2, sample, true);
            postPeak = Math.max(postPeak, Math.abs(sample) / 32768);
          }
        }
        let binary = '';
        for (let offset = 0; offset < pcm.length; offset += 16384) {
          binary += String.fromCharCode(...pcm.subarray(offset, Math.min(offset + 16384, pcm.length)));
        }
        if (spec.float32) {
          const floats = new Uint8Array(spec.frames * 8);
          const floatView = new DataView(floats.buffer);
          for (let channel = 0; channel < 2; channel += 1) {
            for (let frame = 0; frame < spec.frames; frame += 1) floatView.setFloat32((channel * spec.frames + frame) * 4, channels[channel][frame], true);
          }
          let floatBinary = '';
          for (let offset = 0; offset < floats.length; offset += 16384) {
            floatBinary += String.fromCharCode(...floats.subarray(offset, Math.min(offset + 16384, floats.length)));
          }
          return { pcm: btoa(binary), float32: btoa(floatBinary), prerenderPeak, atOrAboveFullScale, postPeak, beatTelemetry };
        }
        return { pcm: btoa(binary), prerenderPeak, atOrAboveFullScale, postPeak, beatTelemetry };
      } finally {
        audioContext = null;
        if (oldAudioContext) Object.defineProperty(window, 'AudioContext', oldAudioContext);
        else delete window.AudioContext;
        if (oldWebkitAudioContext) Object.defineProperty(window, 'webkitAudioContext', oldWebkitAudioContext);
        else delete window.webkitAudioContext;
      }
    },
  };
`;
  return `${source.slice(0, closing)}${bridge}${source.slice(closing)}`;
}

function makeWav(pcm, frames, rate) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  assert.equal(pcm.length, frames * 4);
  return Buffer.concat([header, pcm]);
}

function dbfs(peak) {
  return peak === 0 ? null : Number((20 * Math.log10(peak)).toFixed(6));
}

function floatsFromBase64(encoded, frameCount) {
  const bytes = Buffer.from(encoded, 'base64');
  const channels = [];
  for (let channel = 0; channel < 2; channel += 1) {
    const values = new Float32Array(frameCount);
    for (let frame = 0; frame < frameCount; frame += 1) values[frame] = bytes.readFloatLE((channel * frameCount + frame) * 4);
    channels.push(values);
  }
  return channels;
}

async function createServer(source, announcerDir = path.join(ROOT, 'assets/announcer')) {
  const instrumented = injectBridge(source);
  const server = http.createServer(
    /**
     * @param {import('node:http').IncomingMessage} request
     * @param {import('node:http').ServerResponse} response
     */
    (request, response) => {
      const pathname = new URL(request.url || '/', 'http://127.0.0.1').pathname;
      const files = {
        '/': ['index.html', 'text/html; charset=utf-8'],
        '/index.html': ['index.html', 'text/html; charset=utf-8'],
        '/engine.js': ['engine.js', 'text/javascript; charset=utf-8'],
        '/game.js': [null, 'text/javascript; charset=utf-8'],
        '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
        '/assets/announcer/countdown.mp3': ['assets/announcer/countdown.mp3', 'audio/mpeg'],
        '/assets/announcer/three.mp3': ['assets/announcer/three.mp3', 'audio/mpeg'],
        '/assets/announcer/two.mp3': ['assets/announcer/two.mp3', 'audio/mpeg'],
        '/assets/announcer/one.mp3': ['assets/announcer/one.mp3', 'audio/mpeg'],
        '/assets/announcer/go.mp3': ['assets/announcer/go.mp3', 'audio/mpeg'],
        '/assets/announcer/time.mp3': ['assets/announcer/time.mp3', 'audio/mpeg'],
        '/assets/announcer/record.mp3': ['assets/announcer/record.mp3', 'audio/mpeg'],
      };
      const entry = files[pathname];
      if (!entry || request.method !== 'GET') {
        response.writeHead(404).end('Not found');
        return;
      }
      try {
        const body = entry[0] === null ? instrumented : fs.readFileSync(entry[1] === 'audio/mpeg'
          ? path.join(announcerDir, path.basename(entry[0])) : path.join(ROOT, entry[0]));
        response.writeHead(200, { 'content-type': entry[1], 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
        response.end(body);
      } catch (error) {
        response.writeHead(500).end(String(error));
      }
    },
  );
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

/**
 * @param {import('playwright').Page} page
 * @param {Record<string, unknown>} spec
 * @param {number} sampleRate
 * @param {number} frames
 * @param {boolean} [float32=false]
 * @returns {Promise<SoundPreviewResult>}
 */
async function renderSpec(page, spec, sampleRate, frames, float32 = false) {
  return page.evaluate(async ({ spec, sampleRate, frames, float32 }) => {
    const previewWindow = /** @type {SoundPreviewWindow} */ (window);
    if (!previewWindow.__soundPreview) throw new Error('sound preview instrumentation did not load');
    return previewWindow.__soundPreview.render({ ...spec, sampleRate, frames, float32 });
  }, { spec, sampleRate, frames, float32 });
}

async function renderSource(browser, source, label, outDir, fixtures, withNoise, announcerDir = path.join(ROOT, 'assets/announcer')) {
  const sourceHash = hash(source);
  const directory = path.join(outDir, label);
  fs.mkdirSync(directory, { recursive: true });
  const local = await createServer(source, announcerDir);
  let noiseReport = null;
  let context;
  try {
    context = await browser.newContext();
    await context.route('**/*', route => {
      const requested = new URL(route.request().url());
      return requested.origin === new URL(local.url).origin ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.goto(fixtures.some(fixture => fixture.beat) ? new URL('?music=on', local.url).href : local.url, { waitUntil: 'load' });
    assert.equal(await page.title(), 'Neon Pulse — Reaction Arena');
    const waveRecords = [];
    for (const [fixtureIndex, fixture] of fixtures.entries()) {
      const end = Math.max(fixture.duration || 0.25, ...fixture.events.map(event => event.time + (event.type === 'voice' ? 1.5 : event.type === 'cue' ? (event.judgement ? 0.20 : 0.14) : 0.12)));
      const frames = Math.ceil(end * RATE);
      const rendered = await renderSpec(page, fixture, RATE, frames);
      const pcm = Buffer.from(rendered.pcm, 'base64');
      const wav = makeWav(pcm, frames, RATE);
      const filename = `${fixture.name}.wav`;
      fs.writeFileSync(path.join(directory, filename), wav);
      let postPeak = 0;
      for (let offset = 0; offset < pcm.length; offset += 2) postPeak = Math.max(postPeak, Math.abs(pcm.readInt16LE(offset)) / 32768);
      const record = {
        file: `${label}/${filename}`,
        title: fixture.title,
        frames,
        durationSeconds: Number((frames / RATE).toFixed(6)),
        sampleRate: RATE,
        channels: 2,
        encoding: 'PCM signed 16-bit little-endian',
        eventCount: fixture.events.length,
        events: fixture.events,
        ...(fixture.roundSeed === undefined ? {} : { roundSeed: fixture.roundSeed, selectedTargets: fixture.selectedTargets }),
        prerenderFloatPeak: rendered.prerenderPeak,
        prerenderFloatPeakDbfs: dbfs(rendered.prerenderPeak),
        prerenderSamplesAtOrAbove1: rendered.atOrAboveFullScale,
        postConversionPeak: postPeak,
        postConversionPeakDbfs: dbfs(postPeak),
        sha256: hash(wav),
      };
      waveRecords.push(record);
      console.log(`[${label}] WAV ${fixtureIndex + 1}/${fixtures.length}: ${filename}`);
    }
    if (withNoise) {
      console.log(`[${label}] rendering isolated noise-test cues`);
      const cueRenders = [];
      for (let labelIndex = 0; labelIndex < noise.labels.length; labelIndex += 1) {
        for (const judgement of [false, true]) {
          const spec = { events: [{ type: 'cue', time: 0.012, target: { lane: labelIndex >> 1, decoy: Boolean(labelIndex % 2) }, judgement }] };
          const rendered = await renderSpec(page, spec, noise.rate, noise.frames, true);
          cueRenders.push(floatsFromBase64(rendered.float32, noise.frames));
        }
      }
      noiseReport = noise.runNoise(cueRenders, sourceHash, browser.version());
      fs.writeFileSync(path.join(directory, 'noise-report.json'), `${JSON.stringify(noiseReport, null, 2)}\n`);
      console.log(`[${label}] noise retest complete; +6 dB gate ${noiseReport.gate.passed ? 'passed' : 'FAILED'}`);
    }
    return { sourceSha256: sourceHash, waves: waveRecords, noise: noiseReport };
  } finally {
    try {
      await context?.close();
    } finally {
      await new Promise(resolve => local.server.close(resolve));
    }
  }
}

function parseArgs(args) {
  let out = null;
  let withNoise = true;
  let currentLabel = 'm4c';
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--out' && args[index + 1]) out = args[++index];
    else if (args[index] === '--current-label' && args[index + 1]) currentLabel = args[++index];
    else if (args[index] === '--skip-noise') withNoise = false;
    else throw new Error(`Unknown or incomplete argument: ${args[index]}`);
  }
  if (!out) throw new Error('Usage: node tools/sound-preview/render.cjs --out <directory> [--current-label m4d] [--skip-noise]');
  if (!/^m\d+[a-z]+$/.test(currentLabel)) throw new Error('Current label must be a milestone label such as m4d');
  return { out: path.resolve(process.cwd(), out), withNoise, currentLabel };
}

async function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  fs.mkdirSync(options.out, { recursive: true });
  const currentSource = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const baselineSource = execFileSync('git', ['show', `${BASELINE_REF}:game.js`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const engine = require(path.join(ROOT, 'engine.js'));
  const fixtures = makeFixtures(engine);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const versions = { chrome: browser.version(), baselineRef: BASELINE_REF, currentSource: 'game.js', sampleRate: RATE, channels: 2, pcm: 'signed 16-bit little-endian' };
    const sources = {};
    sources.baseline = await renderSource(browser, baselineSource, 'm3', options.out, fixtures, options.withNoise);
    sources.current = await renderSource(browser, currentSource, options.currentLabel, options.out, fixtures, options.withNoise);
    const manifest = {
      tool: 'tools/sound-preview',
      generatedAt: new Date().toISOString(),
      versions,
      sourceSha256: { baseline: sources.baseline.sourceSha256, current: sources.current.sourceSha256 },
      mode: 'Loopback game page, instrumented in-memory source, production lexical cue functions, native OfflineAudioContext, muted headless Chrome; no audible playback or non-loopback requests.',
      productionAudioPath: 'When available, the production createAudioContext function initializes the native offline facade; archived builds without it use initAudioFromGesture. The facade only supplies a running state and virtual currentTime while binding all node methods to the native OfflineAudioContext. Production playCue/playResultSound and graph/master setup remain source-defined.',
      fixtureProtocol: 'Same scenario timings and deterministic engine seed; middle ticks are rendered only for the build whose production scheduler supports them. Seven 48 kHz stereo 16-bit WAVs per source.',
      noiseProtocol: options.withNoise ? 'Six isolated lane/decoy labels, preview and judgement cue per label, paired synthetic +12/+6/0 dB scenes, 64 replicates per label and cue type.' : 'Skipped by --skip-noise.',
      noiseClassificationLimit: 'When enabled, this is a digital template classification test on synthetic noise; not human listening or hardware playback.',
      fixtures: fixtures.map(({ name, title, events, roundSeed, selectedTargets }) => ({ name, title, ...(roundSeed === undefined ? {} : { roundSeed, selectedTargets }), events })),
      sources,
    };
    fs.writeFileSync(path.join(options.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(JSON.stringify({ out: options.out, chrome: versions.chrome, wavCount: 14, noise: options.withNoise ? {
      baseline6dB: sources.baseline.noise.gate,
      current6dB: sources.current.noise.gate,
    } : 'skipped' }, null, 2));
  } finally {
    await browser.close();
  }
}

if (require.main === module) main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

module.exports = { BASELINE_REF, RATE, makeFixtures, injectBridge, makeWav, floatsFromBase64, parseArgs, main, createServer, renderSpec, renderSource };