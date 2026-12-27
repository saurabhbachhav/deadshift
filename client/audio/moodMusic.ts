// Upbeat procedural music: chill lobby loop, energetic mission loop, win / lose stings.
// Everything is synthesised with Web Audio. Optional licensed overrides live in public/music/ (see README there).

import { audio, getMasterVolume, isMuted } from "./bus";

export type LoopKind = "lobby" | "mission";
export type StingKind = "win" | "lose";

const FILES: Record<LoopKind | StingKind, string> = {
  lobby: "/music/lobby.mp3",
  mission: "/music/mission.mp3",
  win: "/music/win.mp3",
  lose: "/music/lose.mp3",
};

const LEVEL: Record<LoopKind, number> = { lobby: 0.4, mission: 0.46 };
const STING_LEVEL = 0.55;

const probes = new Map<string, Promise<boolean>>();

/** Only use an override when the file is really there; a 404 falls back to the synth. */
function fileExists(url: string): Promise<boolean> {
  let p = probes.get(url);
  if (!p) {
    p = fetch(url, { method: "HEAD" })
      .then((r) => r.ok && (r.headers.get("content-type") ?? "").startsWith("audio"))
      .catch(() => false);
    probes.set(url, p);
  }
  return p;
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function seeded(s: number) {
  let x = (s * 2654435761) >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

interface Song {
  bpm: number;
  /** 0 = straight 16ths, ~0.2 = lazy lo-fi swing. */
  swing: number;
  /** One chord (MIDI notes) per bar. */
  chords: number[][];
  bassRoots: number[];
  kick: number[];
  snare: number[];
  hat: number[];
  bass: (step: number, bar: number) => number | null;
  lead: (step: number, bar: number, chord: number[]) => number | null;
  pad: "warm" | "stab";
  leadWave: OscillatorType;
}

const LOBBY_SCALE = [65, 67, 69, 72, 74, 77]; // F major pentatonic

const LOBBY: Song = {
  bpm: 80,
  swing: 0.2,
  // Fmaj7 – Dm7 – Gm7 – C7: warm, a little nostalgic, resolves happily.
  chords: [[53, 57, 60, 64], [50, 53, 57, 60], [55, 58, 62, 65], [48, 52, 55, 58]],
  bassRoots: [41, 38, 43, 36],
  kick: [1, 0, 0, 0, 0, 0, 0, 0.45, 0, 0, 0.8, 0, 0, 0, 0, 0],
  snare: [0, 0, 0, 0, 0.55, 0, 0, 0, 0, 0, 0, 0, 0.55, 0, 0, 0.15],
  hat: [0.35, 0, 0.2, 0, 0.35, 0, 0.2, 0, 0.35, 0, 0.2, 0, 0.35, 0, 0.2, 0.12],
  bass: (step) => (step === 0 ? 0 : step === 10 ? 0 : step === 14 ? 7 : null),
  lead: (step, bar) => {
    if (![0, 3, 6, 8, 11, 14].includes(step)) return null;
    const rng = seeded((bar % 8) * 31 + step);
    if (rng() > 0.48) return null;
    return LOBBY_SCALE[Math.floor(rng() * LOBBY_SCALE.length)];
  },
  pad: "warm",
  leadWave: "triangle",
};

const ARP = [0, 1, 2, 1, 2, 3, 2, 1];

const MISSION: Song = {
  bpm: 138,
  swing: 0,
  // C – G – Am – F: the classic bright, driving progression.
  chords: [[60, 64, 67, 72], [59, 62, 67, 71], [57, 60, 64, 69], [57, 60, 65, 69]],
  bassRoots: [36, 43, 45, 41],
  kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0.5, 0],
  snare: [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0],
  hat: [0.25, 0.15, 0.5, 0.15, 0.25, 0.15, 0.5, 0.15, 0.25, 0.15, 0.5, 0.15, 0.25, 0.15, 0.5, 0.2],
  bass: (step) => (step % 2 === 0 ? (step % 4 === 2 ? 12 : 0) : null),
  lead: (step, bar, chord) => {
    if (step % 2 !== 0) return null;
    // Rest for one bar in four so the riff breathes.
    if (bar % 4 === 3 && step >= 8) return null;
    return chord[ARP[(step / 2) % ARP.length] % chord.length] + 12;
  },
  pad: "stab",
  leadWave: "square",
};

const SONGS: Record<LoopKind, Song> = { lobby: LOBBY, mission: MISSION };

/** One looping piece of music with its own gain, so two can crossfade. */
export class MusicLoop {
  private root: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private el: HTMLAudioElement | null = null;
  private elSrc: MediaElementAudioSourceNode | null = null;
  private stopped = false;
  private step = 0;
  private nextAt = 0;

  constructor(readonly kind: LoopKind) {}

  /** Fades in over `fade` seconds, after an optional `delay` (used to let a sting finish first). */
  start(fade = 1.5, delay = 0) {
    const { ctx, out } = audio();
    const duckGain = ctx.createGain();
    const root = ctx.createGain();
    root.gain.value = 0;
    root.connect(duckGain).connect(out);
    this.root = root;
    this.duckGain = duckGain;
    const t0 = ctx.currentTime + delay;
    root.gain.setValueAtTime(0, t0);
    root.gain.linearRampToValueAtTime(this.level(), t0 + fade);
    void fileExists(FILES[this.kind]).then((has) => {
      if (this.stopped || !this.root) return;
      if (has) this.startFile(ctx, this.root, delay);
      else this.startSynth(ctx, this.root, delay);
    });
  }

  refreshVolume() {
    if (!this.root || this.stopped) return;
    const { ctx } = audio();
    const g = this.root.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(this.level(), ctx.currentTime + 0.15);
  }

  duck(ms: number, depth = 0.4) {
    if (!this.duckGain) return;
    const { ctx } = audio();
    const g = this.duckGain.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(Math.max(1 - depth, g.value), ctx.currentTime);
    g.linearRampToValueAtTime(1 - depth, ctx.currentTime + 0.03);
    g.setTargetAtTime(1, ctx.currentTime + ms / 1000, 0.3);
  }

  /** Fades out, then frees everything. `fade` 0 stops at once. */
  stop(fade = 1.5) {
    if (this.stopped) return;
    this.stopped = true;
    const root = this.root;
    const finish = () => {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      if (this.el) {
        this.el.pause();
        this.el.src = "";
      }
      this.elSrc?.disconnect();
      root?.disconnect();
      this.duckGain?.disconnect();
      this.el = null;
      this.elSrc = this.root = this.duckGain = null;
    };
    if (!root || fade <= 0) return finish();
    try {
      const { ctx } = audio();
      root.gain.cancelScheduledValues(ctx.currentTime);
      root.gain.setValueAtTime(root.gain.value, ctx.currentTime);
      root.gain.linearRampToValueAtTime(0, ctx.currentTime + fade);
    } catch {
      return finish();
    }
    setTimeout(finish, fade * 1000 + 100);
  }

  private level() {
    return isMuted() ? 0 : LEVEL[this.kind] * getMasterVolume();
  }

  private startFile(ctx: AudioContext, root: GainNode, delay: number) {
    const el = new Audio(FILES[this.kind]);
    el.loop = true;
    el.preload = "auto";
    const src = ctx.createMediaElementSource(el);
    src.connect(root);
    this.el = el;
    this.elSrc = src;
    setTimeout(() => {
      if (!this.stopped) void el.play().catch(() => {});
    }, delay * 1000);
  }

  private startSynth(ctx: AudioContext, root: GainNode, delay: number) {
    const song = SONGS[this.kind];
    const noise = audio().noise;
    const stepDur = 60 / song.bpm / 4;
    this.nextAt = ctx.currentTime + delay + 0.05;
    this.step = 0;
    const tick = () => {
      if (this.stopped) return;
      while (this.nextAt < ctx.currentTime + 0.25) {
        this.scheduleStep(ctx, root, noise, song, this.step, this.nextAt);
        const swingOffset = this.step % 2 === 0 ? song.swing : -song.swing;
        this.nextAt += stepDur * (1 + swingOffset);
        this.step++;
      }
    };
    tick();
    this.timer = setInterval(tick, 60);
  }

  private scheduleStep(ctx: AudioContext, out: GainNode, noise: AudioBuffer, song: Song, n: number, t: number) {
    const step = n % 16;
    const bar = Math.floor(n / 16);
    const ci = bar % song.chords.length;
    const chord = song.chords[ci];
    const beat = 60 / song.bpm;
    if (song.kick[step]) kick(ctx, out, t, song.kick[step]);
    if (song.snare[step]) snare(ctx, out, noise, t, song.snare[step], song.pad === "warm");
    if (song.hat[step]) hat(ctx, out, noise, t, song.hat[step]);
    // Mission fill: snare roll into every fourth bar.
    if (song.pad === "stab" && bar % 4 === 3 && step >= 13) snare(ctx, out, noise, t, 0.5, false);
    const b = song.bass(step, bar);
    if (b !== null) bass(ctx, out, hz(song.bassRoots[ci] + b), t, song.pad === "warm" ? beat * 1.4 : beat * 0.45, song.pad === "warm");
    if (song.pad === "warm" && step === 0) pad(ctx, out, chord, t, beat * 4);
    if (song.pad === "stab" && (step === 0 || step === 6 || step === 10)) stab(ctx, out, chord, t, beat * 0.35);
    const l = song.lead(step, bar, chord);
    if (l !== null) lead(ctx, out, hz(l), t, song.leadWave, song.pad === "warm" ? 0.07 : 0.035, song.pad === "warm" ? 1.1 : 0.16);
  }
}

// ---- Instruments ----

function env(ctx: AudioContext, t: number, peak: number, attack: number, decay: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
}

function kick(ctx: AudioContext, out: AudioNode, t: number, v: number) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const g = env(ctx, t, 0.55 * v, 0.004, 0.28);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.35);
}

