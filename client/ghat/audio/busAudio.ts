/** Ghat Express — MSRTC Lal Pari–inspired procedural audio (front-engine Ashok Leyland / Tata ST inline‑6). */

import { clamp } from "../core/noise";
import { SPEC } from "../vehicle/busPhysics";
import { AmbientAudio, type AmbientState } from "./ambient";

export interface Volumes { master: number; engine: number; music: number }

export type RoadSurface = "asphalt" | "dirt" | "grass" | "rock";

/** Four-stroke inline‑6 firing rate (Hz) — drives exhaust pulse and layer crossfades. */
export function fireHz(rpm: number): number {
  return (rpm / 60) * 3;
}

/** Normalised layer gains 0..1 for regression tests (no Web Audio required). */
export function msrtcMixLevels(s: {
  rpm: number;
  throttle: number;
  load: number;
  engineBrake: boolean;
  speed: number;
}): { idle: number; mid: number; roar: number; fan: number; exhaust: number; brakeRumble: number } {
  const t = clamp((s.rpm - SPEC.idleRpm) / (SPEC.redRpm - SPEC.idleRpm), 0, 1);
  const idle = clamp(1 - t * 2.2, 0, 1) * (0.45 + s.throttle * 0.2);
  const mid = clamp(1 - Math.abs(t - 0.45) * 2.8, 0, 1) * (0.35 + s.load * 0.45);
  const roar = clamp((t - 0.35) / 0.65, 0, 1) * (0.25 + s.load * 0.75);
  const fan = clamp(s.load * 0.7 + (s.rpm > 1900 ? 0.2 : 0), 0, 1);
  const exhaust = clamp(0.25 + s.throttle * 0.35 + (s.rpm < 900 ? 0.25 : 0), 0, 1);
  const brakeRumble = s.engineBrake ? clamp(0.35 + (s.rpm / SPEC.redRpm) * 0.55, 0, 1) : 0;
  return { idle, mid, roar, fan, exhaust, brakeRumble };
}

// Bhupali-style major pentatonic on D: Sa Re Ga Pa Dha.
const SA = 293.66;
const SCALE = [0, 2, 4, 7, 9];

interface DieselLayers {
  idle: OscillatorNode;
  idleG: GainNode;
  blockA: OscillatorNode;
  blockB: OscillatorNode;
  blockG: GainNode;
  blockF: BiquadFilterNode;
  clatterF: BiquadFilterNode;
  clatterG: GainNode;
  exhaustF: BiquadFilterNode;
  exhaustG: GainNode;
  fan: OscillatorNode;
  fanG: GainNode;
  brakeF: BiquadFilterNode;
  brakeG: GainNode;
  masterF: BiquadFilterNode;
  out: GainNode;
}

export class BusAudio {
  private ctx: AudioContext;
  private master: GainNode;
  private sfx: GainNode;
  private cabBus: GainNode;
  private extBus: GainNode;
  private musicBus: GainNode;
  private amb: GainNode;
  private reverb: ConvolverNode;
  private noise: AudioBuffer;
  private diesel: DieselLayers;
  private wind: { g: GainNode; f: BiquadFilterNode };
  private ambient: AmbientAudio;
  private tyreSqueal: GainNode;
  private roadAsphalt: { g: GainNode; f: BiquadFilterNode };
  private roadDirt: { g: GainNode; f: BiquadFilterNode };
  private scrape: GainNode;
  private horn: { gains: GainNode; oscs: OscillatorNode[]; lfo: OscillatorNode } | null = null;
  private musicOn = true;
  private musicVol = 0.6;
  private musicTimer: number | null = null;
  private nextNote = 0;
  private phrase: number[] = [];
  private degree = 0;
  private droneNext = 0;
  private droneStep = 0;
  private rainAmt = 0;
  private lastBrake = false;
  private brakeHeld = 0;
  private brakeApply = 0;
  private beepT = 0;
  private cabMix = 0.5;
  private stopped = false;

