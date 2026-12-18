'use strict';

// Installed in both pages before navigation; these functions never cross realms.
(() => {
  const seed = 24681357;
  const lanes = ['j', 'k', 'l'];
  const mirror = () => document.querySelector('#spectator-mirror');
  const canvas = () => /** @type {HTMLCanvasElement} */ (document.querySelector('#mirror-canvas'));
  const press = key => document.querySelector('#arena-wrap').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  let nextTarget, visibleTargets;

  const frameLabels = [];
  if (location.pathname === '/leaderboard.html') {
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = proto;
    proto.clearRect = function (...args) {
      if (this.canvas.id === 'mirror-canvas') frameLabels.length = 0;
      return clearRect.apply(this, args);
    };
    proto.fillText = function (text, ...args) {
      if (this.canvas.id === 'mirror-canvas') frameLabels.push(String(text));
      return fillText.call(this, text, ...args);
    };
    const channel = new BroadcastChannel('neon-pulse-mirror-v1');
    channel.onmessage = ({ data }) => {
      if (data?.type === 'state' && data.phase === 'playing' && data.targets?.length) visibleTargets = data.targets;
    };
  }

  window.m4Mirror = {
    // Scan the entire spectator backing store, not the game canvas or packet.
    // These are the two target interiors; lane labels, lines and judgment FX use other colors.
    targetPixels() {
      const cv = canvas();
      const { data } = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
      let trueTarget = 0, decoy = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 11 && data[i + 1] === 43 && data[i + 2] === 49) trueTarget++;
        if (data[i] === 57 && data[i + 1] === 47 && data[i + 2] === 23) decoy++;
      }
      return { trueTarget, decoy };
    },
    canvasLabels() { return frameLabels.slice(); },
    playOpening() {
      const game = window.__game;
      game.setSeed(seed);
      document.querySelector('#start-button').click();
      const targets = game.getState().targets.filter(t => !t.decoy);
      for (const target of targets.slice(0, 5)) {
        game.advanceTo(target.time);
        press(lanes[target.lane]);
      }
      nextTarget = targets[5];
    },
    selectNextDecoy() {
      const { targets, time } = window.__game.getState();
      nextTarget = targets.find(t => t.decoy && t.time - 220 > time);
      if (!nextTarget) throw new Error('seed has no upcoming decoy preview');
    },
    previewNext() { window.__game.advanceTo(nextTarget.time - 220); },
    hasScore() { return visibleTargets?.length > 0 && Number(mirror().dataset.score) > 0; },
    hasPaint() {
      return mirror().dataset.phase === 'playing' && canvas().getContext('2d').getImageData(80, 50, 1, 1).data[3] > 0;
    },
    readLive() {
      const cv = canvas(), rect = cv.getBoundingClientRect(), ctx = cv.getContext('2d');
      const board = document.querySelector('.table-scroll');
      const text = [...document.querySelectorAll('#mirror-score,#mirror-combo')].map(node => {
        const style = getComputedStyle(node);
        return { size: parseFloat(style.fontSize), rgb: (style.color.match(/[\d.]+/g) || []).slice(0, 3).map(Number) };
      });
      const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
      return { width: mirror().getBoundingClientRect().width, canvasHeight: rect.height, canvasBottom: rect.bottom, text,
        judgment: pixel(80, Math.round(cv.height * .74)), laneLine: pixel(Math.round(54 + (cv.width - 108) / 3), 50),
        canvasBackground: pixel(80, 50), boardBounds: board.getBoundingClientRect().toJSON(), tableOverflow: board.scrollWidth - board.clientWidth };
    },
    metricFit(visibleOnly) {
      const ids = ['mirror-score', 'mirror-combo', 'mirror-grade', 'mirror-delta'];
      const samples = ['12,950', '56', 'PERFECT', '−12,950'];
      return [...document.querySelectorAll('.mirror-metrics strong')].filter(node => {
        if (!visibleOnly) return true;
        const style = getComputedStyle(node), rect = node.getBoundingClientRect();
        return style.display !== 'none' && style.visibility === 'visible' && rect.width > 0 && rect.height > 0;
      })
        .map((node, index) => {
          const original = node.textContent;
          try {
            node.textContent = samples[visibleOnly ? ids.indexOf(node.id) : index];
            const range = document.createRange();
            range.selectNodeContents(node);
            const text = range.getBoundingClientRect(), box = node.parentElement.getBoundingClientRect();
            const fits = text.left >= box.left && text.right <= box.right && text.bottom <= box.bottom && range.getClientRects().length === 1;
            return { id: node.id, textPx: text.width, boxPx: box.width, fits };
          } finally { node.textContent = original; }
        });
    },
    previewState() {
      const { phase, time, score } = window.__game.getState();
      return { seed, phase, time, score, targetTime: nextTarget.time, targetLane: nextTarget.lane, decoy: nextTarget.decoy };
    },
    toggleScreen() { press('h'); },
    playScreenOffHistory() {
      const game = window.__game;
      const targets = game.getState().targets.filter(t => !t.decoy && t.time > game.getState().time + 200).slice(0, 5);
      for (const [i, target] of targets.entries()) {
        game.advanceTo(target.time + (i % 3 === 1 ? 80 : 0));
        press(lanes[(target.lane + (i % 3 === 2 ? 1 : 0)) % 3]);
      }
    },
    hasHistory() { return mirror().dataset.mode === 'screen-off' && document.querySelectorAll('#mirror-recent li').length === 5; },
  };
})();
