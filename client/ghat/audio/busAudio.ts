/** Ghat Express sound: its own AudioContext, everything synthesised, nothing shared with Deadshift. */

export interface Volumes { master: number; engine: number; music: number }

// Bhupali-style major pentatonic on D: Sa Re Ga Pa Dha.
const SA = 293.66;
const SCALE = [0, 2, 4, 7, 9];

interface Engine {
  o1: OscillatorNode; o2: OscillatorNode; sub: OscillatorNode; filt: BiquadFilterNode; gain: GainNode;
  clatter: GainNode; clatterF: BiquadFilterNode; turbo: OscillatorNode; turboG: GainNode;
}

export class BusAudio {
  private ctx: AudioContext;
  private master: GainNode;
  private sfx: GainNode;
  private musicBus: GainNode;
  private amb: GainNode;
  private reverb: ConvolverNode;
  private noise: AudioBuffer;
  private eng: Engine;
  private wind: { g: GainNode; f: BiquadFilterNode };
  private rain: GainNode;
  private tyre: GainNode;
  private scrape: GainNode;
  private horn: { gains: GainNode; oscs: OscillatorNode[] } | null = null;
  private musicOn = true;
  private musicVol = 0.6;
  private musicTimer: number | null = null;
  private nextNote = 0;
  private phrase: number[] = [];
  private degree = 0;
  private droneNext = 0;
  private droneStep = 0;
  private wildTimer = 0;
  private rainAmt = 0;
  private lastBrake = false;
  private brakeHeld = 0;
  private stopped = false;

