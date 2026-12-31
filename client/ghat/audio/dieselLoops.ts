/** Seamless inline-6 diesel loops, rendered one combustion at a time. No Web Audio, so tests can check the spectrum. */

import { clamp, mulberry32 } from "../core/noise";

/** Crank speeds the loops are rendered at; playback rate covers the gaps so body resonances barely move. */
export const LOOP_RPMS = [650, 1050, 1650, 2500] as const;

const CYLINDERS = 6;
const LOOP_SECONDS = 2.4;
/** Leaves headroom for knock peaks: the saturation stage clamps anything beyond ±1. */
const LOOP_RMS = 0.11;

/** Fixed per-cylinder strength and timing (fraction of a firing gap): the unevenness that makes an old diesel lope. */
const CYLINDER_STRENGTH = [1, 0.8, 1.1, 0.88, 1.16, 0.74];
const CYLINDER_TIMING = [0, 0.035, -0.02, 0.03, -0.035, 0.015];

/** Exhaust, block and panel resonances rung by each combustion: [Hz, decay seconds, level coasting, level pulling]. */
const BODY_MODES = [
  [64, 0.02, 0.36, 0.5],
  [118, 0.014, 0.7, 0.9],
  [205, 0.009, 0.9, 1.1],
  [345, 0.006, 1.05, 1.25],
  [610, 0.0036, 1.1, 1.25],
] as const;

/** Injection knock: the hard metallic edge of a direct-injection diesel. */
const KNOCK_MODES = [
  [1080, 0.0024, 1.1, 1.1],
  [1720, 0.0017, 1.05, 0.95],
  [2650, 0.0011, 0.95, 0.75],
] as const;

export function renderDieselLoop(sampleRate: number, rpm: number, isPulling: boolean): Float32Array<ArrayBuffer> {
  const random = mulberry32(Math.round(rpm) * 2 + (isPulling ? 1 : 0));
  const cycleSamples = (sampleRate * 120) / rpm;
  const cycleCount = Math.max(1, Math.round(LOOP_SECONDS / (120 / rpm)));
  const loop = new Float32Array(Math.round(cycleSamples * cycleCount));
  const firingGap = loop.length / (cycleCount * CYLINDERS);
  // Combustion is least regular at idle and smooths out as the crank speeds up.
  const roughness = clamp(1.25 - rpm / 2600, 0.3, 1);

  const ring = (start: number, hz: number, decaySeconds: number, level: number) => {
    const step = (2 * Math.PI * hz) / sampleRate;
    const decay = Math.exp(-1 / (decaySeconds * sampleRate));
    const coefficient = 2 * decay * Math.cos(step);
    let previous = 0;
    let current = level * decay * Math.sin(step);
    const length = Math.min(loop.length, Math.ceil(decaySeconds * sampleRate * 6));
    for (let i = 1; i < length; i++) {
      loop[(start + i) % loop.length] += current;
      const next = coefficient * current - decay * decay * previous;
      previous = current;
      current = next;
    }
  };

  /** Low-passed noise with an exponential tail: gas rush, or a short tappet tick. */
  const puff = (start: number, decaySeconds: number, level: number, smoothing: number) => {
    const decay = Math.exp(-1 / (decaySeconds * sampleRate));
    const length = Math.min(loop.length, Math.ceil(decaySeconds * sampleRate * 6));
    let envelope = level;
    let filtered = 0;
    for (let i = 0; i < length; i++) {
      filtered += (random() * 2 - 1 - filtered) * smoothing;
      loop[(start + i) % loop.length] += filtered * envelope;
      envelope *= decay;
    }
  };

  for (let firing = 0; firing < cycleCount * CYLINDERS; firing++) {
    const cylinder = firing % CYLINDERS;
    const jitter = (random() - 0.5) * 0.05 * roughness;
    const position = (firing + CYLINDER_TIMING[cylinder] * roughness + jitter + 1) * firingGap;
    const start = Math.round(position) % loop.length;
    const strength = (1 + (CYLINDER_STRENGTH[cylinder] - 1) * roughness) * (1 + (random() - 0.5) * 0.35 * roughness);
    const detune = 1 + (cylinder - 2.5) * 0.012;

    for (const [hz, decaySeconds, coasting, pulling] of BODY_MODES) {
      ring(start, hz * detune, decaySeconds, strength * (isPulling ? pulling : coasting));
    }
    const knock = strength * (0.75 + random() * 0.5);
    for (const [hz, decaySeconds, coasting, pulling] of KNOCK_MODES) {
      ring(start, hz * detune * (0.97 + random() * 0.06), decaySeconds, knock * (isPulling ? pulling : coasting));
    }
    puff(start, 0.007, strength * (isPulling ? 2.4 : 1.2), 0.12);
    // Intake and exhaust tappets close between firings.
    puff(Math.round(position + firingGap * 0.38) % loop.length, 0.0009, 0.6, 0.6);
    puff(Math.round(position + firingGap * 0.71) % loop.length, 0.0009, 0.45, 0.6);
  }

  let sum = 0;
  for (const sample of loop) sum += sample;
  const mean = sum / loop.length;
  let energy = 0;
  for (const sample of loop) energy += (sample - mean) ** 2;
  const scale = LOOP_RMS / Math.sqrt(energy / loop.length);
  for (let i = 0; i < loop.length; i++) loop[i] = (loop[i] - mean) * scale;
  return loop;
}

/** Equal-power crossfade between the two loops either side of `rpm`. */
export function loopWeights(rpm: number): number[] {
  const weights = LOOP_RPMS.map(() => 0);
  const last = LOOP_RPMS.length - 1;
  if (rpm <= LOOP_RPMS[0]) weights[0] = 1;
  else if (rpm >= LOOP_RPMS[last]) weights[last] = 1;
  else {
    const upper = LOOP_RPMS.findIndex((loopRpm) => rpm < loopRpm);
    const blend = (rpm - LOOP_RPMS[upper - 1]) / (LOOP_RPMS[upper] - LOOP_RPMS[upper - 1]);
    weights[upper - 1] = Math.cos((blend * Math.PI) / 2);
    weights[upper] = Math.sin((blend * Math.PI) / 2);
  }
  return weights;
}
