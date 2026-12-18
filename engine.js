(function (root, factory) {
  /* global module */
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GameEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DURATION_MS = 90000;
  const LEAD_TIME_MS = 1200;
  const HIT_WINDOW_MS = 180;
  const OPENING_HIT_WINDOW_MS = 285;
  const OPENING_TARGET_COUNT = 10;
  const RULES_VERSION = 'm6-g-opening-285-v2';
  const REPLAY_VERSION = 2;
  const LANE_COUNT = 3;

  function hitWindowForTarget(index) {
    if (index < 4) return OPENING_HIT_WINDOW_MS;
    if (index < OPENING_TARGET_COUNT) {
      // The selected 285ms window descends in five exact 21ms steps.
      return OPENING_HIT_WINDOW_MS - ((OPENING_HIT_WINDOW_MS - HIT_WINDOW_MS) * (index - 4)) / 5;
    }
    return HIT_WINDOW_MS;
  }

  function seedToUint32(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) {
      return seed >>> 0;
    }

    const text = String(seed == null ? 0 : seed);
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function createRandom(seed) {
    let value = seedToUint32(seed) || 0x6d2b79f5;
    return function random() {
      value = (value + 0x6d2b79f5) >>> 0;
      let next = value;
      next = Math.imul(next ^ (next >>> 15), next | 1);
      next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
      return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createTargets(seed) {
    const random = createRandom(seed);
    const firstTime = 2200 + Math.floor(random() * 400);
    const initialInterval = 1500 + Math.floor(random() * 100);
    const intervalStep = 7.5 + random();
    const targets = [];
    let time = firstTime;
    let laneOrder = [];

    while (time < DURATION_MS - 500) {
      const index = targets.length;
      if (index % LANE_COUNT === 0) {
        laneOrder = [0, 1, 2];
        for (let i = laneOrder.length - 1; i > 0; i -= 1) {
          const swapIndex = Math.floor(random() * (i + 1));
          [laneOrder[i], laneOrder[swapIndex]] = [laneOrder[swapIndex], laneOrder[i]];
        }
      }

      const shuffledLane = laneOrder[index % LANE_COUNT];
      const previousLane = targets.length ? targets[targets.length - 1].lane : -1;
      const lane = index < OPENING_TARGET_COUNT && shuffledLane === previousLane
        ? (shuffledLane + 1) % LANE_COUNT
        : shuffledLane;
      const decoy = index === 11 || random() < 0.16;
      targets.push({
        id: index,
        time: Math.round(time),
        lane,
        decoy: index >= OPENING_TARGET_COUNT && decoy,
        hitWindowMs: hitWindowForTarget(index),
        judged: false,
      });

      const interval = Math.max(760, initialInterval - index * intervalStep);
      time += interval;
    }

    return targets;
  }

  /**
   * Create a deterministic, 90-second game engine.
   *
   * Target `time` values are the judgment-line timestamps. The complete
   * seeded schedule is available immediately, and `leadTimeMs` indicates how
   * early visuals may begin; audio can be scheduled against each target time.
   * `advance(timestamp)` processes expired targets and ends the run at 90,000ms.
   * `input(lane, timestamp)` advances the same clock, then judges at most one
   * nearby target. Lanes are 0 (left), 1 (middle), and 2 (right). The engine
   * contains no audio or input logging; callers can log accepted inputs at UI
   * level. `state()` always returns a detached snapshot.
   */
  function createEngine(seed) {
    const targets = createTargets(seed);
    let time = 0;
    let finished = false;
    let score = 0;
    let combo = 0;
    let bestCombo = 0;
    let hits = 0;
    let misses = 0;
    let wrongLanes = 0;
    let decoys = 0;
    let processed = 0;
    let lastFeedback = null;

    function snapshot() {
      return {
        rulesVersion: RULES_VERSION,
        replayVersion: REPLAY_VERSION,
        targets: targets.map(({ id, time: targetTime, lane, decoy, hitWindowMs }) => ({
          id,
          time: targetTime,
          lane,
          decoy,
          hitWindowMs,
        })),
        score,
        combo,
        bestCombo,
        finished,
        time,
        leadTimeMs: LEAD_TIME_MS,
        hits,
        misses,
        wrongLanes,
        decoys,
        processed,
        lastFeedback: lastFeedback ? { ...lastFeedback } : null,
      };
    }

    function resolveMiss(target) {
      target.judged = true;
      processed += 1;
      if (target.decoy) return;
      misses += 1;
      combo = 0;
      const before = score;
      score = Math.max(0, score - 25);
      lastFeedback = {
        type: 'miss',
        targetId: target.id,
        targetTime: target.time,
        timestamp: time,
        scoreDelta: score - before,
      };
    }

    function advance(timestamp) {
      if (typeof timestamp === 'number' && Number.isFinite(timestamp)) {
        time = Math.max(time, Math.max(0, Math.min(DURATION_MS, timestamp)));
      }

      for (const target of targets) {
        if (!target.judged && (time >= DURATION_MS || time > target.time + target.hitWindowMs)) {
          resolveMiss(target);
        }
      }

      if (time >= DURATION_MS) {
        time = DURATION_MS;
        finished = true;
      }
      return snapshot();
    }

    function input(lane, timestamp) {
      advance(timestamp);
      if (finished || !Number.isInteger(lane) || lane < 0 || lane >= LANE_COUNT) {
        return snapshot();
      }

      let candidate = null;
      let candidateDistance = Infinity;
      for (const target of targets) {
        if (target.judged) continue;
        const distance = Math.abs(time - target.time);
        if (distance <= target.hitWindowMs && distance < candidateDistance) {
          candidate = target;
          candidateDistance = distance;
        }
      }

      if (!candidate) {
        const before = score;
        score = Math.max(0, score - 5);
        lastFeedback = {
          type: 'spam',
          lane,
          timestamp: time,
          scoreDelta: score - before,
        };
        return snapshot();
      }

      candidate.judged = true;
      processed += 1;
      const before = score;
      if (candidate.decoy) {
        decoys += 1;
        misses += 1;
        combo = 0;
        score = Math.max(0, score - 75);
        lastFeedback = {
          type: 'decoy',
          targetId: candidate.id,
          lane,
          timestamp: time,
          scoreDelta: score - before,
        };
      } else if (lane !== candidate.lane) {
        wrongLanes += 1;
        misses += 1;
        combo = 0;
        score = Math.max(0, score - 50);
        lastFeedback = {
          type: 'wrong-lane',
          targetId: candidate.id,
          lane,
          expectedLane: candidate.lane,
          timestamp: time,
          scoreDelta: score - before,
        };
      } else {
        const timingBonus = Math.round(50 * (1 - candidateDistance / candidate.hitWindowMs));
        const comboBonus = Math.min(combo, 20) * 5;
        combo += 1;
        bestCombo = Math.max(bestCombo, combo);
        hits += 1;
        score += 100 + timingBonus + comboBonus;
        lastFeedback = {
          type: 'hit',
          targetId: candidate.id,
          lane,
          timestamp: time,
          timingErrorMs: Math.abs(time - candidate.time),
          scoreDelta: score - before,
        };
      }

      return snapshot();
    }

    return {
      state: snapshot,
      advance,
      input,
    };
  }

  return { RULES_VERSION, REPLAY_VERSION, createEngine };
});