  constructor(vol: Volumes, musicOn: boolean) {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.006;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = this.gain(1, this.master);
    this.cabBus = this.gain(0.55, this.sfx);
    this.extBus = this.gain(0.72, this.sfx);
    this.amb = this.gain(0.9, this.master);
    this.musicBus = this.gain(1, this.master);

    this.reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 3;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb.buffer = ir;
    this.reverb.connect(this.gain(0.55, this.musicBus));

  // --- Lal Pari inline‑6: deep idle, mechanical clatter, load roar, minimal turbo (fan instead).
    const masterF = ctx.createBiquadFilter();
    masterF.type = "lowpass";
    masterF.Q.value = 0.7;
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClip(3.2);
    masterF.connect(shaper);
    const out = this.gain(0, this.sfx);
    const cabLP = ctx.createBiquadFilter();
    cabLP.type = "lowpass";
    cabLP.frequency.value = 2100;
    cabLP.connect(this.cabBus);
    const extHP = ctx.createBiquadFilter();
    extHP.type = "highpass";
    extHP.frequency.value = 48;
    shaper.connect(cabLP);
    shaper.connect(extHP).connect(this.extBus);
    shaper.connect(out);

    const idle = this.osc("triangle", 28, shaper, 0.55);
    const idleG = this.gain(0.2, shaper);
    idle.connect(idleG);

    const blockA = this.osc("sawtooth", 32, shaper, 0.38);
    const blockB = this.osc("sawtooth", 32.4, shaper, 0.32);
    const blockF = ctx.createBiquadFilter();
    blockF.type = "lowpass";
    blockF.Q.value = 1.2;
    const blockG = this.gain(0.15, blockF);
    blockA.connect(blockG);
    blockB.connect(blockG);
    blockF.connect(shaper);

    const clatterF = ctx.createBiquadFilter();
    clatterF.type = "bandpass";
    clatterF.Q.value = 2.1;
    this.loopNoise(clatterF);
    const clatterG = this.gain(0, shaper);
    clatterF.connect(clatterG);

    const exhaustF = ctx.createBiquadFilter();
    exhaustF.type = "bandpass";
    exhaustF.Q.value = 0.9;
    this.loopNoise(exhaustF);
    const exhaustG = this.gain(0, shaper);
    exhaustF.connect(exhaustG);

    const fan = this.osc("sine", 220, shaper, 1);
    const fanG = this.gain(0, shaper);
    fan.connect(fanG);

    const brakeF = ctx.createBiquadFilter();
    brakeF.type = "bandpass";
    brakeF.frequency.value = 140;
    brakeF.Q.value = 0.65;
    this.loopNoise(brakeF);
    const brakeG = this.gain(0, shaper);
    brakeF.connect(brakeG);

    this.diesel = {
      idle, idleG, blockA, blockB, blockG, blockF, clatterF, clatterG, exhaustF, exhaustG, fan, fanG, brakeF, brakeG, masterF, out,
    };

    this.wind = { f: this.noiseChain("bandpass", 500, 0.6), g: this.gain(0, this.amb) };
    this.wind.f.connect(this.wind.g);
    this.ambient = new AmbientAudio(ctx, this.amb);
    this.tyreSqueal = this.gain(0, this.extBus);
    this.noiseChain("bandpass", 1100, 6).connect(this.tyreSqueal);
    this.roadAsphalt = { f: this.noiseChain("lowpass", 420, 0.5), g: this.gain(0, this.extBus) };
    this.roadAsphalt.f.connect(this.roadAsphalt.g);
    this.roadDirt = { f: this.noiseChain("bandpass", 180, 1.1), g: this.gain(0, this.extBus) };
    this.roadDirt.f.connect(this.roadDirt.g);
    this.scrape = this.gain(0, this.extBus);
    this.noiseChain("bandpass", 2600, 3).connect(this.scrape);

    this.setVolumes(vol);
    this.setMusic(musicOn);
  }

  private gain(v: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  }

  private osc(type: OscillatorType, f: number, to: AudioNode, level: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.connect(this.gain(level, to));
    o.start();
    return o;
  }

