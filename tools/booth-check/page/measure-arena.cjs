'use strict';

/** @typedef {import('../../types').CanvasTextSample} CanvasTextSample */
/** @typedef {import('../../types').BrowserWindowHooks & Window} BoothPageWindow */

/**
 * @param {{ arenaSelector: string, wrapSelector: string, viewportWidth: number, viewportHeight: number }} options
 */
module.exports = function measureArenaInPage({ arenaSelector, wrapSelector, viewportWidth, viewportHeight }) {
  /** @type {HTMLCanvasElement | null} */
  const canvas = document.querySelector(arenaSelector);
  const wrap = document.querySelector(wrapSelector);
  if (!canvas || !wrap) throw new Error(`Arena selector ${arenaSelector} or wrapper ${wrapSelector} did not match.`);
  const rect = canvas.getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  const pageWindow = /** @type {BoothPageWindow} */ (window);
  /** @type {CanvasTextSample[]} */
  const drawText = pageWindow.__boothCanvasText || [];
  const background = document.querySelector('#arena-background');
  const layers = background && background.parentElement === canvas.parentElement ? [background, canvas] : [canvas];
  const layerById = new Map(layers.map((layer) => [layer.id, layer]));
  const findText = (matches) => {
    for (let index = drawText.length - 1; index >= 0; index -= 1) {
      const entry = drawText[index];
      const sourceId = entry.canvasId || canvas.id;
      if (layerById.has(sourceId) && matches(entry)) return entry;
    }
    return null;
  };
  const marker = findText((entry) => /JUDGEMENT LINE/i.test(entry.text));
  /** @type {string[]} */
  const laneNames = ['LEFT', 'CENTER', 'RIGHT'];
  const labels = laneNames.map((name) => findText((entry) => entry.text === name));
  const cssColor = (value) => {
    if (value === 'transparent') return [0, 0, 0, 0];
    const match = /^rgba?\((.*)\)$/i.exec(value.trim());
    if (!match) return null;
    const parts = match[1].replace(/\s*\/\s*/, ' ').replace(/,/g, ' ').trim().split(/\s+/);
    if (parts.length < 3) return null;
    const channels = parts.slice(0, 3).map((part) => {
      const number = Number.parseFloat(part);
      return part.endsWith('%') ? number * 2.55 : number;
    });
    const alphaText = parts[3] || '1';
    const alpha = alphaText.endsWith('%') ? Number.parseFloat(alphaText) / 100 : Number.parseFloat(alphaText);
    if (channels.some((channel) => !Number.isFinite(channel)) || !Number.isFinite(alpha)) return null;
    return [...channels.map((channel) => Math.max(0, Math.min(255, channel))), Math.max(0, Math.min(1, alpha)) * 255];
  };
  const baseColor = cssColor(getComputedStyle(wrap).backgroundColor);
  if (!baseColor) throw new Error(`Cannot read wrapper background color for composited canvas pixels.`);
  const pixelLayers = layers.map((layer) => {
    const context = layer.getContext('2d');
    if (!context) throw new Error(`Arena canvas #${layer.id} has no 2D context.`);
    const layerRect = layer.getBoundingClientRect();
    const style = getComputedStyle(layer);
    const opacity = Number.parseFloat(style.opacity);
    return {
      canvas: layer,
      rect: layerRect,
      context,
      opacity: Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1,
      visible: style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse',
    };
  });
  const pixel = (x, y) => {
    /** @type {number[]} */
    let result = [...baseColor];
    for (const layer of pixelLayers) {
      const { canvas: sourceCanvas, rect: sourceRect, context, opacity, visible } = layer;
      if (!visible || opacity === 0 || sourceRect.width <= 0 || sourceRect.height <= 0
        || sourceCanvas.width <= 0 || sourceCanvas.height <= 0
        || x < sourceRect.left || x >= sourceRect.right || y < sourceRect.top || y >= sourceRect.bottom) continue;
      const px = Math.floor((x - sourceRect.left) * sourceCanvas.width / sourceRect.width);
      const py = Math.floor((y - sourceRect.top) * sourceCanvas.height / sourceRect.height);
      const source = context.getImageData(px, py, 1, 1).data;
      const sourceAlpha = source[3] / 255 * opacity;
      const destinationAlpha = result[3] / 255;
      const outputAlpha = sourceAlpha + destinationAlpha * (1 - sourceAlpha);
      if (outputAlpha === 0) {
        result = [0, 0, 0, 0];
        continue;
      }
      result = [0, 1, 2].map((channel) => (
        (source[channel] * sourceAlpha + result[channel] * destinationAlpha * (1 - sourceAlpha)) / outputAlpha
      )).concat(outputAlpha * 255);
    }
    return result[3] > 254 ? result.slice(0, 3).map(Math.round) : null;
  };
  const clippedAncestors = (element, bounds) => {
    const clipped = [];
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      const ancestorRect = ancestor.getBoundingClientRect();
      /** @type {string[]} */
      const clippingValues = ['hidden', 'clip', 'auto', 'scroll'];
      const clipX = clippingValues.includes(style.overflowX);
      const clipY = clippingValues.includes(style.overflowY);
      if ((clipX && (bounds.left < ancestorRect.left - 1 || bounds.right > ancestorRect.right + 1))
        || (clipY && (bounds.top < ancestorRect.top - 1 || bounds.bottom > ancestorRect.bottom + 1))) {
        clipped.push(ancestor.id || ancestor.className || ancestor.tagName.toLowerCase());
      }
    }
    return clipped;
  };
  const stripeY = marker ? marker.y + 9 : -1;
  const stripe = marker ? [0.23, 0.5, 0.77].map((fraction) => ({
    ink: [-3, 0, 3].map((offset) => pixel(rect.left + rect.width * fraction, stripeY + offset)),
    background: pixel(rect.left + rect.width * fraction, stripeY - 18),
  })) : [];
  const labelSamples = labels.map((label) => {
    if (!label) return null;
    const background = pixel(label.x, label.y + 3);
    const ink = [];
    for (let y = -14; y <= 2; y += 1) {
      for (let x = -36; x <= 36; x += 1) ink.push(pixel(label.x + x, label.y + y));
    }
    return { label: label.text, background, ink };
  });
  return {
    viewport: { width: viewportWidth, height: viewportHeight },
    canvas: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
    wrap: { left: wrapRect.left, top: wrapRect.top, right: wrapRect.right, bottom: wrapRect.bottom },
    scrollHeight: document.documentElement.scrollHeight,
    marker: marker ? { x: marker.x, y: marker.y, stripeY, canvasId: marker.canvasId || canvas.id } : null,
    clippedAncestors: clippedAncestors(canvas, rect),
    stripe,
    labelSamples,
  };
};