  constructor(vol: Volumes, musicOn: boolean) {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = this.gain(1, this.master);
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

    // Diesel engine: detuned saws + sub through soft clipping, a load-driven low-pass, noisy injector clatter.
    const egain = this.gain(0, this.sfx);
    const filt = ctx.createBiquadFilter();
    filt.type = "lowpass";
    filt.Q.value = 2;
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClip(2.5);
    shaper.connect(filt).connect(egain);
    const o1 = this.osc("sawtooth", 40, shaper, 0.5);
    const o2 = this.osc("sawtooth", 40.6, shaper, 0.4);
    const sub = this.osc("square", 20, shaper, 0.35);
    const clatterF = ctx.createBiquadFilter();
    clatterF.type = "bandpass";
    clatterF.Q.value = 1.4;
    const clatter = this.gain(0, egain);
    this.loopNoise(clatterF);
    clatterF.connect(clatter);
    const turboG = this.gain(0, this.sfx);
    const turbo = this.osc("sine", 1800, turboG, 1);
    this.eng = { o1, o2, sub, filt, gain: egain, clatter, clatterF, turbo, turboG };

    this.wind = { f: this.noiseChain("bandpass", 500, 0.6), g: this.gain(0, this.amb) };
    this.wind.f.connect(this.wind.g);
    const rf = this.noiseChain("highpass", 900, 0.7);
    const rl = ctx.createBiquadFilter();
    rl.type = "lowpass";
    rl.frequency.value = 7000;
    this.rain = this.gain(0, this.amb);
    rf.connect(rl).connect(this.rain);
    this.tyre = this.gain(0, this.sfx);
    this.noiseChain("bandpass", 1100, 6).connect(this.tyre);
    this.scrape = this.gain(0, this.sfx);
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
    dt: number; rpm: number; load: number; speed: number; slip: number; scrape: number; brake: boolean;
    rain: number; day: number; paused: boolean;
  }) {
    if (this.stopped) return;
    const t = this.ctx.currentTime;
    const e = this.eng;
    const fire = (o.rpm / 60) * 3;
    const tc = 0.06;
    const live = o.paused ? 0 : 1;
    e.o1.frequency.setTargetAtTime(fire, t, tc);
    e.o2.frequency.setTargetAtTime(fire * 1.013, t, tc);
    e.sub.frequency.setTargetAtTime(fire * 0.5, t, tc);
    e.filt.frequency.setTargetAtTime(220 + o.rpm * 0.25 + o.load * 900, t, tc);
    e.gain.gain.setTargetAtTime(live * (0.16 + o.load * 0.16 + (o.rpm / 2600) * 0.08), t, tc);
    e.clatterF.frequency.setTargetAtTime(fire * 9, t, tc);
    e.clatter.gain.setTargetAtTime(0.04 + o.load * 0.1, t, tc);
    e.turbo.frequency.setTargetAtTime(1400 + o.rpm * 1.4, t, 0.2);
    e.turboG.gain.setTargetAtTime(live * o.load * (o.rpm / 2600) * 0.012, t, 0.2);

    const sp = Math.abs(o.speed);
    this.wind.g.gain.setTargetAtTime(live * (0.02 + Math.min(1, sp / 25) * 0.16), t, 0.3);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 22, t, 0.3);
    this.rain.gain.setTargetAtTime(live * o.rain * 0.28, t, 0.5);
    this.tyre.gain.setTargetAtTime(live * o.slip * Math.min(1, sp / 8) * 0.18, t, 0.05);
    this.scrape.gain.setTargetAtTime(live * o.scrape * 0.22, t, 0.04);

    // Air brakes: a hiss when a long brake is released.
    if (o.brake) this.brakeHeld += o.dt;
    if (this.lastBrake && !o.brake && this.brakeHeld > 0.6 && !o.paused) this.hiss();
    if (!o.brake) this.brakeHeld = 0;
    this.lastBrake = o.brake;

    this.rainAmt = o.rain;
    this.wildTimer -= o.dt;
    if (this.wildTimer <= 0 && !o.paused) {
      this.wildTimer = 0.6 + Math.random() * 2.2;
      if (o.rain < 0.3) {
        if (o.day > 0.5 && Math.random() < 0.6) this.bird();
        else if (o.day < 0.4) this.cricket();
      }
    }
  }

  private env(g: GainNode, t: number, a: number, peak: number, d: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private burst(dur: number, filter: BiquadFilterType, freq: number, q: number, peak: number) {
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.gain(0, this.sfx);
    s.connect(f).connect(g);
    this.env(g, t, 0.005, peak, dur);
    s.start(t, Math.random());
    s.stop(t + dur + 0.1);
    return f;
  }

  hiss() {
    const f = this.burst(0.5, "highpass", 2500, 0.7, 0.12);
    f.frequency.exponentialRampToValueAtTime(5000, this.ctx.currentTime + 0.4);
  }

  shift(up: boolean) {
    const t = this.ctx.currentTime;
    this.eng.gain.gain.cancelScheduledValues(t);
    this.eng.gain.gain.setTargetAtTime(0.06, t, 0.02);
    this.burst(0.12, "lowpass", 380, 1, 0.25);
    if (up) setTimeout(() => { if (!this.stopped) this.burst(0.25, "highpass", 3000, 0.6, 0.05); }, 90);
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

  /** Indian pressure horn: a brassy, slightly bent chord that swells on air. */
  hornOn() {
    if (this.horn || this.stopped) return;
    const t = this.ctx.currentTime;
    const gains = this.gain(0, this.sfx);
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 900;
    bp.Q.value = 0.8;
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = softClip(4);
    shaper.connect(bp).connect(gains);
    const oscs: OscillatorNode[] = [];
    [415.3, 523.25, 622.25].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = i === 1 ? "square" : "sawtooth";
      o.frequency.setValueAtTime(f * 0.86, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.09);
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 5.5 + i;
      const lg = this.ctx.createGain();
      lg.gain.value = f * 0.006;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t);
      o.connect(this.gain(0.3, shaper));
      o.start(t);
      oscs.push(o, lfo);
    });
    gains.gain.setValueAtTime(0.0001, t);
    gains.gain.exponentialRampToValueAtTime(0.32, t + 0.05);
    this.horn = { gains, oscs };
  }

  hornOff() {
    if (!this.horn) return;
    const { gains, oscs } = this.horn;
    const t = this.ctx.currentTime;
    gains.gain.cancelScheduledValues(t);
    gains.gain.setValueAtTime(Math.max(0.0001, gains.gain.value), t);
    gains.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    for (const o of oscs) o.stop(t + 0.15);
    this.horn = null;
  }

  private bird() {
    const t = this.ctx.currentTime;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = 2600 + Math.random() * 2200;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.random() * 2 - 1;
    pan.connect(this.amb);
    for (let i = 0; i < n; i++) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const st = t + i * (0.09 + Math.random() * 0.06);
      o.frequency.setValueAtTime(base, st);
      o.frequency.exponentialRampToValueAtTime(base * (Math.random() < 0.5 ? 1.4 : 0.7), st + 0.07);
      o.connect(g).connect(pan);
      this.env(g, st, 0.01, 0.025, 0.07);
      o.start(st);
      o.stop(st + 0.12);
    }
  }

  private cricket() {
    const t = this.ctx.currentTime;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.random() * 2 - 1;
    pan.connect(this.amb);
    const o = this.ctx.createOscillator();
    o.frequency.value = 4300 + Math.random() * 600;
    const am = this.ctx.createGain();
    am.gain.value = 0;
    const lfo = this.ctx.createOscillator();
    lfo.type = "square";
    lfo.frequency.value = 28 + Math.random() * 8;
    const lg = this.ctx.createGain();
    lg.gain.value = 0.5;
    lfo.connect(lg).connect(am.gain);
    const g = this.gain(0, pan);
    o.connect(am).connect(g);
    this.env(g, t, 0.05, 0.02, 0.6 + Math.random() * 0.6);
    o.start(t);
    lfo.start(t);
    o.stop(t + 1.4);
    lfo.stop(t + 1.4);
  }

  /** Bansuri-ish voice: sine + soft triangle, delayed vibrato, breathy onset, into the reverb. */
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

  /** Tanpura-like drone pluck: bright saw, slow low-pass close. */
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
      // Pa, Sa', Sa', Sa — the classic tanpura cycle.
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
    void this.ctx.close().catch(() => {});
  }
}

function softClip(drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(((i / 1023) * 2 - 1) * drive);
  return curve;
}
