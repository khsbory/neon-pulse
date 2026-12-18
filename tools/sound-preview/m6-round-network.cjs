'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { startServer } = require('../booth-check/cli.cjs');

const CLIPS = ['three', 'two', 'one', 'go', 'time', 'record'];
const AUDIO_PREFIX = '/assets/announcer/';
const KEYS = ['ArrowLeft', 'ArrowDown', 'ArrowRight'];

async function main() {
  const server = await startServer();
  let browser;
  let context;
  const externalRequests = [];

  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
    context = await browser.newContext();
    const origin = new URL(server.url).origin;
    await context.route('**/*', (route) => {
      const requestUrl = route.request().url();
      let requestOrigin;
      try {
        requestOrigin = new URL(requestUrl).origin;
      } catch (error) {
        externalRequests.push(requestUrl);
        return route.abort();
      }
      if (requestOrigin === origin) return route.continue();
      externalRequests.push(requestUrl);
      return route.abort();
    });

    const page = await context.newPage();
    const requests = [];
    const responses = [];
    const failures = [];
    const pageErrors = [];
    const webSockets = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      requests.push({ path: url.pathname, origin: url.origin, method: request.method(), resourceType: request.resourceType(), wallMs: Date.now() });
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      responses.push({ path: url.pathname, status: response.status(), wallMs: Date.now() });
    });
    page.on('requestfailed', (request) => failures.push({ url: request.url(), error: request.failure()?.errorText || 'unknown' }));
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('websocket', (socket) => webSockets.push(socket.url()));

    await page.addInitScript(() => {
      window.__m6Trace = [];
      window.__m6DecodeEvents = [];
      window.__m6XhrEvents = [];
      window.__m6MutedContexts = [];
      window.__m6FetchEvents = [];
      window.__m6MediaPlayCount = 0;
      const bufferPaths = new WeakMap();
      const basePrototype = window.BaseAudioContext?.prototype;
      const destination = basePrototype && Object.getOwnPropertyDescriptor(basePrototype, 'destination');
      if (destination?.get && destination.configurable) {
        Object.defineProperty(basePrototype, 'destination', {
          ...destination,
          /** @this {BaseAudioContext & { __m6MutedDestination?: GainNode }} */
          get() {
            if (!this.__m6MutedDestination) {
              const muted = this.createGain();
              muted.gain.value = 0;
              muted.connect(destination.get.call(this));
              Object.defineProperty(this, '__m6MutedDestination', { value: muted });
              window.__m6MutedContexts.push({ gain: muted.gain.value, state: this.state });
            }
            return this.__m6MutedDestination;
          },
        });
      }

      if (basePrototype && typeof basePrototype.decodeAudioData === 'function') {
        const decodeAudioData = basePrototype.decodeAudioData;
        basePrototype.decodeAudioData = function captureDecode(data, success, failure) {
          const path = window.__m6CurrentDecodePath || null;
          const event = { type: 'decode', path, startedAt: performance.now(), ok: false };
          window.__m6DecodeEvents.push(event);
          let settled = false;
          const finish = (buffer) => {
            if (settled) return;
            settled = true;
            event.ok = Boolean(buffer);
            event.duration = buffer?.duration ?? null;
            event.completedAt = performance.now();
            if (buffer && path) bufferPaths.set(buffer, path);
          };
          const onSuccess = (buffer) => {
            finish(buffer);
            if (typeof success === 'function') success(buffer);
          };
          const onFailure = (error) => {
            finish(null);
            if (typeof failure === 'function') failure(error);
          };
          const result = decodeAudioData.call(this, data, onSuccess, onFailure);
          if (result && typeof result.then === 'function') result.then(finish, () => finish(null));
          return result;
        };
      }

      const xhrOpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function captureOpen(method, url, ...rest) {
        this.__m6Path = new URL(url, location.href).pathname;
        return xhrOpen.call(this, method, url, ...rest);
      };
      const xhrSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function captureSend(...args) {
        const request = this;
        window.__m6XhrEvents.push({ type: 'send', path: request.__m6Path, at: performance.now() });
        const onload = request.onload;
        if (typeof onload === 'function') {
          request.onload = function captureLoad(event) {
            window.__m6CurrentDecodePath = request.__m6Path;
            window.__m6XhrEvents.push({ type: 'load', path: request.__m6Path, status: request.status, at: performance.now() });
            return onload.call(this, event);
          };
        }
        return xhrSend.apply(this, args);
      };

      const sourceStart = window.AudioBufferSourceNode?.prototype.start;
      if (sourceStart) {
        /** @this {AudioBufferSourceNode} */
        window.AudioBufferSourceNode.prototype.start = function captureBufferStart(...args) {
          const path = this.buffer && bufferPaths.get(this.buffer);
          if (path) {
            window.__m6Trace.push({ type: 'buffer-start', path, at: performance.now(), audioTime: this.context.currentTime });
            const onended = this.onended;
            if (typeof onended === 'function') {
              /** @this {AudioBufferSourceNode} */
              this.onended = function captureBufferEnd(event) {
                window.__m6Trace.push({ type: 'buffer-end', path, at: performance.now(), audioTime: this.context.currentTime });
                return onended.call(this, event);
              };
            }
          }
          return sourceStart.apply(this, args);
        };
      }

      const mediaPlay = window.HTMLMediaElement?.prototype.play;
      if (mediaPlay) {
        window.HTMLMediaElement.prototype.play = function captureMediaPlay(...args) {
          window.__m6MediaPlayCount += 1;
          return mediaPlay.apply(this, args);
        };
      }
      if (typeof window.fetch === 'function') {
        const fetch = window.fetch;
        window.fetch = function captureFetch(...args) {
          window.__m6FetchEvents.push({ url: String(args[0]), at: performance.now() });
          return fetch.apply(this, args);
        };
      }

      document.addEventListener('click', (event) => {
        if (!event.isTrusted || !(event.target instanceof Element)) return;
        const button = event.target.closest('#start-button');
        if (button) window.__m6Trace.push({ type: 'trusted-start', at: performance.now(), wallMs: Date.now(), trusted: event.isTrusted });
      }, true);
      document.addEventListener('keydown', (event) => {
        if (event.isTrusted && ['ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(event.key)) {
          window.__m6Trace.push({ type: 'trusted-key', key: event.key, at: performance.now() });
        }
      }, true);
      document.addEventListener('focusin', (event) => {
        if (event.target?.id === 'next-button') window.__m6Trace.push({ type: 'next-focus', at: performance.now() });
      }, true);
      document.addEventListener('DOMContentLoaded', () => {
        const arena = document.querySelector('#arena-wrap');
        const region = document.querySelector('#game-announcer');
        new MutationObserver(() => {
          if (arena.getAttribute('role') === 'application' && !window.__m6Trace.some((item) => item.type === 'round-start')) {
            window.__m6Trace.push({ type: 'round-start', at: performance.now() });
          }
        }).observe(arena, { attributes: true, attributeFilter: ['role'] });
        new MutationObserver(() => {
          const text = region.textContent.trim();
          if (/^Score \d+\./.test(text)) window.__m6Trace.push({ type: 'result-live', at: performance.now(), text });
        }).observe(region, { subtree: true, childList: true, characterData: true });
      });
    });

    await page.goto(server.url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__m6DecodeEvents.length === 6
      && window.__m6DecodeEvents.every((event) => event.ok), null, { timeout: 8000, polling: 25 });
    /** @type {{ storageLength: number, decoded: Array<{ path: string | null, ok: boolean, duration: number | null }>, mutedContexts: Array<{ gain: number, state: AudioContextState }> }} */
    const preload = await page.evaluate(() => ({
      storageLength: localStorage.length,
      decoded: window.__m6DecodeEvents.map(({ path, ok, duration }) => ({ path, ok, duration })),
      mutedContexts: window.__m6MutedContexts,
    }));
    const expectedPaths = CLIPS.map((clip) => `${AUDIO_PREFIX}${clip}.mp3`);
    assert.equal(preload.storageLength, 0, 'each test run uses an isolated, empty BrowserContext');
    assert.deepEqual(preload.decoded.map((event) => event.path).sort(), expectedPaths.slice().sort());
    assert.ok(preload.decoded.every((event) => event.ok && event.duration > 0), JSON.stringify(preload.decoded));

    await page.locator('#start-button').click();
    await page.waitForFunction(() => window.__game?.getState().phase === 'playing', null, { timeout: 8000, polling: 25 });
    const started = await page.evaluate(() => {
      const trace = window.__m6Trace;
      const click = trace.find((event) => event.type === 'trusted-start');
      const arena = document.querySelector('#arena-wrap');
      return {
        click,
        audioSync: window.__game.getAudioSync(),
        playing: {
          role: arena.getAttribute('role'),
          name: arena.getAttribute('aria-label'),
          describedBy: arena.getAttribute('aria-describedby'),
          focused: document.activeElement === arena,
        },
        roundStart: trace.find((event) => event.type === 'round-start'),
        targets: window.__game.getState().targets.filter((target) => !target.decoy).sort((a, b) => a.time - b.time),
      };
    });
    assert.ok(started.click?.trusted, JSON.stringify(started));
    assert.deepEqual(started.audioSync, { markerWhen: null, firstPreviewWhen: null, audioContextInterrupted: false });
    assert.deepEqual(started.playing, { role: 'application', name: 'Arena', describedBy: null, focused: true });
    assert.ok(started.roundStart, 'the real round started after the trusted click and countdown');

    let acceptedInput = null;
    for (const target of started.targets) {
      await page.waitForFunction((time) => window.__game.getState().elapsedMs >= time - 40, target.time, { timeout: 10000, polling: 10 });
      await page.keyboard.press(KEYS[target.lane]);
      const current = await page.evaluate(() => ({ score: window.__game.getState().score, recording: window.__game.getRecording() }));
      if (acceptedInput === null && current.score > 0) {
        acceptedInput = { targetTime: target.time, lane: target.lane, score: current.score, recording: current.recording.length };
      }
    }
    assert.ok(acceptedInput?.score > 0, `trusted keys did not produce an accepted seeded positive input: ${JSON.stringify(acceptedInput)}`);

    await page.waitForFunction(() => window.__game?.getState().phase === 'results', null, { timeout: 96000, polling: 50 });
    const resultState = await page.evaluate(() => ({
      phase: window.__game.getState().phase,
      score: window.__game.getState().score,
      elapsedMs: window.__game.getState().elapsedMs,
      roundDurationMs: window.__game.getState().roundDurationMs,
    }));
    assert.equal(resultState.phase, 'results');
    assert.ok(resultState.score > 0, JSON.stringify(resultState));
    assert.ok(resultState.elapsedMs >= 90000, JSON.stringify(resultState));
    assert.equal(resultState.roundDurationMs, 90000);

    await page.waitForFunction(() => window.__m6Trace.some((event) => event.type === 'next-focus'), null, { timeout: 8000, polling: 25 });
    await page.waitForFunction(() => window.__m6Trace.some((event) => event.type === 'result-live'), null, { timeout: 3000, polling: 25 });
    const trace = await page.evaluate(() => ({
      events: window.__m6Trace,
      decodeEvents: window.__m6DecodeEvents,
      xhrEvents: window.__m6XhrEvents,
      mutedContexts: window.__m6MutedContexts,
      fetchEvents: window.__m6FetchEvents,
      mediaPlayCount: window.__m6MediaPlayCount,
      arena: (() => {
        const element = document.querySelector('#arena-wrap');
        return { role: element.getAttribute('role'), name: element.getAttribute('aria-label'), describedBy: element.getAttribute('aria-describedby') };
      })(),
      description: (() => {
        const button = document.querySelector('#next-button');
        const ids = (button.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        return ids.map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
      })(),
    }));
    const audioRequests = requests.filter((request) => request.path.startsWith(AUDIO_PREFIX));
    const audioResponses = responses.filter((response) => response.path.startsWith(AUDIO_PREFIX));
    assert.deepEqual(audioRequests.map((request) => request.path).sort(), expectedPaths.slice().sort());
    assert.deepEqual(audioResponses.map((response) => [response.path, response.status]).sort(), expectedPaths.map((path) => [path, 200]).sort());
    assert.ok(audioRequests.every((request) => request.method === 'GET' && request.resourceType === 'xhr'));
    assert.ok(trace.xhrEvents.filter((event) => event.type === 'send').every((event) => event.at < started.click.at), JSON.stringify(trace.xhrEvents));
    assert.deepEqual(trace.decodeEvents.map((event) => [event.path, event.ok]).sort(), expectedPaths.map((path) => [path, true]).sort());
    assert.deepEqual(externalRequests, []);
    assert.ok(requests.every((request) => request.origin === origin));
    assert.deepEqual(failures, []);
    assert.deepEqual(webSockets, []);
    assert.deepEqual(trace.fetchEvents, []);
    assert.equal(trace.mediaPlayCount, 0);
    assert.ok(trace.mutedContexts.length > 0 && trace.mutedContexts.every((item) => item.gain === 0));
    assert.ok(trace.events.filter((event) => event.type === 'trusted-key').length >= 1);
    assert.match(trace.description, /Start the next player/i);
    assert.doesNotMatch(trace.description, /Score|Rank|Not ranked|Decoys|Best combo|points from the best/i);

    const relevant = trace.events.filter((event) => ['buffer-start', 'buffer-end', 'next-focus', 'result-live'].includes(event.type));
    const timeStart = relevant.findIndex((event) => event.type === 'buffer-start' && event.path === `${AUDIO_PREFIX}time.mp3`);
    const timeEnd = relevant.findIndex((event) => event.type === 'buffer-end' && event.path === `${AUDIO_PREFIX}time.mp3`);
    const recordStart = relevant.findIndex((event) => event.type === 'buffer-start' && event.path === `${AUDIO_PREFIX}record.mp3`);
    const recordEnd = relevant.findIndex((event) => event.type === 'buffer-end' && event.path === `${AUDIO_PREFIX}record.mp3`);
    const nextFocus = relevant.findIndex((event) => event.type === 'next-focus');
    const liveIndex = relevant.findIndex((event) => event.type === 'result-live');
    assert.ok(timeStart >= 0 && timeStart < timeEnd && timeEnd < recordStart && recordStart < recordEnd && recordEnd < nextFocus && nextFocus < liveIndex, JSON.stringify(relevant));
    assert.equal(relevant.filter((event) => event.type === 'result-live').length, 1);
    const summary = relevant[liveIndex];
    const focus = relevant[nextFocus];
    const liveDelayMs = summary.at - focus.at;
    assert.ok(liveDelayMs >= 350 && liveDelayMs <= 650, JSON.stringify({ liveDelayMs, relevant }));
    assert.match(summary.text, new RegExp(`^Score ${resultState.score}\\. Rank \\d+ of \\d+\\. Avg timing offset (?:unavailable|\\d+ ms)\\. Decoys ignored \\d+ of \\d+\\. Best combo \\d+\\. Press any key for next player\\.`));
    assert.deepEqual(pageErrors, []);

    const row = {
      browser: 'chrome',
      headless: true,
      muted: true,
      externalRequests: externalRequests.length,
      preloadPaths: audioRequests.map((request) => request.path).sort(),
      preloadStatuses: audioResponses.map((response) => ({ path: response.path, status: response.status })).sort((a, b) => a.path.localeCompare(b.path)),
      decodeProofs: trace.decodeEvents.map(({ path, ok, duration }) => ({ path, ok, duration })).sort((a, b) => a.path.localeCompare(b.path)),
      postClickRequestCount: requests.filter((request) => request.wallMs >= started.click.wallMs).length,
      audioSyncWhilePlaying: started.audioSync,
      noPostClickAudioRequests: trace.xhrEvents.filter((event) => event.type === 'send' && event.at >= started.click.at).length === 0,
      noFetchOrMediaStream: trace.fetchEvents.length === 0 && trace.mediaPlayCount === 0 && webSockets.length === 0,
      trustedInput: acceptedInput,
      playingArena: started.playing,
      result: resultState,
      resultAudioOrder: relevant.filter((event) => event.path?.endsWith('/time.mp3') || event.path?.endsWith('/record.mp3') || ['next-focus', 'result-live'].includes(event.type)),
      liveDelayMs,
      liveInsertions: 1,
      physicalVoiceOverTimingClaim: false,
    };
    assert.equal(row.noPostClickAudioRequests, true);
    assert.equal(row.noFetchOrMediaStream, true);
    assert.deepEqual(requests.filter((request) => request.wallMs >= started.click.wallMs), []);
    assert.deepEqual(pageErrors, []);
    const output = process.argv.find((argument) => argument.startsWith('--out='))?.slice(6);
    if (output) fs.writeFileSync(output, `${JSON.stringify({ ...row, trace: trace.events }, null, 2)}\n`);
    console.log(JSON.stringify(row));
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});