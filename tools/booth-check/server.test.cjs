'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { startServer, validateManifest } = require('./cli.cjs');

const root = path.resolve(__dirname, '../..');

test('loopback server serves the explicit validator app asset and six live announcer clips while rejecting unknown assets', async () => {
  const server = await startServer();
  try {
    const validator = await fetch(new URL('shared-validate.js', server.url));
    assert.equal(validator.status, 200, 'shared-validate.js');
    assert.equal(validator.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.equal(await validator.text(), await fs.readFile(path.join(root, 'shared-validate.js'), 'utf8'));
    for (const word of ['three', 'two', 'one', 'go', 'time', 'record']) {
      const asset = `assets/announcer/${word}.mp3`;
      const response = await fetch(new URL(asset, server.url));
      assert.equal(response.status, 200, asset);
      assert.equal(response.headers.get('content-type'), 'audio/mpeg', asset);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), await fs.readFile(path.join(root, asset)), asset);
    }
    for (const asset of ['assets/announcer/countdown.mp3', 'assets/announcer/unknown.mp3', 'README.md']) {
      assert.equal((await fetch(new URL(asset, server.url))).status, 404, asset);
    }
    const index = await fetch(server.url);
    assert.doesNotMatch(index.headers.get('content-security-policy'), /unsafe-eval/);
    await index.arrayBuffer();
    assert.equal(validateManifest(require('./fixtures/manifest.json')).length, 10);
  } finally {
    await server.close();
  }
});
