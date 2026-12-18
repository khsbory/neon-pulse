const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

// Use the production expressions, including flags and alternation precedence.
test('cue extraction keeps exact declaration bytes and rejects indentation lookalikes', () => {
  const tool = read('tools/feel/m3-noise.cjs');
  const [literal] = tool.match(/(?<=source\.matchAll\()\/[^\n]+?\/[a-z]+(?=\))/);
  const pattern = vm.runInNewContext(literal);
  const header = '  function playCue(target, atTime, judgement) {';
  for (const eol of ['\n', '\r\n', '\u2028']) {
    const cue = [header, '    if (true) {', '    }', '  }'].join(eol);
    const extract = input => [...input.matchAll(pattern)].map(match => match[0]);
    assert.deepEqual(extract('prefix'+eol+cue+' trailing'+eol+cue), [cue, cue]);
    for (const indent of ['', ' ', '\t', '   ', '\u00a0 ']) {
      assert.deepEqual(extract(indent + cue.trimStart()), []);
      assert.deepEqual(extract(header + eol + indent + '}'), []);
    }
  }
});

test('summary guard distinguishes embedded rank fields from near misses', () => {
  const [array] = read('tools/booth-check/browser.cjs').match(/(?<=const requiredFields = )[^;]+/);
  const fields = vm.runInNewContext(array);
  for (const [description, expected] of [
    ['before Rank 2 of 10. after', true], ['prefixNot ranked.suffix', true],
    ['Rank 2 of 10!', false], ['Not ranked', false], ['not ranked.', false],
    ['Rank ２ of 10.', false], ['Rank 2\nof 10.', false], ['Score 0.', true], ['', false],
  ]) assert.equal(fields.some(pattern => pattern.test(description)), expected, description);
});

test('restored text fixture is byte-identical to the pinned historical program', () => {
  const fixture = fs.readFileSync(path.join(__dirname, '../tools/feel/fixtures/m2-v1-bots.cjs.txt'), 'utf8');
  assert.equal((fixture.match(/\breportText\b/g) || []).length, 3);
  const bytes = Buffer.from(fixture.replaceAll(/\breportText\b/g, 'json'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'badfc29b0cbfb16db5203c35c6560c80ba356851fa4165994dbcf70f31e69d43');
});

// Capture the actual wrapper response without launching native Safari or writing evidence.
function safariProbe() {
  const nonce = '00'.repeat(16);
  let serve;
  const modules = {
    'node:http': { createServer: fn => { serve = fn; return { listen() {} }; } },
    'node:crypto': { createHash, randomFillSync: bytes => bytes.fill(0) },
    './chrome.cjs': {
      install: function install() { /* keep replacement metacharacters $& intact */ },
      samplePage: function samplePage() { return { focused: true, visible: true }; },
    },
    '../bytes.cjs': require('../tools/bytes.cjs'),
  };
  const dirname = path.join(__dirname, '../tools/feel');
  vm.runInNewContext(read('tools/feel/safari-headed.cjs'), {
    __dirname: dirname, Buffer, require: key => modules[key] ?? require(key),
  });
  let html;
  serve({method: 'GET', url: '/' + nonce}, {
    writeHead(status, headers) { assert.equal(status, 200); assert.equal(headers['content-type'], 'text/html'); },
    end(body) { html = body; },
  });
  assert.ok(html.includes('<title>Neon Pulse M2 Safari QA 00000000</title>'));
  assert.ok(html.includes('metacharacters $& intact'));
  return { nonce, script: html.match(/<head><base href="\/"><script>([\s\S]*?)<\/script>/)[1] };
}

test('Safari probe completes on visible results and times out only above 105000 ms', async () => {
  const {nonce, script} = safariProbe();
  for (const timeout of [false, true]) {
    const posts = [], events = {}, frames = [105000, 105001];
    let clock = 0, hidden = true;
    const elements = {
      '#sound-button': { getAttribute: () => 'false' },
      '#start-button': { click() {} },
      '#results-content': { get hidden() { return hidden; } },
    };
    vm.runInNewContext(script, {
      addEventListener: (key, fn) => { events[key] = fn; },
      document: { hasFocus: () => true, visibilityState: 'visible', querySelector: key => elements[key] },
      fetch: async (url, options) => { posts.push([url, JSON.parse(options.body)]); return {ok: true}; },
      performance: { now: () => clock }, window: { __m2: { start() {}, take: () => ({}) }, __game: { getState: () => ({time: 90000}) } },
      requestAnimationFrame(fn) {
        assert.ok(frames.length, 'unexpected extra frame');
        clock = frames.shift(); hidden = timeout || clock === 105000; fn();
      },
    });
    await events.load();
    assert.deepEqual(frames, []);
    assert.deepEqual(posts.map(([url]) => url), [`/${nonce}/start`, `/${nonce}/result`]);
    if (timeout) assert.deepEqual(posts[1][1], {error: 'Round timed out', errors: []});
    else assert.deepEqual(posts[1][1], {start: {focused:true,visible:true}, end: {focused:true,visible:true}, wallMs:105001, data:{engineMs:90000}, errors:[], mute:true});
  }
});
