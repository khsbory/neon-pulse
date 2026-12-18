'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const installCanvasTextCapture = require('./capture-canvas-text.cjs');

const measureSource = fs.readFileSync(path.join(__dirname, 'measure-arena.cjs'), 'utf8');

class FakeContext {
  constructor(canvas, readPixel = () => [10, 10, 10, 255]) {
    this.canvas = canvas;
    this.readPixel = readPixel;
    this.fillStyle = '#fff';
    this.globalAlpha = 1;
    this.font = '12px sans-serif';
    this.transform = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };
  }

  getTransform() {
    return this.transform;
  }

  fillText(text, x, y) {
    return { text, x, y };
  }

  getImageData(x, y) {
    return { data: this.readPixel(x, y) };
  }
}

function makeRect(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function makeCanvas(id, parentElement, readPixel = undefined, style = {}) {
  const canvas = {
    id,
    width: 400,
    height: 200,
    parentElement,
    style: { display: 'block', visibility: 'visible', opacity: '1', ...style },
    matches(selector) { return selector === `#${id}`; },
    getBoundingClientRect() { return makeRect(10, 20, 200, 100); },
    getContext() { return new FakeContext(canvas, readPixel); },
  };
  return canvas;
}

function recordText(entries) {
  const sandbox = { CanvasRenderingContext2D: FakeContext };
  vm.runInNewContext(`(${installCanvasTextCapture.toString()})({ arenaSelector: '#arena', backgroundSelector: '#arena-background' })`, sandbox);
  for (const { canvas, text, x, y } of entries) new FakeContext(canvas).fillText(text, x, y);
  return sandbox.__boothCanvasText;
}

function measure({ canvas, background, wrap, text }) {
  const elements = new Map([
    ['#arena', canvas],
    ['#arena-background', background],
    ['#arena-wrap', wrap],
  ]);
  const sandbox = {
    module: { exports: {} },
    document: {
      querySelector: (selector) => elements.get(selector) || null,
      documentElement: { scrollHeight: 120 },
    },
    window: { __boothCanvasText: text },
  };
  const computedStyleFor = (element) => (element === wrap
    ? { backgroundColor: 'rgb(8, 15, 29)', overflowX: 'visible', overflowY: 'visible', opacity: '1', display: 'block', visibility: 'visible' }
    : element.style);
  const loadMeasure = vm.compileFunction(measureSource, ['getComputedStyle'], {
    parsingContext: vm.createContext(sandbox),
  });
  loadMeasure(computedStyleFor);
  return sandbox.module.exports({
    arenaSelector: '#arena',
    wrapSelector: '#arena-wrap',
    viewportWidth: 1280,
    viewportHeight: 720,
  });
}

test('lower-canvas-only marker and labels use visible transparent/opaque layer composites at CSS/DPR-scaled coordinates', () => {
  const wrap = { parentElement: null, getBoundingClientRect: () => makeRect(0, 0, 220, 120) };
  const bottomPixels = (x, y) => {
    if ((y >= 92 && y <= 104) || (y >= 152 && y <= 184)) return [255, 255, 255, 255];
    return [10, 10, 10, 255];
  };
  const background = makeCanvas('arena-background', wrap, bottomPixels);
  const overlay = makeCanvas('arena', wrap, (x, y) => (
    x === 200 && y === 98 ? [0, 255, 0, 255] : [200, 30, 30, 0]
  ));
  const text = recordText([
    { canvas: background, text: 'JUDGEMENT LINE', x: 10, y: 40 },
    { canvas: background, text: 'LEFT', x: 30, y: 90 },
    { canvas: background, text: 'CENTER', x: 100, y: 90 },
    { canvas: background, text: 'RIGHT', x: 170, y: 90 },
  ]);

  const result = measure({ canvas: overlay, background, wrap, text });
  assert.equal(result.marker.canvasId, 'arena-background');
  assert.equal(result.marker.x, 20);
  assert.equal(result.marker.y, 60);
  assert.deepEqual(Array.from(result.stripe[0].ink[1]), [255, 255, 255]);
  assert.deepEqual(Array.from(result.stripe[1].ink[1]), [0, 255, 0]);
  assert.deepEqual(Array.from(result.stripe[1].background), [10, 10, 10]);
  assert.deepEqual(Array.from(result.labelSamples, (sample) => sample.label), ['LEFT', 'CENTER', 'RIGHT']);
  assert.deepEqual(Array.from(result.labelSamples[0].background), [10, 10, 10]);
  assert.deepEqual(Array.from(result.labelSamples[0].ink[100]), [255, 255, 255]);
});

test('single-canvas legacy measurement remains supported', () => {
  const wrap = { parentElement: null, getBoundingClientRect: () => makeRect(0, 0, 220, 120) };
  const canvas = makeCanvas('arena', wrap, () => [240, 240, 240, 255]);
  const result = measure({
    canvas,
    background: null,
    wrap,
    text: [{ canvasId: 'arena', text: 'JUDGEMENT LINE', x: 20, y: 60, alpha: 1, font: '12px sans-serif', color: '#fff' }],
  });
  assert.equal(result.marker.canvasId, 'arena');
  assert.deepEqual(Array.from(result.stripe[0].ink[0]), [240, 240, 240]);
});

test('instrumentation records canvas identity for the lower static layer', () => {
  const wrap = {};
  const lower = makeCanvas('arena-background', wrap);
  const upper = makeCanvas('arena', wrap);
  const sandbox = { CanvasRenderingContext2D: FakeContext };
  vm.runInNewContext(`(${installCanvasTextCapture.toString()})({ arenaSelector: '#arena', backgroundSelector: '#arena-background' })`, sandbox);
  new FakeContext(lower).fillText('JUDGEMENT LINE', 10, 40);
  new FakeContext(upper).fillText('OVERLAY', 20, 30);
  assert.deepEqual(Array.from(sandbox.__boothCanvasText, (sample) => sample.canvasId), ['arena-background', 'arena']);
});