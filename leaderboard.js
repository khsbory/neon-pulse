(function () {
  'use strict';

  const RUN_KEY_PREFIX = 'neon-pulse-run-v1:';
  const LEGACY_KEY = 'neon-pulse-leaderboard-v1';
  const PLAYER_NUMBER_KEY = 'neon-pulse-next-player-v1';
  const CHANNEL_NAME = 'neon-pulse-booth-v1';
  const operatorMode = new URLSearchParams(window.location.search).get('operator') === '1';
  const rowsElement = document.getElementById('leaderboard-rows');
  const countElement = document.getElementById('run-count');
  const statusElement = document.getElementById('board-status');
  const headRow = document.getElementById('leaderboard-head-row');
  if (operatorMode) {
    const header = document.createElement('th');
    header.scope = 'col';
    header.textContent = 'Optional initials';
    headRow.append(header);
    document.querySelector('.board-copy').textContent = 'Operator view · initials and reset are enabled for shared local records.';
    const shortcut = document.createElement('p');
    shortcut.className = 'operator-shortcut';
    const description = document.createElement('strong');
    description.textContent = 'Operator reset: ';
    shortcut.append(description, 'hold Shift and press Delete simultaneously.');
    document.querySelector('.board-copy').after(shortcut);
  }
  let memoryRuns = [];
  let storageAvailable = canUseStorage();
  let channel = null;
  const heldShifts = new Set();

  try {
    if (typeof window.BroadcastChannel === 'function') channel = new window.BroadcastChannel(CHANNEL_NAME);
  } catch (error) {
    channel = null;
  }

  function canUseStorage() {
    try {
      const storage = window.localStorage;
      const probe = '__neon_pulse_board_probe__';
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      return true;
    } catch (error) {
      return false;
    }
  }

  function isRunRecord(run) {
    return run && typeof run.runId === 'string' && run.runId.length > 0
      && Number.isFinite(run.score) && Number.isFinite(run.bestCombo)
      && Number.isSafeInteger(run.playerNumber) && run.playerNumber > 0;
  }

  function readRuns() {
    const runs = [];
    if (!storageAvailable) return memoryRuns.slice();
    try {
      const storage = window.localStorage;
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (!key || !key.startsWith(RUN_KEY_PREFIX)) continue;
        try {
          const run = JSON.parse(storage.getItem(key));
          if (isRunRecord(run)) runs.push({
            runId: run.runId,
            score: Math.max(0, Math.floor(run.score)),
            bestCombo: Math.max(0, Math.floor(run.bestCombo)),
            playerNumber: run.playerNumber,
            playedAt: String(run.playedAt || ''),
            initials: /^[A-Z]{3}$/.test(run.initials) ? run.initials : '',
          });
        } catch (error) {
          // Ignore malformed records without hiding the rest of the board.
        }
      }

      const legacy = JSON.parse(storage.getItem(LEGACY_KEY) || '[]');
      if (Array.isArray(legacy)) {
        legacy.forEach((entry, index) => {
          if (!entry || !Number.isFinite(entry.score) || !Number.isFinite(entry.bestCombo)) return;
          const playerNumber = Number.isSafeInteger(entry.playerNumber) && entry.playerNumber > 0 ? entry.playerNumber : index + 1;
          const runId = `legacy-${playerNumber}-${Math.floor(entry.score)}-${index}`;
          if (runs.some((run) => run.runId === runId)) return;
          const run = {
            runId,
            score: Math.max(0, Math.floor(entry.score)),
            bestCombo: Math.max(0, Math.floor(entry.bestCombo)),
            playerNumber,
            playedAt: String(entry.playedAt || ''),
            initials: /^[A-Z]{3}$/.test(entry.initials) ? entry.initials : '',
          };
          runs.push(run);
          storage.setItem(`${RUN_KEY_PREFIX}${runId}`, JSON.stringify(run));
        });
      }
      memoryRuns = runs;
      return runs;
    } catch (error) {
      storageAvailable = false;
      return memoryRuns.slice();
    }
  }

  function rankedRuns() {
    return readRuns().sort((a, b) => b.score - a.score || b.bestCombo - a.bestCombo || a.playedAt.localeCompare(b.playedAt));
  }

  function appendEmptyRow() {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.className = 'empty-row';
    cell.colSpan = operatorMode ? 5 : 4;
    cell.textContent = 'No runs yet. Start the first run to add a score.';
    row.append(cell);
    rowsElement.append(row);
  }

  function render() {
    const runs = rankedRuns();
    rowsElement.replaceChildren();
    countElement.textContent = `Saved runs: ${runs.length}`;
    runs.slice(0, 10).forEach((run, index) => {
      const row = document.createElement('tr');
      const rankCell = document.createElement('td');
      rankCell.textContent = `#${index + 1}`;
      const playerCell = document.createElement('td');
      playerCell.textContent = `PLAYER ${String(run.playerNumber).padStart(2, '0')}`;
      const scoreCell = document.createElement('td');
      scoreCell.textContent = run.score.toLocaleString();
      const comboCell = document.createElement('td');
      comboCell.textContent = String(run.bestCombo);
      row.append(rankCell, playerCell, scoreCell, comboCell);
      if (operatorMode) {
        const initialsCell = document.createElement('td');
        const form = document.createElement('form');
        form.className = 'initials-form';
        form.dataset.runId = run.runId;
        const input = document.createElement('input');
        input.name = 'initials';
        input.type = 'text';
        input.maxLength = 3;
        input.pattern = '[A-Za-z]{3}';
        input.autocomplete = 'off';
        input.value = run.initials;
        input.setAttribute('aria-label', `Optional initials for player ${run.playerNumber}`);
        const save = document.createElement('button');
        save.type = 'submit';
        save.textContent = 'Save';
        form.append(input, save);
        initialsCell.append(form);
        row.append(initialsCell);
      }
      rowsElement.append(row);
    });
    if (runs.length === 0) appendEmptyRow();
    if (!storageAvailable) statusElement.textContent = 'Browser storage is unavailable; changes last only for this page session.';
  }

  function broadcast(message) {
    if (!channel) return;
    try {
      channel.postMessage(message);
    } catch (error) {
      // localStorage events provide cross-page updates when available.
    }
  }

  function saveInitials(event) {
    if (!operatorMode) return;
    const form = event.target.closest('.initials-form');
    if (!form) return;
    event.preventDefault();
    const input = form.elements.initials;
    const value = input.value.trim();
    if (value !== '' && !/^[A-Za-z]{3}$/.test(value)) {
      statusElement.textContent = 'Enter exactly three ASCII letters, or leave initials blank.';
      input.focus();
      return;
    }
    const runId = form.dataset.runId;
    const run = readRuns().find((entry) => entry.runId === runId);
    if (!run) {
      statusElement.textContent = 'That run is no longer available. The board has refreshed.';
      render();
      return;
    }
    run.initials = value.toUpperCase();
    memoryRuns = memoryRuns.filter((entry) => entry.runId !== runId);
    memoryRuns.push(run);
    if (storageAvailable) {
      try {
        window.localStorage.setItem(`${RUN_KEY_PREFIX}${runId}`, JSON.stringify(run));
      } catch (error) {
        storageAvailable = false;
      }
    }
    broadcast({ type: 'run-updated', runId });
    statusElement.textContent = run.initials ? `Initials saved for player ${run.playerNumber}.` : `Initials cleared for player ${run.playerNumber}.`;
    render();
  }

  function resetRecords() {
    try {
      const storage = window.localStorage;
      const keys = [];
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key && (key.startsWith(RUN_KEY_PREFIX) || key === LEGACY_KEY || key === PLAYER_NUMBER_KEY)) keys.push(key);
      }
      keys.forEach((key) => storage.removeItem(key));
      storageAvailable = true;
    } catch (error) {
      storageAvailable = false;
    }
    memoryRuns = [];
    broadcast({ type: 'reset' });
    statusElement.textContent = 'Leaderboard cleared. Player numbering restarts at 01.';
    render();
  }

  function isTypingTarget(target) {
    return target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
  }

  document.addEventListener('keydown', (event) => {
    if (!operatorMode) return;
    if ((event.code === 'ShiftLeft' || event.code === 'ShiftRight') && event.key === 'Shift' && event.isTrusted && !event.repeat) {
      heldShifts.add(event.code);
      return;
    }
    if (event.key !== 'Delete' || event.repeat || !event.isTrusted || !event.shiftKey || heldShifts.size === 0
      || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
    event.preventDefault();
    resetRecords();
  });
  document.addEventListener('keyup', (event) => {
    if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') heldShifts.delete(event.code);
  });
  window.addEventListener('blur', () => heldShifts.clear());
  rowsElement.addEventListener('submit', saveInitials);
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === LEGACY_KEY || event.key === PLAYER_NUMBER_KEY || (event.key && event.key.startsWith(RUN_KEY_PREFIX))) render();
  });
  if (channel) channel.addEventListener('message', (event) => {
    if (!event.data) return;
    if (event.data.type === 'reset') {
      memoryRuns = [];
      statusElement.textContent = 'Leaderboard cleared. Player numbering restarts at 01.';
      render();
    } else if (event.data.type === 'run-added' || event.data.type === 'run-updated') {
      render();
    }
  });

  render();
})();