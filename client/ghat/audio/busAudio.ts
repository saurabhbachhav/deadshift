/** Ghat Express — MSRTC Lal Pari–inspired procedural audio (front-engine Ashok Leyland / Tata ST inline‑6). */

import { clamp } from "../core/noise";
import { SPEC } from "../vehicle/busPhysics";
import { AmbientAudio, type AmbientState } from "./ambient";
import { LOOP_RPMS, loopWeights, renderDieselLoop } from "./dieselLoops";

export interface Volumes { master: number; engine: number; music: number }

export type RoadSurface = "asphalt" | "dirt" | "grass" | "rock";

/** Four-stroke inline‑6 firing rate (Hz) — drives exhaust pulse and layer crossfades. */
export function fireHz(rpm: number): number {
  return (rpm / 60) * 3;
}

/** Input-shaft teeth and whine level per gear: loud in the crawler and reverse, nearly silent in direct-drive third. */
const GEAR_WHINE: Record<number, { teeth: number; level: number }> = {
  [-1]: { teeth: 25, level: 1 },
  1: { teeth: 21, level: 0.85 },
  2: { teeth: 26, level: 0.45 },
  3: { teeth: 31, level: 0.12 },
};

export interface EngineMix {
  /** 0 coasting or idling, 1 pulling hard: crossfades the two loop sets. */
  pull: number;
  level: number;
  cutoffHz: number;
  fan: number;
  gearWhine: number;
  gearWhineHz: number;
  brakeRumble: number;
}

/** Engine mix from the bus's state (no Web Audio required). */
export function msrtcMixLevels(s: {
  rpm: number;
  throttle: number;
  load: number;
  engineBrake: boolean;
  speed: number;
  gear: number;
}): EngineMix {
  const revs = clamp((s.rpm - SPEC.idleRpm) / (SPEC.redRpm - SPEC.idleRpm), 0, 1);
  // Physics also reports load while compression braking, which must not sound like pulling.
  const pull = s.throttle > 0.02 ? clamp(s.throttle * 0.35 + s.load * 0.75, 0, 1) : 0;
  const whine = GEAR_WHINE[s.gear];
  const rolling = clamp(Math.abs(s.speed) / 2.5, 0, 1);
  return {
    pull,
    level: 0.64 + revs * 0.3 + pull * 0.7,
    cutoffHz: 2600 + revs * 700 + pull * 1200,
    fan: revs * revs * (0.6 + pull * 0.4),
    gearWhine: whine ? whine.level * rolling * (0.35 + Math.max(pull, s.engineBrake ? 0.6 : 0) * 0.65) : 0,
    gearWhineHz: (s.rpm / 60) * (whine?.teeth ?? 21),
    brakeRumble: s.engineBrake ? clamp(0.35 + (s.rpm / SPEC.redRpm) * 0.55, 0, 1) : 0,
  };
}

// Bhupali-style major pentatonic on D: Sa Re Ga Pa Dha.
const SA = 293.66;
const SCALE = [0, 2, 4, 7, 9];

const HORN_LEVEL = 0.62;

interface DieselLoop {
  rpmIndex: number;
  isPulling: boolean;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

interface DieselLayers {
  loops: DieselLoop[];
  toneF: BiquadFilterNode;
  out: GainNode;
  fanF: BiquadFilterNode;
  fanG: GainNode;
  whine: OscillatorNode;
  whineG: GainNode;
  brakeF: BiquadFilterNode;
  brakeG: GainNode;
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
  private horn: { gains: GainNode; oscs: OscillatorNode[]; breath: AudioBufferSourceNode } | null = null;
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
  private shiftDip = 0;
  private idleClock = 0;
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

