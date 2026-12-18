'use strict';

const { createHash } = require('node:crypto');

const rate = 24000;
const frames = 4800;
const reps = 64;
const snrs = [12, 6, 0];
const labels = ['left-target', 'left-decoy', 'center-target', 'center-decoy', 'right-target', 'right-decoy'];
const sum = values => values.reduce((total, value) => total + value, 0);
const hash = value => createHash('sha256').update(value).digest('hex');
const matrix = size => Array.from({ length: size }, () => Array(size).fill(0));

function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function crowd(seed) {
  const next = random(seed);
  const pcm = [new Float64Array(frames), new Float64Array(frames)];
  for (let voiceIndex = 0; voiceIndex < 8; voiceIndex += 1) {
    const frequency = 90 + 160 * next();
    const pan = next() * Math.PI / 2;
    const phase = 2 * Math.PI * next();
    const flutter = 2 + 5 * next();
    const left = Math.cos(pan);
    const right = Math.sin(pan);
    for (let index = 0; index < frames; index += 1) {
      const time = index / rate;
      const phaseAtTime = phase + 2 * Math.PI * frequency * time + 0.8 * Math.sin(phase + 2 * Math.PI * flutter * time);
      const amplitude = 0.55 + 0.45 * Math.sin(phase + 2 * Math.PI * flutter * time);
      const voice = amplitude * (Math.sin(phaseAtTime) + 0.65 * Math.sin(2 * phaseAtTime) + 0.48 * Math.sin(3 * phaseAtTime)
        + 0.33 * Math.sin(5 * phaseAtTime) + 0.18 * Math.sin(8 * phaseAtTime));
      pcm[0][index] += left * voice;
      pcm[1][index] += right * voice;
    }
  }
  for (const channel of pcm) {
    let low = 0;
    for (let index = 0; index < frames; index += 1) {
      low = 0.78 * low + 0.22 * (2 * next() - 1);
      channel[index] += 1.5 * low;
    }
  }
  return pcm;
}

function energy(pcm, start, end) {
  let total = 0;
  for (const channel of pcm) for (let index = start; index < end; index += 1) total += channel[index] * channel[index];
  return total;
}

// Phase-aligned, locally rendered template classifier; no class/stage metadata from measured clips.
function createTemplateClassifier(rendered) {
  const start = Math.round(0.012 * rate);
  const end = Math.min(frames, start + Math.round(0.166 * rate));
  const templates = rendered.map((pcm) => {
    const weight = Math.sqrt(energy(pcm, start, end));
    if (!(weight > 0)) throw new Error('Silent deterministic cue template');
    return pcm.map((channel) => Float32Array.from(channel.slice(start, end), (v) => v / weight));
  });
  return (pcm) => {
    let best = -Infinity;
    let winner = -1;
    for (let id = 0; id < templates.length; id += 1) {
      let dot = 0;
      for (let ch = 0; ch < 2; ch += 1) {
        const ref = templates[id][ch];
        for (let k = 0; k < ref.length; k += 1) dot += pcm[ch][start + k] * ref[k];
      }
      if (dot > best) { best = dot; winner = id; }
    }
    return Math.floor(winner / 2);
  };
}

/**
 * @param {Array<ArrayLike<number>>} channels
 * @returns {Float32Array[]}
 */
function asPlanarFloat32(channels) {
  return channels.map(channel => Float32Array.from(channel));
}

function runNoise(rendered, sourceSha256, chromeVersion, cleanReference = rendered) {
  if (rendered.length !== labels.length * 2) throw new Error('Expected six labels, each with preview and judgement renders');
  if (cleanReference.length !== rendered.length) throw new Error('Reference and rendered cue counts differ');
  const results = snrs.map(snrDb => ({ snrDb, joint: matrix(6), lane: matrix(3), decoy: matrix(2), maxSnrErrorDb: 0 }));
  const scenes = Array.from({ length: reps }, (_, replicate) => crowd(0x4d330000 + replicate));
  const cleanHashes = [], cleanMismatches = [];
  const classify = createTemplateClassifier(cleanReference);
  rendered.forEach((channels, index) => {
    const clip = asPlanarFloat32(channels);
    const id = Math.floor(index / 2);
    const judgement = Boolean(index % 2);
    const start = Math.round(0.012 * rate);
    const end = start + Math.round((judgement ? 0.16 : 0.10) * rate);
    const signalEnergy = energy(cleanReference[index], start, end);
    if (!(signalEnergy > 0)) throw new Error(`Silent reference: ${labels[id]} ${judgement ? 'judgement' : 'preview'}`);
    if (classify(clip) !== id) {
      if (cleanReference === rendered) throw new Error(`Clean cue classification failed for ${labels[id]} ${judgement ? 'judgement' : 'preview'}`);
      cleanMismatches.push({ label: labels[id], stage: judgement ? 'judgement' : 'preview' });
    }
    cleanHashes.push(hash(Buffer.concat(clip.map(channel => new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength)))));
    for (let replicate = 0; replicate < reps; replicate += 1) {
      const noise = scenes[replicate];
      for (const row of results) {
        const scale = Math.sqrt(signalEnergy / energy(noise, start, end)) * 10 ** (-row.snrDb / 20);
        const mixed = clip.map((channel, channelIndex) => channel.map((value, sample) => value + scale * noise[channelIndex][sample]));
        const residual = mixed.map((channel, channelIndex) => channel.map((value, sample) => value - clip[channelIndex][sample]));
        const measured = 10 * Math.log10(signalEnergy / energy(residual, start, end));
        row.maxSnrErrorDb = Math.max(row.maxSnrErrorDb, Math.abs(measured - row.snrDb));
        const output = classify(mixed);
        row.joint[id][output] += 1;
        row.lane[id >> 1][output >> 1] += 1;
        row.decoy[id % 2][output % 2] += 1;
      }
    }
  });
  const diagonal = confusion => sum(confusion.map((row, index) => row[index]));
  for (const row of results) {
    row.trials = rendered.length * reps;
    for (const name of ['joint', 'lane', 'decoy']) row[`${name}Accuracy`] = diagonal(row[name]) / row.trials;
    row.maxSnrErrorDb = Number(row.maxSnrErrorDb.toFixed(12));
    if (row.joint.some(values => sum(values) !== 2 * reps)) throw new Error(`Unexpected joint confusion total at ${row.snrDb} dB`);
  }
  return {
    chrome: chromeVersion,
    sourceSha256,
    mode: 'headless installed Chrome --mute-audio; isolated native OfflineAudioContext renders',
    sampleRate: rate,
    frames,
    labels,
    cueTypes: ['preview', 'judgement'],
    sceneSeeds: { first: '0x4d330000', count: reps },
    cleanHashes,
    ...(cleanReference === rendered ? {} : { cleanMismatches }),
    method: 'Fixed-onset digital stereo classifier: maximum normalized correlation against clean per-build templates at known onset; identical classification method for both builds. Eight synthetic panned harmonic voices plus independent filtered hiss; the same 64 scenes are paired across labels, cue types, and SNRs. SNR is 10 log10(stereo cue energy / added noise energy). No human listening or acoustic measurement. Booth-day check: compare cue separation on the booth headphones.',
    limitations: 'Synthetic digital SNR only; not physical SPL, human recognition, real crowd recordings, continuous-stream onset detection, or device playback.',
    results,
    gate: { snrDb: 6, minJointAccuracy: 0.95, passed: results[1].jointAccuracy >= 0.95 },
  };
}

module.exports = { rate, frames, reps, snrs, labels, crowd, energy, createTemplateClassifier, runNoise };