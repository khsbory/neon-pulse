(function () {
  'use strict';

  const engineApi = window.GameEngine;
  const canvas = document.getElementById('arena');
  const arenaBackgroundCanvas = document.getElementById('arena-background');
  const arenaWrap = document.getElementById('arena-wrap');
  const arenaLabel = arenaWrap.getAttribute('aria-label');
  const canvasLabel = canvas.getAttribute('aria-label');
  const context = canvas && canvas.getContext('2d', { alpha: true, desynchronized: true });
  const arenaBackgroundContext = arenaBackgroundCanvas
    && arenaBackgroundCanvas.getContext('2d', { alpha: false, desynchronized: true });
  const main = document.querySelector('main');
  const panel = document.getElementById('screen-panel');
  const title = document.getElementById('panel-title');
  const kicker = document.getElementById('panel-kicker');
  const readyContent = document.getElementById('ready-content');
  const resultsContent = document.getElementById('results-content');
  const startButton = document.getElementById('start-button');
  const hearInstructionsButton = document.getElementById('hear-instructions-button');
  const startInstruction = document.getElementById('start-instruction').textContent.trim();
  const instructionDetails = [
    document.querySelector('.panel-rule').textContent.trim(),
    document.querySelector('.panel-help').textContent.trim(),
  ].join(' ');
  const fullInstruction = `${startInstruction} ${instructionDetails}`;
  const instructionStatus = document.getElementById('instruction-status');
  const instructionAnnouncement = document.getElementById('instruction-announcement');
  const nextButton = document.getElementById('next-button');
  const soundButton = document.getElementById('sound-button');
  const reduceShakeCheckbox = document.getElementById('reduce-shake');
  const scoreValue = document.getElementById('score-value');
  const comboValue = document.getElementById('combo-value');
  const bestValue = document.getElementById('best-value');
  const clockValue = document.getElementById('clock-value');
  const finalScore = document.getElementById('final-score');
  const finalCombo = document.getElementById('final-combo');
  const bestDeltaResult = document.getElementById('best-delta-result');
  const timingMae = document.getElementById('timing-mae');
  const decoyInhibition = document.getElementById('decoy-inhibition');
  const leaderboardElement = document.getElementById('leaderboard');
  const restartCountdown = document.getElementById('restart-countdown');
  const announcer = document.getElementById('game-announcer');

  const DURATION_MS = 90000;
  const BOOTH_VOICE_CLIPS = Object.freeze(['three', 'two', 'one', 'go', 'time', 'record']);
  const RESULT_IDLE_MS = 20000;
  const RESULT_WARNING_MS = 5000;
  const VOICE_WAIT_MS = 2000;
  const COUNTDOWN_WORD_INTERVAL_MS = 600;
  const COUNTDOWN_ROUND_DELAY_MS = 3000;
  const STORAGE_KEY = 'neon-pulse-leaderboard-v1';
  const PLAYER_NUMBER_KEY = 'neon-pulse-next-player-v1';
  const RUN_KEY_PREFIX = 'neon-pulse-run-v1:';
  const CHANNEL_NAME = 'neon-pulse-booth-v1';
  const MIRROR_CHANNEL_NAME = 'neon-pulse-mirror-v1';
  const MIRROR_VIEWER_LEASE_MS = 5000;
  const MIRROR_FRAME_INTERVAL_MS = 1000 / 30;
  const DEFAULT_SEED = 0x4e50554c;
  const LANE_KEYS = Object.freeze({ ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2, j: 0, k: 1, l: 2 });
  const KEY_GLYPHS = Object.freeze(['←', '↓', '→']);
  const AUDIO_LOOKAHEAD_MS = 55;
  const FEEL_INTENSITIES = Object.freeze({ low: 0.7, mid: 1, high: 1.3 });
  const FEEL_QUERY = new URLSearchParams(window.location.search).get('juice');
  const feelIntensity = Object.prototype.hasOwnProperty.call(FEEL_INTENSITIES, FEEL_QUERY) ? FEEL_QUERY : 'mid';
  const feelScale = FEEL_INTENSITIES[feelIntensity];
  const voiceEnabled = new URLSearchParams(window.location.search).get('voice') !== 'off';
  const boothMusicEnabled = new URLSearchParams(window.location.search).get('music') !== 'off';
  const audioSyncMode = new URLSearchParams(window.location.search).get('audioSync');
  const audioSyncEnabled = audioSyncMode === '1' || audioSyncMode === 'quiet';
  const audioSyncQuiet = audioSyncMode === 'quiet';
  const reducedMotionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  let phase = 'ready';
  let gameEngine = null;
  let roundSeed = null;
  let nextSeed = null;
  let roundElapsed = 0;
  let realStartTime = 0;
  let virtualClock = 0;
  let hookClockMode = false;
  let animationFrame = 0;
  let recording = [];
  let storedRuns = readStoredRuns();
  let leaderboard = topLeaderboard(storedRuns);
  let nextPlayerNumber = readNextPlayerNumber();
  let currentPlayerNumber = 1;
  let storageAvailable = canUseStorage();
  let audioContext = null;
  let audioResumePromise = null;
  let masterAudioContext = null;
  let masterAudioInput = null;
  let soundOn = true;
  let audioCursor = 0;
  let audioEvents = [];
  let firstPreviewEvent = null;
  let firstPreviewTiming = null;
  let audioTransportStartTime = null;
  /** @type {{ context: AudioContext | null, wasRunning: boolean, interrupted: boolean, reported: boolean, markerWhen: number | null, firstPreviewWhen: number | null, firstPreview: ReturnType<typeof buildAudioEvents>[number] | null } | null} */
  let audioSync = null;
  let activeBeatSources = new Set();
  /** @type {Map<string, AudioBuffer>} */
  let boothVoiceBuffers = new Map();
  /** @type {Map<string, { context: AudioContext, promise: Promise<AudioBuffer | null> }>} */
  let boothVoiceLoads = new Map();
  /** @type {Promise<Record<string, AudioBuffer | null>> | null} */
  let boothVoicePreload = null;
  let countdownVoiceSources = new Set();
  let countdownPreviewSource = null;
  let countdownPreviewEvent = null;
  let countdownPlan = null;
  let boothVoiceSource = null;
  let boothVoiceTimer = null;
  let boothVoiceToken = 0;
  let boothVoiceFinish = null;
  let countdownPending = false;
  let countdownRoundTimer = null;
  let countdownToken = 0;
  let countdownRoundToken = 0;
  let resultVoicePending = false;
  let feelGrade = null;
  let feelFreezeStart = null;
  let feelFreezeEnd = 0;
  let completedFreezeMs = 0;
  let feelEffects = [];
  let resolvedTargetIds = new Set();
  let judgmentHistory = [];
  let judgmentCount = 0;
  let accurateTimingErrors = [];
  let visualScreenOn = true;
  let instructionSpeaking = false;
  let instructionUtterance = null;
  let instructionRequestId = 0;
  let instructionVoiceSource = null;
  let instructionWaitListener = null;
  let instructionWaitTimer = null;
  let resultResetWarningAnnounced = false;
  let resultAnnouncementTimer = null;
  let resultSummaryMessage = '';
  let boothChannel = null;
  let mirrorChannel = null;
  let mirrorViewers = new Map();
  let mirrorLastSentAt = -Infinity;
  let mirrorLastSignature = '';
  let mirrorGameState = null;
  let currentRunId = '';
  let previousBestRun = null;
  let scoreTimeline = [];
  let canvasCssWidth = 0;
  let canvasCssHeight = 0;
  let arenaBackgroundKey = '';
  let canvasPixelRatio = 0;
  let arenaNeedsFullRedraw = true;
  let arenaHasLastStatus = false;
  let arenaLastPhase = '';
  let arenaLastFinished = false;
  let arenaLastLeadTime = 0;
  let arenaPreviousActors = [];
  let arenaPreviousActorCount = 0;
  let arenaCurrentActors = [];
  let arenaCurrentActorCount = 0;
  let arenaDirtyRegions = [];
  let arenaDirtyRegionCount = 0;
  let arenaFallbackGradient = null;
  let arenaFallbackGradientKey = '';
  let canvasResizeObserver = null;
  let dprMediaQuery = null;
  let dprMediaListener = null;
  let dprMediaUsesEventListener = false;

  try {
    if (typeof window.BroadcastChannel === 'function') boothChannel = new window.BroadcastChannel(CHANNEL_NAME);
  } catch (error) {
    boothChannel = null;
  }

  try {
    if (typeof window.BroadcastChannel === 'function') mirrorChannel = new window.BroadcastChannel(MIRROR_CHANNEL_NAME);
  } catch (error) {
    mirrorChannel = null;
  }

  if (reducedMotionQuery && reducedMotionQuery.matches) reduceShakeCheckbox.checked = true;

  function reducedShakeEnabled() {
    return Boolean(reduceShakeCheckbox.checked || (reducedMotionQuery && reducedMotionQuery.matches));
  }

  function invalidateArena() {
    arenaNeedsFullRedraw = true;
  }

  function probeFeel(payload) {
    try {
      if (typeof window.__feelProbe === 'function') window.__feelProbe(payload);
    } catch (error) {
      // Optional instrumentation must not affect gameplay.
    }
  }

  function cosmeticElapsed(elapsed) {
    let frozen = completedFreezeMs;
    if (feelFreezeStart !== null) {
      frozen += Math.min(Math.max(0, elapsed - feelFreezeStart), feelFreezeEnd - feelFreezeStart);
    }
    return elapsed - frozen;
  }

  function beginFeelFreeze(elapsed) {
    if (feelFreezeStart !== null && elapsed >= feelFreezeEnd) {
      completedFreezeMs += feelFreezeEnd - feelFreezeStart;
      feelFreezeStart = null;
    }
    if (feelFreezeStart === null) feelFreezeStart = elapsed;
    feelFreezeEnd = elapsed + 40;
  }

  function resetFeelState() {
    feelGrade = null;
    feelFreezeStart = null;
    feelFreezeEnd = 0;
    completedFreezeMs = 0;
    feelEffects = [];
    resolvedTargetIds = new Set();
    judgmentHistory = [];
    judgmentCount = 0;
    arenaWrap.classList.remove('feel-shake');
  }

  function recordMirrorJudgment(label, resolvedLane) {
    judgmentCount += 1;
    judgmentHistory.push({ count: judgmentCount, label, resolvedLane: Number.isInteger(resolvedLane) && resolvedLane >= 0 && resolvedLane < 3 ? resolvedLane : null });
    if (judgmentHistory.length > 5) judgmentHistory.shift();
  }

  function setFeelResult(grade, id, lane, elapsed, comboTier, freeze) {
    feelGrade = grade;
    if (freeze) beginFeelFreeze(elapsed);
    const fxId = id == null ? `input-${recording.length}` : id;
    feelEffects.push({ id: fxId, grade, lane, comboTier, startedAt: cosmeticElapsed(elapsed) });
    if (grade === 'perfect' && !reducedShakeEnabled()) {
      arenaWrap.classList.remove('feel-shake');
      void arenaWrap.offsetWidth;
      arenaWrap.classList.add('feel-shake');
    }
  }

  function canUseStorage() {
    try {
      const storage = window.localStorage;
      const probe = '__neon_pulse_storage_probe__';
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      return true;
    } catch (error) {
      return false;
    }
  }

  function isRunRecord(row) {
    return row && typeof row.runId === 'string' && row.runId.length > 0
      && Number.isFinite(row.score) && Number.isFinite(row.bestCombo)
      && Number.isSafeInteger(row.playerNumber) && row.playerNumber > 0;
  }

  function compareRuns(a, b) {
    return b.score - a.score || b.bestCombo - a.bestCombo || a.playedAt.localeCompare(b.playedAt);
  }

  function sortRuns(runs) {
    return runs.slice().sort(compareRuns);
  }

  function topLeaderboard(runs) {
    return sortRuns(runs.filter((run) => run.score > 0)).slice(0, 10);
  }

  function scoreAtTimeline(timeline, elapsed) {
    if (!timeline || timeline.length === 0) return null;
    const time = Math.max(0, Math.min(DURATION_MS, elapsed));
    let low = 0;
    let high = timeline.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (timeline[middle].time <= time) low = middle;
      else high = middle - 1;
    }
    return timeline[low].score;
  }

  function scoreDelta(score, elapsed, atResults) {
    if (!previousBestRun) return null;
    const baselineScore = previousBestRun.scoreTimeline
      ? scoreAtTimeline(previousBestRun.scoreTimeline, elapsed)
      : atResults ? previousBestRun.score : null;
    return baselineScore === null ? null : score - baselineScore;
  }

  function formatSignedScore(value) {
    if (value === null || !Number.isFinite(value)) return '—';
    if (value > 0) return `+${Math.floor(value).toLocaleString()}`;
    if (value < 0) return `−${Math.abs(Math.floor(value)).toLocaleString()}`;
    return '0';
  }

  function describeScoreDelta(value) {
    if (value === null || !Number.isFinite(value)) return '';
    if (value > 0) {
      const points = Math.floor(value).toLocaleString();
      return `New best by ${points} points.`;
    }
    if (value < 0) {
      const points = Math.abs(Math.floor(value)).toLocaleString();
      return `${points} points behind the best.`;
    }
    return 'Tied with the best.';
  }

  function recordScoreChange(state, elapsed) {
    if (!state || !Number.isSafeInteger(state.score)) return;
    const time = Math.max(0, Math.min(DURATION_MS, Math.floor(elapsed)));
    const previous = scoreTimeline[scoreTimeline.length - 1];
    if (!previous) {
      scoreTimeline.push({ time: 0, score: 0 });
    }
    const latest = scoreTimeline[scoreTimeline.length - 1];
    if (state.score === latest.score) return;
    const point = { time, score: state.score };
    if (latest.time === time) scoreTimeline[scoreTimeline.length - 1] = point;
    else scoreTimeline.push(point);
  }

  function mirrorHasViewers(now) {
    let active = false;
    mirrorViewers.forEach((expiresAt, viewerId) => {
      if (expiresAt <= now) mirrorViewers.delete(viewerId);
      else active = true;
    });
    return active;
  }

  function createMirrorPacket(state, elapsed, replyTo) {
    const screenOff = !visualScreenOn;
    const score = state && Number.isFinite(state.score) ? state.score : 0;
    const packet = {
      type: 'state',
      phase,
      screenOff,
      run: currentRunId,
      score,
      combo: state && Number.isFinite(state.combo) ? state.combo : 0,
      grade: feelGrade,
      delta: scoreDelta(score, elapsed, phase === 'results'),
      mode: screenOff ? 'screen-off' : 'normal',
      judgments: judgmentHistory.map(({ count, label, resolvedLane }) => ({ count, label, resolvedLane })),
    };
    if (replyTo) packet.replyTo = replyTo;
    if (screenOff) {
      packet.label = 'Screen-off run';
      return packet;
    }
    packet.targets = [];
    if (phase === 'playing' && state && Array.isArray(state.targets) && Number.isFinite(state.leadTimeMs)) {
      const lead = state.leadTimeMs;
      for (const target of state.targets) {
        const cueTime = target.time - lead;
        if (elapsed < cueTime || elapsed > target.time + targetHitWindowMs(target)) continue;
        packet.targets.push({
          lane: target.lane,
          decoy: Boolean(target.decoy),
          progress: Math.max(0, Math.min(1, (elapsed - cueTime) / lead)),
        });
      }
    }
    return packet;
  }

  function targetHitWindowMs(target) {
    return Number.isFinite(target.hitWindowMs) ? target.hitWindowMs : 180;
  }

  function publishMirrorState(state, elapsed = roundElapsed, force = false, replyTo = '') {
    if (state === undefined) state = mirrorGameState;
    if (!mirrorChannel) return;
    const now = performance.now();
    if (!replyTo && !mirrorHasViewers(now)) return;
    const score = state && Number.isFinite(state.score) ? state.score : 0;
    const combo = state && Number.isFinite(state.combo) ? state.combo : 0;
    const delta = scoreDelta(score, elapsed, phase === 'results');
    const signature = `${phase}|${currentRunId}|${visualScreenOn}|${score}|${combo}|${feelGrade || ''}|${delta === null ? '' : delta}|${judgmentCount}`;
    const changed = signature !== mirrorLastSignature;
    const motionDue = phase === 'playing' && visualScreenOn && now - mirrorLastSentAt >= MIRROR_FRAME_INTERVAL_MS;
    if (!force && !changed && !motionDue) return;
    const packet = createMirrorPacket(state, elapsed, replyTo);
    try {
      mirrorChannel.postMessage(packet);
      mirrorLastSentAt = now;
      mirrorLastSignature = signature;
    } catch (error) {
      // The game remains independent of spectator availability.
    }
  }

  function handleMirrorMessage(event) {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'viewer' && typeof message.viewerId === 'string' && message.viewerId.length <= 100) {
      mirrorViewers.set(message.viewerId, performance.now() + MIRROR_VIEWER_LEASE_MS);
      return;
    }
    if (message.type === 'resync' && typeof message.viewerId === 'string' && message.viewerId.length <= 100) {
      mirrorViewers.set(message.viewerId, performance.now() + MIRROR_VIEWER_LEASE_MS);
      publishMirrorState(mirrorGameState, roundElapsed, true, message.viewerId);
    }
  }

  function readStoredRuns() {
    const runs = [];
    try {
      const storage = window.localStorage;
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (!key || !key.startsWith(RUN_KEY_PREFIX)) continue;
        try {
          const row = JSON.parse(storage.getItem(key));
          if (isRunRecord(row)) runs.push({
            runId: row.runId,
            score: Math.max(0, Math.floor(row.score)),
            bestCombo: Math.max(0, Math.floor(row.bestCombo)),
            playerNumber: row.playerNumber,
            playedAt: String(row.playedAt || ''),
            initials: /^[A-Z]{3}$/.test(row.initials) ? row.initials : '',
            scoreTimeline: window.BoothValidation.readScoreTimeline(row.scoreTimeline, DURATION_MS),
          });
        } catch (error) {
          // Ignore a malformed individual record and keep the remaining runs.
        }
      }

      const legacy = JSON.parse(storage.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(legacy)) {
        legacy.forEach((row, index) => {
          if (!row || !Number.isFinite(row.score) || !Number.isFinite(row.bestCombo)) return;
          const playerNumber = Number.isSafeInteger(row.playerNumber) && row.playerNumber > 0 ? row.playerNumber : index + 1;
          const playedAt = String(row.playedAt || '');
          const runId = `legacy-${playerNumber}-${Math.floor(row.score)}-${index}`;
          if (runs.some((run) => run.runId === runId)) return;
          const migrated = {
            runId,
            score: Math.max(0, Math.floor(row.score)),
            bestCombo: Math.max(0, Math.floor(row.bestCombo)),
            playerNumber,
            playedAt,
            initials: /^[A-Z]{3}$/.test(row.initials) ? row.initials : '',
          };
          runs.push(migrated);
          storage.setItem(`${RUN_KEY_PREFIX}${runId}`, JSON.stringify(migrated));
        });
      }
      return runs;
    } catch (error) {
      return runs;
    }
  }

  function readNextPlayerNumber() {
    const firstUnused = storedRuns.reduce((highest, row) => Math.max(highest, row.playerNumber), 0) + 1;
    try {
      const saved = Number(window.localStorage.getItem(PLAYER_NUMBER_KEY));
      return Number.isSafeInteger(saved) && saved > 0 ? Math.max(saved, firstUnused) : firstUnused;
    } catch (error) {
      return firstUnused;
    }
  }

  function saveRun(run) {
    storedRuns = storedRuns.filter((entry) => entry.runId !== run.runId);
    storedRuns.push(run);
    leaderboard = topLeaderboard(storedRuns);
    try {
      window.localStorage.setItem(`${RUN_KEY_PREFIX}${run.runId}`, JSON.stringify(run));
      storageAvailable = true;
    } catch (error) {
      storageAvailable = false;
    }
    postBoothMessage({ type: 'run-added', runId: run.runId });
  }

  function saveNextPlayerNumber() {
    try {
      window.localStorage.setItem(PLAYER_NUMBER_KEY, String(nextPlayerNumber));
    } catch (error) {
      storageAvailable = false;
    }
  }

  function cancelResultAnnouncement() {
    if (resultAnnouncementTimer !== null) window.clearTimeout(resultAnnouncementTimer);
    resultAnnouncementTimer = null;
  }

  function clearResultSummary() {
    cancelResultAnnouncement();
    resultSummaryMessage = '';
  }

  function silenceBoothVoice(source) {
    if (!source) return;
    source.onended = null;
    try {
      source.stop((audioContext && Number.isFinite(audioContext.currentTime) ? audioContext.currentTime : 0) + 0.005);
    } catch (error) {
      // A voice source may already have ended.
    }
    try {
      source.disconnect();
    } catch (error) {
      // A disconnected voice source must never interrupt the game.
    }
  }

  function finishBoothVoice(token, succeeded = true) {
    if (token !== boothVoiceToken) return;
    const callback = boothVoiceFinish;
    boothVoiceToken += 1;
    if (boothVoiceTimer !== null) window.clearTimeout(boothVoiceTimer);
    boothVoiceTimer = null;
    silenceBoothVoice(boothVoiceSource);
    boothVoiceSource = null;
    boothVoiceFinish = null;
    if (callback) callback(succeeded);
  }

  function stopBoothVoice(complete = false) {
    const callback = boothVoiceFinish;
    boothVoiceToken += 1;
    if (boothVoiceTimer !== null) window.clearTimeout(boothVoiceTimer);
    boothVoiceTimer = null;
    silenceBoothVoice(boothVoiceSource);
    boothVoiceSource = null;
    boothVoiceFinish = null;
    if (complete && callback) callback();
  }

  /** @returns {Promise<AudioBuffer | null>} */
  function loadBoothVoiceBuffer(clip, context) {
    const cached = boothVoiceBuffers.get(clip);
    if (cached) return Promise.resolve(cached);
    const pending = boothVoiceLoads.get(clip);
    if (pending) return pending.promise;
    const promise = new Promise((resolve) => {
      if (typeof window.XMLHttpRequest !== 'function') {
        resolve(null);
        return;
      }
      let request;
      try {
        request = new window.XMLHttpRequest();
        request.open('GET', `assets/announcer/${clip}.mp3`, true);
        request.responseType = 'arraybuffer';
        request.onload = () => {
          if ((request.status === 0 || (request.status >= 200 && request.status < 300)) && request.response) {
            resolve(request.response);
          } else {
            resolve(null);
          }
        };
        request.onerror = () => resolve(null);
        request.onabort = () => resolve(null);
        request.send();
      } catch (error) {
        resolve(null);
      }
    }).then((data) => new Promise(/** @param {(value: AudioBuffer | null) => void} resolve */ (resolve) => {
      if (!data) {
        resolve(null);
        return;
      }
      let settled = false;
      /** @param {AudioBuffer | null} buffer */
      const finish = (buffer) => {
        if (settled) return;
        settled = true;
        resolve(buffer || null);
      };
      try {
        const decoding = context.decodeAudioData(data.slice(0), finish, () => finish(null));
        if (decoding && typeof decoding.then === 'function') decoding.then(finish, () => finish(null));
      } catch (error) {
        finish(null);
      }
    })).then((buffer) => {
      if (buffer) boothVoiceBuffers.set(clip, buffer);
      return buffer || null;
    });
    const entry = { context, promise };
    boothVoiceLoads.set(clip, entry);
    return promise;
  }

  /** @returns {Promise<Record<string, AudioBuffer | null>>} */
  function loadBoothVoiceBuffers(context) {
    return Promise.all(BOOTH_VOICE_CLIPS.map((clip) => loadBoothVoiceBuffer(clip, context))).then(() => {
      return Object.fromEntries(BOOTH_VOICE_CLIPS.map((clip) => [clip, boothVoiceBuffers.get(clip) || null]));
    });
  }

  function initializeBoothVoicePreload() {
    const context = createAudioContext();
    if (!context) return;
    boothVoicePreload = loadBoothVoiceBuffers(context);
    boothVoicePreload.catch(() => {
      // Initial preload failures must never block the game.
    });
  }

  function playBoothVoice(clip, durationSeconds, onComplete, timeoutMs = undefined, timeoutIsSuccess = false) {
    const token = ++boothVoiceToken;
    boothVoiceSource = null;
    boothVoiceFinish = onComplete;
    if (audioSyncQuiet) {
      boothVoiceTimer = window.setTimeout(() => finishBoothVoice(token), durationSeconds * 1000);
      return;
    }
    boothVoiceTimer = window.setTimeout(
      () => finishBoothVoice(token, timeoutIsSuccess),
      Number.isFinite(timeoutMs) ? timeoutMs : Math.max(2200, durationSeconds * 1000 + 2200),
    );
    const pending = boothVoiceLoads.get(clip);
    if (!pending) {
      finishBoothVoice(token, false);
      return;
    }
    pending.promise.then((buffer) => {
      if (token !== boothVoiceToken) return;
      const context = audioContext;
      if (!buffer || !context || context.state !== 'running') {
        finishBoothVoice(token, false);
        return;
      }
      const master = ensureAudioMaster();
      if (!master) {
        finishBoothVoice(token, false);
        return;
      }
      let source;
      try {
        source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(master);
        boothVoiceSource = source;
        source.onended = () => finishBoothVoice(token);
        source.start();
      } catch (error) {
        if (source) boothVoiceSource = source;
        finishBoothVoice(token, false);
      }
    }, () => finishBoothVoice(token, false));
  }

  function updateCountdownControls() {
    const waitingToStart = phase !== 'playing' && (countdownPending || countdownRoundTimer !== null);
    startButton.disabled = instructionSpeaking || resultVoicePending || waitingToStart;
    nextButton.disabled = resultVoicePending || waitingToStart;
    hearInstructionsButton.disabled = instructionSpeaking || resultVoicePending || waitingToStart;
  }

  function clearCountdownVoiceState() {
    countdownPlan = null;
    countdownVoiceSources.forEach((source) => {
      source.onended = null;
      try {
        source.stop((audioContext && Number.isFinite(audioContext.currentTime) ? audioContext.currentTime : 0) + 0.005);
      } catch (error) {
        // A scheduled voice may already have ended.
      }
    });
    countdownVoiceSources.clear();
    if (countdownPreviewSource) {
      countdownPreviewSource.onended = null;
      try {
        countdownPreviewSource.stop((audioContext && Number.isFinite(audioContext.currentTime) ? audioContext.currentTime : 0) + 0.005);
      } catch (error) {
        // A scheduled preview may already have ended.
      }
      countdownPreviewSource = null;
    }
    countdownPreviewEvent = null;
    updateCountdownControls();
  }

  function stopCountdownVoice() {
    countdownToken += 1;
    countdownPending = false;
    clearCountdownVoiceState();
  }

  function cancelCountdown(startRound = false) {
    const wasPending = countdownPending;
    const hadRoundDeadline = countdownRoundTimer !== null;
    countdownToken += 1;
    countdownRoundToken += 1;
    if (countdownRoundTimer !== null) window.clearTimeout(countdownRoundTimer);
    countdownRoundTimer = null;
    countdownPending = false;
    if (wasPending) stopBoothVoice();
    clearCountdownVoiceState();
    if (startRound && (wasPending || hadRoundDeadline) && phase !== 'playing' && !instructionSpeaking) startRoundImmediately();
  }

  function finishCountdown(token) {
    if (token !== countdownToken || !countdownPending) return;
    countdownPending = false;
    updateCountdownControls();
  }

  function buildAudioEvents(initial) {
    return initial.targets.flatMap((target) => [
      { target, time: target.time - initial.leadTimeMs, judgement: false },
      { target, time: target.time - 600, judgement: 'tick' },
      { target, time: target.time, judgement: true },
    ]).sort((a, b) => a.time - b.time);
  }

  function scheduleCountdownAudio(plan, token, buffers) {
    const context = plan.audioContext;
    if (countdownPlan !== plan || token !== countdownToken || !countdownPending || !soundOn
      || !context || audioContext !== context || context.state !== 'running' || plan.roundStarted) return;
    const firstPreview = plan.firstPreview;
    const goBuffer = buffers.go;
    if (!firstPreview || !goBuffer || !Number.isFinite(goBuffer.duration) || goBuffer.duration <= 0) return;
    if (!Number.isFinite(plan.audioRoundStartTime)) {
      plan.audioRoundStartTime = context.currentTime + Math.max(0, plan.roundStartWallTime - performance.now()) / 1000;
    }
    const previewAt = plan.audioRoundStartTime + firstPreview.time / 1000;
    const goAt = previewAt - 0.650 - goBuffer.duration;
    const voiceStarts = [
      goAt - COUNTDOWN_WORD_INTERVAL_MS * 3 / 1000,
      goAt - COUNTDOWN_WORD_INTERVAL_MS * 2 / 1000,
      goAt - COUNTDOWN_WORD_INTERVAL_MS / 1000,
      goAt,
    ];
    if (voiceStarts[0] <= context.currentTime + 0.01) return;
    const master = ensureAudioMaster();
    if (!master) return;
    const clips = ['three', 'two', 'one', 'go'];
    const scheduledSources = [];
    try {
      if (!audioSyncQuiet) {
        clips.forEach((clip, index) => {
          const source = context.createBufferSource();
          source.buffer = buffers[clips[index]];
          source.connect(master);
          source.onended = () => {
            countdownVoiceSources.delete(source);
            if (index === clips.length - 1) finishCountdown(token);
          };
          source.start(voiceStarts[index]);
          countdownVoiceSources.add(source);
          scheduledSources.push(source);
          if (boothMusicEnabled) {
            playBoothBeat({ id: `countdown-${index}`, lane: 1, decoy: false }, voiceStarts[index], 'countdown', true, index);
          }
        });
      }
      const previewSource = playCue(firstPreview.target, previewAt, firstPreview.judgement, true);
      if (previewSource) {
        countdownPreviewSource = previewSource;
        countdownPreviewEvent = firstPreview;
        previewSource.onended = () => {
          if (countdownPreviewSource === previewSource) countdownPreviewSource = null;
        };
      }
      if (audioSyncQuiet) {
        const countdownAudioEnd = voiceStarts[3] + goBuffer.duration;
        window.setTimeout(() => finishCountdown(token), Math.max(0, (countdownAudioEnd - context.currentTime) * 1000));
      }
      plan.voiceScheduled = true;
    } catch (error) {
      scheduledSources.forEach((source) => {
        countdownVoiceSources.delete(source);
        source.onended = null;
        try {
          source.stop(context.currentTime + 0.005);
        } catch (stopError) {
          // A source that already started or stopped must not affect gameplay.
        }
      });
      if (countdownPreviewSource) {
        countdownPreviewSource.onended = null;
        try {
          countdownPreviewSource.stop(context.currentTime + 0.005);
        } catch (stopError) {
          // A preview source may already have ended.
        }
        countdownPreviewSource = null;
      }
      countdownPreviewEvent = null;
      stopBoothBeat();
    }
  }

  function setAnnouncer(message) {
    if (phase === 'results' && resultAnnouncementTimer !== null) return;
    cancelResultAnnouncement();
    announcer.textContent = message;
  }

  function scheduleResultSummary() {
    resultAnnouncementTimer = window.setTimeout(() => {
      resultAnnouncementTimer = null;
      if (phase !== 'results') return;
      announcer.textContent = resultSummaryMessage;
    }, 400);
  }

  function screenStatus() {
    return `Screen ${visualScreenOn ? 'on' : 'off'}`;
  }

  function clearInstructionWait() {
    if (instructionVoiceSource && instructionWaitListener) {
      instructionVoiceSource.removeEventListener('voiceschanged', instructionWaitListener);
    }
    if (instructionWaitTimer !== null) window.clearTimeout(instructionWaitTimer);
    instructionVoiceSource = null;
    instructionWaitListener = null;
    instructionWaitTimer = null;
  }

  function instructionFallback(message) {
    return `${message} ${fullInstruction}`;
  }

  function setInstructionStatus(message, announceInstructions = false) {
    if (countdownPending || resultVoicePending) {
      instructionStatus.textContent = '';
      instructionAnnouncement.textContent = '';
      return;
    }
    instructionStatus.textContent = message;
    instructionAnnouncement.textContent = announceInstructions ? instructionFallback(message) : '';
  }

  function finishInstructionRequest(requestId, message) {
    if (instructionRequestId !== requestId) return;
    clearInstructionWait();
    instructionRequestId += 1;
    instructionUtterance = null;
    instructionSpeaking = false;
    hearInstructionsButton.disabled = instructionSpeaking || countdownPending || resultVoicePending;
    startButton.disabled = false;
    setInstructionStatus(message, true);
  }

  function finishInstructionSpeech(utterance, message, failed) {
    if (instructionUtterance !== utterance) return;
    clearInstructionWait();
    instructionRequestId += 1;
    instructionUtterance = null;
    instructionSpeaking = false;
    hearInstructionsButton.disabled = instructionSpeaking || countdownPending || resultVoicePending;
    startButton.disabled = false;
    setInstructionStatus(message, failed);
  }

  function speakInstructionWithVoice(synthesis, Utterance, voice, requestId) {
    let utterance;
    try {
      utterance = new Utterance(fullInstruction);
      utterance.voice = voice;
    } catch (error) {
      finishInstructionRequest(requestId, 'Speech could not be played. Read the instructions below.');
      return;
    }
    utterance.onstart = () => {
      if (instructionRequestId === requestId && instructionUtterance === utterance) {
        setInstructionStatus('Speaking instructions. Starting is paused.');
      }
    };
    utterance.onend = () => finishInstructionSpeech(utterance, 'Instructions finished. Start when ready.', false);
    utterance.onerror = () => finishInstructionSpeech(utterance, 'Speech could not be played. Read the instructions below.', true);
    instructionUtterance = utterance;
    setInstructionStatus('Starting local speech...');
    try {
      synthesis.speak(utterance);
    } catch (error) {
      finishInstructionSpeech(utterance, 'Speech could not be played. Read the instructions below.', true);
    }
  }

  function speakStartInstruction() {
    if (phase !== 'ready' || instructionSpeaking || countdownPending || countdownRoundTimer !== null || resultVoicePending) return;
    instructionSpeaking = true;
    const requestId = instructionRequestId + 1;
    instructionRequestId = requestId;
    hearInstructionsButton.disabled = true;
    startButton.disabled = true;
    setInstructionStatus('Starting local speech...');
    const synthesis = window.speechSynthesis;
    const Utterance = window.SpeechSynthesisUtterance;
    if (!synthesis || typeof Utterance !== 'function') {
      finishInstructionRequest(requestId, 'Local speech is unavailable in this browser. Read the instructions below.');
      return;
    }

    if (typeof synthesis.getVoices !== 'function') {
      finishInstructionRequest(requestId, 'Local voices cannot be checked in this browser. Read the instructions below.');
      return;
    }
    let voice;
    try {
      voice = synthesis.getVoices().find((candidate) => candidate.localService === true);
    } catch (error) {
      finishInstructionRequest(requestId, 'Could not check for a local voice. Read the instructions below.');
      return;
    }
    if (voice) {
      speakInstructionWithVoice(synthesis, Utterance, voice, requestId);
      return;
    }

    if (typeof synthesis.addEventListener !== 'function' || typeof synthesis.removeEventListener !== 'function') {
      finishInstructionRequest(requestId, 'No local voice is available right now. Read the instructions below.');
      return;
    }
    instructionVoiceSource = synthesis;
    instructionWaitTimer = window.setTimeout(() => {
      finishInstructionRequest(requestId, 'No local voice became available within 2 seconds. Read the instructions below.');
    }, VOICE_WAIT_MS);
    instructionWaitListener = () => {
      if (instructionRequestId !== requestId || !instructionSpeaking || instructionUtterance) return;
      let restoredVoice;
      try {
        restoredVoice = synthesis.getVoices().find((candidate) => candidate.localService === true);
      } catch (error) {
        finishInstructionRequest(requestId, 'Could not check for a local voice. Read the instructions below.');
        return;
      }
      if (restoredVoice) {
        clearInstructionWait();
        speakInstructionWithVoice(synthesis, Utterance, restoredVoice, requestId);
      }
    };
    try {
      synthesis.addEventListener('voiceschanged', instructionWaitListener);
    } catch (error) {
      finishInstructionRequest(requestId, 'Could not wait for a local voice. Read the instructions below.');
      return;
    }
    instructionWaitListener();
  }

  function formatScore(score) {
    return String(Math.max(0, Math.floor(score))).padStart(6, '0');
  }

  function formatPlayerNumber(number) {
    return String(number).padStart(2, '0');
  }

  function updateHud(state, elapsed) {
    setTextIfChanged(scoreValue, formatScore(state.score));
    setTextIfChanged(comboValue, String(state.combo));
    setTextIfChanged(bestValue, String(state.bestCombo));
    const seconds = Math.max(0, Math.ceil((DURATION_MS - Math.min(DURATION_MS, elapsed)) / 1000));
    setTextIfChanged(clockValue, `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`);
  }

  function setTextIfChanged(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function updateBestDelta(score, elapsed, atResults) {
    const delta = scoreDelta(score, elapsed, atResults);
    bestDeltaResult.textContent = formatSignedScore(delta);
    document.getElementById('best-delta-panel').hidden = delta === null;
  }

  function updateLeaderboardView() {
    leaderboardElement.replaceChildren();
    leaderboard = topLeaderboard(storedRuns);
    leaderboard.forEach((entry, index) => {
      const item = document.createElement('li');
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = `#${index + 1}`;
      const score = document.createElement('span');
      score.textContent = `${entry.initials ? `${entry.initials} · ` : ''}PLAYER ${formatPlayerNumber(entry.playerNumber)} · ${entry.score.toLocaleString()} points`;
      const combo = document.createElement('span');
      combo.className = 'entry-combo';
      combo.textContent = `BEST ×${entry.bestCombo}`;
      item.append(rank, score, combo);
      leaderboardElement.append(item);
    });
    if (!leaderboard.length) {
      const item = document.createElement('li');
      item.textContent = 'No runs yet — set the first score.';
      leaderboardElement.append(item);
    }
    document.getElementById('storage-note').textContent = storageAvailable
      ? 'Scores are saved on this device when browser storage is available.'
      : 'Browser storage is unavailable. Standings last for this session only.';
  }

  function createAudioContext() {
    if (audioContext) return audioContext;
    const AudioContextType = window.AudioContext || window['webkitAudioContext'];
    if (!AudioContextType) return null;
    try {
      audioContext = new AudioContextType();
      audioContext.addEventListener('statechange', updateAudioSyncContext);
      updateAudioSyncContext();
      return audioContext;
    } catch (error) {
      audioContext = null;
      return null;
    }
  }

  function initAudioFromGesture(event) {
    if (!soundOn || !event || !event.isTrusted) return;
    const context = createAudioContext();
    if (context && context.state === 'suspended' && typeof context.resume === 'function') {
      audioResumePromise = Promise.resolve(context.resume()).then(() => context, () => null);
    }
  }

  function setAudioParam(param, value, atTime) {
    if (typeof param.setValueAtTime === 'function') param.setValueAtTime(value, atTime);
    else param.value = value;
  }

  function ensureAudioMaster() {
    if (!audioContext) return null;
    if (masterAudioContext === audioContext && masterAudioInput) return masterAudioInput;
    try {
      const context = audioContext;
      const compressor = context.createDynamicsCompressor();
      const now = Number.isFinite(context.currentTime) ? context.currentTime : 0;
      setAudioParam(compressor.threshold, -1, now);
      setAudioParam(compressor.knee, 0, now);
      setAudioParam(compressor.ratio, 20, now);
      setAudioParam(compressor.attack, 0.003, now);
      setAudioParam(compressor.release, 0.05, now);

      let output = compressor;
      if (typeof context.createWaveShaper === 'function') {
        const limiter = context.createWaveShaper();
        const ceiling = Math.pow(10, -1 / 20);
        const curve = new Float32Array(4096);
        for (let index = 0; index < curve.length; index += 1) {
          const input = (index * 2) / (curve.length - 1) - 1;
          curve[index] = Math.sign(input) * Math.min(Math.abs(input), ceiling);
        }
        limiter.curve = curve;
        limiter.oversample = '4x';
        compressor.connect(limiter);
        output = limiter;
        try {
          const sampleGuard = context.createWaveShaper();
          const guardCeiling = ceiling - (2 ** -23);
          const guardCurve = new Float32Array(4096);
          for (let index = 0; index < guardCurve.length; index += 1) {
            const input = (index * 2) / (guardCurve.length - 1) - 1;
            guardCurve[index] = Math.sign(input) * Math.min(Math.abs(input), guardCeiling);
          }
          sampleGuard.curve = guardCurve;
          sampleGuard.oversample = 'none';
          output.connect(sampleGuard);
          output = sampleGuard;
        } catch (error) {
          // Keep the existing output path when a final sample guard is unavailable.
        }
      }
      output.connect(context.destination);
      masterAudioContext = context;
      masterAudioInput = compressor;
      return masterAudioInput;
    } catch (error) {
      masterAudioContext = null;
      masterAudioInput = null;
      return null;
    }
  }

  function connectAudioVoice(oscillator, gain, lane, filter, master) {
    let output = oscillator;
    if (filter) {
      oscillator.connect(filter);
      output = filter;
    }
    output.connect(gain);
    const hasLane = Number.isInteger(lane) && lane >= 0 && lane < 3;
    const pan = hasLane && typeof audioContext.createStereoPanner === 'function' ? audioContext.createStereoPanner() : null;
    if (pan) {
      pan.pan.setValueAtTime([-0.75, 0, 0.75][lane], audioContext.currentTime);
      gain.connect(pan);
      pan.connect(master);
    } else {
      gain.connect(master);
    }
  }

  function createLowpassFilter(start, cutoff) {
    if (typeof audioContext.createBiquadFilter !== 'function') return null;
    const filter = audioContext.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, start);
    return filter;
  }

  function isLoopbackHostname() {
    const hostname = window.location.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname === '::1' || hostname === '[::1]') return true;
    const octets = hostname.split('.');
    return octets.length === 4 && octets[0] === '127'
      && octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
  }

  function updateAudioSyncContext() {
    if (!audioSync || !audioContext) return;
    const state = /** @type {AudioContextState | 'interrupted'} */ (audioContext.state);
    const running = state === 'running';
    audioSync.interrupted ||= Boolean(audioSync.context && audioSync.context !== audioContext)
      || state === 'closed' || state === 'interrupted'
      || (audioSync.wasRunning && !running);
    audioSync.context = audioContext;
    audioSync.wasRunning ||= running;
  }

  function getAudioSync() {
    updateAudioSyncContext();
    return {
      markerWhen: audioSync?.markerWhen ?? null,
      firstPreviewWhen: audioSync?.firstPreviewWhen ?? null,
      audioContextInterrupted: audioSync?.interrupted ?? false,
    };
  }

  function reportAudioSync() {
    if (!audioSyncEnabled || phase !== 'playing' || !audioSync || audioSync.reported
      || audioSync.markerWhen === null || audioSync.firstPreviewWhen === null
      || !/^https?:$/.test(window.location.protocol) || !isLoopbackHostname()) return;
    audioSync.reported = true;
    const data = encodeURIComponent(JSON.stringify(getAudioSync()));
    try {
      window.fetch(`/__audiosync?d=${data}`, {
        method: 'GET', mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error',
      }).catch(() => {});
    } catch (error) {
      // A diagnostic request must never affect gameplay or be retried.
    }
  }

  function scheduleAudioSyncMarker(firstPreview, elapsed) {
    if (!audioSyncEnabled || !audioSync || audioSync.markerWhen !== null || !firstPreview
      || !soundOn || !audioContext || audioContext.state !== 'running'
      || !Number.isFinite(audioContext.currentTime)) return;
    try {
      const master = ensureAudioMaster();
      if (!master) return;
      const start = audioContext.currentTime + 0.01;
      const end = start + 0.05;
      const previewAt = audioSync.firstPreviewWhen ?? (Number.isFinite(audioTransportStartTime)
        ? audioTransportStartTime + firstPreview.time / 1000
        : audioContext.currentTime + (firstPreview.time - elapsed) / 1000);
      if (end >= previewAt) return;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(1200, start);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.12, start + 0.003);
      gain.gain.setValueAtTime(0.12, end - 0.005);
      gain.gain.linearRampToValueAtTime(0, end);
      connectAudioVoice(oscillator, gain, 1, null, master);
      oscillator.start(start);
      audioSync.markerWhen = start;
      oscillator.stop(end);
    } catch (error) {
      // A diagnostic tone must never interrupt the game.
    }
  }

  function playCue(target, atTime, judgement, firstPreview = false) {
    if (!soundOn || !audioContext || audioContext.state !== 'running') return null;
    try {
      const master = ensureAudioMaster();
      const frequency = [262, 440, 659][target.lane];
      if (!master || !Number.isFinite(frequency)) return null;
      const start = Math.max(audioContext.currentTime + 0.005, atTime);
      const isJudgement = judgement === true;
      const isTick = judgement === 'tick';
      const duration = isJudgement ? 0.12 : isTick ? 0.03 : target.decoy ? 0.09 : 0.05;
      const attack = isJudgement ? 0.003 : isTick ? 0.003 : 0.005;
      const peak = isJudgement ? 0.35 : isTick ? 0.15 : 0.18;
      const decoy = Boolean(target.decoy);
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const filter = decoy ? createLowpassFilter(start, frequency * 4.5) : null;
      oscillator.type = decoy ? 'sawtooth' : 'sine';
      const cueFrequency = isJudgement ? frequency : frequency * 0.5;
      oscillator.frequency.setValueAtTime(cueFrequency, start);
      if (decoy && !isJudgement && !isTick) {
        oscillator.frequency.linearRampToValueAtTime(cueFrequency * 0.8, start + duration);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      connectAudioVoice(oscillator, gain, target.lane, filter, master);
      oscillator.start(start);
      if (firstPreview && audioSync && audioSync.firstPreviewWhen === null) {
        audioSync.firstPreviewWhen = start;
      }
      const isFirstPreview = judgement === false && (phase === 'playing'
        ? firstPreviewEvent?.target === target
        : countdownPlan?.firstPreview?.target === target);
      if (isFirstPreview && !firstPreviewTiming && !countdownPlan?.firstPreviewTiming) {
        const sampledAudioContextTimeSec = audioContext.currentTime;
        const sampledPerformanceNowMs = performance.now();
        const timing = {
          scheduledAudioContextTimeSec: start,
          sampledAudioContextTimeSec,
          sampledPerformanceNowMs,
          scheduledPerformanceNowMs: sampledPerformanceNowMs
            + (start - sampledAudioContextTimeSec) * 1000,
        };
        if (phase === 'playing') firstPreviewTiming = timing;
        else countdownPlan.firstPreviewTiming = timing;
      }
      oscillator.stop(start + duration + 0.005);
      if (firstPreview) reportAudioSync();
      return oscillator;
    } catch (error) {
      // Unsupported or suspended audio must never interrupt the visual game.
      return null;
    }
  }

  function playBoothBeat(target, atTime, judgement, optionalCountdown, beatIndex) {
    if (audioSyncQuiet || !boothMusicEnabled || !soundOn || !audioContext || audioContext.state !== 'running') return null;
    try {
      const master = ensureAudioMaster();
      if (!master || !Number.isFinite(atTime)) return null;
      const context = audioContext;
      const now = Number.isFinite(context.currentTime) ? context.currentTime : 0;
      const start = Math.max(now + 0.005, atTime);
      const duration = judgement === true ? 0.12 : judgement === 'tick' ? 0.03 : target.decoy ? 0.09 : 0.05;
      const duckLevel = optionalCountdown ? 1 : 10 ** (-8 / 20);
      let snare = null;
      let snareHighpass = null;
      let snareGain = null;
      const fillHits = [];
      const duck = context.createGain();
      duck.gain.setValueAtTime(1, now);
      if (start - 0.008 > now) duck.gain.setValueAtTime(1, start - 0.008);
      duck.gain.linearRampToValueAtTime(duckLevel, start);
      duck.gain.setValueAtTime(duckLevel, start + duration);
      duck.gain.linearRampToValueAtTime(1, start + duration + 0.035);
      duck.connect(master);
      const kick = context.createOscillator();
      const kickGain = context.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(72, start);
      kickGain.gain.setValueAtTime(0.0001, start);
      kickGain.gain.exponentialRampToValueAtTime(0.024 * 10 ** (5 / 20), start + 0.004);
      kickGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.105);
      kick.connect(kickGain);
      kickGain.connect(duck);
      activeBeatSources.add(kick);
      kick.onended = () => activeBeatSources.delete(kick);
      kick.start(start);
      kick.stop(start + 0.11);

      const seedText = `${target.id == null ? '' : target.id}:${target.lane}:${judgement}`;
      let noiseSeed = 2166136261;
      for (let index = 0; index < seedText.length; index += 1) {
        noiseSeed = Math.imul(noiseSeed ^ seedText.charCodeAt(index), 16777619);
      }
      noiseSeed >>>= 0;
      const bufferLength = Math.max(1, Math.floor((context.sampleRate || 44100) * 0.032));
      const noiseBuffer = context.createBuffer(1, bufferLength, context.sampleRate || 44100);
      const samples = noiseBuffer.getChannelData(0);
      for (let index = 0; index < samples.length; index += 1) {
        noiseSeed = (Math.imul(noiseSeed, 1664525) + 1013904223) >>> 0;
        samples[index] = (noiseSeed / 2147483648) - 1;
      }
      const hat = context.createBufferSource();
      const highpass = context.createBiquadFilter();
      const hatGain = context.createGain();
      hat.buffer = noiseBuffer;
      highpass.type = 'highpass';
      highpass.frequency.setValueAtTime(3400, start);
      highpass.Q.setValueAtTime(0.707, start);
      hatGain.gain.setValueAtTime(0.0001, start);
      hatGain.gain.exponentialRampToValueAtTime(0.008 * 10 ** (5 / 20), start + 0.002);
      hatGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.028);
      hat.connect(highpass);
      highpass.connect(hatGain);
      hatGain.connect(duck);
      activeBeatSources.add(hat);
      hat.onended = () => activeBeatSources.delete(hat);
      hat.start(start);
      hat.stop(start + 0.032);

      if (Number.isInteger(beatIndex) && beatIndex >= 0 && beatIndex % 16 === 15) {
        const fillOffsets = [0, 0.15, 0.3, 0.45];
        for (let hitIndex = 0; hitIndex < fillOffsets.length; hitIndex += 1) {
          const fillStart = start + fillOffsets[hitIndex];
          const fillDuration = 0.032;
          const fillSeedText = `fill:${beatIndex}:${target.id == null ? '' : target.id}:${target.lane}:${judgement}:${hitIndex}`;
          let fillSeed = 2166136261;
          for (let index = 0; index < fillSeedText.length; index += 1) {
            fillSeed = Math.imul(fillSeed ^ fillSeedText.charCodeAt(index), 16777619);
          }
          fillSeed >>>= 0;
          const fillBufferLength = Math.max(1, Math.floor((context.sampleRate || 44100) * fillDuration));
          const fillBuffer = context.createBuffer(1, fillBufferLength, context.sampleRate || 44100);
          const fillSamples = fillBuffer.getChannelData(0);
          for (let index = 0; index < fillSamples.length; index += 1) {
            fillSeed = (Math.imul(fillSeed, 1664525) + 1013904223) >>> 0;
            fillSamples[index] = (fillSeed / 2147483648) - 1;
          }
          const fillHat = context.createBufferSource();
          const fillHighpass = context.createBiquadFilter();
          const fillGain = context.createGain();
          const overlapsCueDuck = audioEvents.some((event, eventIndex) => {
            if (eventIndex === beatIndex) return false;
            const cueStart = context.currentTime + Math.max(0, event.time - roundElapsed) / 1000;
            const cueDuration = event.judgement === true ? 0.12 : event.judgement === 'tick' ? 0.03 : event.target.decoy ? 0.09 : 0.05;
            return fillStart <= cueStart + cueDuration + 0.035
              && fillStart + fillDuration >= cueStart - 0.008;
          });
          const fillPeak = 0.0025 * (overlapsCueDuck ? duckLevel : 1);
          fillHat.buffer = fillBuffer;
          fillHighpass.type = 'highpass';
          fillHighpass.frequency.setValueAtTime(3400, fillStart);
          fillHighpass.Q.setValueAtTime(0.707, fillStart);
          fillGain.gain.setValueAtTime(0.0001, fillStart);
          fillGain.gain.exponentialRampToValueAtTime(fillPeak, fillStart + 0.002);
          fillGain.gain.exponentialRampToValueAtTime(0.0001, fillStart + 0.028);
          fillHat.connect(fillHighpass);
          fillHighpass.connect(fillGain);
          fillGain.connect(duck);
          activeBeatSources.add(fillHat);
          fillHat.onended = () => activeBeatSources.delete(fillHat);
          fillHat.start(fillStart);
          fillHat.stop(fillStart + fillDuration);
          fillHits.push({ source: fillHat, atTime: fillStart });
        }
      }

      if (Number.isInteger(beatIndex) && beatIndex >= 0 && beatIndex % 4 === 3) {
        const snareDuration = 0.045;
        const snareBufferLength = Math.max(1, Math.floor((context.sampleRate || 44100) * snareDuration));
        const snareBuffer = context.createBuffer(1, snareBufferLength, context.sampleRate || 44100);
        const snareSamples = snareBuffer.getChannelData(0);
        const snareSeedText = `snare:${beatIndex}:${target.id == null ? '' : target.id}:${target.lane}:${judgement}`;
        let snareSeed = 2166136261;
        for (let index = 0; index < snareSeedText.length; index += 1) {
          snareSeed = Math.imul(snareSeed ^ snareSeedText.charCodeAt(index), 16777619);
        }
        snareSeed >>>= 0;
        for (let index = 0; index < snareSamples.length; index += 1) {
          snareSeed = (Math.imul(snareSeed, 1664525) + 1013904223) >>> 0;
          snareSamples[index] = (snareSeed / 2147483648) - 1;
        }
        snare = context.createBufferSource();
        snareHighpass = context.createBiquadFilter();
        snareGain = context.createGain();
        snare.buffer = snareBuffer;
        snareHighpass.type = 'highpass';
        snareHighpass.frequency.setValueAtTime(2200, start);
        snareHighpass.Q.setValueAtTime(0.707, start);
        snareGain.gain.setValueAtTime(0.0001, start);
        snareGain.gain.exponentialRampToValueAtTime(0.008, start + 0.002);
        snareGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.04);
        snare.connect(snareHighpass);
        snareHighpass.connect(snareGain);
        snareGain.connect(duck);
        activeBeatSources.add(snare);
        snare.onended = () => activeBeatSources.delete(snare);
        snare.start(start);
        snare.stop(start + snareDuration);
      }
      return { kick, kickGain, hat, highpass, hatGain, duck, snare, snareHighpass, snareGain, start, fillHits };
    } catch (error) {
      return null;
    }
  }

  function stopBoothBeat() {
    if (!audioContext || !activeBeatSources.size) return;
    const stopAt = (Number.isFinite(audioContext.currentTime) ? audioContext.currentTime : 0) + 0.005;
    activeBeatSources.forEach((source) => {
      source.onended = null;
      try {
        source.stop(stopAt);
      } catch (error) {
        // A beat source may have already ended.
      }
    });
    activeBeatSources.clear();
  }

  function playResultSound(grade, lane, comboTier, id, tInput) {
    if (audioSyncQuiet || !soundOn || !audioContext || audioContext.state !== 'running') return false;
    try {
      const master = ensureAudioMaster();
      if (!master) return false;
      const start = audioContext.currentTime + 0.005;
      const comboPitch = comboTier === 5 ? 988 : comboTier === 10 ? 1109 : comboTier === 20 ? 1319 : null;
      const nearCue = audioEvents.some((event) => Math.abs(event.time - roundElapsed) <= 165);
      const peak = (nearCue ? 0.22 : 0.28) * feelScale * (comboTier ? 1.15 : 1);
      const voices = grade === 'perfect'
        ? comboTier === 20 ? [1319] : [comboPitch || 880, 1319]
        : [grade === 'hit' ? 880 : 196];
      const duration = grade === 'perfect' ? 0.095 : grade === 'hit' ? 0.07 : 0.11;
      const attack = grade === 'perfect' ? 0.003 : grade === 'hit' ? 0.004 : 0.003;
      const notes = grade === 'hit'
        ? [
          { frequency: 880, offset: 0, duration: 0.035, gainScale: 1 },
          { frequency: 1047, offset: 0.035, duration: 0.035, gainScale: 1 },
        ]
        : grade === 'fail'
          ? [
            { frequency: 196, endFrequency: 130, type: 'square', gainScale: 1 },
            { frequency: 392, endFrequency: 260, type: 'sine', gainScale: 10 ** (-6 / 20) },
          ]
          : voices.map((frequency) => ({ frequency, gainScale: 1 / voices.length }));
      for (const note of notes) {
        const noteStart = start + (note.offset || 0);
        const noteDuration = note.duration || duration;
        const notePeak = peak * note.gainScale;
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = note.type || (grade === 'hit' ? 'triangle' : 'sine');
        oscillator.frequency.setValueAtTime(note.frequency, noteStart);
        if (note.endFrequency) {
          oscillator.frequency.linearRampToValueAtTime(note.endFrequency, noteStart + noteDuration);
        }
        gain.gain.setValueAtTime(0.0001, noteStart);
        gain.gain.linearRampToValueAtTime(notePeak, noteStart + attack);
        if (grade === 'fail') {
          gain.gain.setValueAtTime(notePeak, noteStart + noteDuration - 0.01);
          gain.gain.linearRampToValueAtTime(0.0001, noteStart + noteDuration);
        } else {
          gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + noteDuration);
        }
        const filter = grade === 'fail' ? createLowpassFilter(noteStart, 900) : null;
        connectAudioVoice(oscillator, gain, lane, filter, master);
        oscillator.start(noteStart);
        oscillator.stop(noteStart + noteDuration + 0.005);
      }
      if (Number.isFinite(tInput)) probeFeel({ kind: 'audio', id, tInput, tAudio: performance.now() });
      return true;
    } catch (error) {
      // Unsupported or suspended audio must never interrupt the visual game.
      return false;
    }
  }

  function scheduleAudioCues(elapsed) {
    if (audioSyncEnabled && audioSync?.markerWhen === null) {
      scheduleAudioSyncMarker(audioSync.firstPreview, elapsed);
    }
    while (audioCursor < audioEvents.length) {
      const event = audioEvents[audioCursor];
      if (event.time > elapsed + AUDIO_LOOKAHEAD_MS) break;
      if (audioContext && soundOn) {
        const scheduledAt = Number.isFinite(audioTransportStartTime)
          ? audioTransportStartTime + event.time / 1000
          : audioContext.currentTime + Math.max(0, event.time - elapsed) / 1000;
        if (event.judgement === false) {
          if (boothVoiceSource) stopBoothVoice();
        }
        const previewAlreadyScheduled = event === countdownPreviewEvent && countdownPreviewSource;
        const quietPreview = !audioSyncQuiet || event.judgement === false;
        if (!previewAlreadyScheduled && quietPreview) {
          playCue(event.target, scheduledAt, event.judgement, event === audioSync?.firstPreview);
        }
        if (boothMusicEnabled) playBoothBeat(event.target, scheduledAt, event.judgement, false, audioCursor);
        if (event === countdownPreviewEvent) countdownPreviewEvent = null;
      }
      audioCursor += 1;
    }
  }

  function showPanel(mode) {
    if (mode !== 'playing') {
      arenaWrap.removeAttribute('role');
      arenaWrap.setAttribute('aria-label', arenaLabel);
      canvas.setAttribute('aria-label', canvasLabel);
    }
    main.classList.toggle('is-playing', mode === 'playing');
    panel.hidden = mode === 'playing';
    panel.classList.toggle('is-ready', mode === 'ready');
    panel.classList.toggle('is-results', mode === 'results');
    readyContent.hidden = mode !== 'ready';
    resultsContent.hidden = mode !== 'results';
    if (mode === 'ready') {
      kicker.innerHTML = `SYSTEM READY <span aria-hidden="true">//</span> PLAYER ${formatPlayerNumber(nextPlayerNumber)}`;
      title.textContent = 'Lock in your focus.';
      startButton.focus({ preventScroll: true });
    } else if (mode === 'results') {
      kicker.innerHTML = 'RUN COMPLETE <span aria-hidden="true">//</span> STANDINGS UPDATED';
      title.textContent = 'Run results';
      nextButton.focus({ preventScroll: true });
    }
  }

  function resetToReady(announce) {
    clearResultSummary();
    cancelCountdown(false);
    firstPreviewEvent = null;
    firstPreviewTiming = null;
    stopBoothVoice();
    stopBoothBeat();
    resultVoicePending = false;
    hearInstructionsButton.disabled = instructionSpeaking || countdownPending || resultVoicePending;
    startButton.disabled = false;
    nextButton.disabled = false;
    if (animationFrame) {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
    phase = 'ready';
    gameEngine = null;
    currentRunId = '';
    previousBestRun = null;
    scoreTimeline = [];
    mirrorGameState = { targets: [], score: 0, combo: 0, bestCombo: 0, leadTimeMs: 0 };
    roundElapsed = 0;
    virtualClock = 0;
    audioCursor = 0;
    audioEvents = [];
    audioTransportStartTime = null;
    resetFeelState();
    updateHud({ score: 0, combo: 0, bestCombo: 0 }, 0);
    showPanel('ready');
    drawArena(0, null);
    publishMirrorState(mirrorGameState, 0, true);
    if (announce) setAnnouncer(`Ready. ${screenStatus()}. Press start or any key to begin.`);
  }

  function focusArenaForPlay() {
    if (document.activeElement === arenaWrap) arenaWrap.blur();
    if (arenaWrap.getAttribute('role') !== 'application') arenaWrap.setAttribute('role', 'application');
    if (arenaWrap.getAttribute('aria-label') !== 'Arena') arenaWrap.setAttribute('aria-label', 'Arena');
    if (arenaWrap.hasAttribute('aria-describedby')) arenaWrap.removeAttribute('aria-describedby');
    if (canvas.hasAttribute('aria-label')) canvas.removeAttribute('aria-label');
    arenaWrap.focus({ preventScroll: true });
  }

  function startRound(event) {
    if (phase === 'playing' || instructionSpeaking || countdownPending || countdownRoundTimer !== null || resultVoicePending) return;
    clearResultSummary();
    focusArenaForPlay();
    audioSync = audioSyncEnabled ? {
      context: audioContext,
      wasRunning: false,
      interrupted: false,
      reported: false,
      markerWhen: null,
      firstPreviewWhen: null,
      firstPreview: null,
    } : null;
    updateAudioSyncContext();
    initAudioFromGesture(event);
    if (audioSyncQuiet || (voiceEnabled && soundOn && !hookClockMode)) {
      countdownPending = true;
      const token = ++countdownToken;
      const startRequestedAt = performance.now();
      const roundStartWallTime = startRequestedAt + COUNTDOWN_ROUND_DELAY_MS;
      const seed = nextSeed === null ? DEFAULT_SEED : nextSeed;
      const engine = engineApi.createEngine(seed);
      const initial = engine.state();
      const pendingAudioEvents = buildAudioEvents(initial);
      const context = audioContext;
      const plan = {
        seed,
        engine,
        initial,
        audioEvents: pendingAudioEvents,
        firstPreview: pendingAudioEvents.find((event) => event.judgement === false),
        audioContext: context,
        audioRoundStartTime: context && context.state === 'running'
          ? context.currentTime + COUNTDOWN_ROUND_DELAY_MS / 1000
          : null,
        roundStartWallTime,
        voiceScheduled: false,
        roundStarted: false,
      };
      countdownPlan = plan;
      const roundToken = ++countdownRoundToken;
      updateCountdownControls();
      instructionAnnouncement.textContent = '';
      setAnnouncer('');
      countdownRoundTimer = window.setTimeout(() => {
        if (roundToken !== countdownRoundToken || countdownRoundTimer === null) return;
        countdownRoundTimer = null;
        updateCountdownControls();
        if (phase !== 'playing' && !instructionSpeaking) startRoundImmediately(plan);
      }, Math.max(0, roundStartWallTime - performance.now()));
      if (context) {
        const resume = audioResumePromise || Promise.resolve(context);
        Promise.all([boothVoicePreload || Promise.resolve(null), resume]).then(([buffers, resumedContext]) => {
          if (resumedContext === context) scheduleCountdownAudio(plan, token, buffers);
        }).catch(() => {
          // Decode or audio failures must never delay the round.
        });
      }
      return;
    }
    startRoundImmediately();
  }

  function startRoundImmediately(preparedPlan = null) {
    if (phase === 'playing' || instructionSpeaking) return;
    const plan = preparedPlan || countdownPlan;
    firstPreviewEvent = null;
    firstPreviewTiming = null;
    if (plan) {
      plan.roundStarted = true;
      if (countdownPlan === plan) countdownPlan = null;
    }
    if (animationFrame) {
      window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
    startButton.disabled = false;
    nextButton.disabled = false;
    if (storageAvailable) storedRuns = readStoredRuns();
    previousBestRun = sortRuns(storedRuns.filter((run) => run.score > 0))[0] || null;
    if (previousBestRun) {
      previousBestRun = {
        ...previousBestRun,
        scoreTimeline: previousBestRun.scoreTimeline ? previousBestRun.scoreTimeline.map((point) => ({ ...point })) : null,
      };
    }
    phase = 'playing';
    roundSeed = plan ? plan.seed : nextSeed === null ? DEFAULT_SEED : nextSeed;
    nextSeed = null;
    currentPlayerNumber = nextPlayerNumber;
    nextPlayerNumber += 1;
    saveNextPlayerNumber();
    gameEngine = plan ? plan.engine : engineApi.createEngine(roundSeed);
    currentRunId = createRunId();
    recording = [];
    scoreTimeline = [{ time: 0, score: 0 }];
    accurateTimingErrors = [];
    resetFeelState();
    roundElapsed = 0;
    virtualClock = 0;
    audioCursor = 0;
    realStartTime = plan ? plan.roundStartWallTime : performance.now();
    audioTransportStartTime = plan && Number.isFinite(plan.audioRoundStartTime)
      ? plan.audioRoundStartTime
      : audioContext && audioContext.state === 'running' ? audioContext.currentTime : null;
    showPanel('playing');
    const initial = plan ? plan.initial : gameEngine.state();
    mirrorGameState = initial;
    audioEvents = plan ? plan.audioEvents : buildAudioEvents(initial);
    firstPreviewEvent = audioEvents.find((event) => event.judgement === false) || null;
    firstPreviewTiming = plan && plan.firstPreviewTiming ? plan.firstPreviewTiming : null;
    if (audioSyncEnabled && audioSync) {
      audioSync.firstPreview = plan ? plan.firstPreview : firstPreviewEvent;
      scheduleAudioSyncMarker(audioSync.firstPreview, 0);
      reportAudioSync();
    }
    if (!plan || !plan.voiceScheduled) finishCountdown(countdownToken);
    updateHud(initial, 0);
    drawArena(0, initial);
    publishMirrorState(initial, 0, true);
    if (!hookClockMode) animationFrame = window.requestAnimationFrame(frame);
  }

  function addRunToLeaderboard(state) {
    const run = {
      runId: currentRunId,
      score: state.score,
      bestCombo: state.bestCombo,
      playerNumber: currentPlayerNumber,
      playedAt: new Date().toISOString(),
      initials: '',
      scoreTimeline: scoreTimeline.map((point) => ({ ...point })),
    };
    saveRun(run);
    return run.runId;
  }

  function enterResults(state) {
    if (phase !== 'playing') return;
    phase = 'results';
    stopBoothBeat();
    resultVoicePending = true;
    instructionAnnouncement.textContent = '';
    roundElapsed = Math.max(DURATION_MS, roundElapsed);
    resultResetWarningAnnounced = false;
    const runId = addRunToLeaderboard(state);
    finalScore.textContent = state.score.toLocaleString();
    finalCombo.textContent = String(state.bestCombo);
    const metrics = calculateMetrics(state);
    timingMae.textContent = metrics.timingMaeMs === null ? '—' : `${Math.round(metrics.timingMaeMs)} ms`;
    decoyInhibition.textContent = metrics.decoyInhibitionRate === null
      ? '—'
      : `${metrics.decoysSuppressed}/${metrics.decoyCount} · ${Math.round(metrics.decoyInhibitionRate * 100)}%`;
    updateLeaderboardView();
    updateHud(state, DURATION_MS);
    updateBestDelta(state.score, DURATION_MS, true);
    mirrorGameState = state;
    const sortedRuns = sortRuns(storedRuns.filter((run) => run.score > 0));
    const rank = state.score > 0 ? sortedRuns.findIndex((run) => run.runId === runId) + 1 : 0;
    const rankSentence = rank > 0 ? `Rank ${rank} of ${sortedRuns.length}.` : 'Not ranked.';
    const timingOffset = metrics.timingMaeMs === null ? 'unavailable' : `${Math.round(metrics.timingMaeMs)} ms`;
    const delta = scoreDelta(state.score, DURATION_MS, true);
    const deltaSentence = delta === null ? '' : ` ${describeScoreDelta(delta)}`;
    resultSummaryMessage = `Score ${state.score}. ${rankSentence} Avg timing offset ${timingOffset}. Decoys ignored ${metrics.decoysSuppressed} of ${metrics.decoyCount}. Best combo ${state.bestCombo}. Press any key for next player.${deltaSentence}`;
    setAnnouncer('');
    publishMirrorState(state, DURATION_MS, true);
    if (voiceEnabled && soundOn && !hookClockMode) {
      const clips = [{ name: 'time', duration: 0.62 }];
      const previousBest = previousBestRun ? previousBestRun.score : 0;
      if (state.score > 0 && state.score > previousBest) clips.push({ name: 'record', duration: 0.76 });
      let nextClip = 0;
      const playNextClip = () => {
        if (!resultVoicePending || phase !== 'results') return;
        if (!soundOn || nextClip >= clips.length) {
          presentResults();
          return;
        }
        const clip = clips[nextClip];
        nextClip += 1;
        playBoothVoice(clip.name, clip.duration, playNextClip);
      };
      playNextClip();
    } else {
      presentResults();
    }
  }

  function presentResults() {
    if (phase !== 'results' || !resultVoicePending) return;
    resultVoicePending = false;
    setAnnouncer('');
    showPanel('results');
    if (!hookClockMode) realStartTime = performance.now() - DURATION_MS;
    scheduleResultSummary();
  }

  function updateAt(time) {
    if (phase !== 'playing' || !gameEngine) return;
    roundElapsed = Math.max(roundElapsed, Math.max(0, Number.isFinite(time) ? time : 0));
    const state = gameEngine.advance(Math.min(DURATION_MS, roundElapsed));
    for (const target of state.targets) {
      const hitWindowMs = targetHitWindowMs(target);
      const expired = state.time >= DURATION_MS || target.time + hitWindowMs < state.time;
      if (target.decoy || !expired || resolvedTargetIds.has(target.id)) continue;
      resolvedTargetIds.add(target.id);
      setFeelResult('fail', target.id, target.lane, roundElapsed, null, false);
      recordMirrorJudgment('MISS', target.lane);
      if (state.time - target.time - hitWindowMs <= 50) playResultSound('fail', target.lane, null, target.id, null);
    }
    mirrorGameState = state;
    recordScoreChange(state, roundElapsed);
    updateHud(state, roundElapsed);
    drawArena(roundElapsed, state);
    if (state.finished) enterResults(state);
    else publishMirrorState(state, roundElapsed);
  }

  function updateIdle(elapsed) {
    if (phase !== 'results' || resultVoicePending) return;
    const remaining = Math.max(0, RESULT_IDLE_MS - Math.max(0, elapsed - DURATION_MS));
    const seconds = Math.ceil(remaining / 1000);
    restartCountdown.textContent = `Next player in ${seconds} second${seconds === 1 ? '' : 's'}`;
    if (remaining > 0 && remaining <= RESULT_WARNING_MS && !resultResetWarningAnnounced && resultAnnouncementTimer === null) {
      resultResetWarningAnnounced = true;
      setAnnouncer('Resetting in 5 seconds');
    }
    if (remaining <= 0) resetToReady(true);
  }

  function frame(timestamp) {
    animationFrame = 0;
    if (phase === 'playing') {
      const elapsed = Math.max(roundElapsed, timestamp - realStartTime);
      scheduleAudioCues(elapsed);
      updateAt(elapsed);
    } else if (phase === 'results') {
      updateIdle(Math.max(roundElapsed, timestamp - realStartTime));
    }
    if (!hookClockMode && (phase === 'playing' || phase === 'results')) {
      animationFrame = window.requestAnimationFrame(frame);
    }
  }

  function currentTime() {
    if (hookClockMode) return roundElapsed;
    return Math.max(roundElapsed, performance.now() - realStartTime);
  }

  function processLaneInput(lane, event) {
    if (phase !== 'playing' || !gameEngine) return;
    const time = currentTime();
    updateAt(time);
    if (phase !== 'playing') return;
    recording.push({ lane, time });
    const state = gameEngine.input(lane, time);
    mirrorGameState = state;
    recordScoreChange(state, time);
    const tJudge = performance.now();
    const feedback = state.lastFeedback;
    if (feedback && feedback.type === 'hit') accurateTimingErrors.push(feedback.timingErrorMs);
    const grade = feedback && feedback.type === 'hit'
      ? feedback.timingErrorMs <= 35 ? 'perfect' : 'hit'
      : 'fail';
    if (feedback && feedback.type === 'hit') recordMirrorJudgment(grade === 'perfect' ? 'PERFECT' : 'GOOD', lane);
    else if (feedback && ['miss', 'wrong-lane', 'decoy'].includes(feedback.type)) recordMirrorJudgment('MISS', lane);
    const comboTier = feedback && feedback.type === 'hit' && [5, 10, 20].includes(state.combo) ? state.combo : null;
    const id = feedback && feedback.targetId != null ? feedback.targetId : null;
    const tInput = event.timeStamp;
    probeFeel({ kind: 'judge', id, tInput, tJudge, grade, comboTier });
    if (id !== null) resolvedTargetIds.add(id);
    setFeelResult(grade, id, lane, time, comboTier, grade === 'perfect');
    updateHud(state, time);
    drawArena(time, state);
    publishMirrorState(state, time);
    probeFeel({ kind: 'visual', id, tInput, tVisual: performance.now() });
    playResultSound(grade, lane, comboTier, id, tInput);
  }

  function isOrdinaryKey(event) {
    const regularKey = event.key.length === 1 || event.key === 'Enter' || laneForKey(event.key) !== undefined;
    return regularKey && !event.ctrlKey && !event.metaKey && !event.altKey;
  }

  function laneForKey(key) {
    if (Object.prototype.hasOwnProperty.call(LANE_KEYS, key)) return LANE_KEYS[key];
    return typeof key === 'string' ? LANE_KEYS[key.toLowerCase()] : undefined;
  }

  function isInteractiveTarget(target) {
    return target instanceof Element && Boolean(target.closest('button, a[href], input, select, textarea, label, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="link"]'));
  }

  function isTextEntryTarget(target) {
    if (!(target instanceof Element)) return false;
    const input = target.closest('input');
    if (input) return !['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'].includes(input.type);
    return Boolean(target.closest('textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"], [role="combobox"], [role="spinbutton"]'));
  }

  function onKeyDown(event) {
    if (isTextEntryTarget(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const lane = laneForKey(event.key);
    if (event.repeat) {
      if (isInteractiveTarget(event.target)) return;
      if (phase === 'playing' && (event.key === ' ' || event.key === 'Enter')) event.preventDefault();
      return;
    }

    if (event.key.toLowerCase() === 'h' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      visualScreenOn = !visualScreenOn;
      document.body.classList.toggle('screen-blackout', !visualScreenOn);
      if (visualScreenOn) drawArena(roundElapsed, gameEngine ? gameEngine.state() : null);
      if (phase !== 'results') setAnnouncer(`${screenStatus()}.`);
      publishMirrorState(mirrorGameState, roundElapsed, true);
      return;
    }

    if (phase === 'results' && event.target === nextButton && event.key !== ' '
      && (event.key.length === 1 || (lane !== undefined && !event.shiftKey)) && isOrdinaryKey(event)) {
      event.preventDefault();
      startRound(event);
      return;
    }

    if (isInteractiveTarget(event.target)) return;

    if (phase === 'ready' || phase === 'results') {
      if (isOrdinaryKey(event)) {
        event.preventDefault();
        startRound(event);
      }
      return;
    }
    if (lane !== undefined) {
      event.preventDefault();
      processLaneInput(lane, event);
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
    }
  }

  function onDocumentKeyDown(event) {
    if (arenaWrap.contains(event.target)) return;
    onKeyDown(event);
  }

  function makeCanvasReady() {
    if (!canvas || !context) return null;
    const ratio = Math.max(1, Math.min(1.5, window.devicePixelRatio || 1));
    let canvasTransformReset = false;
    let backgroundTransformReset = false;
    if (ratio !== canvasPixelRatio) {
      canvasPixelRatio = ratio;
      arenaBackgroundKey = '';
      canvasTransformReset = true;
      backgroundTransformReset = true;
      invalidateArena();
    }
    const width = Math.max(1, canvasCssWidth);
    const height = Math.max(1, canvasCssHeight);
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvasTransformReset = true;
      invalidateArena();
    }
    if (arenaBackgroundCanvas
      && (arenaBackgroundCanvas.width !== pixelWidth || arenaBackgroundCanvas.height !== pixelHeight)) {
      arenaBackgroundCanvas.width = pixelWidth;
      arenaBackgroundCanvas.height = pixelHeight;
      arenaBackgroundKey = '';
      backgroundTransformReset = true;
      invalidateArena();
    }
    if (canvasTransformReset) context.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (arenaBackgroundContext && backgroundTransformReset) arenaBackgroundContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { width, height, ratio };
  }

  function cacheCanvasSize(width, height) {
    const nextWidth = Math.max(0, Number.isFinite(width) ? width : 0);
    const nextHeight = Math.max(0, Number.isFinite(height) ? height : 0);
    if (nextWidth === canvasCssWidth && nextHeight === canvasCssHeight) return false;
    canvasCssWidth = nextWidth;
    canvasCssHeight = nextHeight;
    arenaBackgroundKey = '';
    invalidateArena();
    return true;
  }

  function refreshCanvasSize() {
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    return cacheCanvasSize(rect.width, rect.height);
  }

  function armDprChangeListener() {
    if (dprMediaQuery && dprMediaListener) {
      if (dprMediaUsesEventListener) dprMediaQuery.removeEventListener('change', dprMediaListener);
      else if (typeof dprMediaQuery['removeListener'] === 'function') dprMediaQuery['removeListener'](dprMediaListener);
    }
    if (typeof window.matchMedia !== 'function') return;
    dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    dprMediaListener = () => {
      arenaBackgroundKey = '';
      invalidateArena();
      armDprChangeListener();
      drawArena(roundElapsed, gameEngine ? gameEngine.state() : null);
    };
    dprMediaUsesEventListener = typeof dprMediaQuery.addEventListener === 'function';
    if (dprMediaUsesEventListener) dprMediaQuery.addEventListener('change', dprMediaListener);
    else if (typeof dprMediaQuery['addListener'] === 'function') dprMediaQuery['addListener'](dprMediaListener);
  }

  function initializeCanvasSizing() {
    refreshCanvasSize();
    if (typeof window.ResizeObserver === 'function') {
      canvasResizeObserver = new window.ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.target !== canvas) continue;
          if (cacheCanvasSize(entry.contentRect.width, entry.contentRect.height)) {
            drawArena(roundElapsed, gameEngine ? gameEngine.state() : null);
          }
        }
      });
      canvasResizeObserver.observe(canvas);
    }
    armDprChangeListener();
  }

  function drawArenaBackground(width, height, pad, laneWidth, top, bottom, ratio) {
    if (!arenaBackgroundCanvas || !arenaBackgroundContext) return false;
    const key = `${width}|${height}|${ratio}`;
    if (key === arenaBackgroundKey) return true;

    arenaBackgroundKey = key;
    const ctx = arenaBackgroundContext;
    const background = ctx.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, '#0b1528');
    background.addColorStop(.55, '#09111f');
    background.addColorStop(1, '#101327');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = 'rgba(89, 127, 174, .075)';
    ctx.lineWidth = 1;
    const gridStep = Math.max(24, width / 36);
    for (let x = pad; x <= width - pad; x += gridStep) {
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
    }
    for (let y = top; y <= bottom; y += gridStep) {
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(width - pad, y); ctx.stroke();
    }
    ctx.restore();

    ctx.font = '700 9px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7f91ac';
    ctx.fillText('TARGET STREAM', pad, 16);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#a6b6cf';
    ctx.fillText('90 SEC // LIVE', width - pad, 16);

    for (let lane = 0; lane < 3; lane += 1) {
      const x = pad + lane * laneWidth;
      ctx.fillStyle = lane % 2 === 0 ? 'rgba(55, 96, 142, .065)' : 'rgba(36, 57, 91, .095)';
      ctx.fillRect(x, top, laneWidth, bottom - top);
      ctx.strokeStyle = '#7897b8';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke();
      const keyWidth = Math.min(48, laneWidth * 0.42);
      const keyHeight = 34;
      const keyX = x + (laneWidth - keyWidth) / 2;
      const keyY = height - 40;
      ctx.fillStyle = '#13243b';
      ctx.strokeStyle = '#d4e4ff';
      ctx.lineWidth = 2;
      roundedRect(ctx, keyX, keyY, keyWidth, keyHeight, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 21px ui-sans-serif, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(KEY_GLYPHS[lane], x + laneWidth / 2, keyY + keyHeight / 2 + 1);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.strokeStyle = '#7897b8';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(width - pad, top); ctx.lineTo(width - pad, bottom); ctx.stroke();
    const judgeY = height * 0.77;
    ctx.strokeStyle = 'rgba(3, 8, 18, .98)';
    ctx.lineWidth = 15;
    ctx.beginPath(); ctx.moveTo(pad - 5, judgeY); ctx.lineTo(width - pad + 5, judgeY); ctx.stroke();
    ctx.strokeStyle = '#f8fdff';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(pad - 5, judgeY); ctx.lineTo(width - pad + 5, judgeY); ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '900 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('JUDGEMENT LINE', pad, judgeY - 9);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8f0ff';
    ctx.font = '800 11px ui-sans-serif, system-ui, sans-serif';
    for (let lane = 0; lane < 3; lane += 1) {
      ctx.fillText(['LEFT', 'CENTER', 'RIGHT'][lane], pad + laneWidth * (lane + 0.5), height - 49);
    }
    return true;
  }

  function roundedRect(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function drawFeelEffects(ctx, pad, laneWidth, judgeY, elapsed) {
    const duration = 420;
    for (const effect of feelEffects) {
      const age = Math.max(0, elapsed - effect.startedAt);
      const progress = age / duration;
      const alpha = (1 - progress) * 0.92;
      const x = pad + laneWidth * ((Number.isInteger(effect.lane) ? effect.lane : 1) + 0.5);
      const y = judgeY - 38;
      const radius = (22 + progress * 10) * feelScale;
      const color = effect.grade === 'perfect' ? '#4df4e1' : effect.grade === 'hit' ? '#a68aff' : '#ff7188';
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha + 0.12);
      ctx.strokeStyle = color;
      ctx.fillStyle = effect.grade === 'perfect' ? 'rgba(77, 244, 225, .42)' : effect.grade === 'hit' ? 'rgba(166, 138, 255, .34)' : 'rgba(255, 113, 136, .34)';
      ctx.lineWidth = (4 + (effect.comboTier ? 1 : 0)) * feelScale;
      if (effect.grade === 'perfect') {
        ctx.beginPath();
        for (let point = 0; point < 10; point += 1) {
          const angle = -Math.PI / 2 + point * Math.PI / 5;
          const distance = radius * (point % 2 === 0 ? 1 : 0.48);
          const px = x + Math.cos(angle) * distance;
          const py = y + Math.sin(angle) * distance;
          if (point === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (effect.grade === 'hit') {
        ctx.beginPath(); ctx.arc(x, y, radius * 0.78, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - radius * 0.35, y); ctx.lineTo(x + radius * 0.35, y); ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(x, y - radius); ctx.lineTo(x + radius, y); ctx.lineTo(x, y + radius); ctx.lineTo(x - radius, y);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - radius * 0.34, y - radius * 0.34); ctx.lineTo(x + radius * 0.34, y + radius * 0.34);
        ctx.moveTo(x + radius * 0.34, y - radius * 0.34); ctx.lineTo(x - radius * 0.34, y + radius * 0.34); ctx.stroke();
      }
      const badgeWidth = Math.min(150, Math.max(92, laneWidth - 14));
      const badgeHeight = 30;
      const badgeY = y + radius + 5;
      ctx.fillStyle = 'rgba(5, 11, 23, .96)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      roundedRect(ctx, x - badgeWidth / 2, badgeY, badgeWidth, badgeHeight, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#050b17';
      ctx.lineWidth = 4;
      ctx.font = `900 ${Math.max(10, Math.min(17, badgeWidth / 7.5))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = effect.grade === 'perfect' ? 'PERFECT' : effect.grade === 'hit' ? 'GOOD' : 'MISS';
      ctx.strokeText(label, x, badgeY + badgeHeight / 2);
      ctx.fillText(label, x, badgeY + badgeHeight / 2);
      if (effect.comboTier) {
        ctx.fillStyle = '#ffd879';
        ctx.font = `900 ${Math.max(10, 12 * feelScale)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.fillText(`×${effect.comboTier}`, x, y - radius - 7);
      }
      ctx.restore();
    }
  }

  function setCurrentArenaActor(type, id, x, y, width, height, stamp, reference, centerX, centerY, radius, pulse) {
    let actor = arenaCurrentActors[arenaCurrentActorCount];
    if (!actor) {
      actor = {};
      arenaCurrentActors[arenaCurrentActorCount] = actor;
    }
    actor.type = type;
    actor.id = id;
    actor.x = x;
    actor.y = y;
    actor.width = width;
    actor.height = height;
    actor.stamp = stamp;
    actor.reference = reference;
    actor.centerX = centerX;
    actor.centerY = centerY;
    actor.radius = radius;
    actor.pulse = pulse;
    arenaCurrentActorCount += 1;
    return actor;
  }

  function retainActiveFeelEffects(fxElapsed) {
    let writeIndex = 0;
    for (let readIndex = 0; readIndex < feelEffects.length; readIndex += 1) {
      const effect = feelEffects[readIndex];
      if (fxElapsed - effect.startedAt < 420) {
        feelEffects[writeIndex] = effect;
        writeIndex += 1;
      }
    }
    feelEffects.length = writeIndex;
  }

  function collectArenaActors(elapsed, state, width, height, pad, laneWidth, top, judgeY, fxElapsed) {
    arenaCurrentActorCount = 0;
    retainActiveFeelEffects(fxElapsed);

    let pulseDistance = 150;
    if (state) {
      for (const target of state.targets) {
        const distance = Math.abs(elapsed - target.time);
        if (distance < pulseDistance) pulseDistance = distance;
      }
    }
    const pulse = Math.max(0, 1 - pulseDistance / 150);
    if (pulse > 0) {
      setCurrentArenaActor('arena-pulse', 0, pad - 8, judgeY - 9, width - pad * 2 + 16, 18, pulse, null, 0, 0, 0, pulse);
    }

    if (state) {
      const lead = state.leadTimeMs;
      for (const target of state.targets) {
        const cueTime = target.time - lead;
        if (elapsed < cueTime || elapsed > target.time + targetHitWindowMs(target)) continue;
        const centerX = pad + laneWidth * (target.lane + .5);
        const progress = Math.max(0, Math.min(1, (elapsed - cueTime) / lead));
        const centerY = top + 36 + (judgeY - (top + 36)) * progress;
        const radius = Math.max(18, Math.min(25, laneWidth * .12));
        const judgementPulse = Math.max(0, 1 - Math.abs(elapsed - target.time) / 140);
        if (judgementPulse > 0) {
          const pulseX = pad + laneWidth * target.lane + laneWidth * .12;
          setCurrentArenaActor('target-pulse', target.id, pulseX - 4, judgeY - 6, laneWidth * .76 + 8, 12, judgementPulse, target, centerX, centerY, radius, judgementPulse);
        }
        const horizontalHalo = radius + 24;
        setCurrentArenaActor('target', target.id, centerX - horizontalHalo, centerY - radius - 8,
          horizontalHalo * 2, radius * 2 + 28, centerY, target, centerX, centerY, radius, judgementPulse);
      }
    }

    for (const effect of feelEffects) {
      const age = Math.max(0, fxElapsed - effect.startedAt);
      const progress = age / 420;
      const radius = (22 + progress * 10) * feelScale;
      const centerX = pad + laneWidth * ((Number.isInteger(effect.lane) ? effect.lane : 1) + 0.5);
      const centerY = judgeY - 38;
      const badgeWidth = Math.min(150, Math.max(92, laneWidth - 14));
      setCurrentArenaActor('effect', effect.id, centerX - badgeWidth / 2 - 8, centerY - radius - 28,
        badgeWidth + 16, radius * 2 + 76, age, effect, centerX, centerY, radius, 0);
    }
    return pulse;
  }

  function findPreviousArenaActor(type, id) {
    for (let index = 0; index < arenaPreviousActorCount; index += 1) {
      const actor = arenaPreviousActors[index];
      if (actor.type === type && actor.id === id) return actor;
    }
    return null;
  }

  function findCurrentArenaActor(type, id) {
    for (let index = 0; index < arenaCurrentActorCount; index += 1) {
      const actor = arenaCurrentActors[index];
      if (actor.type === type && actor.id === id) return actor;
    }
    return null;
  }

  function addArenaDirtyRect(x, y, width, height, canvasWidth, canvasHeight) {
    const halo = 8;
    let left = Math.max(0, x - halo);
    let top = Math.max(0, y - halo);
    let right = Math.min(canvasWidth, x + width + halo);
    let bottom = Math.min(canvasHeight, y + height + halo);
    if (right <= left || bottom <= top) return;

    for (let index = 0; index < arenaDirtyRegionCount; index += 1) {
      const region = arenaDirtyRegions[index];
      if (left > region.x + region.width || right < region.x || top > region.y + region.height || bottom < region.y) continue;
      left = Math.min(left, region.x);
      top = Math.min(top, region.y);
      right = Math.max(right, region.x + region.width);
      bottom = Math.max(bottom, region.y + region.height);
      arenaDirtyRegionCount -= 1;
      for (let move = index; move < arenaDirtyRegionCount; move += 1) arenaDirtyRegions[move] = arenaDirtyRegions[move + 1];
      index = -1;
    }

    let region = arenaDirtyRegions[arenaDirtyRegionCount];
    if (!region) {
      region = {};
      arenaDirtyRegions[arenaDirtyRegionCount] = region;
    }
    region.x = left;
    region.y = top;
    region.width = right - left;
    region.height = bottom - top;
    arenaDirtyRegionCount += 1;
  }

  function addActorChange(previous, current, width, height) {
    if (previous && current
      && previous.x === current.x && previous.y === current.y
      && previous.width === current.width && previous.height === current.height
      && previous.stamp === current.stamp) return;
    if (previous && current) {
      const left = Math.min(previous.x, current.x);
      const top = Math.min(previous.y, current.y);
      const right = Math.max(previous.x + previous.width, current.x + current.width);
      const bottom = Math.max(previous.y + previous.height, current.y + current.height);
      addArenaDirtyRect(left, top, right - left, bottom - top, width, height);
    } else {
      const actor = current || previous;
      addArenaDirtyRect(actor.x, actor.y, actor.width, actor.height, width, height);
    }
  }

  function commitArenaActors() {
    const oldPreviousActors = arenaPreviousActors;
    arenaPreviousActors = arenaCurrentActors;
    arenaPreviousActorCount = arenaCurrentActorCount;
    arenaCurrentActors = oldPreviousActors;
    arenaCurrentActorCount = 0;
  }

  function actorIntersectsRegion(actor, region) {
    return actor.x <= region.x + region.width && actor.x + actor.width >= region.x
      && actor.y <= region.y + region.height && actor.y + actor.height >= region.y;
  }

  function drawArenaTarget(ctx, actor) {
    const target = actor.reference;
    const radius = actor.radius;
    ctx.save();
    ctx.translate(actor.centerX, actor.centerY);
    if (target.decoy) {
      ctx.save();
      ctx.rotate(Math.PI / 4);
      ctx.setLineDash([5, 3]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff0c1';
      ctx.fillStyle = 'rgba(73, 54, 25, .88)';
      roundedRect(ctx, -radius * .72, -radius * .72, radius * 1.44, radius * 1.44, 2);
      ctx.fill(); ctx.stroke();
      ctx.restore();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff7df';
      ctx.font = `900 ${Math.max(16, radius * .9)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('×', 0, -2);
      ctx.font = `800 ${Math.max(7, radius * .36)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillText('DECOY', 0, radius + 10);
      ctx.strokeStyle = '#fff0c1';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-radius * .5, radius + 14); ctx.lineTo(radius * .5, radius + 14); ctx.stroke();
    } else {
      ctx.fillStyle = '#0b2830';
      ctx.strokeStyle = '#e9fffd';
      ctx.lineWidth = 2.5;
      roundedRect(ctx, -radius, -radius, radius * 2, radius * 2, 8);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#f4ffff';
      ctx.font = `800 ${Math.max(20, radius * 1.25)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(KEY_GLYPHS[target.lane], 0, -2);
      ctx.font = `800 ${Math.max(7, radius * .34)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillStyle = '#b3fff6';
      ctx.fillText('PRESS', 0, radius + 10);
    }
    ctx.restore();
  }

  function drawArenaDynamic(ctx, pad, laneWidth, judgeY, elapsed, fxElapsed, pulse, region) {
    if (pulse > 0) {
      const currentPulseActor = findCurrentArenaActor('arena-pulse', 0);
      if (!region || (currentPulseActor && actorIntersectsRegion(currentPulseActor, region))) {
        ctx.strokeStyle = '#f8fdff';
        ctx.lineWidth = 8 + pulse * 3;
        ctx.beginPath(); ctx.moveTo(pad - 5, judgeY); ctx.lineTo(pad + laneWidth * 3 + 5, judgeY); ctx.stroke();
      }
    }
    for (let index = 0; index < arenaCurrentActorCount; index += 1) {
      const actor = arenaCurrentActors[index];
      if (region && !actorIntersectsRegion(actor, region)) continue;
      if (actor.type === 'target-pulse') {
        const target = actor.reference;
        ctx.save();
        ctx.globalAlpha = actor.pulse * .8;
        ctx.strokeStyle = target.decoy ? '#ffd879' : '#4df4e1';
        ctx.lineWidth = 2 + actor.pulse * 4;
        ctx.beginPath();
        ctx.moveTo(pad + laneWidth * target.lane + laneWidth * .12, judgeY);
        ctx.lineTo(pad + laneWidth * (target.lane + 1) - laneWidth * .12, judgeY);
        ctx.stroke();
        ctx.restore();
      } else if (actor.type === 'target') {
        drawArenaTarget(ctx, actor);
      }
    }
    drawFeelEffects(ctx, pad, laneWidth, judgeY, fxElapsed);
    ctx.textBaseline = 'alphabetic';
  }

  function drawArena(elapsed, state) {
    if (!visualScreenOn) return;
    const size = makeCanvasReady();
    if (!size) return;
    const { width, height } = size;
    const ctx = context;
    const pad = Math.max(22, width * 0.055);
    const laneWidth = (width - pad * 2) / 3;
    const top = 24;
    const judgeY = height * 0.77;
    const fxElapsed = cosmeticElapsed(elapsed);
    const backgroundReady = drawArenaBackground(width, height, pad, laneWidth, top, height - 8, size.ratio);
    const finished = Boolean(state && state.finished);
    const leadTime = state ? state.leadTimeMs : 0;
    const statusChanged = !arenaHasLastStatus || arenaLastPhase !== phase
      || arenaLastFinished !== finished || arenaLastLeadTime !== leadTime;
    if (statusChanged) invalidateArena();
    arenaHasLastStatus = true;
    arenaLastPhase = phase;
    arenaLastFinished = finished;
    arenaLastLeadTime = leadTime;

    const pulse = collectArenaActors(elapsed, state, width, height, pad, laneWidth, top, judgeY, fxElapsed);
    let fullRedraw = arenaNeedsFullRedraw || !backgroundReady;
    arenaDirtyRegionCount = 0;
    if (!fullRedraw) {
      for (let index = 0; index < arenaCurrentActorCount; index += 1) {
        const actor = arenaCurrentActors[index];
        addActorChange(findPreviousArenaActor(actor.type, actor.id), actor, width, height);
      }
      for (let index = 0; index < arenaPreviousActorCount; index += 1) {
        const actor = arenaPreviousActors[index];
        if (!findCurrentArenaActor(actor.type, actor.id)) addActorChange(actor, null, width, height);
      }
      let dirtyArea = 0;
      for (let index = 0; index < arenaDirtyRegionCount; index += 1) {
        const region = arenaDirtyRegions[index];
        dirtyArea += region.width * region.height;
      }
      if (dirtyArea >= width * height * .42) fullRedraw = true;
    }

    if (!fullRedraw && arenaDirtyRegionCount === 0) {
      commitArenaActors();
      return;
    }
    if (fullRedraw) {
      ctx.clearRect(0, 0, width, height);
      if (!backgroundReady) {
        const key = `${width}|${height}|${size.ratio}`;
        if (key !== arenaFallbackGradientKey) {
          arenaFallbackGradientKey = key;
          arenaFallbackGradient = ctx.createLinearGradient(0, 0, width, height);
          arenaFallbackGradient.addColorStop(0, '#0b1528');
          arenaFallbackGradient.addColorStop(.55, '#09111f');
          arenaFallbackGradient.addColorStop(1, '#101327');
        }
        ctx.fillStyle = arenaFallbackGradient;
        ctx.fillRect(0, 0, width, height);
      }
      drawArenaDynamic(ctx, pad, laneWidth, judgeY, elapsed, fxElapsed, pulse, null);
      arenaNeedsFullRedraw = !backgroundReady;
    } else {
      for (let index = 0; index < arenaDirtyRegionCount; index += 1) {
        const region = arenaDirtyRegions[index];
        ctx.clearRect(region.x, region.y, region.width, region.height);
      }
      for (let index = 0; index < arenaDirtyRegionCount; index += 1) {
        const region = arenaDirtyRegions[index];
        ctx.save();
        ctx.beginPath();
        ctx.rect(region.x, region.y, region.width, region.height);
        ctx.clip();
        drawArenaDynamic(ctx, pad, laneWidth, judgeY, elapsed, fxElapsed, pulse, region);
        ctx.restore();
      }
    }
    commitArenaActors();
  }

  function cloneLeaderboard() {
    return leaderboard.map((row, index) => ({
      rank: index + 1,
      runId: row.runId,
      score: row.score,
      bestCombo: row.bestCombo,
      playerNumber: row.playerNumber,
      initials: row.initials,
      playedAt: row.playedAt,
    }));
  }

  function calculateMetrics(state) {
    const timingMaeMs = accurateTimingErrors.length
      ? accurateTimingErrors.reduce((sum, error) => sum + error, 0) / accurateTimingErrors.length
      : null;
    const decoyCount = state.targets.filter((target) => target.decoy).length;
    const decoysCaught = Number.isFinite(state.decoys) ? state.decoys : 0;
    const decoysSuppressed = decoyCount - decoysCaught;
    return {
      timingMaeMs,
      decoyCount,
      decoysSuppressed,
      decoyInhibitionRate: decoyCount ? decoysSuppressed / decoyCount : null,
    };
  }

  function createRunId() {
    let id;
    do {
      try {
        id = typeof window.crypto.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      } catch (error) {
        id = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      }
    } while (storedRuns.some((run) => run.runId === id));
    return id;
  }

  function postBoothMessage(message) {
    if (!boothChannel) return;
    try {
      boothChannel.postMessage(message);
    } catch (error) {
      // Storage events remain the fallback when the channel is unavailable.
    }
  }

  function refreshStoredRuns() {
    if (storageAvailable) storedRuns = readStoredRuns();
    leaderboard = topLeaderboard(storedRuns);
    nextPlayerNumber = readNextPlayerNumber();
    updateLeaderboardView();
    if (phase === 'ready') kicker.innerHTML = `SYSTEM READY <span aria-hidden="true">//</span> PLAYER ${formatPlayerNumber(nextPlayerNumber)}`;
  }

  function syncReset() {
    if (countdownPending || countdownRoundTimer !== null || countdownVoiceSources.size || countdownPreviewSource) {
      cancelCountdown(false);
      stopBoothBeat();
    }
    storedRuns = [];
    leaderboard = [];
    nextPlayerNumber = 1;
    currentPlayerNumber = 1;
    try {
      const storage = window.localStorage;
      const keys = [];
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key && (key.startsWith(RUN_KEY_PREFIX) || key === STORAGE_KEY || key === PLAYER_NUMBER_KEY)) keys.push(key);
      }
      keys.forEach((key) => storage.removeItem(key));
      storageAvailable = true;
    } catch (error) {
      storageAvailable = false;
    }
    updateLeaderboardView();
    if (phase === 'ready') kicker.innerHTML = `SYSTEM READY <span aria-hidden="true">//</span> PLAYER ${formatPlayerNumber(nextPlayerNumber)}`;
  }

  function getState() {
    const state = gameEngine ? gameEngine.state() : { targets: [], score: 0, combo: 0, bestCombo: 0 };
    return {
      phase,
      targets: state.targets.map((target) => ({ ...target })),
      score: state.score,
      combo: state.combo,
      bestCombo: state.bestCombo,
      leaderboard: cloneLeaderboard(),
      storedRunCount: storedRuns.length,
      metrics: calculateMetrics(state),
      time: gameEngine ? state.time : 0,
      elapsedMs: roundElapsed,
      roundDurationMs: DURATION_MS,
      feel: {
        intensity: feelIntensity,
        reducedShake: reducedShakeEnabled(),
        grade: feelGrade,
        freezeRemainingMs: feelFreezeStart === null ? 0 : Math.max(0, feelFreezeEnd - roundElapsed),
      },
    };
  }

  function setSeed(seed) {
    nextSeed = seed;
    if (phase !== 'playing') hookClockMode = true;
  }

  function advanceTo(milliseconds) {
    hookClockMode = true;
    if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds)) return getState();
    const time = Math.max(virtualClock, Math.max(0, milliseconds));
    virtualClock = time;
    if (phase === 'playing') updateAt(time);
    if (phase === 'results') updateIdle(time);
    if (phase === 'playing' || phase === 'results') drawArena(roundElapsed, gameEngine ? gameEngine.state() : null);
    return getState();
  }

  function getRecording() {
    return recording.map((item) => ({ lane: item.lane, time: item.time }));
  }

  function replay(log) {
    const replayEngine = engineApi.createEngine(roundSeed === null ? nextSeed : roundSeed);
    if (Array.isArray(log)) {
      for (const item of log) {
        if (item && Number.isInteger(item.lane) && typeof item.time === 'number' && Number.isFinite(item.time)) {
          replayEngine.input(item.lane, item.time);
        }
      }
    }
    replayEngine.advance(DURATION_MS);
    const result = replayEngine.state();
    return {
      score: result.score,
      combo: result.combo,
      bestCombo: result.bestCombo,
      hits: result.hits,
      misses: result.misses,
      wrongLanes: result.wrongLanes,
      decoys: result.decoys,
    };
  }

  arenaWrap.addEventListener('keydown', onKeyDown);
  document.addEventListener('keydown', onDocumentKeyDown, true);
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === PLAYER_NUMBER_KEY || event.key === STORAGE_KEY || (event.key && event.key.startsWith(RUN_KEY_PREFIX))) {
      refreshStoredRuns();
    }
  });
  if (boothChannel) boothChannel.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'reset') syncReset();
    else if (event.data && (event.data.type === 'run-added' || event.data.type === 'run-updated')) refreshStoredRuns();
  });
  if (mirrorChannel) mirrorChannel.addEventListener('message', handleMirrorMessage);
  startButton.addEventListener('click', startRound);
  hearInstructionsButton.addEventListener('click', speakStartInstruction);
  nextButton.addEventListener('click', startRound);
  document.addEventListener('click', (event) => {
    if (phase !== 'playing' && !isInteractiveTarget(event.target)) startRound(event);
  });
  soundButton.addEventListener('click', (event) => {
    soundOn = !soundOn;
    soundButton.setAttribute('aria-pressed', String(soundOn));
    soundButton.setAttribute('aria-label', `Sound ${soundOn ? 'on' : 'off'}`);
    document.getElementById('sound-state').textContent = soundOn ? 'ON' : 'OFF';
    if (soundOn && phase !== 'playing') initAudioFromGesture(event);
    else if (!soundOn) {
      stopBoothBeat();
      stopCountdownVoice();
      stopBoothVoice(true);
    }
  });
  window.addEventListener('resize', () => {
    if (!canvasResizeObserver) refreshCanvasSize();
    drawArena(roundElapsed, gameEngine ? gameEngine.state() : null);
  });

  window.__game = {
    getState,
    getAudioSync,
    /** Audio context times are seconds; performance times are milliseconds. This mapped schedule is not an audibility or hardware-latency measurement. */
    getFirstPreviewTiming: () => firstPreviewTiming ? { ...firstPreviewTiming } : null,
    setSeed,
    advanceTo,
    getRecording,
    replay,
    resetLeaderboard: () => {
      syncReset();
      postBoothMessage({ type: 'reset' });
    },
  };

  initializeBoothVoicePreload();
  updateHud({ score: 0, combo: 0, bestCombo: 0 }, 0);
  mirrorGameState = { targets: [], score: 0, combo: 0, bestCombo: 0, leadTimeMs: 0 };
  kicker.innerHTML = `SYSTEM READY <span aria-hidden="true">//</span> PLAYER ${formatPlayerNumber(nextPlayerNumber)}`;
  initializeCanvasSizing();
  drawArena(0, null);
  publishMirrorState(mirrorGameState, 0, true);
  window.setTimeout(() => {
    if (phase === 'ready' && !countdownPending && !instructionSpeaking && !instructionStatus.textContent.trim() && !announcer.textContent.trim()) {
      setAnnouncer(`Ready. ${screenStatus()}. Press start or any key to begin.`);
    }
  }, 500);
})();