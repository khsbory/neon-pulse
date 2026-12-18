'use strict';

/** @param {{ arenaSelector?: string, backgroundSelector?: string }} options */
module.exports = function installCanvasTextCapture({ arenaSelector, backgroundSelector }) {
  /** @type {Window & { __boothCanvasText?: import('../../types').CanvasTextSample[] }} */
  const pageWindow = /** @type {Window & { __boothCanvasText?: import('../../types').CanvasTextSample[] }} */ (
    /** @type {unknown} */ (globalThis)
  );
  pageWindow.__boothCanvasText = [];
  const prototype = pageWindow.CanvasRenderingContext2D && pageWindow.CanvasRenderingContext2D.prototype;
  if (!prototype) return;

  const fillText = prototype.fillText;
  prototype.fillText = function captureCanvasText(text, x, y, ...args) {
    const canvas = this.canvas;
    if (canvas && (canvas.matches(arenaSelector || '#arena') || canvas.matches(backgroundSelector || '#arena-background'))) {
      const transform = this.getTransform();
      const rect = canvas.getBoundingClientRect();
      const pixelX = transform.a * x + transform.c * y + transform.e;
      const pixelY = transform.b * x + transform.d * y + transform.f;
      pageWindow.__boothCanvasText.push({
        canvasId: canvas.id,
        text: String(text),
        x: rect.left + pixelX * rect.width / canvas.width,
        y: rect.top + pixelY * rect.height / canvas.height,
        color: this.fillStyle,
        alpha: this.globalAlpha,
        font: this.font,
      });
      if (pageWindow.__boothCanvasText.length > 3000) pageWindow.__boothCanvasText.splice(0, 1500);
    }
    return fillText.call(this, text, x, y, ...args);
  };
};