function snare(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, v: number, soft: boolean) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = soft ? 1500 : 2200;
  f.Q.value = soft ? 0.9 : 0.6;
  const g = env(ctx, t, (soft ? 0.16 : 0.26) * v, 0.002, soft ? 0.14 : 0.18);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 1.5);
  s.stop(t + 0.25);
}

function hat(ctx: AudioContext, out: AudioNode, noise: AudioBuffer, t: number, v: number) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = 7500;
  const g = env(ctx, t, 0.08 * v, 0.001, v > 0.4 ? 0.12 : 0.04);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 1.5);
  s.stop(t + 0.15);
}

function bass(ctx: AudioContext, out: AudioNode, freq: number, t: number, len: number, warm: boolean) {
  const o = ctx.createOscillator();
  o.type = warm ? "triangle" : "sawtooth";
  o.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(warm ? 500 : 1100, t);
  f.frequency.exponentialRampToValueAtTime(warm ? 260 : 320, t + len);
  const g = env(ctx, t, warm ? 0.22 : 0.16, 0.01, len);
  o.connect(f).connect(g).connect(out);
  o.start(t);
  o.stop(t + len + 0.05);
}

function pad(ctx: AudioContext, out: AudioNode, chord: number[], t: number, len: number) {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 1150;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.05, t + 0.35);
  g.gain.setValueAtTime(0.05, t + len - 0.4);
  g.gain.linearRampToValueAtTime(0.0001, t + len + 0.2);
  f.connect(g).connect(out);
  for (const [i, m] of chord.entries()) {
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = hz(m);
    o.detune.value = i % 2 ? 7 : -7;
    o.connect(f);
    o.start(t);
    o.stop(t + len + 0.3);
  }
}

