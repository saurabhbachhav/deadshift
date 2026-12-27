/**
 * Melancholic horror-office background bed. Procedural by default; optional local file.
 * Set USE_CUSTOM_BGM true and add public/music/sad-bg.mp3 (see public/music/README.md).
 */

import { audio, getMasterVolume, isMuted } from "./audio/bus";

/** Flip to true after you drop a licensed sad-bg.mp3 in public/music/ */
export const USE_CUSTOM_BGM = false;

export const CUSTOM_BGM_URL = "/music/sad-bg.mp3";
/** Track B — optional second licensed file */
export const USE_CUSTOM_BGM_B = false;
export const CUSTOM_BGM_URL_B = "/music/sad-bg2.mp3";

export type BgmVariant = "a" | "b";

const CYCLE_SEC = 72;
const LOBBY_LEVEL = 0.3;
const PLAY_LEVEL = 0.55;

const MINOR = [220, 246.94, 261.63, 293.66, 329.63, 349.23, 392, 440]; // A minor-ish palette (Hz)

type Mode = "off" | "lobby" | "play";

export class SadAmbientMusic {
  constructor(private readonly variant: BgmVariant = "a") {}

  private mode: Mode = "off";
  private root: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private pads: OscillatorNode[] = [];
  private padFilters: BiquadFilterNode[] = [];
  private stringSrc: AudioBufferSourceNode | null = null;
  private raf = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private cycleTimer: ReturnType<typeof setTimeout> | null = null;
  private duckUntil = 0;
  private customEl: HTMLAudioElement | null = null;
  private customSrc: MediaElementAudioSourceNode | null = null;
  private blurOff = false;
  private disposed = false;
  private onVisibility = () => this.applyBlur();

  private targetLevel() {
    if (this.mode === "off" || isMuted() || this.blurOff) return 0;
    const base = this.mode === "lobby" ? LOBBY_LEVEL : PLAY_LEVEL;
    return base * getMasterVolume();
  }

  private applyBlur() {
    this.blurOff = document.hidden;
    this.fadeTo(this.targetLevel(), 0.4);
  }

  start(mode: "lobby" | "play") {
    if (this.disposed) this.disposed = false;
    this.stopInternal(false);
    this.mode = mode;
    const { ctx, out, noise } = audio();
    const duckGain = ctx.createGain();
    duckGain.gain.value = 1;
    const root = ctx.createGain();
    root.gain.value = 0;
    root.connect(duckGain).connect(out);
    this.duckGain = duckGain;
    this.root = root;

    const useFile = this.variant === "b" ? USE_CUSTOM_BGM_B : USE_CUSTOM_BGM;
    if (useFile) {
      this.startCustom(ctx, root, this.variant === "b" ? CUSTOM_BGM_URL_B : CUSTOM_BGM_URL);
    } else {
      this.startProcedural(ctx, root, noise, this.variant);
    }

    document.addEventListener("visibilitychange", this.onVisibility);
    this.fadeTo(this.targetLevel(), 1.2);
    this.tickDuck();
  }

  setMode(mode: "lobby" | "play") {
    if (this.mode === "off") {
      this.start(mode);
      return;
    }
    this.mode = mode;
    this.fadeTo(this.targetLevel(), 0.8);
  }

  /** Re-apply master volume / mute without changing lobby vs play. */
  refreshVolume() {
    if (this.mode === "off") return;
    this.fadeTo(this.targetLevel(), 0.15);
  }

  duck(ms: number, depth = 0.42) {
    this.duckUntil = performance.now() + ms;
    if (!this.duckGain) return;
    const { ctx } = audio();
    const g = this.duckGain.gain;
    const floor = 1 - depth;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(Math.max(floor, g.value), ctx.currentTime);
    g.linearRampToValueAtTime(floor, ctx.currentTime + 0.028);
  }

  stop() {
    this.stopInternal(true);
  }

  dispose() {
    this.stopInternal(true);
    this.disposed = true;
  }

  /** Crossfade out, then dispose. */
  fadeOutAndDispose(sec: number) {
    this.mode = "off";
    this.fadeTo(0, sec);
    setTimeout(() => this.dispose(), sec * 1000 + 100);
  }

  private stopInternal(clearMode: boolean) {
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (clearMode) this.mode = "off";
    if (this.cycleTimer) clearTimeout(this.cycleTimer);
    this.cycleTimer = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    cancelAnimationFrame(this.raf);

    for (const o of this.pads) {
      try {
        o.stop();
      } catch {
        /* noop */
      }
    }
    this.pads = [];
    for (const f of this.padFilters) f.disconnect();
    this.padFilters = [];
    if (this.stringSrc) {
      try {
        this.stringSrc.stop();
      } catch {
        /* noop */
      }
      this.stringSrc.disconnect();
      this.stringSrc = null;
    }
    if (this.customEl) {
      this.customEl.pause();
      this.customEl.src = "";
      this.customEl = null;
    }
    this.customSrc?.disconnect();
    this.customSrc = null;
    this.root?.disconnect();
    this.duckGain?.disconnect();
    this.root = this.duckGain = null;
  }

