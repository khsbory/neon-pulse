'use strict';

const { performance } = require('node:perf_hooks');
const { foregroundChrome, samplePage, stats } = require('../feel/chrome.cjs');

const CHECK_IDS = ['judge-latency', 'audio-schedule', 'frames', 'soak', 'soak-heap'];
const MAX_SOAK_MS = 2 * 60 * 60 * 1000;
const START_TRANSITION_TIMEOUT_MS = 8000;
const DEFAULT_GATES = { judgeP95: 10, audioP95: 10, frameP95: 16.7, frameP99: 33, heapGrowthPct: 10 };
const MIN_SAMPLES = { judge: 15, audio: 15, frame: 60 };

/** @typedef {{start?: string, startButton?: string, next?: string, nextButton?: string, results?: string, arena?: string, score?: string, combo?: string, best?: string}} RuntimeSelectors */
/** @typedef {{left?: string, ArrowLeft?: string, down?: string, ArrowDown?: string, right?: string, ArrowRight?: string, enter?: string}} RuntimeKeyMap */
/** @typedef {{state?: string, getState?: string, recording?: string, getRecording?: string, probe?: string, feelProbe?: string}} RuntimeHooks */
/** @typedef {Partial<Record<keyof typeof DEFAULT_GATES, number>> & {judgeMinSamples?: number, audioMinSamples?: number, frameMinSamples?: number}} RuntimeGateOverrides */
/** @typedef {{selectors?: RuntimeSelectors, keys?: string[] | RuntimeKeyMap, hooks?: RuntimeHooks, gates?: RuntimeGateOverrides, minimumSamples?: Partial<Record<'judge' | 'audio' | 'frame', number>>, heapWarmupRounds?: number, soakMs?: number}} RuntimeConfig */

/**
 * Run real-time gameplay in an isolated Playwright context and return the five
 * runtime checks. `config.selectors` accepts start/startButton, next/nextButton,
 * results and arena selectors; `config.keys` accepts a lane-ordered array or
 * left/down/right keys. `config.hooks.state` and `.recording` may be JavaScript
 * expressions (defaults use `window.__game`); `.probe` is the writable path of
 * the live feel hook (default `window.__feelProbe`). Gate overrides are read
 * from `config.gates`. The supplied browser is never closed.
 *
 * @param {{browser: import('playwright').Browser, url: string, config?: RuntimeConfig,
 *   soakMs?: number, headed?: boolean}} options
 * @returns {Promise<{checks: Array<{id: string, status: 'PASS'|'FAIL'|'MANUAL CHECK', detail: string, metrics?: object}>, environment: object}>}
 */
async function runRuntime({ browser, url, config = {}, soakMs, headed = true } = {}) {
  return run({ browser, url, config, durationMs: soakMs ?? config.soakMs ?? 600000, headed, probe: false });
}

/**
 * Run the same real-time sampling and performance gates for a short fixture
 * window. This deliberately does not complete a full 90-second round or claim
 * a full soak; the default 39 seconds permits comparison before and after 30s.
 *
 * @param {{browser: import('playwright').Browser, url: string, config?: RuntimeConfig,
 *   ms?: number, headed?: boolean}} options
 * @returns {Promise<{checks: Array<{id: string, status: 'PASS'|'FAIL'|'MANUAL CHECK', detail: string, metrics?: object}>, environment: object}>}
 */
async function runRuntimeProbe({ browser, url, config = {}, ms = 39000, headed = true } = {}) {
  return run({ browser, url, config, durationMs: ms, headed, probe: true });
}

