(function (root) {
  function readScoreTimeline(value, durationMs) {
    if (!Array.isArray(value) || value.length === 0 || value.length > 1000) return null;
    const timeline = [];
    let previousTime = -1;
    for (const point of value) {
      if (!point || !Number.isSafeInteger(point.time) || point.time < 0 || point.time > durationMs
        || !Number.isSafeInteger(point.score) || point.score < 0 || point.time <= previousTime) return null;
      timeline.push({ time: point.time, score: point.score });
      previousTime = point.time;
    }
    return timeline[0].time === 0 && timeline[0].score === 0 ? timeline : null;
  }

  root.BoothValidation = Object.freeze({ readScoreTimeline });
})(window);