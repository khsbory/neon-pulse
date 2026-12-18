'use strict';

const { byteView } = require('../bytes.cjs');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_CONFIG = path.join(ROOT, 'booth-check.config.json');
const REPORTS = path.join(ROOT, 'reports');
const APP_FILES = new Set([
  'index.html', 'game.js', 'engine.js', 'styles.css',
  'leaderboard.html', 'leaderboard.js', 'leaderboard.css',
  'shared-validate.js',
]);
const ANNOUNCER_FILES = new Set(['three', 'two', 'one', 'go', 'time', 'record']
  .map(clip => `assets/announcer/${clip}.mp3`));
const HUMAN_CHECKS = [
  ['human play', 'humanPlay', 'Play one complete 90-second round with a first-time tester; record input recognition and restart.'],
  ['headphone physical delay', 'headphonePhysicalDelay', 'Use wired headphones; measure key press to actual acoustic output with a recording rig, or record unavailable; listening is not a latency measurement.'],
  ['real VoiceOver', 'realVoiceOver', 'In macOS VoiceOver/Safari, check lane keys and the five-item result announcement.'],
  ['NVDA', 'nvda', 'In Windows NVDA/Chrome, check focus mode, arrows/J/K/L, and results.'],
  ['readability at 3m', 'readabilityAt3m', 'Stand 3 meters away and read score, combo, verdict, and top ranks.'],
];
const EXPECTED_ALIASES = {
  layout: ['layout', 'clippedline', 'arenaLayout'],
  'arrow-input': ['arrowinput', 'arrowkeys', 'arrows'],
  'alternate-input': ['alternateinput', 'alternatekeys', 'jkl'],
  leaderboard: ['leaderboard', 'standings'],
  reset: ['reset', 'idlereset'],
  'stale-state': ['stalestate', 'stalescore', 'stalescorestate'],
  'sound-cues': ['soundcues', 'cues', 'sound'],
  'result-announcement': ['resultannouncement', 'resultfield', 'announcement'],
  'decoy-scoring': ['decoyscoring', 'decoyscore', 'decoy'],
  'focus-role': ['focusrole'],
  contrast: ['contrast'],
  frames: ['frames', 'framep95', 'frameperformance', 'frameinterval', 'frametimes', 'frame'],
};
const NORMAL_BROWSER_CHECKS = [
  'layout', 'arrow-input', 'alternate-input', 'leaderboard', 'reset', 'stale-state',
  'sound-cues', 'result-announcement', 'decoy-scoring', 'focus-role', 'contrast',
];

function defaultConfig() {
  return {
    selectors: {
      arena: '#arena',
      arenaWrap: '#arena-wrap',
      start: '#start-button',
      next: '#next-button',
      announcer: '#game-announcer',
      leaderboardRows: '#leaderboard-rows tr',
    },
    keys: {
      arrows: ['ArrowLeft', 'ArrowDown', 'ArrowRight'],
      alternate: ['j', 'k', 'l'],
    },
    hook: '__game',
    scoreboard: 'leaderboard.html',
    gates: {
      judgeP95: 10,
      audioP95: 10,
      frameP95: 16.7,
      frameP99: 33,
      heapGrowthPct: 10,
      noise: { snrDb: 6, minJointAccuracy: 0.95 },
      bots: {
        noviceFirstTen: [0.70, 0.90],
        noviceZeroMaxExclusive: 0.01,
        expertNearMaxMaxExclusive: 0.05,
        expertNoviceMedianRatioMin: 2,
        modalityMedianDifferenceMax: 0.10,
        roundDurationMs: [89000, 91000],
        humanRounds: 10000,
        replays: 13000,
      },
    },
  };
}

function mergeConfig(base, override) {
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    result[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? mergeConfig(base[key] && typeof base[key] === 'object' && !Array.isArray(base[key]) ? base[key] : {}, value)
      : value;
  }
  return result;
}

function validateConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('configuration must be a JSON object');
  for (const [key, selector] of Object.entries(config.selectors || {})) {
    if (typeof selector !== 'string' || !selector.trim()) throw new Error(`selectors.${key} must be a non-empty string`);
  }
  for (const key of ['arena', 'arenaWrap', 'start', 'next', 'announcer', 'leaderboardRows']) {
    if (typeof config.selectors?.[key] !== 'string') throw new Error(`missing selectors.${key}`);
  }
  if (!Array.isArray(config.keys?.arrows) || config.keys.arrows.length !== 3 || !Array.isArray(config.keys?.alternate) || config.keys.alternate.length !== 3) {
    throw new Error('keys.arrows and keys.alternate must each contain three keys');
  }
  if (typeof config.hook !== 'string' || !config.hook || typeof config.scoreboard !== 'string' || !config.scoreboard) {
    throw new Error('hook and scoreboard must be non-empty strings');
  }
  for (const key of ['judgeP95', 'audioP95', 'frameP95', 'frameP99', 'heapGrowthPct']) {
    if (!Number.isFinite(config.gates?.[key])) throw new Error(`gates.${key} must be a number`);
  }
  if (!Number.isFinite(config.gates?.noise?.snrDb) || !Number.isFinite(config.gates?.noise?.minJointAccuracy)) {
    throw new Error('gates.noise requires numeric snrDb and minJointAccuracy');
  }
}

function parseDuration(value) {
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h)$/.exec(value);
  if (!match) throw new Error('--soak expects a duration such as 10m or 2h');
  const factor = { ms: 1, s: 1000, m: 60000, h: 3600000 }[match[2]];
  const milliseconds = Number(match[1]) * factor;
  if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) throw new Error('--soak must be a positive, safe duration');
  return milliseconds;
}