  private loopNoise(to: AudioNode) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.connect(to);
    s.start(0, Math.random() * 1.5);
  }

  private noiseChain(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.loopNoise(f);
    return f;
  }

  resume() {
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setVolumes(v: Volumes) {
    const t = this.ctx.currentTime;
    this.musicVol = v.music;
    this.master.gain.setTargetAtTime(v.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(v.engine, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? v.music : 0, t, 0.3);
  }

  setMusic(on: boolean) {
    this.musicOn = on;
    this.musicBus.gain.setTargetAtTime(on ? this.musicVol : 0, this.ctx.currentTime, 0.4);
    if (on && this.musicTimer === null) {
      this.nextNote = this.ctx.currentTime + 0.4;
      this.droneNext = this.ctx.currentTime + 0.1;
      this.musicTimer = window.setInterval(() => this.scheduleMusic(), 120);
    } else if (!on && this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  /** Called every frame with the bus's state. */
  update(o: {
    dt: number;
    rpm: number;
    load: number;
    throttle: number;
    gear: number;
    speed: number;
    slip: number;
    scrape: number;
    brake: boolean;
    reversing: boolean;
    engineBrake: boolean;
    rain: number;
    wet: number;
    day: number;
    paused: boolean;
    interior: boolean;
    surface: RoadSurface;
  }) {
    if (this.stopped) return;
    const t = this.ctx.currentTime;
    const tc = 0.055;
    const live = o.paused ? 0 : 1;
    const mix = msrtcMixLevels({
      rpm: o.rpm,
      throttle: o.throttle,
      load: o.load,
      engineBrake: o.engineBrake,
      speed: o.speed,
    });
    const fire = fireHz(o.rpm);
    const hzIdle = 22 + fire * 0.35;
    const L = this.diesel;

    L.idle.frequency.setTargetAtTime(hzIdle, t, tc);
    L.idleG.gain.setTargetAtTime(mix.idle * (0.55 + o.throttle * 0.25), t, tc);
    L.blockA.frequency.setTargetAtTime(fire, t, tc);
    L.blockB.frequency.setTargetAtTime(fire * 1.007, t, tc);
    L.blockG.gain.setTargetAtTime(mix.mid * 0.45 + mix.roar * 0.35, t, tc);
    L.blockF.frequency.setTargetAtTime(180 + o.rpm * 0.45 + o.load * 600, t, tc);
    L.masterF.frequency.setTargetAtTime(260 + o.rpm * 0.38 + mix.roar * 1200, t, tc);
    L.out.gain.setTargetAtTime(live * (0.14 + mix.mid * 0.12 + mix.roar * 0.22 + o.load * 0.14), t, tc);

    L.clatterF.frequency.setTargetAtTime(90 + fire * 2.8, t, tc);
    L.clatterG.gain.setTargetAtTime(0.03 + mix.mid * 0.09 + o.throttle * 0.06, t, tc);
    L.exhaustF.frequency.setTargetAtTime(Math.max(40, fire * 0.85), t, tc);
    L.exhaustG.gain.setTargetAtTime(mix.exhaust * 0.14 * (0.6 + o.load * 0.5), t, tc);

    L.fan.frequency.setTargetAtTime(160 + o.rpm * 0.12 + o.load * 220, t, 0.12);
    L.fanG.gain.setTargetAtTime(live * mix.fan * 0.05, t, 0.15);
    L.brakeG.gain.setTargetAtTime(live * mix.brakeRumble * 0.16, t, 0.08);
    L.brakeF.frequency.setTargetAtTime(110 + fire * 1.4, t, tc);

    const cabWant = o.interior ? 0.92 : 0.42;
    this.cabMix += (cabWant - this.cabMix) * Math.min(1, o.dt * 5);
    this.cabBus.gain.setTargetAtTime(this.cabMix * live, t, 0.08);
    this.extBus.gain.setTargetAtTime((0.35 + (1 - this.cabMix) * 0.65) * live, t, 0.08);

    const sp = Math.abs(o.speed);
    const wet = clamp(o.wet + o.rain * 0.6, 0, 1);
    const road = clamp(sp / 6, 0, 1) * live;
    const onDirt = o.surface === "dirt" || o.surface === "grass";
    this.roadAsphalt.g.gain.setTargetAtTime(road * (onDirt ? 0.25 : 1) * (0.04 + sp / 90) * (1 - wet * 0.25), t, 0.06);
    this.roadAsphalt.f.frequency.setTargetAtTime(320 + sp * 5, t, 0.1);
    this.roadDirt.g.gain.setTargetAtTime(road * (onDirt ? 0.85 : 0.08) * (0.05 + sp / 55), t, 0.06);
    this.roadDirt.f.frequency.setTargetAtTime(140 + sp * 2.5 + wet * 60, t, 0.1);
    this.tyreSqueal.gain.setTargetAtTime(live * o.slip * Math.min(1, sp / 8) * 0.16, t, 0.05);
    this.scrape.gain.setTargetAtTime(live * o.scrape * 0.22, t, 0.04);

    this.wind.g.gain.setTargetAtTime(live * (0.02 + Math.min(1, sp / 25) * 0.14), t, 0.3);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 22, t, 0.3);

    if (o.brake) {
      this.brakeHeld += o.dt;
      this.brakeApply = Math.min(1, this.brakeApply + o.dt * 2.5);
    } else {
      if (this.lastBrake && this.brakeHeld > 0.45 && !o.paused) this.hiss();
      this.brakeHeld = 0;
      this.brakeApply = Math.max(0, this.brakeApply - o.dt * 3);
    }
    if (this.brakeApply > 0.25 && !o.paused) {
      const pk = 0.02 + this.brakeApply * 0.04;
      this.diesel.clatterG.gain.setTargetAtTime(pk + mix.mid * 0.05, t, 0.04);
    }
    this.lastBrake = o.brake;

    if (o.reversing && !o.paused) {
      this.beepT -= o.dt;
      if (this.beepT <= 0) {
        this.beepT = 0.9;
        this.beep();
      }
    } else this.beepT = 0;

    this.rainAmt = o.rain;
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private burst(dur: number, filter: BiquadFilterType, freq: number, q: number, peak: number, to: GainNode = this.sfx) {
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.gain(0, to);
    s.connect(f).connect(g);
    this.env(g, t, 0.005, peak, dur);
    s.start(t, Math.random());
    s.stop(t + dur + 0.1);
    return f;
  }

  hiss() {
    const f = this.burst(0.65, "highpass", 1800, 0.55, 0.16);
    f.frequency.exponentialRampToValueAtTime(5200, this.ctx.currentTime + 0.5);
    this.burst(0.35, "bandpass", 420, 1.2, 0.08, this.cabBus);
  }

  shift(up: boolean) {
    const t = this.ctx.currentTime;
    this.diesel.out.gain.cancelScheduledValues(t);
    this.diesel.out.gain.setTargetAtTime(0.05, t, 0.025);
    this.diesel.out.gain.setTargetAtTime(0.18, t + 0.12, 0.08);
    this.burst(0.14, "bandpass", 95, 2.2, 0.32, this.cabBus);
    this.burst(0.08, "highpass", 2400, 0.8, 0.06, this.extBus);
    if (!up) this.burst(0.1, "bandpass", 620, 3, 0.04, this.cabBus);
  }

  private beep() {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.frequency.value = 1150;
    const g = this.gain(0, this.extBus);
    o.connect(g);
    this.env(g, t, 0.01, 0.06, 0.38);
    o.start(t);
    o.stop(t + 0.45);
  }

  bump(strength: number) {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.25);
    const g = this.gain(0, this.sfx);
    o.connect(g);
    this.env(g, t, 0.005, 0.5 * strength + 0.1, 0.3);
    o.start(t);
    o.stop(t + 0.4);
    this.burst(0.18, "bandpass", 900, 1.2, 0.3 * strength + 0.05);
    this.burst(0.35, "bandpass", 3200, 8, 0.12 * strength + 0.01);
  }

  /** MSRTC dual-tone air pressure horn: low + high with air swell and beating. */
  hornOn() {
    if (this.horn || this.stopped) return;
    const t = this.ctx.currentTime;
    const gains = this.gain(0, this.extBus);
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = softClip(3.8);
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 750;
    bp.Q.value = 0.55;
    shaper.connect(bp).connect(gains);
    const oscs: OscillatorNode[] = [];
    const tones = [294.5, 392.8, 493.2];
    for (const [i, f] of tones.entries()) {
      const o = this.ctx.createOscillator();
      o.type = i === 0 ? "sawtooth" : "square";
      o.frequency.setValueAtTime(f * 0.82, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.14);
      o.connect(this.gain(0.22 - i * 0.04, shaper));
      o.start(t);
      oscs.push(o);
    }
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5.2;
    const lg = this.ctx.createGain();
    lg.gain.value = 12;
    lfo.connect(lg).connect(gains.gain);
    lfo.start(t);
    gains.gain.setValueAtTime(0.0001, t);
    gains.gain.exponentialRampToValueAtTime(0.38, t + 0.11);
    oscs.push(lfo);
    this.burst(0.06, "highpass", 3800, 0.4, 0.04, this.extBus);
    this.horn = { gains, oscs, lfo: lfo };
  }

  hornOff() {
    if (!this.horn) return;
    const { gains, oscs } = this.horn;
    const t = this.ctx.currentTime;
    gains.gain.cancelScheduledValues(t);
    gains.gain.setValueAtTime(Math.max(0.0001, gains.gain.value), t);
    gains.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    for (const o of oscs) o.stop(t + 0.2);
    this.burst(0.22, "highpass", 1600, 0.5, 0.05, this.extBus);
    this.horn = null;
  }

  updateWorld(s: AmbientState) {
    if (!this.stopped) this.ambient.update(s);
  }

  setAmbience(v: number) {
    this.ambient.setVolume(v);
  }

  thunder(distanceM: number) {
    if (!this.stopped) this.ambient.thunder(distanceM);
  }

  private note(freq: number, t: number, dur: number, level: number) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.12);
    g.gain.setTargetAtTime(level * 0.7, t + 0.15, dur * 0.4);
    g.gain.setTargetAtTime(0.0001, t + dur, 0.18);
    g.connect(this.musicBus);
    g.connect(this.reverb);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.2;
    const vg = ctx.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(freq * 0.008, t + dur * 0.6);
    vib.connect(vg);
    for (const [type, mul, lv] of [["sine", 1, 1], ["triangle", 2, 0.12]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq * mul * 0.985, t);
      o.frequency.exponentialRampToValueAtTime(freq * mul, t + 0.08);
      vg.connect(o.frequency);
      const og = ctx.createGain();
      og.gain.value = lv;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + dur + 1);
    }
    vib.start(t);
    vib.stop(t + dur + 1);
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const bf = ctx.createBiquadFilter();
    bf.type = "bandpass";
    bf.frequency.value = freq * 2;
    bf.Q.value = 3;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(level * 0.5, t);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    s.connect(bf).connect(bg).connect(g);
    s.start(t, Math.random());
    s.stop(t + 0.3);
  }

  private pluck(freq: number, t: number, level: number) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(2400, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 2.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    f.connect(g);
    g.connect(this.musicBus);
    g.connect(this.reverb);
    for (const mul of [1, 1.003]) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = freq * mul;
      o.connect(f);
      o.start(t);
      o.stop(t + 3.3);
    }
  }

  private scheduleMusic() {
    const horizon = this.ctx.currentTime + 0.6;
    while (this.droneNext < horizon) {
      const cyc = [-5, 0, 0, -12];
      this.pluck((SA / 2) * Math.pow(2, cyc[this.droneStep++ % 4] / 12), this.droneNext, 0.05);
      this.droneNext += 1.1;
    }
    while (this.nextNote < horizon) {
      if (!this.phrase.length) {
        const len = 4 + Math.floor(Math.random() * 5);
        for (let i = 0; i < len; i++) {
          this.degree = Math.max(-2, Math.min(9, this.degree + [-2, -1, -1, 1, 1, 2, 0][Math.floor(Math.random() * 7)]));
          this.phrase.push(this.degree);
        }
        this.phrase.push(NaN);
      }
      const d = this.phrase.shift()!;
      if (Number.isNaN(d)) {
        this.nextNote += 1.6 + Math.random() * 2.4;
        this.degree = Math.random() < 0.5 ? 0 : 4;
        continue;
      }
      const oct = Math.floor(d / 5);
      const semis = SCALE[((d % 5) + 5) % 5] + oct * 12;
      const dur = [0.45, 0.6, 0.9, 1.3][Math.floor(Math.random() * 4)];
      this.note(SA * Math.pow(2, semis / 12), this.nextNote, dur, 0.09 * (this.rainAmt > 0.5 ? 0.7 : 1));
      this.nextNote += dur * (0.85 + Math.random() * 0.3);
    }
  }

  dispose() {
    this.stopped = true;
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.ambient.dispose();
    void this.ctx.close().catch(() => {});
  }
}

function softClip(drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(((i / 1023) * 2 - 1) * drive);
  return curve;
}