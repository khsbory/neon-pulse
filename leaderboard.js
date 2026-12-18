(function () {
  'use strict';

  const RUN_KEY_PREFIX = 'neon-pulse-run-v1:';
  const LEGACY_KEY = 'neon-pulse-leaderboard-v1';
  const PLAYER_NUMBER_KEY = 'neon-pulse-next-player-v1';
  const CHANNEL_NAME = 'neon-pulse-booth-v1';
  const MIRROR_CHANNEL_NAME = 'neon-pulse-mirror-v1';
  const MIRROR_HEARTBEAT_MS = 1200;
  const DURATION_MS = 90000;
  const operatorMode = new URLSearchParams(window.location.search).get('operator') === '1';
  const rowsElement = document.getElementById('leaderboard-rows');
  const countElement = document.getElementById('run-count');
  const statusElement = document.getElementById('board-status');
  const headRow = document.getElementById('leaderboard-head-row');
  const mirrorElement = document.getElementById('spectator-mirror');
  const mirrorMode = document.getElementById('mirror-mode');
  const mirrorArena = document.getElementById('mirror-arena');
  const mirrorCanvas = document.getElementById('mirror-canvas');
  const mirrorContext = mirrorCanvas && mirrorCanvas.getContext('2d');
  const mirrorScore = document.getElementById('mirror-score');
  const mirrorCombo = document.getElementById('mirror-combo');
  const mirrorGrade = document.getElementById('mirror-grade');
  const mirrorDeltaCard = document.getElementById('mirror-delta-card');
  const mirrorDelta = document.getElementById('mirror-delta');
  const mirrorDeltaNote = document.getElementById('mirror-delta-note');
  const mirrorOffStage = document.getElementById('mirror-off-stage');
  const mirrorRecentFlash = document.getElementById('mirror-recent-flash');
  const mirrorRecent = document.getElementById('mirror-recent');
  const mirrorArenaLabel = mirrorArena.getAttribute('aria-label');
  document.body.classList.toggle('operator-view', operatorMode);
  if (operatorMode) {
    countElement.hidden = false;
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
  let mirrorChannel = null;
  let mirrorViewerId = '';
  let mirrorHeartbeat = null;
  let mirrorFrame = 0;
  let mirrorState = null;
  let mirrorReceivedAt = 0;
  const heldShifts = new Set();

  try {
    if (typeof window.BroadcastChannel === 'function') channel = new window.BroadcastChannel(CHANNEL_NAME);
  } catch (error) {
    channel = null;
  }

  function connectMirrorChannel() {
    if (operatorMode || mirrorChannel) return Boolean(mirrorChannel);
    try {
      if (typeof window.BroadcastChannel === 'function') mirrorChannel = new window.BroadcastChannel(MIRROR_CHANNEL_NAME);
    } catch (error) {
      mirrorChannel = null;
    }
    if (mirrorChannel) mirrorChannel.addEventListener('message', (event) => acceptMirrorState(event.data));
    return Boolean(mirrorChannel);
  }

  if (!operatorMode) {
    connectMirrorChannel();
  } else {
    mirrorElement.hidden = true;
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

  function readScoreTimeline(value) {
    if (!Array.isArray(value) || value.length === 0 || value.length > 1000) return null;
    const timeline = [];
    let previousTime = -1;
    for (const point of value) {
      if (!point || !Number.isSafeInteger(point.time) || point.time < 0 || point.time > DURATION_MS
        || !Number.isSafeInteger(point.score) || point.score < 0 || point.time <= previousTime) return null;
      timeline.push({ time: point.time, score: point.score });
      previousTime = point.time;
    }
    return timeline[0].time === 0 && timeline[0].score === 0 ? timeline : null;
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
            scoreTimeline: readScoreTimeline(run.scoreTimeline),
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
            scoreTimeline: readScoreTimeline(entry.scoreTimeline),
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
    return readRuns().filter((run) => run.score > 0)
      .sort((a, b) => b.score - a.score || b.bestCombo - a.bestCombo || a.playedAt.localeCompare(b.playedAt));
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

  function setMirrorText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function setMirrorData(name, value) {
    const text = String(value);
    if (mirrorElement.dataset[name] !== text) mirrorElement.dataset[name] = text;
  }

  function deltaText(delta) {
    if (delta === null) return '—';
    if (delta > 0) return `+${delta.toLocaleString()}`;
    if (delta < 0) return `−${Math.abs(delta).toLocaleString()}`;
    return '0';
  }

  function deltaDescription(delta) {
    if (delta === null) return 'No same-time comparison is available yet.';
    if (delta > 0) return `${delta.toLocaleString()} points above the previous best at this point.`;
    if (delta < 0) return `${Math.abs(delta).toLocaleString()} points below the previous best at this point.`;
    return 'Tied with the previous best at this point.';
  }

  function gradeLabel(grade) {
    if (grade === 'perfect') return 'PERFECT';
    if (grade === 'hit') return 'GOOD';
    if (grade === 'fail') return 'MISS';
    return '—';
  }

  function judgmentClass(label) {
    return `judgment-${label.toLowerCase()}`;
  }

  function drawMirrorArena(now) {
    if (!mirrorContext || !mirrorState) return;
    const ctx = mirrorContext;
    const width = mirrorCanvas.width;
    const height = mirrorCanvas.height;
    const pad = 54;
    const laneWidth = (width - pad * 2) / 3;
    const judgeY = height * 0.74;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#09111f';
    ctx.fillRect(0, 0, width, height);
    for (let lane = 0; lane < 3; lane += 1) {
      const left = pad + lane * laneWidth;
      ctx.fillStyle = lane % 2 ? '#0d192a' : '#102035';
      ctx.fillRect(left, 18, laneWidth, height - 34);
      ctx.strokeStyle = '#7897b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(left, 18);
      ctx.lineTo(left, height - 16);
      ctx.stroke();
      ctx.fillStyle = '#d7e5f7';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(['LEFT', 'CENTER', 'RIGHT'][lane], left + laneWidth / 2, height - 24);
    }
    ctx.strokeStyle = '#7897b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width - pad, 18);
    ctx.lineTo(width - pad, height - 16);
    ctx.stroke();
    ctx.strokeStyle = '#f4fdff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(pad, judgeY);
    ctx.lineTo(width - pad, judgeY);
    ctx.stroke();
    if (Number.isInteger(mirrorState.flashLane) && mirrorState.flashLane >= 0 && mirrorState.flashLane < 3
      && mirrorState.flashUntil > now) {
      const lane = mirrorState.flashLane;
      const color = mirrorState.flashGrade === 'PERFECT' ? '#008f83' : mirrorState.flashGrade === 'GOOD' ? '#9c6400' : '#bd3654';
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 9;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(pad + lane * laneWidth + 3, judgeY);
      ctx.lineTo(pad + (lane + 1) * laneWidth - 3, judgeY);
      ctx.stroke();
      ctx.restore();
    }
    if (!mirrorState.screenOff) {
      for (const target of mirrorState.targets) {
        const progress = Math.min(1, target.progress + Math.max(0, now - mirrorReceivedAt) / 1200);
        const x = pad + laneWidth * (target.lane + 0.5);
        const startY = height * 0.12;
        const y = startY + (judgeY - startY) * progress;
        const color = target.decoy ? '#ffd879' : '#4df4e1';
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = target.decoy ? '#392f17' : '#0b2b31';
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        if (target.decoy) {
          ctx.rotate(Math.PI / 4);
          ctx.fillRect(-24, -24, 48, 48);
          ctx.strokeRect(-24, -24, 48, 48);
          ctx.rotate(-Math.PI / 4);
          ctx.fillStyle = '#fff4d4';
          ctx.font = '900 38px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('×', 0, -2);
        } else {
          ctx.beginPath();
          ctx.roundRect(-28, -28, 56, 56, 11);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f4ffff';
          ctx.font = '900 46px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(['←', '↓', '→'][target.lane], 0, -2);
        }
        ctx.restore();
      }
    }
    ctx.textBaseline = 'alphabetic';
  }

  function animateMirror() {
    mirrorFrame = 0;
    if (!mirrorState) return;
    const now = performance.now();
    if (mirrorState.phase !== 'playing' && mirrorState.flashUntil <= now) return;
    drawMirrorArena(now);
    if (mirrorState.phase === 'playing' || mirrorState.flashUntil > now) {
      mirrorFrame = window.requestAnimationFrame(animateMirror);
    }
  }

  function acceptMirrorState(message) {
    if (!mirrorChannel || !message || message.type !== 'state') return;
    if (message.replyTo && message.replyTo !== mirrorViewerId) return;
    if (!['ready', 'playing', 'results'].includes(message.phase)
      || typeof message.run !== 'string' || message.run.length > 120
      || !Number.isSafeInteger(message.score) || message.score < 0
      || !Number.isSafeInteger(message.combo) || message.combo < 0
      || ![null, 'perfect', 'hit', 'fail'].includes(message.grade)
      || !(message.delta === null || Number.isSafeInteger(message.delta))) return;
    if (mirrorState && message.run === mirrorState.run && mirrorState.phase === 'results' && message.phase === 'playing') return;

    const screenOff = message.screenOff === true;
    const judgments = [];
    if (message.judgments !== undefined) {
      if (!Array.isArray(message.judgments) || message.judgments.length > 5) return;
      let previousCount = 0;
      for (const judgment of message.judgments) {
        if (!judgment || !Number.isSafeInteger(judgment.count) || judgment.count <= previousCount
          || !['PERFECT', 'GOOD', 'MISS'].includes(judgment.label)) return;
        judgments.push({
          count: judgment.count,
          label: judgment.label,
          resolvedLane: [0, 1, 2].includes(judgment.resolvedLane) ? judgment.resolvedLane : null,
        });
        previousCount = judgment.count;
      }
    }
    const targets = [];
    if (!screenOff && message.phase === 'playing' && Array.isArray(message.targets)) {
      message.targets.slice(0, 30).forEach((target) => {
        if (target && Number.isInteger(target.lane) && target.lane >= 0 && target.lane < 3
          && typeof target.decoy === 'boolean' && Number.isFinite(target.progress)
          && target.progress >= 0 && target.progress <= 1) {
          targets.push({ lane: target.lane, decoy: target.decoy, progress: target.progress });
        }
      });
    }
    const previousState = mirrorState;
    const isNewRun = !previousState || message.run !== previousState.run;
    const previousJudgmentCount = isNewRun ? 0 : previousState.judgmentCount;
    const latestJudgment = judgments[judgments.length - 1] || null;
    const judgmentCount = latestJudgment ? latestJudgment.count : 0;
    const enteredScreenOff = screenOff && (!previousState || !previousState.screenOff);
    const sameActiveRun = Boolean(previousState && !isNewRun && previousState.phase !== 'ready' && message.phase !== 'ready');
    const newJudgment = Boolean(sameActiveRun && latestJudgment && latestJudgment.count > previousJudgmentCount);
    const newScreenOffJudgment = Boolean(newJudgment && screenOff && previousState.screenOff
      && [0, 1, 2].includes(latestJudgment.resolvedLane));
    const now = performance.now();
    const keepLaneFlash = Boolean(previousState && !isNewRun && previousState.screenOff && screenOff
      && previousState.flashUntil > now && Number.isInteger(previousState.flashLane));
    mirrorState = {
      run: message.run,
      phase: message.phase,
      score: message.score,
      combo: message.combo,
      grade: message.grade,
      delta: message.delta,
      screenOff,
      targets,
      judgments,
      judgmentCount,
      flashLane: newScreenOffJudgment && [0, 1, 2].includes(latestJudgment.resolvedLane)
        ? latestJudgment.resolvedLane
        : keepLaneFlash ? previousState.flashLane : null,
      flashUntil: newScreenOffJudgment && [0, 1, 2].includes(latestJudgment.resolvedLane)
        ? now + 420
        : keepLaneFlash ? previousState.flashUntil : 0,
      flashGrade: newScreenOffJudgment && [0, 1, 2].includes(latestJudgment.resolvedLane)
        ? latestJudgment.label
        : keepLaneFlash ? previousState.flashGrade : '',
    };
    mirrorReceivedAt = performance.now();
    if (screenOff) drawMirrorArena(mirrorReceivedAt);

    const isActive = message.phase !== 'ready' && message.run !== '';
    mirrorElement.hidden = !isActive;
    setMirrorData('run', message.run);
    setMirrorData('phase', message.phase);
    setMirrorData('score', message.score);
    setMirrorData('combo', message.combo);
    setMirrorData('grade', message.grade || '');
    setMirrorData('mode', screenOff ? 'screen-off' : 'normal');
    setMirrorData('delta', message.delta === null ? '' : message.delta);
    setMirrorText(mirrorMode, screenOff && isActive ? 'Screen-off run' : message.phase === 'results' ? 'Run complete' : '');
    setMirrorText(document.getElementById('mirror-title'), message.phase === 'results' ? 'Run results' : 'NOW PLAYING');
    setMirrorText(mirrorScore, message.score.toLocaleString());
    setMirrorText(mirrorCombo, String(message.combo));
    setMirrorText(mirrorGrade, gradeLabel(message.grade));
    setMirrorText(mirrorDelta, deltaText(message.delta));
    mirrorDeltaCard.hidden = message.delta === null;
    mirrorDeltaNote.hidden = message.delta === null;
    setMirrorText(mirrorDeltaNote, message.delta === null ? '' : deltaDescription(message.delta));
    if (isNewRun || judgmentCount !== previousJudgmentCount || enteredScreenOff) {
      mirrorRecent.replaceChildren(...judgments.map((judgment) => {
        const item = document.createElement('li');
        item.className = judgmentClass(judgment.label);
        item.textContent = judgment.label;
        return item;
      }));
    }
    if (isNewRun || judgments.length === 0) setMirrorText(mirrorRecentFlash, '');
    if (newJudgment) setMirrorText(mirrorRecentFlash, latestJudgment.label);
    if (newScreenOffJudgment) {
      mirrorRecentFlash.classList.remove('is-flashing');
      void mirrorRecentFlash.offsetWidth;
      mirrorRecentFlash.classList.add('is-flashing');
      mirrorRecentFlash.className = `mirror-recent-flash ${judgmentClass(latestJudgment.label)} is-flashing`;
    } else {
      mirrorRecentFlash.classList.remove('is-flashing');
      mirrorRecentFlash.className = 'mirror-recent-flash';
    }

    if (!isActive) {
      mirrorArena.hidden = true;
      mirrorOffStage.hidden = true;
      if (mirrorFrame) window.cancelAnimationFrame(mirrorFrame);
      mirrorFrame = 0;
    } else {
      mirrorOffStage.hidden = !screenOff;
      mirrorArena.hidden = false;
      mirrorArena.setAttribute('aria-label', screenOff
        ? 'Three static lanes and a judgment line; no targets are shown during screen-off runs.'
        : mirrorArenaLabel);
      if (message.phase === 'playing') {
        if (!mirrorFrame) mirrorFrame = window.requestAnimationFrame(animateMirror);
      } else {
        if (mirrorFrame) window.cancelAnimationFrame(mirrorFrame);
        mirrorFrame = 0;
        drawMirrorArena(mirrorReceivedAt);
        if (mirrorState.flashUntil > performance.now()) mirrorFrame = window.requestAnimationFrame(animateMirror);
      }
    }
    setMirrorData('renderedAt', performance.timeOrigin + performance.now());
  }

  function advertiseMirrorViewer(requestState) {
    if (!mirrorChannel || !mirrorViewerId) return;
    try {
      mirrorChannel.postMessage({ type: 'viewer', viewerId: mirrorViewerId });
      if (requestState) mirrorChannel.postMessage({ type: 'resync', viewerId: mirrorViewerId });
    } catch (error) {
      // The public standings remain available if live mirroring is unavailable.
    }
  }

  function startMirrorViewer() {
    if (!connectMirrorChannel()) return;
    try {
      mirrorViewerId = window.crypto.randomUUID();
    } catch (error) {
      mirrorViewerId = `viewer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    }
    advertiseMirrorViewer(true);
    mirrorHeartbeat = window.setInterval(() => advertiseMirrorViewer(false), MIRROR_HEARTBEAT_MS);
    window.addEventListener('pageshow', () => {
      if (!connectMirrorChannel()) return;
      advertiseMirrorViewer(true);
      if (mirrorHeartbeat === null) mirrorHeartbeat = window.setInterval(() => advertiseMirrorViewer(false), MIRROR_HEARTBEAT_MS);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) advertiseMirrorViewer(true);
    });
    window.addEventListener('pagehide', (event) => {
      if (mirrorHeartbeat !== null) window.clearInterval(mirrorHeartbeat);
      mirrorHeartbeat = null;
      if (mirrorFrame) window.cancelAnimationFrame(mirrorFrame);
      mirrorFrame = 0;
      if (!event.persisted && mirrorChannel) {
        mirrorChannel.close();
        mirrorChannel = null;
      }
    });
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
        const key = `${RUN_KEY_PREFIX}${runId}`;
        const storedRun = JSON.parse(window.localStorage.getItem(key));
        if (isRunRecord(storedRun) && storedRun.runId === runId) {
          storedRun.initials = run.initials;
          window.localStorage.setItem(key, JSON.stringify(storedRun));
        } else {
          storageAvailable = false;
        }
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
  startMirrorViewer();
})();