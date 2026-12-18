'use strict';

/** @typedef {import('../types').BrowserGameHooks} BrowserGameHooks */
/** @typedef {import('../types').Target} Target */
/** @typedef {OscillatorNode & { __boothFrequency?: number }} InstrumentedOscillatorNode */
/** @typedef {[number, number, number]} RGBSample */
/** @typedef {RGBSample | null} PixelSample */
/** @typedef {{ ink: PixelSample[], background: PixelSample }} StripeContrastSample */
/** @typedef {{ label: string, ink: PixelSample[], background: PixelSample } | null} LabelContrastSample */
/** @typedef {{ stripe: StripeContrastSample[], labelSamples: LabelContrastSample[] }} ArenaContrastMeasurement */

const VIEWPORTS = [[1280, 720], [1920, 1080]];
const TEST_SEED = 24681357;
const pageGameHooks = require('./page/game-hooks.cjs');
const installCanvasTextCapture = require('./page/capture-canvas-text.cjs');
const measureArenaInPage = require('./page/measure-arena.cjs');

function errorText(error) {
  return error && error.message ? error.message : String(error);
}

function isLoopback(hostname) {
  return hostname === 'localhost' || hostname === '::1' || hostname === '[::1]'
    || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

function selector(selectors, name) {
  const value = selectors[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing config.selectors.${name}; provide a CSS selector or URL.`);
  }
  return value;
}

async function installBrowserInstrumentation(page, { trackKeys = false, captureAudio = false, captureCanvas = false, arenaSelector } = {}) {
  await page.addInitScript(({ trackKeys, captureAudio }) => {
    if (trackKeys) {
      window.__boothTrustedKeys = [];
      document.addEventListener('keydown', (event) => {
        window.__boothTrustedKeys.push({ key: event.key, trusted: event.isTrusted });
      }, true);
    }

    const baseAudio = window.BaseAudioContext;
    const baseAudioPrototype = baseAudio && baseAudio.prototype;
    const destinationDescriptor = baseAudioPrototype
      && Object.getOwnPropertyDescriptor(baseAudioPrototype, 'destination');

    if (destinationDescriptor && destinationDescriptor.get && destinationDescriptor.configurable) {
      Object.defineProperty(baseAudioPrototype, 'destination', {
        ...destinationDescriptor,
        /** @this {BaseAudioContext & { __boothMutedDestination?: GainNode }} */
        get() {
          if (!this.__boothMutedDestination) {
            const muted = this.createGain();
            muted.gain.value = 0;
            muted.connect(destinationDescriptor.get.call(this));
            Object.defineProperty(this, '__boothMutedDestination', { value: muted });
            if (captureAudio) {
              window.__boothMutedContexts.push({ gain: muted.gain.value });
            }
          }
          return this.__boothMutedDestination;
        },
      });
    }

    if (captureAudio) {
      window.__boothAudioEvents = [];
      window.__boothMutedContexts = [];
      window.__boothAudioContexts = [];
      window.__boothAudioResumeEvents = [];
      window.__boothTrustedAudioGestures = [];

      document.addEventListener('click', (event) => {
        if (!event.isTrusted || !(event.target instanceof Element)) return;
        const button = event.target.closest('#start-button, #next-button');
        if (button) window.__boothTrustedAudioGestures.push({
          id: window.__boothTrustedAudioGestures.length + 1,
          targetId: button.id,
          at: performance.now(),
        });
      }, true);

      if (baseAudioPrototype && typeof baseAudioPrototype.resume === 'function') {
        const resumeContext = baseAudioPrototype.resume;
        baseAudioPrototype.resume = function captureAudioResume(...args) {
          const gesture = window.__boothTrustedAudioGestures.at(-1);
          const event = {
            contextIndex: window.__boothAudioContexts.findIndex((item) => item.context === this),
            gestureId: gesture ? gesture.id : null,
            contextStateBefore: this.state,
            calledAt: performance.now(),
            completed: false,
          };
          window.__boothAudioResumeEvents.push(event);
          let result;
          try {
            result = resumeContext.apply(this, args);
          } catch (error) {
            event.error = error && error.message ? error.message : String(error);
            event.completedAt = performance.now();
            throw error;
          }
          if (result && typeof result.then === 'function') {
            result.then(() => {
              event.completed = true;
              event.contextStateAfter = this.state;
              event.completedAt = performance.now();
            }, (error) => {
              event.error = error && error.message ? error.message : String(error);
              event.contextStateAfter = this.state;
              event.completedAt = performance.now();
            });
          } else if (this.state === 'running') {
            event.completed = true;
            event.contextStateAfter = this.state;
            event.completedAt = performance.now();
          }
          return result;
        };
      }

      const NativeAudioContext = window.AudioContext || window.webkitAudioContext;
      if (NativeAudioContext) {
        const WrappedAudioContext = new Proxy(NativeAudioContext, {
          construct(target, args, newTarget) {
            const context = Reflect.construct(target, args, newTarget);
            window.__boothAudioContexts.push({ context, origin: context.currentTime, initialState: context.state });
            void context.destination;
            return context;
          },
        });
        if (window.AudioContext) window.AudioContext = WrappedAudioContext;
        else window.webkitAudioContext = WrappedAudioContext;
      }

      if (baseAudioPrototype && typeof baseAudioPrototype.createOscillator === 'function'
        && window.AudioParam && window.OscillatorNode) {
        const owners = new WeakMap();
        const createOscillator = baseAudioPrototype.createOscillator;
        baseAudioPrototype.createOscillator = function createCapturedOscillator(...args) {
          const oscillator = createOscillator.apply(this, args);
          owners.set(oscillator.frequency, oscillator);
          return oscillator;
        };

        const setValueAtTime = window.AudioParam.prototype.setValueAtTime;
        window.AudioParam.prototype.setValueAtTime = function captureFrequency(value, ...args) {
          const oscillator = owners.get(this);
          if (oscillator && Number.isFinite(value)) oscillator.__boothFrequency = value;
          return setValueAtTime.call(this, value, ...args);
        };

        const oscillatorStart = window.OscillatorNode.prototype.start;
        /** @this {InstrumentedOscillatorNode} */
        window.OscillatorNode.prototype.start = function captureOscillatorStart(...args) {
          const context = this.context;
          const contextRecord = window.__boothAudioContexts.find((item) => item.context === context);
          const when = args.length && Number.isFinite(args[0]) ? args[0] : context.currentTime;
          window.__boothAudioEvents.push({
            type: this.type,
            frequency: Number.isFinite(this.__boothFrequency) ? this.__boothFrequency : this.frequency.value,
            startMs: (when - (contextRecord ? contextRecord.origin : 0)) * 1000,
            nowMs: context.currentTime * 1000,
          });
          return oscillatorStart.apply(this, args);
        };
      }
    }

  }, { trackKeys, captureAudio });
  if (captureCanvas) {
    await page.addInitScript(installCanvasTextCapture, { arenaSelector, backgroundSelector: '#arena-background' });
  }
}

async function attachPage(session, page) {
  page.on('pageerror', (error) => session.pageErrors.push(error.message));
  await installBrowserInstrumentation(page, session.instrumentation);
  return page;
}

async function createSession(browser, origin, instrumentation = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.route('**/*', (route) => {
    let requestOrigin;
    try {
      requestOrigin = new URL(route.request().url()).origin;
    } catch (error) {
      return route.abort();
    }
    if (requestOrigin === origin) return route.continue();
    return route.abort();
  });
  const session = { context, pageErrors: [], instrumentation };
  session.page = await attachPage(session, await context.newPage());
  return session;
}

async function openPage(session, viewport) {
  const page = await attachPage(session, await session.context.newPage());
  if (viewport) await page.setViewportSize({ width: viewport[0], height: viewport[1] });
  return page;
}

async function loadApp(page, url, hookName) {
  await page.goto(url, { waitUntil: 'load' });
  if (hookName) await page.waitForFunction((name) => {
    const game = /** @type {BrowserGameHooks | undefined} */ (window[name]);
    return Boolean(game && game.getState);
  }, hookName);
}

async function openRoundPage(page, config, url, hookName) {
  const selectors = config.selectors || {};
  const start = selector(selectors, 'start');
  const next = selector(selectors, 'next');
  const keys = config.keys && config.keys.arrows;
  if (!Array.isArray(keys) || keys.length !== 3) throw new Error('config.keys.arrows must map three lane keys.');
  await loadApp(page, url, hookName);
  return { start, next, keys };
}

async function startRound(page, seed, buttonSelector, hookName) {
  await page.evaluate(({ value, name }) => {
    const game = /** @type {BrowserGameHooks | undefined} */ (window[name]);
    if (!game) throw new Error(`The configured app did not expose window.${name}.`);
    game.setSeed(value);
  }, { value: seed, name: hookName });
  await page.locator(buttonSelector).click();
  await page.waitForFunction((name) => {
    const game = /** @type {BrowserGameHooks | undefined} */ (window[name]);
    return Boolean(game && game.getState().phase === 'playing');
  }, hookName);
}

async function firstSolidTargets(page, hookName) {
  const targets = (await page.evaluate(pageGameHooks.readGameState, hookName)).targets.filter((target) => !target.decoy);
  return [0, 1, 2].map((lane) => targets.find((target) => target.lane === lane));
}

/**
 * @param {import('playwright').Page} page
 * @param {Target} target
 * @param {string} key
 * @param {string} hookName
 */
async function inputAt(page, target, key, hookName) {
  await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: target.time });
  await page.keyboard.press(key);
}

async function checkPageErrors(session) {
  if (session.pageErrors.length) {
    throw new Error(`Page JavaScript error: ${session.pageErrors.join(' | ')}`);
  }
}

async function measureArena(page, url, selectors, viewport, hookName) {
  await page.setViewportSize({ width: viewport[0], height: viewport[1] });
  await loadApp(page, url, hookName);
  await startRound(page, TEST_SEED, selector(selectors, 'start'), hookName);
  await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 1000 });
  return page.evaluate(measureArenaInPage, {
    arenaSelector: selector(selectors, 'arena'),
    wrapSelector: selector(selectors, 'arenaWrap'),
    viewportWidth: viewport[0],
    viewportHeight: viewport[1],
  });
}

function luminance(rgb) {
  const channels = rgb.map((value) => value / 255).map((value) => (
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  ));
  return channels.reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0);
}

/**
 * @param {PixelSample} first
 * @param {PixelSample} second
 */
function contrastRatio(first, second) {
  if (!first || !second) return 0;
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * @param {ArenaContrastMeasurement} measurement
 * @returns {{ judgementLine: number, laneText: Array<{ label: string, ratio: number }> }}
 */
function canvasContrast(measurement) {
  const stripeRatios = measurement.stripe.flatMap((sample) => sample.ink.map((ink) => contrastRatio(ink, sample.background)));
  const line = stripeRatios.length ? Math.max(...stripeRatios) : 0;
  const text = measurement.labelSamples.map((sample) => {
    if (!sample) return { label: 'missing', ratio: 0 };
    const ratios = sample.ink.map((ink) => contrastRatio(ink, sample.background)).filter((ratio) => ratio > 1);
    return { label: sample.label, ratio: ratios.length ? Math.max(...ratios) : 0 };
  });
  return { judgementLine: line, laneText: text };
}

async function runBrowser({ browser, url, config = {} }) {
  const selectors = config.selectors || {};
  const hookName = typeof config.hook === 'string' && config.hook ? config.hook : '__game';
  const appUrl = (() => {
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol) || !isLoopback(parsed.hostname)) {
        return new Error(`Expected an isolated loopback app URL, received ${parsed.origin}.`);
      }
      return parsed;
    } catch (error) {
      return error;
    }
  })();

  const results = [];
  const execute = async (id, body, instrumentation = {}) => {
    const fail = detail => { results.push({ id, status: id === 'sound-cues' ? 'MANUAL CHECK' : 'FAIL', detail }); };
    let session;
    try {
      if (appUrl instanceof Error) return fail(errorText(appUrl));
      if (!browser || typeof browser.newContext !== 'function') return fail('A Playwright Browser instance is required.');
      session = await createSession(browser, appUrl.origin, instrumentation);
      const outcome = await body(session);
      await checkPageErrors(session);
      results.push({
        id,
        status: outcome && outcome.status ? outcome.status : 'PASS',
        detail: outcome && outcome.detail ? outcome.detail : 'Check passed.',
        ...(outcome && outcome.metrics ? { metrics: outcome.metrics } : {}),
      });
    } catch (error) {
      fail(errorText(error));
    } finally {
      if (session) await session.context.close().catch(() => {});
    }
  };

  await execute('layout', async (session) => {
    const measurements = [];
    for (const viewport of VIEWPORTS) {
      const page = await openPage(session, viewport);
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction((name) => Boolean(window[name] && window[name].getState), hookName);
      await startRound(page, TEST_SEED, selector(selectors, 'start'), hookName);
      await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 1000 });
      const arena = await page.evaluate(({ arenaSelector, wrapSelector, width, height }) => {
        const canvas = document.querySelector(arenaSelector);
        const wrap = document.querySelector(wrapSelector);
        if (!canvas || !wrap) throw new Error(`Arena selector ${arenaSelector} or wrapper ${wrapSelector} did not match.`);
        const rect = canvas.getBoundingClientRect();
        const wrapRect = wrap.getBoundingClientRect();
        const marker = (window.__boothCanvasText || []).find((entry) => /JUDGEMENT LINE/i.test(entry.text));
        return {
          canvas: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
          wrap: { left: wrapRect.left, top: wrapRect.top, right: wrapRect.right, bottom: wrapRect.bottom },
          marker: marker ? { x: marker.x, y: marker.y + 9 } : null,
          scrollHeight: document.documentElement.scrollHeight,
          width,
          height,
        };
      }, { arenaSelector: selector(selectors, 'arena'), wrapSelector: selector(selectors, 'arenaWrap'), width: viewport[0], height: viewport[1] });
      if (arena.canvas.width <= 0 || arena.canvas.height <= 0
        || arena.canvas.left < 0 || arena.canvas.top < 0 || arena.canvas.right > viewport[0] + 1 || arena.canvas.bottom > viewport[1] + 1
        || arena.wrap.left < 0 || arena.wrap.top < 0 || arena.wrap.right > viewport[0] + 1 || arena.wrap.bottom > viewport[1] + 1
        || arena.scrollHeight > viewport[1] + 1) {
        throw new Error(`Arena or wrapper is clipped at ${viewport.join('x')}: ${JSON.stringify(arena)}.`);
      }
      if (!arena.marker || arena.marker.y <= arena.canvas.top || arena.marker.y >= Math.min(arena.canvas.bottom, viewport[1])) {
        throw new Error(`Judgement stripe is not inside the visible arena at ${viewport.join('x')}.`);
      }
      await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
      const next = await page.locator(selector(selectors, 'next')).evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, scrollHeight: document.documentElement.scrollHeight };
      });
      if (next.left < 0 || next.right > viewport[0] + 1 || next.top < 0 || next.bottom > viewport[1] + 1 || next.scrollHeight > viewport[1] + 1) {
        throw new Error(`Next button is physically clipped at ${viewport.join('x')}: ${JSON.stringify(next)}.`);
      }
      measurements.push({ viewport: `${viewport[0]}x${viewport[1]}`, canvas: arena.canvas, stripeY: arena.marker.y, nextButton: next });
    }
    return { detail: 'The arena, judgement stripe, and physical Next button fit both required viewports.', metrics: { viewports: measurements } };
  }, { captureCanvas: true, arenaSelector: selectors.arena });

  const runInputCheck = async (session, mapName) => {
    const page = session.page;
    await page.addInitScript(() => {
      window.__boothTrustedKeys = [];
      document.addEventListener('keydown', (event) => {
        window.__boothTrustedKeys.push({ key: event.key, trusted: event.isTrusted });
      }, true);
    });
    await loadApp(page, url, hookName);
    const keys = config.keys && config.keys[mapName];
    if (!Array.isArray(keys) || keys.length !== 3) throw new Error(`config.keys.${mapName} must map three lane keys.`);
    await startRound(page, TEST_SEED, selector(selectors, 'start'), hookName);
    const targets = await firstSolidTargets(page, hookName);
    if (targets.some((target) => !target)) throw new Error('Seeded schedule did not provide a solid target in every lane.');
    for (const target of targets.slice().sort((a, b) => a.time - b.time)) await inputAt(page, target, keys[target.lane], hookName);
    const snapshot = await page.evaluate(pageGameHooks.readGameSnapshot, hookName);
    const keysAtInput = await page.evaluate(() => window.__boothTrustedKeys);
    const evidence = { recording: snapshot.recording, score: snapshot.state.score, keys: keysAtInput };
    const lanes = evidence.recording.map((item) => item.lane).sort();
    if (JSON.stringify(lanes) !== JSON.stringify([0, 1, 2])) {
      throw new Error(`Expected one recorded input per lane; received ${JSON.stringify(evidence.recording)}.`);
    }
    const untimedTargets = targets.filter((target) => !evidence.recording.some((item) => (
      item.lane === target.lane && Math.abs(item.time - target.time) <= 1
    )));
    if (untimedTargets.length) throw new Error(`Input log did not match the deterministic judgement times: ${JSON.stringify(untimedTargets)}.`);
    if (evidence.recording.some((item) => item.time < 0) || evidence.score <= 0) {
      throw new Error(`Browser key input did not produce a positive judgement score: ${JSON.stringify(evidence)}.`);
    }
    const sentKeys = targets.map((target) => keys[target.lane]);
    const trusted = sentKeys.every((key) => evidence.keys.some((event) => event.key === key && event.trusted));
    if (!trusted) throw new Error(`Not all ${mapName} inputs were trusted browser key events: ${JSON.stringify(evidence.keys)}.`);
    return {
      detail: `Trusted ${mapName} key events reached all three lanes and were recorded by the game.`,
      metrics: { lanes: evidence.recording.map((item) => item.lane), score: evidence.score, trustedKeyCount: sentKeys.length },
    };
  };

  await execute('arrow-input', (session) => runInputCheck(session, 'arrows'));
  await execute('alternate-input', (session) => runInputCheck(session, 'alternate'));

  await execute('leaderboard', async (session) => {
    const { page } = session;
    const { start, next, keys } = await openRoundPage(page, config, url, hookName);

    const playAndFinish = async (seed, trigger, positiveRound) => {
      await startRound(page, seed, trigger, hookName);
      const targets = positiveRound ? (await page.evaluate(pageGameHooks.readGameState, hookName)).targets
        .filter((target) => !target.decoy).sort((a, b) => a.time - b.time) : [];
      const keyOffset = await page.evaluate(() => window.__boothTrustedKeys.length);
      if (positiveRound) {
        if (targets.length < 28) throw new Error(`Seed ${seed} provided only ${targets.length} solid targets; at least 28 are required.`);
        for (const target of targets) await inputAt(page, target, keys[target.lane], hookName);
      }
      const playedSnapshot = await page.evaluate(pageGameHooks.readGameSnapshot, hookName);
      const trustedKeys = await page.evaluate((offset) => window.__boothTrustedKeys.slice(offset), keyOffset);
      const played = { score: playedSnapshot.state.score, recording: playedSnapshot.recording, trustedKeys };
      if (positiveRound && (played.score <= 0 || played.recording.length !== targets.length
        || played.trustedKeys.length !== targets.length
        || played.trustedKeys.some((event, index) => !event.trusted || event.key !== keys[targets[index].lane]))) {
        throw new Error(`Seed ${seed} did not record positive score from every expected trusted hit: ${JSON.stringify({ targets: targets.length, ...played })}.`);
      }
      if (!positiveRound && (played.score !== 0 || played.recording.length !== 0 || played.trustedKeys.length !== 0)) {
        throw new Error(`Seed ${seed} zero-score audit round unexpectedly recorded input or score: ${JSON.stringify(played)}.`);
      }
      await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
      await page.waitForFunction(pageGameHooks.isGameInPhase, { name: hookName, phase: 'results' });
      const finalScore = (await page.evaluate(pageGameHooks.readGameState, hookName)).score;
      if (positiveRound ? finalScore <= 0 : finalScore !== 0) {
        throw new Error(`Seed ${seed} finalized with score ${finalScore}; expected ${positiveRound ? 'a positive' : 'zero'} stored score.`);
      }
      return finalScore;
    };

    const positiveScores = [];
    for (let round = 0; round < 4; round += 1) {
      const trigger = round === 0 ? start : next;
      positiveScores.push(await playAndFinish(TEST_SEED + round, trigger, true));
    }
    await playAndFinish(TEST_SEED + 99, next, false);

    const stored = await page.evaluate(() => {
      const runs = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        try {
          const value = JSON.parse(localStorage.getItem(key));
          if (value && typeof value.runId === 'string' && Number.isFinite(value.score)
            && Number.isSafeInteger(value.playerNumber) && Number.isFinite(value.bestCombo)) runs.push(value);
        } catch (error) {
          // Ignore non-run storage values.
        }
      }
      return runs;
    });
    const runIds = stored.map((run) => run.runId);
    const positiveRuns = stored.filter((run) => run.score > 0);
    const zeroRuns = stored.filter((run) => run.score === 0);
    if (stored.length !== 5 || new Set(runIds).size !== stored.length
      || new Set(stored.map((run) => run.playerNumber)).size !== stored.length) {
      throw new Error(`Expected five distinct storage audit records (four positive, one zero); found ${stored.length} records: ${JSON.stringify(stored.map(({ runId, score }) => ({ runId, score })))}.`);
    }
    if (positiveRuns.length !== 4 || zeroRuns.length !== 1 || positiveScores.some((score) => score <= 0)) {
      throw new Error(`Expected four positive runs and one zero-score audit record; stored scores were ${JSON.stringify(stored.map((run) => run.score))}.`);
    }

    const boardPath = selectors.scoreboard || config.scoreboard;
    if (typeof boardPath !== 'string' || boardPath.trim() === '') {
      throw new Error('Missing config.scoreboard; provide a same-origin URL or path.');
    }
    const boardUrl = new URL(boardPath, url);
    if (boardUrl.origin !== appUrl.origin) throw new Error(`Configured scoreboard must stay on the app origin: ${boardUrl.origin}.`);
    const boardPage = await openPage(session);
    await boardPage.goto(boardUrl.href, { waitUntil: 'load' });
    const rowSelector = selector(selectors, 'leaderboardRows');
    await boardPage.waitForFunction((rows) => document.querySelectorAll(rows).length > 0, rowSelector);
    /** @type {Array<{ playerNumber: number, score: number }>} */
    const visible = await boardPage.locator(rowSelector).evaluateAll((rows) => rows.map((row) => {
      const cells = [...(/** @type {HTMLTableRowElement} */ (row)).cells].map((cell) => cell.textContent.trim());
      const player = cells[1] && cells[1].match(/PLAYER\s+(\d+)/i);
      const score = cells[2] && Number(cells[2].replace(/[^\d-]/g, ''));
      return player && Number.isFinite(score) ? { playerNumber: Number(player[1]), score } : null;
    }).filter(Boolean));
    const visibleIds = visible.map((run) => `${run.playerNumber}:${run.score}`);
    if (new Set(visibleIds).size !== visibleIds.length) throw new Error(`Rendered leaderboard contains duplicate positive rows: ${JSON.stringify(visible)}.`);
    const missing = positiveRuns.filter((run) => !visible.some((row) => row.playerNumber === run.playerNumber && row.score === run.score));
    if (missing.length) throw new Error(`Rendered leaderboard omitted saved positive runs: ${JSON.stringify(missing.map((run) => ({ playerNumber: run.playerNumber, score: run.score })))}.`);
    const shownZero = visible.filter((run) => run.score === 0);
    if (shownZero.length) throw new Error(`Zero-score audit records must remain stored but not visible; board showed ${JSON.stringify(shownZero)}.`);
    return {
      detail: 'Four positive runs survived page reload with no storage/rendered duplicates or omissions; the zero-score run remains audit-only.',
      metrics: { storedRuns: stored.length, positiveRuns: positiveRuns.length, zeroAuditRuns: zeroRuns.length, visiblePositiveRuns: visible.length, scores: positiveRuns.map((run) => run.score) },
    };
  }, { trackKeys: true });

  await execute('reset', async (session) => {
    const { page } = session;
    const { start, next, keys } = await openRoundPage(page, config, url, hookName);
    await startRound(page, TEST_SEED, start, hookName);
    const target = (await firstSolidTargets(page, hookName))[0];
    await inputAt(page, target, keys[target.lane], hookName);
    const before = await page.evaluate(pageGameHooks.readGameSnapshot, hookName);
    if (before.state.score <= 0 || before.recording.length === 0) throw new Error('Reset precondition failed: the first round had no recorded positive hit.');
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
    await page.locator(next).click();
    const afterNext = await page.evaluate(pageGameHooks.readGameSnapshot, hookName);
    if (afterNext.state.phase !== 'playing' || afterNext.state.score !== 0 || afterNext.state.combo !== 0
      || afterNext.state.bestCombo !== 0 || afterNext.recording.length !== 0) {
      throw new Error(`Immediate Next did not reset live gameplay state: ${JSON.stringify({ phase: afterNext.state.phase, score: afterNext.state.score, combo: afterNext.state.combo, bestCombo: afterNext.state.bestCombo, recording: afterNext.recording.length })}.`);
    }

    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
    await page.waitForFunction((s) => /^Score \d+\. (?:Rank \d+ of \d+\.|Not ranked\.)/.test(document.querySelector(s)?.textContent || ''), selector(selectors, 'announcer'), { timeout: 2000 });
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 104999 });
    const beforeWarning = (await page.evaluate(pageGameHooks.readGameState, hookName)).phase;
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 105000 });
    const warning = await page.locator(selector(selectors, 'announcer')).textContent();
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 109999 });
    const beforeReset = (await page.evaluate(pageGameHooks.readGameState, hookName)).phase;
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 110000 });
    const atReset = (await page.evaluate(pageGameHooks.readGameState, hookName)).phase;
    if (beforeWarning !== 'results' || beforeReset !== 'results' || atReset !== 'ready') {
      throw new Error(`20-second idle boundary was incorrect: 14.999s=${beforeWarning}, 19.999s=${beforeReset}, 20.000s=${atReset}.`);
    }
    if (!/resetting in 5 seconds/i.test(warning || '')) throw new Error(`Expected the existing 15-second warning; announcer said ${JSON.stringify(warning)}.`);
    return {
      detail: 'Immediate Next cleared nonzero gameplay state; idle remained in results at 19.999s and returned to ready at exactly 20s.',
      metrics: { scoreBeforeNext: before.state.score, recordingBeforeNext: before.recording.length, phaseAt14999ms: beforeWarning, phaseAt19999ms: beforeReset, phaseAt20000ms: atReset, warning: (warning || '').trim() },
    };
  });

  await execute('stale-state', async (session) => {
    const { page } = session;
    // Keep the pending summary on page time while the real pointer waits for actionability.
    await page.clock.install({ time: new Date('2024-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2024-01-02T00:00:00Z'));
    const announcer = selector(selectors, 'announcer');
    const summaryPattern = /Score \d+\. (?:Rank \d+ of \d+\.|Not ranked\.)/;
    const { start, next, keys } = await openRoundPage(page, config, url, hookName);
    await startRound(page, TEST_SEED, start, hookName);
    const target = (await firstSolidTargets(page, hookName))[1];
    await inputAt(page, target, keys[target.lane], hookName);
    const hitSnapshot = await page.evaluate(pageGameHooks.readGameSnapshot, hookName);
    const passedHit = { score: hitSnapshot.state.score, recording: hitSnapshot.recording.length };
    if(passedHit.score<=0||passedHit.recording<1)throw new Error('Stale-state precondition did not record positive input.');
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
    const oldDescription = await page.locator(next).evaluate((button) => {
      const ids = (button.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      return { ids, text: ids.map((id) => document.getElementById(id)?.textContent || '').join(' ').trim() };
    });
    if (summaryPattern.test(oldDescription.text)) throw new Error('Full result is exposed through Next Player in addition to the live region.');
    const beforeLive = await page.locator(announcer).textContent();
    if (summaryPattern.test(beforeLive || '')) throw new Error('The result appeared before the stale-state check could test cancellation.');
    const liveWatch = await page.locator(announcer).evaluateHandle((region) => {
      const publications = /** @type {string[]} */ ([]);
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) publications.push(node.textContent || '');
          if (record.oldValue) publications.push(record.oldValue);
        }
        publications.push(region.textContent || '');
      });
      observer.observe(region, { childList: true, subtree: true, characterData: true, characterDataOldValue: true });
      return { observer, publications };
    });
    await page.locator(next).click({ timeout: 5000 });
    await page.waitForFunction(pageGameHooks.isGameInPhase, { name: hookName, phase: 'playing' }, { timeout: 5000 });
    // Cross the old 400 ms summary deadline only after Next actually started a new run.
    await page.clock.runFor(475);
    const publications = await liveWatch.evaluate(({ observer, publications }) => {
      observer.disconnect();
      return publications;
    });
    const leaked = publications.find((text) => summaryPattern.test(text));
    if (leaked) throw new Error(`Previous live result was published during Next: ${leaked}`);
    /** @type {{ phase: import('../types').GameState['phase'], score: number, combo: number, bestCombo: number, recording: import('../types').Recording, live: string, descriptions: string[] }} */
    const after = await page.evaluate(({ announcerSelector, ids, name }) => {
      /** @type {Record<string, unknown>} */
      const namedHooks = /** @type {unknown} */ (window);
      const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
      const state = game.getState();
      return {
        phase: state.phase,
        score: state.score,
        combo: state.combo,
        bestCombo: state.bestCombo,
        recording: game.getRecording(),
        live: document.querySelector(announcerSelector)?.textContent || '',
        descriptions: ids.map((id) => document.getElementById(id)?.textContent || ''),
      };
    }, { announcerSelector: announcer, ids: oldDescription.ids, name: hookName });
    if (after.phase !== 'playing' || after.score !== 0 || after.combo !== 0 || after.bestCombo !== 0
      || after.recording.length !== 0 || summaryPattern.test(after.live)
      || after.descriptions.some((text) => text.includes('Score '))) {
      throw new Error(`Previous result text or gameplay state leaked into the next player's run: ${JSON.stringify(after)}.`);
    }
    return { detail: 'Starting Next before the delayed live summary fired canceled and cleared the previous result announcement and reset gameplay state.', metrics: { previousRecordedInputs: passedHit.recording, previousScore: passedHit.score, liveAfterNext: after.live.trim(), phase: after.phase, score: after.score, combo: after.combo, bestCombo: after.bestCombo, recording: after.recording.length } };
  });

  await execute('sound-cues', async (session) => {
    await loadApp(session.page, url, hookName);
    const supported = await session.page.evaluate(() => Boolean(window.AudioContext || window.webkitAudioContext)
      && Boolean(window.BaseAudioContext && Object.getOwnPropertyDescriptor(window.BaseAudioContext.prototype, 'destination')?.configurable));
    if (!supported) return { status: 'MANUAL CHECK', detail: 'This browser cannot expose a safely muted Web Audio destination; no physical audio was attempted.' };

    const capturePage = await openPage(session);
    const cueUrl = new URL('?music=off&voice=off', url).href;
    await loadApp(capturePage, cueUrl, hookName);
    await capturePage.locator(selector(selectors, 'start')).click();
    await capturePage.waitForFunction((name) => window[name] && window[name].getState().phase === 'playing', hookName);
    const productionContextReady = await capturePage.evaluate((name) => {
      const state = window[name].getState();
      const contexts = window.__boothAudioContexts || [];
      const contextRecord = contexts.find((item) => item.context.state !== 'closed');
      const context = contextRecord ? contextRecord.context : null;
      if (!context) return false;
      const destination = context.destination;
      const destinationInstrumented = destination === context.__boothMutedDestination;
      window.__boothCueClockProbe = {
        context,
        contextIndex: contexts.indexOf(contextRecord),
        initialContextState: contextRecord.initialState,
        initialElapsedMs: state.elapsedMs,
        destinationInstrumented,
      };
      return true;
    }, hookName);
    if (!productionContextReady) {
      return { status: 'MANUAL CHECK', detail: 'No production AudioContext was available after the trusted Start click; no synthetic context was used for cue classification.', metrics: { phase: 'playing', confirmedMissingCue: false } };
    }
    let clockFailure = null;
    try {
      await capturePage.waitForFunction((name) => {
        const state = window[name].getState();
        const probe = window.__boothCueClockProbe;
        return state.phase === 'playing' && probe.context.state === 'running'
          && state.elapsedMs >= probe.initialElapsedMs + 100;
      }, hookName, { timeout: 2500, polling: 50 });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
      clockFailure = error;
    }
    const clock = await capturePage.evaluate((name) => {
      const state = window[name].getState();
      const probe = window.__boothCueClockProbe;
      return {
        phase: state.phase,
        elapsedMs: state.elapsedMs,
        initialElapsedMs: probe.initialElapsedMs,
        audioContextState: probe.context.state,
        initialContextState: probe.initialContextState,
        destinationInstrumented: probe.destinationInstrumented,
        resumeEvents: (window.__boothAudioResumeEvents || []).filter((event) => event.contextIndex === probe.contextIndex),
        trustedAudioGestures: window.__boothTrustedAudioGestures || [],
      };
    }, hookName);
    const clockAdvanced = clock.elapsedMs >= clock.initialElapsedMs + 100;
    if (clockFailure || clock.phase !== 'playing' || clock.audioContextState !== 'running' || !clockAdvanced) {
      const reason = clockFailure ? errorText(clockFailure) : 'The round, audio context, or real elapsed clock did not remain active.';
      return {
        status: 'MANUAL CHECK',
        detail: `Sound cues cannot be classified while the real game clock or AudioContext is not advancing: ${reason}`,
        metrics: {
          phase: clock.phase,
          audioContextState: clock.audioContextState,
          elapsedMsBefore: clock.initialElapsedMs,
          elapsedMsAfter: clock.elapsedMs,
          elapsedAdvanced: clockAdvanced,
          destinationInstrumented: clock.destinationInstrumented,
          initialContextState: clock.initialContextState,
          resumeEvents: clock.resumeEvents,
          trustedAudioGestures: clock.trustedAudioGestures,
          capturedOscillators: (await capturePage.evaluate(() => (window.__boothAudioEvents || []).length)),
          confirmedMissingCue: false,
        },
      };
    }
    let waitFailure = null;
    try {
      await capturePage.waitForFunction(() => {
        const events = window.__boothAudioEvents || [];
        const pitches = [262, 440, 659];
        const hasTriplet = (type, lane) => {
          const previewPitch = pitches[lane] / 2;
          const judgementPitch = pitches[lane];
          const laneEvents = events.filter((event) => event.type === type);
          for (const preview of laneEvents.filter((event) => Math.abs(event.frequency - previewPitch) <= 0.75)) {
            for (const tick of laneEvents.filter((event) => Math.abs(event.frequency - previewPitch) <= 0.75
              && event.startMs > preview.startMs && Math.abs((event.startMs - preview.startMs) - 600) <= 150)) {
              if (laneEvents.some((event) => Math.abs(event.frequency - judgementPitch) <= 0.75
                && event.startMs > tick.startMs && Math.abs((event.startMs - tick.startMs) - 600) <= 150
                && Math.abs((event.startMs - preview.startMs) - 1200) <= 150)) return true;
            }
          }
          return false;
        };
        const solidLanes = [0, 1, 2].filter((lane) => hasTriplet('sine', lane));
        const decoyLanes = [0, 1, 2].filter((lane) => hasTriplet('sawtooth', lane));
        return solidLanes.length >= 2 && decoyLanes.length >= 1;
      }, null, { timeout: 35000, polling: 200 });
    } catch (error) {
      if (error?.name !== 'TimeoutError') throw error;
      waitFailure = error;
    }
    const audio = await capturePage.evaluate((name) => {
      const events = window.__boothAudioEvents || [];
      const pitches = [262, 440, 659];
      const tripletsFor = (type) => pitches.flatMap((pitch, lane) => {
        const laneEvents = events.filter((event) => event.type === type);
        for (const preview of laneEvents.filter((event) => Math.abs(event.frequency - pitch / 2) <= 0.75)) {
          for (const tick of laneEvents.filter((event) => Math.abs(event.frequency - pitch / 2) <= 0.75
            && event.startMs > preview.startMs && Math.abs((event.startMs - preview.startMs) - 600) <= 150)) {
            const judgement = laneEvents.find((event) => Math.abs(event.frequency - pitch) <= 0.75
              && event.startMs > tick.startMs && Math.abs((event.startMs - tick.startMs) - 600) <= 150
              && Math.abs((event.startMs - preview.startMs) - 1200) <= 150);
            if (judgement) return [{
              lane,
              basePitchHz: pitch,
              previewPitchHz: preview.frequency,
              tickPitchHz: tick.frequency,
              judgementPitchHz: judgement.frequency,
              previewToTickMs: tick.startMs - preview.startMs,
              tickToJudgementMs: judgement.startMs - tick.startMs,
              previewToJudgementMs: judgement.startMs - preview.startMs,
            }];
          }
        }
        return [];
      });
      const mutedDestinations = window.__boothMutedContexts || [];
      const contexts = window.__boothAudioContexts || [];
      return {
        phase: window[name].getState().phase,
        elapsedMs: window[name].getState().elapsedMs,
        initialElapsedMs: window.__boothCueClockProbe.initialElapsedMs,
        audioContextState: window.__boothCueClockProbe.context.state,
        initialContextState: window.__boothCueClockProbe.initialContextState,
        destinationInstrumented: window.__boothCueClockProbe.destinationInstrumented,
        resumeEvents: (window.__boothAudioResumeEvents || []).filter((event) => event.contextIndex === window.__boothCueClockProbe.contextIndex),
        trustedAudioGestures: window.__boothTrustedAudioGestures || [],
        solidTriplets: tripletsFor('sine'),
        decoyTriplets: tripletsFor('sawtooth'),
        mutedDestinations,
        audioContextCount: contexts.length,
        capturedOscillators: events.length,
        oscillatorCountsByType: Object.fromEntries([...new Set(events.map((event) => event.type))]
          .map((type) => [type, events.filter((event) => event.type === type).length])),
        observedFrequenciesHz: [...new Set(events.map((event) => event.frequency))].sort((a, b) => a - b),
      };
    }, hookName);
    const audioContextHookProof = {
      contexts: audio.audioContextCount,
      zeroGainDestinations: audio.mutedDestinations.filter((item) => item.gain === 0).length,
      confirmed: audio.audioContextCount > 0 && audio.mutedDestinations.length > 0
        && audio.mutedDestinations.every((item) => item.gain === 0)
        && audio.destinationInstrumented,
    };
    const elapsedAdvanced = audio.elapsedMs >= audio.initialElapsedMs + 100;
    if (waitFailure) {
      const reason = `Timed out after 35000ms waiting for current preview/tick/judgement triplets: ${errorText(waitFailure)}`;
      const metrics = {
        phase: audio.phase,
        audioContextState: audio.audioContextState,
        elapsedMsBefore: audio.initialElapsedMs,
        elapsedMsAfter: audio.elapsedMs,
        elapsedAdvanced,
        capturedOscillators: audio.capturedOscillators,
        oscillatorCountsByType: audio.oscillatorCountsByType,
        observedFrequenciesHz: audio.observedFrequenciesHz,
        solidTriplets: audio.solidTriplets,
        decoyTriplets: audio.decoyTriplets,
        audioContextHookProof,
        confirmedMissingCue: audio.phase === 'playing' && audio.audioContextState === 'running'
          && elapsedAdvanced && audioContextHookProof.confirmed,
        initialContextState: audio.initialContextState,
        resumeEvents: audio.resumeEvents,
        trustedAudioGestures: audio.trustedAudioGestures,
        reason,
      };
      if (metrics.confirmedMissingCue) {
        return { status: 'FAIL', detail: `Cue triplet measurement timed out while the game clock advanced, the AudioContext remained running, and the zero-gain hook was verified. ${reason}`, metrics };
      }
      return { status: 'MANUAL CHECK', detail: `Cue triplet measurement timed out without an advancing game clock, running AudioContext, and verified zero-gain hook; cues cannot be classified as missing. ${reason}`, metrics };
    }
    if (audio.solidTriplets.length < 2 || audio.decoyTriplets.length < 1) {
      throw new Error(`Preview/tick/judgement triplets did not cover two solid lanes and one sawtooth decoy: ${JSON.stringify(audio)}.`);
    }
    if (!audioContextHookProof.confirmed) {
      throw new Error(`Oscillator graph was not routed exclusively through a zero-gain destination: ${JSON.stringify(audio.mutedDestinations)}.`);
    }
    return {
      detail: 'Captured muted Chrome oscillator triplets for preview, tick, and judgement using current lane pitches, solid sine cues, and sawtooth decoys.',
      metrics: {
        baseLanePitchesHz: [262, 440, 659],
        previewAndTickOctaveRatio: 0.5,
        targetSpacingMs: { previewToTick: 600, tickToJudgement: 600, previewToJudgement: 1200 },
        solidTriplets: audio.solidTriplets,
        decoyTriplets: audio.decoyTriplets,
        capturedOscillators: audio.capturedOscillators,
        oscillatorCountsByType: audio.oscillatorCountsByType,
        audioContextState: audio.audioContextState,
        elapsedMsBefore: audio.initialElapsedMs,
        elapsedMsAfter: audio.elapsedMs,
        elapsedAdvanced,
        audioContextHookProof,
        initialContextState: audio.initialContextState,
        resumeEvents: audio.resumeEvents,
        trustedAudioGestures: audio.trustedAudioGestures,
      },
    };
  }, { captureAudio: true });

  await execute('result-announcement', async (session) => {
    const { page } = session;
    const announcer = selector(selectors, 'announcer');
    const { start, next, keys } = await openRoundPage(page, config, url, hookName);
    await page.evaluate(({ announcerSelector, nextSelector }) => {
      window.__boothResultAnnouncements = [];
      window.__boothResultFocusAt = null;
      document.addEventListener('focusin', (event) => {
        if (event.target.matches(nextSelector)) window.__boothResultFocusAt = performance.now();
      }, true);
      const region = document.querySelector(announcerSelector);
      new MutationObserver(() => {
        const text = region.textContent || '';
        if (text.startsWith('Score ')) window.__boothResultAnnouncements.push({ at: performance.now(), text });
      }).observe(region, { subtree: true, childList: true, characterData: true });
    }, { announcerSelector: announcer, nextSelector: next });
    await startRound(page, TEST_SEED, start, hookName);
    const targets = (await page.evaluate(pageGameHooks.readGameState, hookName)).targets
      .filter((target) => !target.decoy).sort((a, b) => a.time - b.time);
    if (targets.length < 28) throw new Error(`Seed ${TEST_SEED} provided only ${targets.length} solid targets; at least 28 are required.`);
    const keyOffset = await page.evaluate(() => window.__boothTrustedKeys.length);
    for (const target of targets) await inputAt(page, target, keys[target.lane], hookName);
    const played = await page.evaluate(({ name, offset }) => {
      /** @type {Record<string, unknown>} */
      const namedHooks = /** @type {unknown} */ (window);
      const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
      const state = game.getState();
      return {
        phase: state.phase,
        score: state.score,
        recording: game.getRecording(),
        trustedKeys: window.__boothTrustedKeys.slice(offset),
      };
    }, { name: hookName, offset: keyOffset });
    if (played.phase !== 'playing' || played.score <= 0 || played.recording.length !== targets.length
      || played.trustedKeys.length !== targets.length
      || played.trustedKeys.some((event, index) => !event.trusted || event.key !== keys[targets[index].lane])) {
      throw new Error(`Result announcement round did not earn a positive score from every expected trusted hit before finishing: ${JSON.stringify({ targets: targets.length, ...played })}.`);
    }
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
    const result = await page.locator(next).evaluate((button, name) => {
      const ids = (button.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      const references = ids.map((id) => document.getElementById(id)).filter(Boolean);
      /** @type {Record<string, unknown>} */
      const namedHooks = /** @type {unknown} */ (window);
      const game = /** @type {BrowserGameHooks} */ (namedHooks[name]);
      const state = game.getState();
      return {
        phase: state.phase,
        score: state.score,
        focused: document.activeElement === button,
        ids,
        description: references.map((node) => node.textContent.trim()).join(' ').trim(),
        validReferences: ids.length > 0 && references.length === ids.length,
      };
    }, hookName);
    if (result.phase !== 'results' || result.score !== played.score || result.score <= 0) {
      throw new Error(`Result round finalized with an unexpected score or phase: ${JSON.stringify({ playedScore: played.score, result })}.`);
    }
    if (!result.focused) throw new Error('Next player was not focused when results were shown.');
    if (!result.validReferences || !result.description) throw new Error(`Next player lacks a valid aria-describedby target: ${JSON.stringify(result)}.`);
    const requiredFields = [/Score \d+\./, /Rank \d+ of \d+\.|Not ranked\./, /Avg timing offset [^.]+\./, /Decoys ignored \d+ of \d+\./, /Best combo \d+\./];
    if (requiredFields.some(pattern=>pattern.test(result.description))) throw new Error(`Next Player duplicates the full summary: ${result.description}`);
    const expectedPrefix = `Score ${result.score}. Rank 1 of 1.`;
    await page.waitForFunction(() => window.__boothResultAnnouncements.length > 0, null, { timeout: 2000 });
    await page.waitForTimeout(300);
    const announced = await page.locator(announcer).textContent();
    const timing = await page.evaluate(() => ({ focusAt: window.__boothResultFocusAt, events: window.__boothResultAnnouncements }));
    const region = await page.locator(announcer).evaluate(el => ({ live:el.getAttribute('aria-live'), atomic:el.getAttribute('aria-atomic') }));
    const event = timing.events[0];
    const delay = event && Number.isFinite(timing.focusAt) ? event.at - timing.focusAt : null;
    const absent=requiredFields.filter(pattern=>!pattern.test(announced||'')).map(pattern=>pattern.source);
    if (region.live !== 'polite' || region.atomic !== 'true' || timing.events.length !== 1
      || !event || !announced?.startsWith(expectedPrefix) || absent.length || event.text.trim()!==announced.trim()
      || delay===null || delay < 350 || delay > 650) {
      throw new Error(`Exactly one complete five-field result must enter the atomic live region 400ms after Next focus (observed ${delay}ms): ${JSON.stringify({description:result.description,announced,absent,focusAt:timing.focusAt,events:timing.events,region})}.`);
    }
    return { detail: 'Next Player describes only the action; its focused state precedes one live insertion of the exact score, rank and all five fields.', metrics: { description: result.description, announced, liveDelayMs: Math.round(delay), insertions:timing.events.length, ariaDescribedBy: result.ids, region } };
  }, { trackKeys: true });

  await execute('decoy-scoring', async (session) => {
    const page = session.page;
    const start = selector(selectors, 'start');
    const keys = config.keys && config.keys.arrows;
    if (!Array.isArray(keys) || keys.length !== 3) throw new Error('config.keys.arrows must map three lane keys.');
    await loadApp(page, url, hookName);

    const playToFirstDecoy = async (pressDecoy) => {
      await page.evaluate(pageGameHooks.setGameSeed, { name: hookName, value: TEST_SEED });
      await page.locator(start).click();
      await page.waitForFunction(pageGameHooks.isGameInPhase, { name: hookName, phase: 'playing' });
      const targets = (await page.evaluate(pageGameHooks.readGameState, hookName)).targets;
      const decoy = targets.find((target) => target.decoy);
      if (!decoy) throw new Error('The deterministic seed contains no decoy target.');
      const sequence = targets.filter((target) => target.time <= decoy.time && (!target.decoy || target.id === decoy.id)).sort((a, b) => a.time - b.time);
      for (const target of sequence) {
        await page.evaluate(pageGameHooks.advanceGameTo, { time: target.time, name: hookName });
        if (!target.decoy || pressDecoy) await page.keyboard.press(keys[target.lane]);
      }
      const snapshot = await page.evaluate(pageGameHooks.readGameSnapshot, hookName);
      return { score: snapshot.state.score, recording: snapshot.recording };
    };

    const skipped = await playToFirstDecoy(false);
    await loadApp(page, url, hookName);
    const pressed = await playToFirstDecoy(true);
    const decoy = pressed.recording.length - skipped.recording.length;
    if (skipped.score <= 0 || pressed.score > skipped.score || decoy !== 1) {
      throw new Error(`Decoy input changed score or was not separately logged against an identical skip baseline: ${JSON.stringify({ skipped, pressed, additionalRecordedInputs: decoy })}.`);
    }
    return {
      detail: 'A trusted keypress on the seeded decoy did not increase score versus the same-time skip baseline; solid hits remained positive.',
      metrics: { skipBaselineScore: skipped.score, decoyAttemptScore: pressed.score, additionalDecoyInput: decoy, recordedInputsWithDecoy: pressed.recording.length },
    };
  });

  await execute('focus-role', async (session) => {
    const page = session.page;
    const start = selector(selectors, 'start');
    const next = selector(selectors, 'next');
    const wrapSelector = selector(selectors, 'arenaWrap');
    await loadApp(page, url, hookName);
    const ready = await page.locator(wrapSelector).evaluate((element) => ({ role: element.getAttribute('role'), name: element.getAttribute('aria-label') || '' }));
    if (ready.role === 'application' || !ready.name) throw new Error(`Ready arena should have a useful non-application name: ${JSON.stringify(ready)}.`);
    await startRound(page, TEST_SEED, start, hookName);
    const application = await page.locator(wrapSelector).evaluate((element) => ({
      role: element.getAttribute('role'),
      name: element.getAttribute('aria-label') || '',
      focused: document.activeElement === element,
    }));
    const namedApplicationCount = await page.getByRole('application', { name: application.name, exact: true }).count();
    if (application.role !== 'application' || !application.name || !application.focused || namedApplicationCount !== 1) {
      throw new Error(`Playing focus did not move to a uniquely named application region: ${JSON.stringify({ application, namedApplicationCount })}.`);
    }
    await page.evaluate(pageGameHooks.advanceGameTo, { name: hookName, time: 90000 });
    const nextFocused = await page.locator(next).evaluate((element) => document.activeElement === element && element.tagName === 'BUTTON');
    const namedNextCount = await page.getByRole('button', { name: /next player/i }).count();
    if (!nextFocused || namedNextCount !== 1) throw new Error(`Results focus did not move to the named Next player button (focused=${nextFocused}, roleCount=${namedNextCount}).`);
    return { detail: 'The named arena enters application role and receives focus; results move focus to the Next player button.', metrics: { readyName: ready.name, applicationName: application.name, nextButtonFocused: nextFocused } };
  });

  await execute('contrast', async (session) => {
    const measurements = [];
    for (const viewport of VIEWPORTS) {
      const page = await openPage(session, viewport);
      const measurement = await measureArena(page, url, selectors, viewport, hookName);
      const contrast = canvasContrast(measurement);
      if (!measurement.marker || measurement.stripe.length !== 3) throw new Error(`Could not measure actual judgement-stripe pixels at ${viewport.join('x')}.`);
      if (contrast.judgementLine < 3) throw new Error(`Judgement line contrast is ${contrast.judgementLine.toFixed(2)}:1 at ${viewport.join('x')}; requires at least 3:1.`);
      const weakText = contrast.laneText.filter((item) => item.ratio < 4.5);
      if (weakText.length) throw new Error(`Canvas lane text contrast is below 4.5:1 at ${viewport.join('x')}: ${JSON.stringify(weakText)}.`);
      measurements.push({ viewport: `${viewport[0]}x${viewport[1]}`, contrast });
    }
    return { detail: 'Measured rendered stripe pixels and lane text against sampled Canvas backgrounds at both viewports.', metrics: { viewports: measurements } };
  }, { captureCanvas: true, arenaSelector: selectors.arena });

  return results;
}

module.exports = { runBrowser, openRoundPage };