/** @param {RuntimeConfig} [config] */
function normalizedConfig(config = {}) {
  const selectors = config.selectors || {};
  const keyConfig = config.keys || {};
  const laneKeys = Array.isArray(keyConfig)
    ? keyConfig
    : [keyConfig.left || keyConfig.ArrowLeft || 'ArrowLeft',
      keyConfig.down || keyConfig.ArrowDown || 'ArrowDown',
      keyConfig.right || keyConfig.ArrowRight || 'ArrowRight'];
  const hooks = config.hooks || {};
  const gates = { ...DEFAULT_GATES };
  for (const key of Object.keys(gates)) {
    if (Number.isFinite(config.gates?.[key]) && config.gates[key] >= 0) gates[key] = config.gates[key];
  }
  const minimumSamples = {
    judge: validMinimum(config.minimumSamples?.judge ?? config.gates?.judgeMinSamples, MIN_SAMPLES.judge),
    audio: validMinimum(config.minimumSamples?.audio ?? config.gates?.audioMinSamples, MIN_SAMPLES.audio),
    frame: validMinimum(config.minimumSamples?.frame ?? config.gates?.frameMinSamples, MIN_SAMPLES.frame),
  };
  return {
    selectors: {
      start: selectors.start || selectors.startButton || '#start-button',
      next: selectors.next || selectors.nextButton || '#next-button',
      results: selectors.results || '#results-content',
      arena: selectors.arena || '#arena-wrap',
      score: selectors.score || '#score-value',
      combo: selectors.combo || '#combo-value',
      best: selectors.best || '#best-value',
    },
    keys: laneKeys,
    enterKey: keyConfig.enter || 'Enter',
    hooks: {
      state: hooks.state || hooks.getState || 'window.__game.getState()',
      recording: hooks.recording || hooks.getRecording || 'window.__game.getRecording()',
      probe: hooks.probe || hooks.feelProbe || 'window.__feelProbe',
    },
    gates,
    minimumSamples,
    heapWarmupRounds: Number.isInteger(config.heapWarmupRounds) && config.heapWarmupRounds >= 1
      ? config.heapWarmupRounds : 5,
  };
}

/**
 * @param {number | undefined} value
 * @param {number} fallback
 */
function validMinimum(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function isLocalUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'file:' || parsed.protocol === 'about:') return true;
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '::1' || host === '[::1]' ||
      /^127(?:\.\d{1,3}){3}$/.test(host);
  } catch (_) {
    return false;
  }
}

function isLocalRequest(value) {
  if (/^(data|blob):/i.test(value)) return true;
  return isLocalUrl(value);
}

function check(id, status, detail, metrics) {
  return { id, status, detail, ...(metrics ? { metrics } : {}) };
}

function formatError(error) {
  return String(error?.message || error).slice(0, 1000);
}

function silenceWebAudio() {
  let muted = false;
  try {
    const AudioContextType = /** @type {typeof AudioContext | undefined} */ (
      window.AudioContext || Reflect.get(window, 'webkitAudioContext')
    );
    let prototype = AudioContextType?.prototype;
    let descriptor;
    while (prototype && !descriptor) {
      descriptor = Object.getOwnPropertyDescriptor(prototype, 'destination');
      prototype = Object.getPrototypeOf(prototype);
    }
    if (AudioContextType && descriptor?.get && Object.getOwnPropertyDescriptor(AudioContextType.prototype, 'destination')?.configurable !== false) {
      /** @type {WeakMap<BaseAudioContext, GainNode>} */
      const nodes = new WeakMap();
      Object.defineProperty(AudioContextType.prototype, 'destination', {
        configurable: true,
        enumerable: descriptor.enumerable,
        /** @this {BaseAudioContext} */
        get() {
          let node = nodes.get(this);
          if (!node) {
            node = this.createGain();
            node.gain.value = 0;
            node.connect(descriptor.get.call(this));
            nodes.set(this, node);
          }
          return node;
        },
      });
      muted = true;
    }
  } catch (_) {
    muted = false;
  }
  window.__boothRuntimeAudioMuted = muted;
}

