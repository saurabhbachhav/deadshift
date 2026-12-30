/** Pre-rendered loop buffers, built once in the AmbientAudio constructor. */

const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

function make(ctx: BaseAudioContext, sec: number): [AudioBuffer, Float32Array] {
  const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
  return [b, b.getChannelData(0)];
}

/** Tilt the end onto the start so coloured noise loops without a click. */
function seamless(d: Float32Array) {
  const n = d.length - 1;
  const step = (d[n] - d[0]) / n;
  for (let i = 0; i <= n; i++) d[i] -= step * i;
}

export function whiteNoise(ctx: BaseAudioContext, sec: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

export function pinkNoise(ctx: BaseAudioContext, sec: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }
  seamless(d);
  return b;
}

export function brownNoise(ctx: BaseAudioContext, sec: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.5;
  }
  seamless(d);
  return b;
}

/** Writes `count` events at random offsets; writes wrap so the loop stays seamless. */
function scatter(d: Float32Array, count: number, write: (start: number) => void) {
  for (let e = 0; e < count; e++) write(Math.floor(Math.random() * d.length));
}

/** Rain patter: tiny damped pings. */
export function droplets(ctx: BaseAudioContext, sec: number, perSec: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  const sr = ctx.sampleRate;
  const n = d.length;
  scatter(d, perSec * sec, (i0) => {
    const w = (TAU * rnd(2000, 7000)) / sr;
    const tau = rnd(0.0015, 0.004) * sr;
    const a = Math.random() ** 2 * 0.8;
    for (let k = 0; k < tau * 6; k++) d[(i0 + k) % n] += a * Math.exp(-k / tau) * Math.sin(w * k);
  });
  return b;
}

/** Impulses for the cab roof; heavy-tailed amplitudes give the odd fat drop. */
export function roofHits(ctx: BaseAudioContext, sec: number, perSec: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  const sr = ctx.sampleRate;
  const n = d.length;
  scatter(d, perSec * sec, (i0) => {
    const tau = rnd(0.002, 0.008) * sr;
    const a = 0.15 + 0.85 * Math.random() ** 3;
    for (let k = 0; k < tau * 6; k++) d[(i0 + k) % n] += a * Math.exp(-k / tau) * (Math.random() * 2 - 1);
  });
  return b;
}

/** River gurgle: rising-pitch bubble pings. */
export function bubbles(ctx: BaseAudioContext, sec: number, perSec: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  const sr = ctx.sampleRate;
  const n = d.length;
  scatter(d, perSec * sec, (i0) => {
    const f0 = 350 + Math.random() ** 2 * 1300;
    const len = rnd(0.03, 0.09) * sr;
    const a = rnd(0.15, 0.5);
    let ph = 0;
    for (let k = 0; k < len; k++) {
      ph += (TAU * f0 * (1 + (1.5 * k) / len)) / sr;
      d[(i0 + k) % n] += a * Math.exp((-4 * k) / len) * Math.sin(ph);
    }
  });
  return b;
}

/** One cricket: chirps of three pulses at a steady rhythm. */
export function crickets(ctx: BaseAudioContext): AudioBuffer {
  const period = rnd(0.38, 0.46);
  const [b, d] = make(ctx, period * 6);
  const sr = ctx.sampleRate;
  const n = d.length;
  const w = (TAU * rnd(4300, 4800)) / sr;
  const pulse = 0.014 * sr;
  for (let c = 0; c < 6; c++) {
    const a = rnd(0.35, 0.5);
    const start = Math.floor((c * period + rnd(0, 0.02)) * sr);
    for (let p = 0; p < 3; p++) {
      const i0 = start + Math.floor(p * 0.028 * sr);
      for (let k = 0; k < pulse; k++) d[(i0 + k) % n] += a * Math.sin((Math.PI * k) / pulse) ** 2 * Math.sin(w * k);
    }
  }
  return b;
}

/** A small frog chorus: pulsed nasal croaks with a formant hump. */
export function frogs(ctx: BaseAudioContext, sec: number, count: number): AudioBuffer {
  const [b, d] = make(ctx, sec);
  const sr = ctx.sampleRate;
  const n = d.length;
  const H = 10;
  const wts = new Float32Array(H);
  for (let c = 0; c < count; c++) {
    const f0 = rnd(85, 170);
    const formant = rnd(450, 1100);
    let sum = 0;
    for (let h = 0; h < H; h++) sum += wts[h] = Math.exp(-((((h + 1) * f0 - formant) / 350) ** 2));
    const len = Math.floor(rnd(0.12, 0.35) * sr);
    const rate = rnd(18, 40);
    const a = rnd(0.2, 0.6) / Math.max(sum, 0.01);
    let i0 = Math.floor(Math.random() * n);
    for (let rep = 1 + Math.floor(Math.random() * 3); rep > 0; rep--) {
      for (let k = 0; k < len; k++) {
        const t = k / sr;
        const am = (0.55 + 0.45 * Math.sin(TAU * rate * t)) ** 2 * Math.sin((Math.PI * k) / len);
        let s = 0;
        for (let h = 0; h < H; h++) s += wts[h] * Math.sin(TAU * (h + 1) * f0 * t);
        d[(i0 + k) % n] += a * am * s;
      }
      i0 += len + Math.floor(rnd(0.08, 0.25) * sr);
    }
  }
  return b;
}
