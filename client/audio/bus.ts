// Shared Web Audio bus: one context, compressor, master volume, voice limiting.

const MAX_VOICES = 28;

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let master: GainNode | null = null;
let active = 0;
let muted = false;
let masterVolume = 0.88;

export interface AudioBus {
  ctx: AudioContext;
  noise: AudioBuffer;
  /** Connect one-shots here; they already route through the master bus. */
  out: GainNode;
}

function refreshGain() {
  if (master) master.gain.value = muted ? 0 : masterVolume;
}

export function audio(): AudioBus {
  if (!ctx || !master || !noise) {
    ctx = new AudioContext();
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    master = ctx.createGain();
    refreshGain();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return { ctx, noise, out: master };
}

export function setMasterVolume(v: number) {
  masterVolume = Math.min(1, Math.max(0, v));
  refreshGain();
}

export function setMuted(m: boolean) {
  muted = m;
  refreshGain();
}

export function getMasterVolume() {
  return masterVolume;
}

export function isMuted() {
  return muted;
}

/** Schedules a short voice. Returns false if muted, capped, or disposed. */
export function voice(seconds: number, build: (ctx: AudioContext, noise: AudioBuffer, out: GainNode) => void): boolean {
  if (muted || active >= MAX_VOICES) return false;
  const bus = audio();
  active++;
  const tail = Math.max(0.05, seconds) * 1000 + 80;
  try {
    build(bus.ctx, bus.noise, bus.out);
  } catch {
    active--;
    return false;
  }
  setTimeout(() => {
    active = Math.max(0, active - 1);
  }, tail);
  return true;
}

export function disposeBus() {
  active = 0;
  void ctx?.close().catch(() => {});
  ctx = null;
  noise = null;
  master = null;
}