    // Lal Pari inline‑6: combustion loops → tone filter → gentle saturation → level → cab and exterior mixes.
    const cabLP = ctx.createBiquadFilter();
    cabLP.type = "lowpass";
    cabLP.frequency.value = 1500;
    const cabBoom = ctx.createBiquadFilter();
    cabBoom.type = "peaking";
    cabBoom.frequency.value = 125;
    cabBoom.Q.value = 0.9;
    cabBoom.gain.value = 3.5;
    cabLP.connect(cabBoom).connect(this.cabBus);
    const extHP = ctx.createBiquadFilter();
    extHP.type = "highpass";
    extHP.frequency.value = 45;
    // Lifts injection knock outdoors, where the loops alone were ~3 dB short of the reference (ENGINE-AUDIO.md).
    const knockEQ = ctx.createBiquadFilter();
    knockEQ.type = "peaking";
    knockEQ.frequency.value = 1300;
    knockEQ.Q.value = 0.6;
    knockEQ.gain.value = 3.5;
    extHP.connect(knockEQ).connect(this.extBus);
    const out = this.gain(0, cabLP);
    out.connect(extHP);
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClip(1.4);
    shaper.connect(out);
    const toneF = ctx.createBiquadFilter();
    toneF.type = "lowpass";
    toneF.Q.value = 0.5;
    toneF.connect(shaper);

    const loops: DieselLoop[] = [];
    for (const [rpmIndex, rpm] of LOOP_RPMS.entries()) {
      for (const isPulling of [false, true]) {
        const samples = renderDieselLoop(ctx.sampleRate, rpm, isPulling);
        const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
        buffer.copyToChannel(samples, 0);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        // Every loop must turn at the same crank speed from the first sample, or crossfades drift out of phase.
        source.playbackRate.value = SPEC.idleRpm / rpm;
        const gain = this.gain(0, toneF);
        source.connect(gain);
        source.start();
        loops.push({ rpmIndex, isPulling, source, gain });
      }
    }

    const fanF = this.noiseChain("bandpass", 320, 0.7);
    const fanG = this.gain(0, out);
    fanF.connect(fanG);

    const whineG = this.gain(0, out);
    const whine = this.osc("triangle", 220, whineG, 1);

    const brakeF = this.noiseChain("bandpass", 140, 0.65);
    const brakeG = this.gain(0, out);
    brakeF.connect(brakeG);

    this.diesel = { loops, toneF, out, fanF, fanG, whine, whineG, brakeF, brakeG };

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
    const mix = msrtcMixLevels(o);
    const L = this.diesel;

    // The governor hunts slightly at idle, so the note never sits still.
    this.idleClock += o.dt;
    const idleness = clamp(1 - (o.rpm - SPEC.idleRpm) / 350, 0, 1);
    const hunt = Math.sin(this.idleClock * 4.1) * 0.009 + Math.sin(this.idleClock * 11.3) * 0.006;
    const rpm = o.rpm * (1 + idleness * hunt);

    const weights = loopWeights(rpm);
    const pullingGain = Math.sin((mix.pull * Math.PI) / 2);
    const coastingGain = Math.cos((mix.pull * Math.PI) / 2);
    for (const { rpmIndex, isPulling, source, gain } of L.loops) {
      source.playbackRate.setTargetAtTime(rpm / LOOP_RPMS[rpmIndex], t, tc);
      gain.gain.setTargetAtTime(weights[rpmIndex] * (isPulling ? pullingGain : coastingGain), t, tc);
    }
    L.toneF.frequency.setTargetAtTime(mix.cutoffHz, t, tc);
    this.shiftDip = Math.max(0, this.shiftDip - o.dt);
    const isShifting = this.shiftDip > 0;
    L.out.gain.setTargetAtTime(live * mix.level * (isShifting ? 0.35 : 1), t, isShifting ? 0.03 : 0.07);

    L.fanF.frequency.setTargetAtTime(150 + rpm * 0.16, t, 0.12);
    L.fanG.gain.setTargetAtTime(mix.fan * 0.16, t, 0.15);
    L.whine.frequency.setTargetAtTime(mix.gearWhineHz, t, tc);
    L.whineG.gain.setTargetAtTime(mix.gearWhine * 0.022, t, 0.1);
    L.brakeF.frequency.setTargetAtTime(90 + fireHz(rpm) * 1.2, t, tc);
    L.brakeG.gain.setTargetAtTime(mix.brakeRumble * 0.2, t, 0.08);

