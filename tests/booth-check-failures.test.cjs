const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { runBrowser } = require('../tools/booth-check/browser.cjs');
const { runRuntimeProbe } = require('../tools/booth-check/runtime.cjs');
const { startServer } = require('../tools/booth-check/cli.cjs');

const local = 'http://127.0.0.1';
const failingBrowser = { newContext: async () => { throw Error('context unavailable'); } };

test('browser reports each check in order, with URL errors ahead of browser errors', async () => {
  const ids = ['layout', 'arrow-input', 'alternate-input', 'leaderboard', 'reset', 'stale-state', 'sound-cues', 'result-announcement', 'decoy-scoring', 'focus-role', 'contrast'];
  for (const [url, browser, detail] of [
    ['bad url', null, 'Invalid URL'],
    ['https://example.org', null, 'Expected an isolated loopback app URL, received https://example.org.'],
    [local, null, 'A Playwright Browser instance is required.'],
    [local, failingBrowser, 'context unavailable'],
  ]) {
    assert.deepEqual(await runBrowser({ url, browser }), ids.map(id => ({
      id, status: id === 'sound-cues' ? 'MANUAL CHECK' : 'FAIL', detail,
    })));
  }
});

test('runtime reports the first invalid input or an external setup failure', async () => {
  for (const [options, message] of [
    [{}, 'A Playwright Browser instance is required'],
    [{browser: failingBrowser}, 'Only local file://, localhost, and loopback URLs are allowed'],
    [{browser: failingBrowser, url: local, ms: 0}, 'Duration must be between 1 and 120000 milliseconds'],
    [{browser: failingBrowser, url: local, config: {keys: []}}, 'config.keys must provide exactly three lane keys'],
    [{browser: failingBrowser, url: local}, 'context unavailable'],
  ]) {
    const {environment, checks} = await runRuntimeProbe(options);
    assert.equal(environment.failure, message);
    assert.deepEqual(environment.errors, [message]);
    assert.deepEqual(checks.map(check => check.status), ['FAIL','FAIL','MANUAL CHECK','MANUAL CHECK','MANUAL CHECK']);
  }
});

test('runtime cleans up contexts on a missing probe and after a playable probe', async t => {
  const server = await startServer();
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(() => browser.close());
  const options = { browser, url: server.url, ms: 100, headed: false };
  const missing = await runRuntimeProbe({...options, config: { hooks: { probe: 'window.missing.probe' } }});
  assert.equal(missing.environment.failure, 'Feel-probe hook was not writable: window.missing.probe');
  assert.deepEqual(browser.contexts(), []);
  const noTargets = await runRuntimeProbe({...options, config: { hooks: {
    state: '({...window.__game.getState(), targets: [{decoy:true}]})',
  } }});
  assert.equal(noTargets.environment.failure, 'No playable targets were found in the game state');
  assert.deepEqual(browser.contexts(), []);
  const played = await runRuntimeProbe(options);
  assert.equal(played.environment.failure, undefined);
  assert.equal(played.environment.rounds, 1);
  assert.deepEqual(browser.contexts(), []);
});