function stab(ctx: AudioContext, out: AudioNode, chord: number[], t: number, len: number) {
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(2600, t);
  f.frequency.exponentialRampToValueAtTime(700, t + len);
  const g = env(ctx, t, 0.045, 0.005, len);
  f.connect(g).connect(out);
  for (const m of chord) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = hz(m);
    o.connect(f);
    o.start(t);
    o.stop(t + len + 0.05);
  }
}

function lead(ctx: AudioContext, out: AudioNode, freq: number, t: number, wave: OscillatorType, vol: number, len: number) {
  const o = ctx.createOscillator();
  o.type = wave;
  o.frequency.value = freq;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = wave === "square" ? 2400 : 3200;
  const g = env(ctx, t, vol, 0.008, len);
  o.connect(f).connect(g).connect(out);
  o.start(t);
  o.stop(t + len + 0.05);
}

// ---- One-shots ----

function stingSynth(kind: StingKind, ctx: AudioContext, out: GainNode) {
  const t = ctx.currentTime + 0.05;
  if (kind === "win") {
    // Ta-da: quick rising arpeggio into a held major chord with a cymbal swell.
    [60, 64, 67, 72].forEach((m, i) => lead(ctx, out, hz(m), t + i * 0.11, "square", 0.08, 0.2));
    const hold = t + 0.46;
    for (const m of [60, 64, 67, 72, 76]) lead(ctx, out, hz(m), hold, "triangle", 0.07, 1.8);
    for (const m of [72, 76, 79]) lead(ctx, out, hz(m), hold, "square", 0.03, 1.2);
    kick(ctx, out, hold, 1);
    const { noise } = audio();
    const s = ctx.createBufferSource();
    s.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = 5000;
    const g = env(ctx, hold, 0.12, 0.01, 1.6);
    s.connect(f).connect(g).connect(out);
    s.start(hold);
    s.stop(hold + 1.8);
    return;
  }
  // "Aww": a sad-trombone wah-wah-wah-waaah, soft and a bit silly.
  [67, 66, 65, 64].forEach((m, i) => {
    const at = t + i * 0.42;
    const len = i === 3 ? 1.3 : 0.38;
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(hz(m) * 1.02, at);
    o.frequency.linearRampToValueAtTime(hz(m) * 0.985, at + len);
    if (i === 3) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.5;
      const depth = ctx.createGain();
      depth.gain.value = hz(m) * 0.012;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(at + 0.3);
      lfo.stop(at + len);
    }
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 900;
    const g = env(ctx, at, 0.11, 0.04, len);
    o.connect(f).connect(g).connect(out);
    o.start(at);
    o.stop(at + len + 0.05);
  });
}

