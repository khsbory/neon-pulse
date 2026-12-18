'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openRoundPage } = require('./browser.cjs');

test('round checks reject invalid arrow mappings before loading the app', async () => {
  assert.equal(typeof openRoundPage, 'function');
  const config = { selectors: { start: '#start', next: '#next' }, keys: { arrows: ['Left'] } };
  await assert.rejects(openRoundPage(null, config, 'about:blank', '__game'), /must map three lane keys/);
});