    const cabWant = o.interior ? 0.92 : 0.2;
    this.cabMix += (cabWant - this.cabMix) * Math.min(1, o.dt * 5);
    this.cabBus.gain.setTargetAtTime(this.cabMix * live, t, 0.08);
    this.extBus.gain.setTargetAtTime((0.3 + (1 - this.cabMix) * 0.7) * live, t, 0.08);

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
      if (!this.lastBrake && !o.paused) this.brakeApplyHiss();
      this.brakeHeld += o.dt;
    } else {
      if (this.lastBrake && this.brakeHeld > 0.25 && !o.paused) this.hiss(clamp(this.brakeHeld / 1.5, 0.35, 1));
      this.brakeHeld = 0;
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

  /** Air entering the brake chambers: short and muffled. */
  private brakeApplyHiss() {
    this.burst(0.16, "bandpass", 1500, 0.8, 0.3);
  }

  /** Brake release: the relay valve pops, then the chambers dump their air. */
  private hiss(strength: number) {
    this.burst(0.05, "bandpass", 480, 1, 0.7 * strength);
    const f = this.burst(0.5 + strength * 0.7, "bandpass", 4200, 0.45, 0.75 * strength);
    f.frequency.exponentialRampToValueAtTime(2100, this.ctx.currentTime + 0.35 + strength * 0.4);
  }

  shift(up: boolean) {
    this.shiftDip = up ? 0.3 : 0.22;
    this.burst(0.09, "bandpass", 170, 1.6, 0.8);
    this.burst(0.05, "bandpass", 1250, 2.5, 0.3);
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

  /** ST air horn: two brass trumpets a third apart that bend up to pitch as the air arrives. */
  hornOn() {
    if (this.horn || this.stopped) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const gains = this.gain(0, this.sfx);
    const bell = ctx.createBiquadFilter();
    bell.type = "lowpass";
    bell.frequency.setValueAtTime(900, t);
    bell.frequency.exponentialRampToValueAtTime(3600, t + 0.09);
    bell.connect(gains);
    let formantChain: AudioNode = bell;
    for (const [hz, q, boostDb] of [[2150, 2.2, 7], [980, 1.8, 9]] as const) {
      const formant = ctx.createBiquadFilter();
      formant.type = "peaking";
      formant.frequency.value = hz;
      formant.Q.value = q;
      formant.gain.value = boostDb;
      formant.connect(formantChain);
      formantChain = formant;
    }
    const reed = ctx.createWaveShaper();
    reed.curve = softClip(2);
    reed.connect(formantChain);

    const oscs: OscillatorNode[] = [];
    // Each trumpet is a slightly mistuned pair, so the chord beats slowly like worn diaphragms.
    for (const [hz, level] of [[311, 0.26], [312.3, 0.14], [392, 0.22], [393.9, 0.12]] as const) {
      const o = this.osc("sawtooth", hz, reed, level);
      o.frequency.setValueAtTime(hz * 0.9, t);
      o.frequency.exponentialRampToValueAtTime(hz, t + 0.08);
      oscs.push(o);
    }
    const breath = ctx.createBufferSource();
    breath.buffer = this.noise;
    breath.loop = true;
    breath.connect(this.gain(0.05, formantChain));
    breath.start(t);

    gains.gain.setValueAtTime(0.0001, t);
    gains.gain.exponentialRampToValueAtTime(HORN_LEVEL, t + 0.05);
    this.horn = { gains, oscs, breath };
  }

  hornOff() {
    if (!this.horn) return;
    const { gains, oscs, breath } = this.horn;
    const t = this.ctx.currentTime;
    gains.gain.cancelScheduledValues(t);
    gains.gain.setValueAtTime(Math.max(0.0001, gains.gain.value), t);
    gains.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    for (const o of oscs) {
      o.detune.setTargetAtTime(-130, t, 0.05);
      o.stop(t + 0.2);
    }
    breath.stop(t + 0.2);
    this.burst(0.18, "bandpass", 2600, 0.6, 0.06);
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