/** Plays a win / lose sting once through the music level. Returns roughly how long it lasts, in seconds. */
export function playSting(kind: StingKind): number {
  if (isMuted()) return 0;
  const { ctx, out } = audio();
  const g = ctx.createGain();
  g.gain.value = STING_LEVEL * getMasterVolume();
  g.connect(out);
  setTimeout(() => g.disconnect(), 8000);
  void fileExists(FILES[kind]).then((has) => {
    if (!has) return stingSynth(kind, ctx, g);
    const el = new Audio(FILES[kind]);
    ctx.createMediaElementSource(el).connect(g);
    void el.play().catch(() => {});
  });
  return kind === "win" ? 2.4 : 2.2;
}

/** Short happy arpeggio for Fun-mode objective pickups. Treated as a sound effect, not music. */
export function playCheer() {
  if (isMuted()) return;
  const { ctx, out } = audio();
  const t = ctx.currentTime + 0.02;
  const g = ctx.createGain();
  g.gain.value = 0.7 * getMasterVolume();
  g.connect(out);
  [72, 76, 79, 84].forEach((m, i) => lead(ctx, g, hz(m), t + i * 0.07, "square", 0.06, 0.22));
  lead(ctx, g, hz(88), t + 0.3, "triangle", 0.05, 0.5);
  setTimeout(() => g.disconnect(), 1500);
}