function parseArgs(argv) {
  const options = { soakMs: 10 * 60 * 1000, headless: false, selfTest: false, configPath: DEFAULT_CONFIG, humanRecordPath: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--self-test') options.selfTest = true;
    else if (arg === '--headless') options.headless = true;
    else if (arg === '--soak' || arg === '--config' || arg === '--human-record') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      index += 1;
      if (arg === '--soak') options.soakMs = parseDuration(value);
      else if (arg === '--config') options.configPath = path.resolve(process.cwd(), value);
      else options.humanRecordPath = path.resolve(process.cwd(), value);
    } else if (arg.startsWith('--soak=')) options.soakMs = parseDuration(arg.slice('--soak='.length));
    else if (arg.startsWith('--config=')) options.configPath = path.resolve(process.cwd(), arg.slice('--config='.length));
    else if (arg.startsWith('--human-record=')) options.humanRecordPath = path.resolve(process.cwd(), arg.slice('--human-record='.length));
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function statusOf(check) {
  const value = String(check?.status || '').toUpperCase().replaceAll('_', ' ').replaceAll('-', ' ');
  if (value === 'PASS' || value === 'FAIL' || value === 'MANUAL CHECK') return value;
  if (/^NOT\s+MEASURED$/.test(value)) return 'MANUAL CHECK';
  if (check?.passed === true || check?.pass === true || check?.ok === true) return 'PASS';
  if (check?.passed === false || check?.pass === false || check?.ok === false) return 'FAIL';
  return 'MANUAL CHECK';
}

function safeText(value, limit = 2000) {
  return String(value)
    .replace(/\bNOT[\s_-]+MEASURED\b/gi, 'MANUAL CHECK')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email omitted]')
    .replace(/\b(?:\+?\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]\d{3}[ .-]\d{4}\b/g, '[phone omitted]')
    .replace(/\b(secret|token|password|authorization|api[_-]?key)\b\s*[:=]\s*(?:Bearer\s+)?[^,\r\n;]+/gi, '$1=[redacted]')
    .replace(/\bfile:\/\/\/[^\s"'<>|,;]*/gi, '[path omitted]')
    .replace(/(^|[\s("'=])\/(?!\/)[^\s"'<>|,;]*/g, '$1[path omitted]')
    .replace(/\b[A-Za-z]:\\[^\s"'<>|,;]*/g, '[path omitted]')
    .slice(0, limit);
}

function safeValue(value, depth = 0) {
  if (depth > 8) return '[depth limited]';
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return safeText(value);
  if (Array.isArray(value)) return value.slice(0, 100).map(item => safeValue(item, depth + 1));
  if (typeof value !== 'object') return String(value);
  const result = {};
  for (const [key, child] of Object.entries(value).slice(0, 100)) {
    if (['page', 'browser', 'context', 'stack'].includes(key.toLowerCase()) || /secret|token|password|credential|authorization|cookie|api.?key|private.?key|path|filename|directory/i.test(key)) continue;
    result[safeText(key, 100)] = safeValue(child, depth + 1);
  }
  return result;
}

function safeReport(value, depth = 0) {
  if (depth > 20) return '[depth limited]';
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return safeText(value);
  if (Array.isArray(value)) return value.map(item => safeReport(item, depth + 1));
  if (typeof value !== 'object') return String(value);
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (/secret|token|password|credential|authorization|cookie|api.?key|private.?key|path|filename|directory/i.test(key)) continue;
    result[safeText(key, 100)] = safeReport(child, depth + 1);
  }
  return result;
}

function normalizeChecks(raw, prefix) {
  let entries;
  if (Array.isArray(raw)) entries = raw.map((check, index) => [String(check?.id || check?.name || `check-${index + 1}`), check]);
  else if (Array.isArray(raw?.checks)) entries = raw.checks.map((check, index) => [String(check?.id || check?.name || `check-${index + 1}`), check]);
  else if (raw?.checks && typeof raw.checks === 'object') entries = Object.entries(raw.checks);
  else entries = [];
  return entries.map(([name, value]) => {
    const check = value && typeof value === 'object' ? value : { value };
    return {
      name: safeText(`${prefix}.${String(check.name || check.id || name)}`, 200),
      status: statusOf(check),
      ...(check.value !== undefined ? { value: safeValue(check.value) } : {}),
      ...(check.threshold !== undefined ? { threshold: safeValue(check.threshold) } : {}),
      ...(check.detail !== undefined ? { detail: safeValue(check.detail) } : {}),
      ...(check.details !== undefined ? { details: safeValue(check.details) } : {}),
      ...(check.metrics !== undefined ? { metrics: safeValue(check.metrics) } : {}),
      ...(check.reason !== undefined ? { reason: safeValue(check.reason) } : {}),
    };
  });
}

function addCheck(report, name, status, details = {}) {
  report.checks.push({ name: safeText(name, 200), status: statusOf({ status }), ...safeValue(details) });
}

function normalizeName(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findExpectedCheck(checks, expected) {
  const aliases = (EXPECTED_ALIASES[expected] || [expected]).map(normalizeName);
  const named = checks.map(check => ({ check, name: normalizeName(check.name.split('.').at(-1)) }));
  return named.find(({ name }) => aliases.includes(name))?.check || named.find(({ name }) => {
    return aliases.some(alias => name === alias || name.includes(alias) || alias.includes(name));
  })?.check;
}

function readHumanRecord(file) {
  const contents = fs.readFileSync(file, 'utf8');
  if (Buffer.byteLength(contents) > 1024 * 1024) throw new Error('--human-record exceeds 1 MiB');
  const parsed = JSON.parse(contents);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('--human-record JSON must be an object');
  const identityKey = /(identity|profile|participant|person|reviewer|account|email|user(?:name|id)?|realname|player|initials)/i;
  let retainedCharacters = 0;
  function scrub(value, depth = 0) {
    if (depth > 8) throw new Error('--human-record nesting is too deep');
    if (typeof value === 'string') {
      const remaining = Math.max(0, 5000 - retainedCharacters);
      const retained = safeText(value, Math.min(remaining, 4000));
      retainedCharacters += retained.length;
      return retained;
    }
    if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
    if (Array.isArray(value)) return value.slice(0, 100).map(item => scrub(item, depth + 1));
    if (typeof value !== 'object') throw new Error('--human-record contains an unsupported JSON value');
    const safe = {};
    for (const [key, child] of Object.entries(value).slice(0, 100)) {
      if (identityKey.test(key) || ['id', 'name'].includes(key.toLowerCase()) || /secret|token|password|credential|authorization|cookie|api.?key|private.?key|path|filename|directory/i.test(key)) continue;
      safe[safeText(key, 100)] = scrub(child, depth + 1);
    }
    return safe;
  }
  return scrub(parsed);
}

function countText(text, needle) {
  let count = 0;
  let offset = 0;
  while ((offset = text.indexOf(needle, offset)) !== -1) {
    count += 1;
    offset += needle.length || 1;
  }
  return count;
}

function validateManifest(manifest) {
  if (!Array.isArray(manifest) || manifest.length !== 10) throw new Error('self-test manifest must contain exactly 10 fixture objects');
  const ids = new Set();
  for (const fixture of manifest) {
    if (!fixture || typeof fixture !== 'object' || Array.isArray(fixture)) throw new Error('self-test manifest entries must be objects');
    if (typeof fixture.id !== 'string' || !fixture.id || ids.has(fixture.id)) throw new Error('self-test fixture ids must be unique non-empty strings');
    ids.add(fixture.id);
    if (typeof fixture.expect !== 'string' || !EXPECTED_ALIASES[fixture.expect]) throw new Error(`unsupported self-test expectation for ${fixture.id}`);
    if (!APP_FILES.has(fixture.file) || typeof fixture.find !== 'string' || !fixture.find || typeof fixture.replace !== 'string') {
      throw new Error(`invalid self-test source overlay for ${fixture.id}`);
    }
    const sourcePath = path.join(ROOT, fixture.file);
    const source = fs.readFileSync(sourcePath, 'utf8');
    if (countText(source, fixture.find) !== 1) throw new Error(`fixture ${fixture.id} must have exactly one literal production anchor`);
  }
  return manifest;
}

function contentType(file) {
  return file.endsWith('.html') ? 'text/html; charset=utf-8'
    : file.endsWith('.js') ? 'text/javascript; charset=utf-8'
      : file.endsWith('.css') ? 'text/css; charset=utf-8'
        : ANNOUNCER_FILES.has(file) ? 'audio/mpeg' : 'application/octet-stream';
}

async function startServer(overlays = new Map()) {
  const server = http.createServer(
    /**
     * @param {import('node:http').IncomingMessage} request
     * @param {import('node:http').ServerResponse} response
     */
    (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' }).end();
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    } catch {
      response.writeHead(400, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    const asset = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (pathname.startsWith('//') || pathname.includes('\\') || (!APP_FILES.has(asset) && !ANNOUNCER_FILES.has(asset))) {
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    let body;
    try {
      body = overlays.has(asset) ? Buffer.from(overlays.get(asset)) : fs.readFileSync(path.join(ROOT, asset));
    } catch {
      response.writeHead(404, { 'Cache-Control': 'no-store' }).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': contentType(asset),
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self' 'unsafe-inline' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
    },
  );
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

async function loadAdapters(report) {
  const browserPath = path.join(__dirname, 'browser.cjs');
  const runtimePath = path.join(__dirname, 'runtime.cjs');
  const absent = [browserPath, runtimePath].filter(file => !fs.existsSync(file));
  if (absent.length) {
    for (const file of absent) {
      const relative = path.relative(ROOT, file);
      addCheck(report, `setup.${path.basename(file, '.cjs')}`, 'MANUAL CHECK', { reason: `Missing ${relative}; this adapter is maintained by a separate task.` });
      report.setupErrors.push(`Missing required module ${relative}`);
    }
    return null;
  }
  const setupFailure = message => {
    addCheck(report, 'setup.playwright', 'MANUAL CHECK', { reason: `Playwright or adapter setup failed: ${message}` });
    report.setupErrors.push(`Unable to load Playwright adapters: ${message}`);
    return null;
  };
  try {
    const playwright = require('playwright');
    const browser = require(browserPath);
    const runtime = require(runtimePath);
    for (const [name, fn] of [['runBrowser', browser.runBrowser], ['runRuntime', runtime.runRuntime], ['runRuntimeProbe', runtime.runRuntimeProbe]]) {
      if (typeof fn !== 'function') return setupFailure(`${name} is missing from its adapter`);
    }
    return { chromium: playwright.chromium, ...browser, ...runtime };
  } catch (error) {
    return setupFailure(String(error.message).slice(0, 300));
  }
}

function runBots(report, config) {
  try {
    const { measure } = require('../feel/m3-bots.cjs');
    const measured = measure(path.join(ROOT, 'engine.js'), 'existing');
    const firstTen = measured.gates?.noviceFirstTen;
    const [minimum, maximum] = config.gates.bots.noviceFirstTen;
    if (firstTen && Number.isFinite(firstTen.value)) {
      firstTen.threshold = `[${minimum.toFixed(2)},${maximum.toFixed(2)}]`;
      firstTen.pass = firstTen.value >= minimum && firstTen.value <= maximum;
    }
    const gateList = Object.entries(measured.gates || {});
    for (const [name, gate] of gateList) {
      addCheck(report, `bots.${name}`, gate.pass === true ? 'PASS' : gate.pass === false ? 'FAIL' : 'MANUAL CHECK', {
        value: gate.value,
        threshold: gate.threshold,
        ...(gate.details ? { details: gate.details } : {}),
      });
    }
    const replay = measured.replay;
    const replayPass = replay?.attempted === config.gates.bots.replays
      && replay?.exact === config.gates.bots.replays
      && replay?.pass === true;
    addCheck(report, 'bots.replays', replayPass ? 'PASS' : replay && replay.pass === false ? 'FAIL' : 'MANUAL CHECK', {
      value: replay ? { attempted: replay.attempted, exact: replay.exact } : null,
      threshold: `${config.gates.bots.replays} exact replays`,
    });
    addCheck(report, 'bots.rounds', measured.humanRounds === config.gates.bots.humanRounds ? 'PASS' : 'FAIL', {
      value: measured.humanRounds,
      threshold: config.gates.bots.humanRounds,
    });
    report.measurements.bots = {
      suite: measured.suite,
      humanRounds: measured.humanRounds,
      replay: safeValue(measured.replay),
      gates: safeValue(measured.gates),
    };
  } catch (error) {
    addCheck(report, 'bots', 'MANUAL CHECK', { reason: String(error.message).slice(0, 300) });
    report.setupErrors.push(`M2 bot/replay measurement failed to run: ${String(error.message).slice(0, 300)}`);
  }
}

function runNoise(report, config) {
  let temporaryRoot;
  const unavailable = message => {
    addCheck(report, 'noise.jointAccuracy', 'MANUAL CHECK', { reason: message });
    report.setupErrors.push(`Noise measurement could not run: ${message}`);
  };
  try {
    temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'booth-check-noise-'));
    const outputDirectory = path.join(temporaryRoot, 'render');
    const renderScript = path.join(ROOT, 'tools', 'sound-preview', 'render.cjs');
    const child = spawnSync(process.execPath, [renderScript, '--out', outputDirectory, '--current-label', 'm5a'], {
      cwd: temporaryRoot,
      encoding: 'utf8',
      timeout: 5 * 60 * 1000,
      maxBuffer: 2 * 1024 * 1024,
    });
    if (child.error) return unavailable(String(child.error.message).slice(0, 300));
    if (child.status !== 0) {
      const explanation = child.stderr?.trim().split(/\r?\n/).at(-1)
        || child.stdout?.trim().split(/\r?\n/).at(-1)
        || `sound-preview renderer exited ${child.status}`;
      return unavailable(explanation.slice(0, 300));
    }
    const manifestFile = path.join(outputDirectory, 'manifest.json');
    if (!fs.existsSync(manifestFile)) return unavailable('sound-preview renderer did not write manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    const actualSourceSha = createHash('sha256').update(byteView(fs.readFileSync(path.join(ROOT, 'game.js')))).digest('hex');
    const currentSource = manifest.sources?.current;
    const evidence = currentSource?.noise;
    if (manifest.versions?.currentSource !== 'game.js'
      || manifest.sourceSha256?.current !== actualSourceSha
      || currentSource?.sourceSha256 !== actualSourceSha
      || evidence?.sourceSha256 !== actualSourceSha) {
      return unavailable('sound-preview current-source SHA-256 does not match the actual game.js bytes');
    }
    if (!Array.isArray(evidence?.results)) return unavailable('sound-preview current-source noise results are missing');

    const snrDb = config.gates.noise.snrDb;
    const atThreshold = evidence.results.find((row) => row.snrDb === snrDb);
    const accuracy = atThreshold?.jointAccuracy;
    const trials = atThreshold?.trials;
    const limitations = evidence.limitations || manifest.noiseClassificationLimit
      || 'Synthetic digital classification only; not human recognition or physical audio measurement.';
    const measurementScope = 'Current game.js cue-only measurement from tools/sound-preview/render.cjs; this is not the M4f music-on/off comparison and excludes booth music.';
    const details = {
      trials: Number.isSafeInteger(trials) && trials > 0 ? trials : null,
      sourceSha256: actualSourceSha,
      source: 'manifest.sources.current.noise',
      mode: evidence.mode || manifest.mode,
      scope: measurementScope,
      limitations,
    };
    if (!atThreshold || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1
      || !Number.isSafeInteger(trials) || trials <= 0) {
      const reason = `Current-source noise manifest has no complete ${snrDb} dB result`;
      addCheck(report, 'noise.jointAccuracy', 'MANUAL CHECK', {
        value: Number.isFinite(accuracy) ? accuracy : null,
        threshold: `${(config.gates.noise.minJointAccuracy * 100).toFixed(0)}% at ${snrDb} dB`,
        reason,
        details,
      });
      report.measurements.noise = {
        snrDb,
        jointAccuracy: Number.isFinite(accuracy) ? accuracy : null,
        trials: details.trials,
        sourceSha256: actualSourceSha,
        source: measurementScope,
        limitations,
      };
      return;
    }

    const pass = accuracy >= config.gates.noise.minJointAccuracy;
    addCheck(report, 'noise.jointAccuracy', pass ? 'PASS' : 'FAIL', {
      value: accuracy ?? null,
      threshold: `${(config.gates.noise.minJointAccuracy * 100).toFixed(0)}% at ${snrDb} dB`,
      details,
    });
    report.measurements.noise = {
      snrDb,
      jointAccuracy: accuracy,
      trials,
      reportGate: safeValue(evidence.gate),
      sourceSha256: actualSourceSha,
      source: measurementScope,
      limitations,
    };
  } catch (error) {
    unavailable(String(error.message).slice(0, 300));
  } finally {
    if (temporaryRoot && fs.existsSync(temporaryRoot)) fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

async function invokeBrowser(adapter, serverUrl, config, report, prefix, recordChecks = true) {
  try {
    const raw = await adapter.runBrowser({ browser: adapter.browser, url: serverUrl, config });
    const checks = normalizeChecks(raw, prefix);
    if (!checks.length) {
      if (recordChecks) {
        addCheck(report, `${prefix}.checks`, 'MANUAL CHECK', { reason: 'browser adapter returned no per-check results' });
        report.setupErrors.push(`${prefix} returned no per-check results`);
      }
      return { raw, checks };
    }
    if (recordChecks) report.checks.push(...checks);
    return { raw, checks };
  } catch (error) {
    if (recordChecks) {
      addCheck(report, `${prefix}.checks`, 'MANUAL CHECK', { reason: String(error.message).slice(0, 300) });
      report.setupErrors.push(`${prefix} failed to complete: ${String(error.message).slice(0, 300)}`);
    }
    return { raw: null, checks: [] };
  }
}

async function invokeRuntime(adapter, serverUrl, config, options, report) {
  try {
    const raw = await adapter.runRuntime({
      browser: adapter.browser,
      url: serverUrl,
      config,
      soakMs: options.soakMs,
      headed: !options.headless,
    });
    const checks = normalizeChecks(raw, 'runtime');
    if (!checks.length) {
      addCheck(report, 'runtime.checks', 'MANUAL CHECK', { reason: 'runtime adapter returned no per-check results' });
      report.setupErrors.push('runtime adapter returned no per-check results');
    } else if (options.headless) {
      let foundFrameCheck = false;
      for (const check of checks) {
        if (/frame|fps/i.test(check.name)) {
          check.status = 'MANUAL CHECK';
          check.reason = 'headless frame measurements are not representative';
          foundFrameCheck = true;
        }
      }
      report.checks.push(...checks);
      if (!foundFrameCheck) addCheck(report, 'runtime.frames', 'MANUAL CHECK', { reason: 'headless frame measurements are not representative' });
    } else report.checks.push(...checks);
    report.environment = safeValue(raw?.environment || {});
    return { raw, checks };
  } catch (error) {
    addCheck(report, 'runtime.checks', 'MANUAL CHECK', { reason: String(error.message).slice(0, 300) });
    report.setupErrors.push(`runtime soak could not complete: ${String(error.message).slice(0, 300)}`);
    return { raw: null, checks: [] };
  }
}

async function invokeFrameProbe(adapter, serverUrl, config, headed, report, prefix, recordChecks = true) {
  if (!headed) {
    addCheck(report, `${prefix}.frames`, 'MANUAL CHECK', { reason: 'headless frame measurements are not representative' });
    return { raw: null, checks: [] };
  }
  try {
    const raw = await adapter.runRuntimeProbe({ browser: adapter.browser, url: serverUrl, config, ms: 39000, headed: true });
    const checks = normalizeChecks(raw, prefix);
    if (recordChecks) report.checks.push(...checks);
    const frame = findExpectedCheck(checks, 'frames');
    if (!frame) {
      if (recordChecks) {
        addCheck(report, `${prefix}.frames`, 'MANUAL CHECK', { reason: 'frame probe returned no frame check' });
        report.setupErrors.push(`${prefix} did not return a frame check`);
      }
    }
    return { raw, checks };
  } catch (error) {
    if (recordChecks) {
      addCheck(report, `${prefix}.frames`, 'MANUAL CHECK', { reason: String(error.message).slice(0, 300) });
      report.setupErrors.push(`${prefix} failed: ${String(error.message).slice(0, 300)}`);
    }
    return { raw: null, checks: [] };
  }
}

async function runSelfTests(adapter, config, manifest, options, report) {
  const normalServer = await startServer();
  let normalBrowser;
  try {
    normalBrowser = await invokeBrowser(adapter, normalServer.url, config, report, 'selfTest.normalBrowser');
  } finally {
    await normalServer.close();
  }
  const normalFailures = normalBrowser.checks.filter(check => check.status === 'FAIL').length;
  let normalFrameStatus = 'MANUAL CHECK';
  let normalFrameCheck = null;
  if (!options.headless) {
    const frameServer = await startServer();
    try {
      const normalProbe = await invokeFrameProbe(adapter, frameServer.url, config, true, report, 'selfTest.normalFrameProbe');
      normalFrameCheck = findExpectedCheck(normalProbe.checks, 'frames') || null;
      normalFrameStatus = normalFrameCheck?.status || 'MANUAL CHECK';
    } finally {
      await frameServer.close();
    }
  }
  const normalCheckResults = NORMAL_BROWSER_CHECKS.map(name => ({ name, check: findExpectedCheck(normalBrowser.checks, name) }));
  const missingNormalChecks = normalCheckResults.filter(result => !result.check).map(result => result.name);
  const nonPassingNormalChecks = normalCheckResults.filter(result => result.check && result.check.status !== 'PASS')
    .map(result => `${result.name}: ${result.check.status}`);
  const normalCaseFails = normalFailures > 0 || normalFrameStatus === 'FAIL';
  const normalCaseComplete = missingNormalChecks.length === 0 && nonPassingNormalChecks.length === 0 &&
    (options.headless || normalFrameStatus === 'PASS');
  addCheck(report, 'selfTest.normalCase', normalCaseFails ? 'FAIL' : normalCaseComplete ? 'PASS' : 'MANUAL CHECK', {
    value: {
      failedChecks: normalFailures,
      checks: normalBrowser.checks.length,
      expectedChecks: NORMAL_BROWSER_CHECKS.length,
      missingChecks: missingNormalChecks,
      nonPassingChecks: nonPassingNormalChecks,
      frameProbeStatus: normalFrameStatus,
    },
    threshold: 'all expected browser checks PASS; headed frame probe PASS when available',
  });

  const fixtureResults = [];
  for (const fixture of manifest) {
    let fixtureStatus = 'MANUAL CHECK';
    let observedStatus = 'MANUAL CHECK';
    let reason;
    let finding = null;
    const original = fs.readFileSync(path.join(ROOT, fixture.file), 'utf8');
    if (countText(original, fixture.find) !== 1) {
      reason = 'production source anchor was not unique at overlay time';
      report.setupErrors.push(`${fixture.id}: ${reason}`);
    } else {
      const changed = original.replace(fixture.find, fixture.replace);
      const overlay = new Map([[fixture.file, changed]]);
      let server;
      try {
        server = await startServer(overlay);
        let measured;
        if (fixture.expect === 'frames') {
          if (options.headless) {
            reason = 'headless frame measurements are not representative';
          } else {
            measured = await invokeFrameProbe(adapter, server.url, config, true, report, `selfTest.fixture.${fixture.id}`, false);
          }
        } else {
          measured = await invokeBrowser(adapter, server.url, config, report, `selfTest.fixture.${fixture.id}`, false);
        }
        const found = measured ? findExpectedCheck(measured.checks, fixture.expect) : null;
        if (found) {
          observedStatus = found.status;
          finding = safeValue(found);
          if (fixture.expect === 'frames') {
            const assessment = assessFrameCollapse(found, normalFrameCheck, normalFrameStatus, config, measured.raw?.environment);
            fixtureStatus = assessment.detected ? 'PASS' : found.status === 'MANUAL CHECK' ? 'MANUAL CHECK' : 'FAIL';
            reason = assessment.reason;
          } else if (fixture.expect === 'sound-cues') {
            const metrics = found.metrics || {};
            const confirmedMissingCue = found.status === 'FAIL'
              && metrics.confirmedMissingCue === true
              && metrics.phase === 'playing'
              && metrics.audioContextHookProof?.confirmed === true
              && Number.isSafeInteger(metrics.capturedOscillators)
              && typeof metrics.reason === 'string'
              && metrics.reason.length > 0;
            if (confirmedMissingCue) fixtureStatus = 'PASS';
            else if (found.status === 'PASS') fixtureStatus = 'FAIL';
            else {
              fixtureStatus = 'MANUAL CHECK';
              reason = 'Cue-missing fixture was not credited without a timed-out measurement, still-playing phase, observed oscillator count, reason, and verified zero-gain AudioContext hook.';
            }
          } else {
            fixtureStatus = found.status === 'FAIL' ? 'PASS' : found.status === 'PASS' ? 'FAIL' : 'MANUAL CHECK';
          }
        } else if (!reason) {
          reason = 'expected real check was missing; fixture label is not detection';
          report.setupErrors.push(`${fixture.id}: ${reason}`);
        }
      } catch (error) {
        reason = String(error.message).slice(0, 300);
        report.setupErrors.push(`${fixture.id}: ${reason}`);
      } finally {
        if (server) await server.close();
      }
    }
    const entry = {
      id: fixture.id,
      expect: fixture.expect,
      status: fixtureStatus,
      observedCheckStatus: observedStatus,
      ...(finding ? { finding } : {}),
      ...(reason ? { reason } : {}),
      ...(fixture.expect === 'frames' ? { normalFrameStatus, absoluteThresholdStatus: observedStatus } : {}),
    };
    fixtureResults.push(entry);
    addCheck(report, `selfTest.fixture.${fixture.id}`, fixtureStatus, {
      observedCheckStatus: observedStatus,
      ...(finding ? { finding } : {}),
      ...(reason ? { reason } : {}),
    });
  }
  report.selfTest = {
    fixtures: fixtureResults,
    normalBrowserFailCount: normalFailures,
    normalFrameProbeStatus: normalFrameStatus,
    ...(normalFrameCheck ? { normalFrameProbe: safeValue(normalFrameCheck) } : {}),
  };
}

/** @typedef {{n: number, p95: number, p99: number}} FrameSegment */
/** @typedef {{status: string, metrics?: {before30s?: FrameSegment, after30s?: FrameSegment, focusFailures?: number, foregroundSamples?: number}}} FrameCheck */

/**
 * @param {FrameCheck} fixtureCheck
 * @param {FrameCheck | null | undefined} normalCheck
 * @param {string} normalStatus
 * @param {{minimumSamples?: {frame?: number}, gates?: {frameMinSamples?: number}}} config
 * @param {{errors?: unknown[], crashes?: number, failure?: unknown}} [environment]
 */
function assessFrameCollapse(fixtureCheck, normalCheck, normalStatus, config, environment = {}) {
  const minimumSamples = Number.isInteger(config.minimumSamples?.frame) && config.minimumSamples.frame > 0
    ? config.minimumSamples.frame
    : Number.isInteger(config.gates?.frameMinSamples) && config.gates.frameMinSamples > 0
      ? config.gates.frameMinSamples : 60;
  const before = fixtureCheck.metrics?.before30s;
  const after = fixtureCheck.metrics?.after30s;
  const normalAfter = normalCheck?.metrics?.after30s;
  /**
   * @param {FrameSegment | undefined} segment
   * @returns {segment is FrameSegment}
   */
  const populated = segment => Boolean(segment && Number.isFinite(segment.n) && segment.n >= minimumSamples &&
    Number.isFinite(segment.p95) && Number.isFinite(segment.p99));
  if (fixtureCheck.status !== 'FAIL') {
    return { detected: false, reason: `Targeted frame check was ${fixtureCheck.status}, not FAIL.` };
  }
  if ((environment.errors?.length || 0) > 0 || (environment.crashes || 0) > 0 || environment.failure) {
    return { detected: false, reason: 'Targeted frame check also reported a runtime error or crash; this is not counted as a frame-collapse detection.' };
  }
  if (normalStatus !== 'PASS' || !populated(normalAfter)) {
    return { detected: false, reason: `Normal headed frame baseline was ${normalStatus}; a populated passing post-30s baseline is required.` };
  }
  if (!populated(before) || !populated(after) || fixtureCheck.metrics?.focusFailures !== 0 ||
      !(fixtureCheck.metrics?.foregroundSamples > 0)) {
    return { detected: false, reason: `Targeted foreground check lacks populated pre/post frame samples (minimum ${minimumSamples} each) or foreground evidence.` };
  }
  if (!(after.p95 > before.p95 && after.p95 > normalAfter.p95)) {
    return {
      detected: false,
      reason: `No targeted post-30s p95 degradation: pre30 ${before.p95} ms, fixture post30 ${after.p95} ms, normal post30 ${normalAfter.p95} ms.`,
    };
  }
  return {
    detected: true,
    reason: `Detected targeted foreground degradation: post-30s p95 ${after.p95} ms exceeds pre-30s ${before.p95} ms and normal post-30s ${normalAfter.p95} ms.`,
  };
}

function escapeHtml(text) {
  return safeText(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function mdCell(value, limit = 240) {
  return safeText(value, limit).replace(/[|\r\n]/g, ' ');
}

function markdownEvidence(check, limit = 240) {
  if (!check) return '';
  const parts = [];
  if (check.detail !== undefined) parts.push(String(check.detail));
  if (check.reason !== undefined) parts.push(`Reason: ${typeof check.reason === 'string' ? check.reason : JSON.stringify(check.reason)}`);
  if (check.details !== undefined) parts.push(`Details: ${JSON.stringify(check.details)}`);
  const metrics = check.metrics;
  if (metrics?.before30s && metrics?.after30s) {
    parts.push(`Frame p95/p99 ms: all ${metrics.all?.p95 ?? 'n/a'}/${metrics.all?.p99 ?? 'n/a'} (n=${metrics.all?.n ?? 'n/a'}); pre30 ${metrics.before30s.p95}/${metrics.before30s.p99} (n=${metrics.before30s.n}); post30 ${metrics.after30s.p95}/${metrics.after30s.p99} (n=${metrics.after30s.n}).`);
  } else if (metrics !== undefined) {
    parts.push(`Metrics: ${JSON.stringify(metrics)}`);
  }
  return mdCell(parts.join(' '), limit);
}

function statusCounts(checks) {
  return ['PASS', 'FAIL', 'MANUAL CHECK'].map(status => [status, checks.filter(check => check.status === status).length]);
}

function reportMarkdown(report) {
  const lines = [
    '# Booth check report',
    '',
    `- Generated: ${report.generatedAt}`,
    `- Overall: **${report.overallStatus}**`,
    `- Soak: ${report.options.soak}`,
    `- Display mode: ${report.options.headless ? 'headless' : 'headed'}`,
    '',
    '## Automated check totals',
    '',
    '| Status | Checks |',
    '| --- | ---: |',
    ...statusCounts(report.checks).map(([status, count]) => `| ${status} | ${count} |`),
    '',
    '## Automated checks',
    '',
    '| Check | Status | Detail / numeric evidence |',
    '| --- | --- | --- |',
    ...report.checks.filter(check => !check.name.startsWith('selfTest.fixture.'))
      .map(check => `| ${mdCell(check.name)} | ${check.status} | ${markdownEvidence(check)} |`),
    '',
  ];
  if (report.selfTest) {
    lines.push('## Mutation fixtures', '', '| Fixture | Expected check | Fixture result | Observed check | Finding / evidence |', '| --- | --- | --- | --- | --- |');
    for (const fixture of report.selfTest.fixtures) {
      const evidence = [fixture.reason, markdownEvidence(fixture.finding, 220)].filter(Boolean).join(' ');
      lines.push(`| ${mdCell(fixture.id)} | ${mdCell(fixture.expect)} | ${fixture.status} | ${fixture.observedCheckStatus} | ${mdCell(evidence, 420)} |`);
    }
    lines.push('', `- Normal browser fixture FAIL checks: ${report.selfTest.normalBrowserFailCount}`, `- Normal headed frame probe: ${report.selfTest.normalFrameProbeStatus}`, '');
  }
  lines.push('## Human observations', '', '| Measure | Status | Procedure |', '| --- | --- | --- |');
  for (const [label, key, procedure] of HUMAN_CHECKS) {
    const human = report.humanMeasurements?.[key];
    lines.push(`| ${mdCell(label)} | ${statusOf(human)} | ${mdCell(`Booth-day check: ${human?.procedure || procedure}`)} |`);
  }
  if (report.humanRecord !== null) {
    lines.push('', 'User-provided record (identity-like, contact, secret, and path fields omitted):', '', `<pre>${escapeHtml(JSON.stringify(report.humanRecord, null, 2))}</pre>`, '');
  }
  if (report.setupErrors.length) lines.push('', `- Setup/infrastructure issues: ${report.setupErrors.length}; see JSON report for concise reasons.`);
  return `${lines.join('\n')}\n`;
}

function reportName(date = new Date()) {
  const stamp = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  let candidate = `booth-check-${stamp}`;
  let suffix = 1;
  while (fs.existsSync(path.join(REPORTS, `${candidate}.json`))) candidate = `booth-check-${stamp}-${suffix++}`;
  return candidate;
}

function writeReport(report) {
  fs.mkdirSync(REPORTS, { recursive: true });
  const base = reportName(new Date(report.generatedAt));
  const jsonPath = path.join(REPORTS, `${base}.json`);
  const markdownPath = path.join(REPORTS, `${base}.md`);
  const output = safeReport(report);
  fs.writeFileSync(jsonPath, `${JSON.stringify(output, null, 2)}\n`, { flag: 'wx' });
  fs.writeFileSync(markdownPath, reportMarkdown(output), { flag: 'wx' });
  return { jsonPath, markdownPath };
}

function finalStatus(checks) {
  if (checks.some(check => check.status === 'FAIL')) return 'FAIL';
  if (checks.length && checks.every(check => check.status === 'PASS')) return 'PASS';
  return 'MANUAL CHECK';
}

function printStatuses(report, paths) {
  for (const check of report.checks) console.log(`${statusOf(check)} ${safeText(check.name, 200)}`);
  console.log(`${statusOf({ status: report.overallStatus })} overall`);
  console.log(`PASS JSON report ${path.relative(ROOT, paths.jsonPath)}`);
  console.log(`PASS Markdown report ${path.relative(ROOT, paths.markdownPath)}`);
}

async function main(argv = process.argv.slice(2)) {
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    options: { soak: '10m', soakMs: 600000, headless: false, selfTest: false },
    overallStatus: 'MANUAL CHECK',
    exitCode: 2,
    checks: [],
    measurements: {},
    environment: {},
    selfTest: null,
    humanRecord: null,
    humanMeasurements: Object.fromEntries(HUMAN_CHECKS.map(([, key, procedure]) => [key, { status: 'MANUAL CHECK', procedure }])),
    setupErrors: [],
  };
  let options;
  let config;
  let manifest;
  try {
    options = parseArgs(argv);
    report.options = {
      soak: `${options.soakMs / 60000}m`,
      soakMs: options.soakMs,
      headless: options.headless,
      selfTest: options.selfTest,
    };
    if (options.humanRecordPath) report.humanRecord = readHumanRecord(options.humanRecordPath);
    const loaded = JSON.parse(fs.readFileSync(options.configPath, 'utf8'));
    config = mergeConfig(defaultConfig(), loaded);
    validateConfig(config);
    if (options.selfTest) {
      const fixturePath = path.join(__dirname, 'fixtures', 'manifest.json');
      manifest = validateManifest(JSON.parse(fs.readFileSync(fixturePath, 'utf8')));
    }
  } catch (error) {
    report.setupErrors.push(safeText(error.message, 500));
    addCheck(report, 'setup.input', 'MANUAL CHECK', { reason: String(error.message).slice(0, 300) });
  }

  if (options && !report.setupErrors.length) {
    const adapter = await loadAdapters(report);
    if (adapter) {
      let server;
      try {
        server = await startServer();
        try {
          adapter.browser = await adapter.chromium.launch({ channel: 'chrome', headless: options.headless, args: ['--mute-audio'] });
        } catch (error) {
          addCheck(report, 'setup.chrome', 'MANUAL CHECK', { reason: `Installed Chrome launch failed: ${String(error.message).slice(0, 300)}` });
          report.setupErrors.push(`Installed Chrome launch failed: ${String(error.message).slice(0, 300)}`);
        }
        if (adapter.browser) {
          await invokeBrowser(adapter, server.url, config, report, 'browser');
          await invokeRuntime(adapter, server.url, config, options, report);
          if (options.selfTest && manifest) await runSelfTests(adapter, config, manifest, options, report);
        }
      } catch (error) {
        addCheck(report, 'setup.server', 'MANUAL CHECK', { reason: String(error.message).slice(0, 300) });
        report.setupErrors.push(`Local loopback server failed: ${String(error.message).slice(0, 300)}`);
      } finally {
        if (adapter.browser) await adapter.browser.close().catch(() => {});
        if (server) await server.close();
      }
    }
  }

  if (!report.setupErrors.length || options) {
    runBots(report, config || defaultConfig());
    runNoise(report, config || defaultConfig());
  }
  for (const [, key, procedure] of HUMAN_CHECKS) {
    addCheck(report, `human.${key}`, 'MANUAL CHECK', { reason: `Booth-day check: ${procedure}`, procedure });
  }
  report.overallStatus = finalStatus(report.checks);
  report.exitCode = report.setupErrors.length ? 2 : report.checks.some(check => check.status === 'FAIL') ? 1 : 0;
  try {
    const paths = writeReport(report);
    printStatuses(report, paths);
  } catch (error) {
    console.log('MANUAL CHECK report.write');
    report.setupErrors.push(`Unable to write reports: ${safeText(error.message, 300)}`);
    report.exitCode = 2;
  }
  process.exitCode = report.exitCode;
  return report;
}

if (require.main === module) main().catch(error => {
  console.log(`MANUAL CHECK setup.fatal ${safeText(error.message, 300)}`);
  process.exitCode = 2;
});

module.exports = {
  main,
  parseArgs,
  parseDuration,
  startServer,
  validateManifest,
  defaultConfig,
  normalizeChecks,
  readHumanRecord,
  safeValue,
  assessFrameCollapse,
  reportMarkdown,
};