function installFrameSampler(keys) {
  const runtime = {
    active: false,
    raf: 0,
    lastFrame: null,
    firstPlayAt: null,
    frames: [],
    pre30: [],
    post30: [],
    focusFailures: 0,
    beginFrames() {
      if (this.active) return;
      this.active = true;
      this.lastFrame = null;
      if (this.firstPlayAt === null) this.firstPlayAt = performance.now();
      const tick = timestamp => {
        if (!this.active) return;
        const validFocus = document.visibilityState === 'visible' && document.hasFocus();
        if (this.lastFrame !== null && validFocus) {
          const delta = timestamp - this.lastFrame;
          if (Number.isFinite(delta) && delta >= 0) {
            const elapsed = timestamp - this.firstPlayAt;
            this.frames.push(delta);
            (elapsed < 30000 ? this.pre30 : this.post30).push(delta);
          }
        } else if (!validFocus) {
          this.focusFailures += 1;
        }
        this.lastFrame = timestamp;
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    },
    endFrames() {
      this.active = false;
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.lastFrame = null;
    },
    probes: { judge: [], audio: [], invalid: 0, calls: 0, hitJudges: 0, seen: new Set() },
    inputTimes: new Map(),
    enter: null,
  };
  window.__boothRuntime = runtime;
  window.addEventListener('keydown', event => {
    if (event.key === 'Enter') runtime.enter = { trusted: event.isTrusted, target: event.target, at: event.timeStamp };
    if (keys.includes(event.key)) runtime.inputTimes.set(event.timeStamp, event.isTrusted);
  }, true);
}

function hookExpression(expression, fallback) {
  if (typeof expression !== 'string' || !expression.trim()) return fallback;
  const value = expression.trim();
  if (/^(?:window\.)?[\w$]+(?:\.[\w$]+)*$/.test(value) && !value.startsWith('window.')) return `window.${value}`;
  return value;
}

async function installProbe(page, probePath) {
  const normalizedPath = String(probePath || 'window.__feelProbe').replace(/^window\./, '');
  const parts = normalizedPath.split('.').filter(Boolean);
  if (!parts.length) throw new Error('Invalid feel-probe hook path');
  return page.evaluate(path => {
    const runtime = window.__boothRuntime;
    let owner = window;
    for (const part of path.slice(0, -1)) {
      owner = owner?.[part];
      if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return false;
    }
    const key = path[path.length - 1];
    const original = owner[key];
    owner[key] = function boothFeelProbe(payload) {
      let originalError;
      try {
        if (typeof original === 'function') original.call(this, payload);
      } catch (error) {
        originalError = error;
      }
      runtime.probes.calls += 1;
      if (!payload || typeof payload !== 'object') {
        runtime.probes.invalid += 1;
      } else if (payload.kind === 'judge' || payload.kind === 'audio') {
        const endKey = payload.kind === 'judge' ? 'tJudge' : 'tAudio';
        const elapsed = payload[endKey] - payload.tInput;
        if (!Number.isFinite(payload.tInput) || !Number.isFinite(payload[endKey]) ||
            !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 1000 ||
            runtime.inputTimes.get(payload.tInput) !== true ||
            runtime.probes.seen.has(`${payload.kind}:${payload.tInput}`) ||
            (payload.kind === 'audio' && payload.id == null)) {
          runtime.probes.invalid += 1;
        } else {
          runtime.probes.seen.add(`${payload.kind}:${payload.tInput}`);
          if (payload.kind === 'judge') {
            runtime.probes.judge.push(elapsed);
            if (payload.grade === 'hit' || payload.grade === 'perfect') runtime.probes.hitJudges += 1;
          } else {
            runtime.probes.audio.push(elapsed);
          }
        }
      }
      if (originalError) throw originalError;
    };
    return true;
  }, parts);
}

async function readGame(page, hooks) {
  const expressions = {
    state: readExpression(hooks.state, 'window.__game.getState()'),
    recording: readExpression(hooks.recording, 'window.__game.getRecording()'),
  };
  return page.evaluate(({ stateExpression, recordingExpression }) => {
    return {
      state: (new Function(`return ${stateExpression};`)).call(window),
      recording: (new Function(`return ${recordingExpression};`)).call(window),
    };
  }, { stateExpression: expressions.state, recordingExpression: expressions.recording });
}

function readExpression(expression, fallback) {
  const source = hookExpression(expression, fallback);
  return `(() => { const value = (new Function('return (' + ${JSON.stringify(source)} + ');')).call(window); return typeof value === 'function' ? value.call(window) : value; })()`;
}

async function activateRound(page, selector, selectors, enterKey, hooks, counters) {
  const button = page.locator(selector);
  await button.waitFor({ state: 'visible', timeout: 10000 });
  await button.focus();
  await page.keyboard.press(enterKey);
  const entered = await page.evaluate(expected => {
    const mark = window.__boothRuntime.enter;
    const target = document.querySelector(expected);
    return { trusted: !!mark?.trusted && mark.target === target, targetFound: !!target };
  }, selector);
  if (!entered.targetFound || !entered.trusted) throw new Error(`Start transition was not a trusted Enter on ${selector}`);

  // With the default announcer, a trusted Enter starts a count-in before game-clock zero.
  // Poll the existing readback from Node, so the page's CSP need not allow eval inside timer callbacks.
  const transitionDeadline = performance.now() + START_TRANSITION_TIMEOUT_MS;
  let game = await readGame(page, hooks);
  while (game.state?.phase !== 'playing' && performance.now() < transitionDeadline) {
    await waitUntil(Math.min(transitionDeadline, performance.now() + 25));
    game = await readGame(page, hooks);
  }
  const state = game.state;
  if (!state || state.phase !== 'playing') {
    throw new Error(`Game did not enter playing phase within ${START_TRANSITION_TIMEOUT_MS} ms after trusted Enter: ${JSON.stringify(state && { phase: state.phase })}`);
  }
  const score = Number(state.score);
  const combo = Number(state.combo);
  const best = Number(state.bestCombo ?? state.best);
  const dom = await page.evaluate(({ scoreSelector, comboSelector, bestSelector }) => {
    const text = selector => document.querySelector(selector)?.textContent?.trim() ?? null;
    const numeric = value => value === null ? null : Number(value.replace(/[^\d-]/g, ''));
    return {
      score: numeric(text(scoreSelector)),
      combo: numeric(text(comboSelector)),
      best: numeric(text(bestSelector)),
    };
  }, { scoreSelector: selectors.score, comboSelector: selectors.combo, bestSelector: selectors.best });
  const reset = {
    trustedEnter: entered.trusted,
    phase: state.phase,
    score,
    combo,
    bestCombo: best,
    recording: Array.isArray(game.recording) ? game.recording.length : null,
    displayed: dom,
  };
  if (score !== 0 || combo !== 0 || best !== 0 || reset.recording !== 0 ||
      dom.score !== 0 || dom.combo !== 0 || dom.best !== 0) counters.staleResets += 1;
  if (!Array.isArray(state.targets) || !state.targets.length) throw new Error('Game state hook did not provide a target schedule');
  if (!Array.isArray(game.recording)) throw new Error('Recording hook did not return an array');
  await page.locator(selectors.arena).focus();
  await page.evaluate(() => window.__boothRuntime.beginFrames());
  return { state, reset, startedAt: performance.now() };
}

async function collectRound(page, hooks) {
  const game = await readGame(page, hooks);
  return { state: game.state, recording: game.recording };
}

async function waitUntil(deadline) {
  const remaining = deadline - performance.now();
  if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
}

async function run({ browser, url, config, durationMs, headed, probe }) {
  const normalized = normalizedConfig(config);
  const startedAt = new Date().toISOString();
  const environment = {
    startedAt,
    url: typeof url === 'string' ? url : null,
    platform: process.platform,
    browserVersion: null,
    headed: !!headed,
    foreground: null,
    foregroundSamples: [],
    audioMutedGain: false,
    wallMs: 0,
    observedPlayMs: 0,
    localOnly: true,
    blockedRequests: [],
    errors: [],
    crashes: 0,
    notes: [],
  };
  const counters = { staleResets: 0, activityFailures: 0, rounds: 0, acceptedInputs: 0, hitJudges: 0 };
  const errors = [];
  const contextErrors = [];
  const data = { judge: [], audio: [], invalid: 0, calls: 0, hitJudges: 0, frames: [], pre30: [], post30: [], focusFailures: 0 };
  let context;
  let page;
  let cdp;
  let foreground;
  let foregroundReady = false;
  let foregroundReason = '';
  let runStart;
  let runtimeFailure = null;
  let monitorStop = false;
  let stopMonitor;
  let monitorPromise;
  let heapBaseline = null;
  let heapFinal = null;
  let heapError = null;
  const heapSamples = [];
  let browserDisconnectedHandler;
  const maxDuration = probe ? 120000 : MAX_SOAK_MS;

  const logError = error => {
    const message = formatError(error);
    errors.push(message);
    if (environment.errors.length < 20) environment.errors.push(message);
  };
  const focusIsValid = sample => !!sample?.visible && sample.focused &&
    (process.platform !== 'darwin' || sample.nativeFrontmost === true);

  async function collectSession() {
    if (!browser || typeof browser.newContext !== 'function') return 'A Playwright Browser instance is required';
    if (!isLocalUrl(url)) return 'Only local file://, localhost, and loopback URLs are allowed';
    if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > maxDuration) {
      return `Duration must be between 1 and ${maxDuration} milliseconds`;
    }
    if (!Array.isArray(normalized.keys) || normalized.keys.length !== 3 || normalized.keys.some(key => typeof key !== 'string' || !key)) {
      return 'config.keys must provide exactly three lane keys';
    }
    environment.browserVersion = typeof browser.version === 'function' ? browser.version() : null;
    context = await browser.newContext({
      viewport: headed ? null : { width: 1280, height: 720 },
      ...(headed ? {} : { deviceScaleFactor: 1 }),
      serviceWorkers: 'block',
    });
    context.on('requestfailed', request => {
      const failure = request.failure()?.errorText || 'request failed';
      contextErrors.push(`${request.url()}: ${failure}`);
      logError(`Request failed (${failure}): ${request.url()}`);
    });
    await context.route('**/*', route => {
      const requestUrl = route.request().url();
      if (isLocalRequest(requestUrl)) return route.continue();
      environment.localOnly = false;
      if (environment.blockedRequests.length < 20) environment.blockedRequests.push(requestUrl);
      logError(`Blocked non-local request: ${requestUrl}`);
      return route.abort();
    });
    await context.addInitScript(silenceWebAudio);
    await context.addInitScript(installFrameSampler, normalized.keys);
    page = await context.newPage();
    page.on('pageerror', logError);
    page.on('crash', () => { environment.crashes += 1; logError('Page crashed'); });
    page.on('console', message => { if (message.type() === 'error') logError(message.text()); });
    browserDisconnectedHandler = () => logError('Browser disconnected during runtime check');
    browser.on('disconnected', browserDisconnectedHandler);
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const probeInstalled = await installProbe(page, normalized.hooks.probe);
    if (!probeInstalled) return `Feel-probe hook was not writable: ${normalized.hooks.probe}`;
    cdp = await context.newCDPSession(page);

    if (headed && process.platform === 'darwin') {
      try {
        foreground = await foregroundChrome(browser, page, cdp);
        foregroundReady = focusIsValid(foreground.window);
        environment.foreground = foreground.window;
        if (!foregroundReady) foregroundReason = 'Chrome is not the native foreground app';
      } catch (error) {
        foregroundReason = `Native foreground verification unavailable: ${formatError(error)}`;
      }
    } else if (headed) {
      try {
        await page.bringToFront();
        const sample = await page.evaluate(samplePage);
        environment.foreground = sample;
        foregroundReady = focusIsValid(sample);
        if (!foregroundReady) foregroundReason = 'Browser document is not visible and focused';
        environment.notes.push('Non-macOS foreground validation uses document.visibilityState and document.hasFocus after bringing the page to front.');
      } catch (error) {
        foregroundReason = `Document foreground verification unavailable: ${formatError(error)}`;
      }
    } else {
      foregroundReason = 'Headless/non-headed execution is not valid evidence for foreground frame performance';
      environment.notes.push('No headless frame-rate substitute was used.');
    }
    if (!foregroundReady && foregroundReason) environment.notes.push(foregroundReason);
    environment.audioMutedGain = await page.evaluate(() => !!window.__boothRuntimeAudioMuted);
    if (!environment.audioMutedGain) environment.notes.push('Muted WebAudio destination was unavailable; the supplied browser must be launched muted to guarantee silent playback.');

    const sampleForeground = async () => {
      let sample;
      if (foreground?.sample) sample = await foreground.sample();
      else sample = await page.evaluate(samplePage);
      environment.foregroundSamples.push(sample);
      if (!focusIsValid(sample)) {
        foregroundReady = false;
        foregroundReason = 'Foreground/visibility/focus was lost during frame sampling';
      }
      return sample;
    };
    if (headed && foregroundReady) {
      monitorPromise = (async () => {
        while (!monitorStop) {
          await Promise.race([
            new Promise(resolve => setTimeout(resolve, 10000)),
            new Promise(resolve => { stopMonitor = resolve; }),
          ]);
          stopMonitor = null;
          if (monitorStop || !page || page.isClosed()) break;
          try {
            await sampleForeground();
          } catch (error) {
            foregroundReady = false;
            foregroundReason = `Foreground sample failed: ${formatError(error)}`;
          }
        }
      })();
    }

    const takeHeap = async phase => {
      if (!cdp) throw new Error('Isolated page CDP session unavailable');
      await cdp.send('HeapProfiler.enable');
      await cdp.send('HeapProfiler.collectGarbage');
      const usage = await cdp.send('Runtime.getHeapUsage');
      const sample = { phase, at: new Date().toISOString(), usedSize: usage.usedSize, totalSize: usage.totalSize };
      heapSamples.push(sample);
      return sample;
    };

    const startSelector = normalized.selectors.start;
    const nextSelector = normalized.selectors.next;
    const startInitial = async first => {
      const selector = first ? startSelector : nextSelector;
      const activated = await activateRound(page, selector, normalized.selectors,
        normalized.enterKey, normalized.hooks, counters);
      if (!runStart) runStart = performance.now();
      const state = activated.state;
      const roundStart = performance.now() - Math.max(0, Number(state.elapsedMs) || 0);
      return { ...activated, roundStart };
    };

    let first = true;
    let continueSoak = true;
    while (continueSoak) {
      const round = await startInitial(first);
      first = false;
      const inputCountBeforeRound = counters.acceptedInputs;
      const targets = round.state.targets
        .filter(target => target && !target.decoy && Number.isFinite(target.time) && Number.isInteger(target.lane))
        .sort((a, b) => a.time - b.time);
      const roundDuration = Number(round.state.roundDurationMs) || 90000;
      if (!targets.length) return 'No playable targets were found in the game state';
      const roundDeadline = round.roundStart + roundDuration;
      const inputDeadline = probe ? Math.min(roundDeadline, round.roundStart + durationMs) : roundDeadline;
      for (const target of targets) {
        const deadline = round.roundStart + target.time;
        if (deadline >= inputDeadline) break;
        await waitUntil(deadline);
        if (performance.now() >= inputDeadline) break;
        await page.keyboard.press(normalized.keys[target.lane]);
        counters.acceptedInputs += 1;
      }

      if (probe) {
        await waitUntil(round.roundStart + durationMs);
        await page.evaluate(() => window.__boothRuntime.endFrames());
        const partial = await collectRound(page, normalized.hooks);
        counters.rounds = 1;
        counters.activityFailures += !Array.isArray(partial.recording) || partial.recording.length === 0 ||
          partial.recording.length !== counters.acceptedInputs - inputCountBeforeRound ||
          !(Number(partial.state?.score) > 0) ? 1 : 0;
        environment.observedPlayMs = Math.max(0, performance.now() - runStart);
        continueSoak = false;
        break;
      }

      await page.locator(normalized.selectors.results).waitFor({ state: 'visible', timeout: roundDuration + 20000 });
      await page.evaluate(() => window.__boothRuntime.endFrames());
      const completed = await collectRound(page, normalized.hooks);
      counters.rounds += 1;
      const recordingCount = Array.isArray(completed.recording) ? completed.recording.length : 0;
      const state = completed.state || {};
      const elapsedMs = Number(state.elapsedMs) || 0;
      const activityOK = recordingCount > 0 && recordingCount === counters.acceptedInputs - inputCountBeforeRound &&
        Number(state.score) > 0 && Number(state.bestCombo ?? state.best) > 0 &&
        (state.phase === 'results' || elapsedMs >= roundDuration);
      if (!activityOK) counters.activityFailures += 1;

      if (counters.rounds === normalized.heapWarmupRounds) {
        try { heapBaseline = await takeHeap(`after-warmup-round-${counters.rounds}`); }
        catch (error) { heapError = formatError(error); }
      }
      environment.observedPlayMs = performance.now() - runStart;
      if (environment.observedPlayMs >= durationMs) {
        if (heapBaseline) {
          try { heapFinal = await takeHeap('final'); }
          catch (error) { heapError = formatError(error); }
        }
        continueSoak = false;
      }
    }
    return null;
  }

  const recordFailure = error => {
    runtimeFailure = formatError(error);
    logError(error);
  };
  try {
    const failure = await collectSession();
    if (failure) recordFailure(failure);
  } catch (error) {
    recordFailure(error);
  } finally {
    monitorStop = true;
    stopMonitor?.();
    if (monitorPromise) await monitorPromise.catch(error => logError(error));
    if (page && !page.isClosed()) {
      try {
        const sampled = await page.evaluate(() => {
          window.__boothRuntime?.endFrames();
          const p = window.__boothRuntime?.probes;
          const r = window.__boothRuntime;
          return {
            judge: p?.judge || [], audio: p?.audio || [], invalid: p?.invalid || 0,
            calls: p?.calls || 0, hitJudges: p?.hitJudges || 0,
            frames: r?.frames || [], pre30: r?.pre30 || [], post30: r?.post30 || [], focusFailures: r?.focusFailures || 0,
          };
        });
        Object.assign(data, sampled);
      } catch (error) {
        logError(error);
      }
      try {
        if (cdp) await cdp.detach();
      } catch (_) { }
    }
    if (context) {
      try { await context.close(); }
      catch (error) { logError(error); }
    }
    if (browserDisconnectedHandler) browser.off('disconnected', browserDisconnectedHandler);
    environment.wallMs = runStart ? Math.max(0, performance.now() - runStart) : 0;
    environment.endedAt = new Date().toISOString();
    environment.rounds = counters.rounds;
    environment.acceptedInputs = counters.acceptedInputs;
    environment.staleResets = counters.staleResets;
    environment.activityFailures = counters.activityFailures;
    environment.heapSamples = heapSamples;
    if (heapError) environment.heapError = heapError;
    if (contextErrors.length) environment.requestFailures = contextErrors.slice(0, 20);
    if (runtimeFailure) environment.failure = runtimeFailure;
  }

  const judgeStats = stats(data.judge);
  const audioStats = stats(data.audio);
  const frameStats = stats(data.frames);
  const preStats = stats(data.pre30);
  const postStats = stats(data.post30);
  const recordedCount = counters.acceptedInputs;
  const judgeMissing = Math.max(0, recordedCount - data.judge.length);
  const audioMissing = Math.max(0, data.hitJudges - data.audio.length);
  const judgeOK = !runtimeFailure && errors.length === 0 && data.invalid === 0 && judgeMissing === 0 &&
    data.judge.length >= normalized.minimumSamples.judge && judgeStats.p95 !== null && judgeStats.p95 <= normalized.gates.judgeP95;
  const audioOK = !runtimeFailure && errors.length === 0 && data.invalid === 0 && audioMissing === 0 &&
    data.audio.length >= normalized.minimumSamples.audio && audioStats.p95 !== null && audioStats.p95 <= normalized.gates.audioP95;
  const judgeDetail = `p95 ${judgeStats.p95 ?? 'unavailable'} ms (limit ${normalized.gates.judgeP95} ms); samples ${data.judge.length}/${normalized.minimumSamples.judge} minimum; missing ${judgeMissing}; invalid ${data.invalid}.`;
  const audioDetail = `p95 ${audioStats.p95 ?? 'unavailable'} ms (limit ${normalized.gates.audioP95} ms); samples ${data.audio.length}/${normalized.minimumSamples.audio} minimum; missing ${audioMissing}; invalid ${data.invalid}; audio means scheduling only, not physical sound.`;

  let framesStatus = 'MANUAL CHECK';
  let framesDetail = foregroundReason || 'Foreground sampling was not available.';
  const frameEvidence = {
    all: frameStats,
    before30s: preStats,
    after30s: postStats,
    focusFailures: data.focusFailures,
    foregroundSamples: environment.foregroundSamples.length,
    limits: { p95: normalized.gates.frameP95, p99: normalized.gates.frameP99 },
  };
  if (foregroundReady && headed && data.focusFailures === 0) {
    const commonEnough = frameStats.n >= normalized.minimumSamples.frame;
    const fixtureEnough = !probe || (preStats.n >= normalized.minimumSamples.frame &&
      environment.observedPlayMs > 30000 && postStats.n >= normalized.minimumSamples.frame);
    if (commonEnough && fixtureEnough) {
      const allPass = frameStats.p95 <= normalized.gates.frameP95 && frameStats.p99 <= normalized.gates.frameP99;
      const segmentsPass = !probe || (preStats.p95 <= normalized.gates.frameP95 && preStats.p99 <= normalized.gates.frameP99 &&
        postStats.p95 <= normalized.gates.frameP95 && postStats.p99 <= normalized.gates.frameP99);
      framesStatus = allPass && segmentsPass && errors.length === 0 ? 'PASS' : 'FAIL';
      framesDetail = `Raw foreground rAF intervals: p95 ${frameStats.p95} ms / p99 ${frameStats.p99} ms; ` +
        `before 30s p95/p99 ${preStats.p95}/${preStats.p99} ms; after 30s ${postStats.p95}/${postStats.p99} ms.`;
    } else {
      framesStatus = 'FAIL';
      framesDetail = `Insufficient foreground rAF samples: all ${frameStats.n}, before 30s ${preStats.n}, after 30s ${postStats.n}; minimum ${normalized.minimumSamples.frame} per required segment.`;
    }
  }

  let soakStatus;
  let soakDetail;
  if (probe) {
    soakStatus = 'MANUAL CHECK';
    soakDetail = 'Probe mode is intentionally short and does not complete or certify a full soak.';
  } else {
    const observed = environment.observedPlayMs;
    const soakHealthy = !runtimeFailure && errors.length === 0 && environment.crashes === 0 &&
      counters.staleResets === 0 && counters.activityFailures === 0 && observed >= durationMs;
    soakStatus = soakHealthy ? 'PASS' : 'FAIL';
    soakDetail = `Observed ${Math.round(observed)} ms of real gameplay; requested at least ${Math.round(durationMs)} ms; ` +
      `rounds ${counters.rounds}; errors ${errors.length}; crashes ${environment.crashes}; stale resets ${counters.staleResets}; activity failures ${counters.activityFailures}.`;
  }

  let heapStatus = 'MANUAL CHECK';
  let heapDetail;
  let heapGrowthPct = null;
  if (probe) {
    heapDetail = 'MANUAL CHECK: probe mode performs no full soak or warm-up/final heap milestone.';
  } else if (heapError) {
    heapDetail = `MANUAL CHECK: isolated CDP HeapProfiler sampling unavailable: ${heapError}`;
  } else if (!heapBaseline || !heapFinal || !Number.isFinite(heapBaseline.usedSize) || !Number.isFinite(heapFinal.usedSize) || heapBaseline.usedSize <= 0) {
    heapDetail = 'MANUAL CHECK: both post-warm-up and final forced-GC heap samples were not available.';
  } else {
    heapGrowthPct = 100 * (heapFinal.usedSize / heapBaseline.usedSize - 1);
    heapStatus = heapGrowthPct <= normalized.gates.heapGrowthPct && errors.length === 0 ? 'PASS' : 'FAIL';
    heapDetail = `Forced-GC JavaScript heap growth ${heapGrowthPct.toFixed(2)}% (limit ${normalized.gates.heapGrowthPct}%).`;
  }

  const checks = [
    check('judge-latency', judgeOK ? 'PASS' : 'FAIL', judgeDetail,
      { ...judgeStats, minimum: normalized.minimumSamples.judge, expected: recordedCount, missing: judgeMissing, invalid: data.invalid }),
    check('audio-schedule', audioOK ? 'PASS' : 'FAIL', audioDetail,
      { ...audioStats, minimum: normalized.minimumSamples.audio, expected: data.hitJudges, missing: audioMissing, invalid: data.invalid }),
    check('frames', framesStatus, framesDetail, frameEvidence),
    check('soak', soakStatus, soakDetail, { requestedMs: durationMs, observedPlayMs: environment.observedPlayMs, rounds: counters.rounds }),
    check('soak-heap', heapStatus, heapDetail,
      heapGrowthPct === null ? { baseline: heapBaseline, final: heapFinal } : { growthPct: heapGrowthPct, limitPct: normalized.gates.heapGrowthPct, baseline: heapBaseline, final: heapFinal }),
  ];
  if (checks.some(result => !CHECK_IDS.includes(result.id))) throw new Error('Internal error: unexpected runtime check id');
  return { checks, environment };
}

module.exports = { runRuntime, runRuntimeProbe };