  private fadeTo(level: number, sec: number) {
    if (!this.root) return;
    const { ctx } = audio();
    const g = this.root.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(level, ctx.currentTime + sec);
    if (this.customEl) this.customEl.volume = Math.min(1, level * 1.6);
  }

  private tickDuck = () => {
    if (this.disposed || !this.duckGain) return;
    const now = performance.now();
    if (now >= this.duckUntil && this.duckGain.gain.value < 0.98) {
      const { ctx } = audio();
      this.duckGain.gain.cancelScheduledValues(ctx.currentTime);
      this.duckGain.gain.setTargetAtTime(1, ctx.currentTime, 0.35);
    }
    this.raf = requestAnimationFrame(this.tickDuck);
  };

  private startCustom(ctx: AudioContext, root: GainNode, url: string) {
    const el = new Audio(url);
    el.loop = true;
    el.preload = "auto";
    el.volume = 0;
    const src = ctx.createMediaElementSource(el);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 5200;
    src.connect(lp).connect(root);
    void el.play().catch(() => {
      /* autoplay policy — user gesture unlocks via resume */
    });
    this.customEl = el;
    this.customSrc = src;
  }

  private startProcedural(ctx: AudioContext, root: GainNode, noise: AudioBuffer, variant: BgmVariant) {
    const padNotes = variant === "b" ? [82.41, 110, 146.83, 196] : [110, 164.81, 220, 329.63];
    for (let i = 0; i < padNotes.length; i++) {
      const o = ctx.createOscillator();
      o.type = variant === "b" ? (i % 2 === 0 ? "sawtooth" : "triangle") : i % 2 === 0 ? "triangle" : "sine";
      o.frequency.value = padNotes[i];
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 420 + i * 80;
      f.Q.value = 0.4;
      const g = ctx.createGain();
      g.gain.value = variant === "b" ? 0.038 + i * 0.01 : 0.045 + i * 0.008;
      o.connect(f).connect(g).connect(root);
      o.start();
      this.pads.push(o);
      this.padFilters.push(f);
      this.lfoPad(ctx, f.frequency, 300 + i * 40, 0.08 + i * 0.02, 0.25 + i * 0.1);
    }

    const impulse = ctx.createDelay(0.35);
    impulse.delayTime.value = 0.22;
    const fb = ctx.createGain();
    fb.gain.value = 0.18;
    const wet = ctx.createGain();
    wet.gain.value = 0.12;
    impulse.connect(fb).connect(impulse);
    impulse.connect(wet).connect(root);
    this.pads[0]?.connect(impulse);

    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    const sf = ctx.createBiquadFilter();
    sf.type = "lowpass";
    sf.frequency.value = 95;
    const sg = ctx.createGain();
    sg.gain.value = 0.022;
    s.connect(sf).connect(sg).connect(root);
    s.start();
    this.stringSrc = s;

    this.schedulePianoCycle(ctx, root, 0);
  }

  private lfoPad(ctx: AudioContext, param: AudioParam, min: number, depth: number, rate: number) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    const lfoG = ctx.createGain();
    lfoG.gain.value = depth * min;
    lfo.connect(lfoG).connect(param);
    lfo.start();
    this.pads.push(lfo);
  }

  private schedulePianoCycle(ctx: AudioContext, root: GainNode, cycle: number) {
    if (this.disposed || !this.root) return;
    const base = ctx.currentTime + 0.05;
    const pluckTimes = [
      0, 4.2, 8.8, 14, 19.5, 24, 31, 36, 42, 48, 54, 61, 66,
      2.1, 11, 22, 28, 39, 45, 58, 68,
    ];
    const rng = seeded(cycle * 9973 + 42);
    for (const t of pluckTimes) {
      if (t >= CYCLE_SEC) continue;
      const hz = MINOR[Math.floor(rng() * MINOR.length)];
      const when = base + t + rng() * 0.4;
      this.pluck(ctx, root, hz, when, 0.11 + rng() * 0.06);
      if (rng() > 0.55) this.pluck(ctx, root, hz * 1.5, when + 0.08, 0.06);
    }
    const next = setTimeout(() => this.schedulePianoCycle(ctx, root, cycle + 1), CYCLE_SEC * 1000);
    this.timers.push(next);
  }

  private pluck(ctx: AudioContext, root: GainNode, hz: number, when: number, vol: number) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(hz * 2, when);
    o.frequency.exponentialRampToValueAtTime(hz, when + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 2.8);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 2800;
    o.connect(f).connect(g).connect(root);
    o.start(when);
    o.stop(when + 3);
  }
}

function seeded(s: number) {
  let x = s >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}