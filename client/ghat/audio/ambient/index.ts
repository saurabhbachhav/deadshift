/** Monsoon Sahyadri ambience: rain, wind, wildlife, villages, waterfalls, river and thunder, all synthesised. */
import { bubbles, brownNoise, crickets, droplets, frogs, pinkNoise, roofHits, whiteNoise } from "./buffers";
import * as calls from "./calls";
import {
  CONTROL_DT, FALL_MAX_M, FALL_REF_M, FALL_RELEASE_S, FALL_VOICES, MAX_SHOTS, OUTSIDE_MUFFLED_HZ, OUTSIDE_OPEN_HZ,
} from "./constants";
import { ShotPool } from "./shots";
import type { AmbientState } from "./types";

export type { AmbientState } from "./types";

interface Fall { g: GainNode; p: PannerNode; x: number; y: number; z: number; busy: boolean; freeAt: number }
interface Ev { mean: number; next: number; weight: () => number; play: (t: number) => void }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const FALL_LEVEL = 0.9;
/** [playback rate, pan] per cricket loop. */
const CRICKETS = [[0.93, -0.7], [1, 0.1], [1.08, 0.8]] as const;

export class AmbientAudio {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly outside: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly muffleG: GainNode;
  private readonly loops: AudioScheduledSourceNode[] = [];
  private readonly rainG: { light: GainNode; drops: GainNode; steady: GainNode; heavy: GainNode; sparse: GainNode; dense: GainNode; roof: GainNode };
  private readonly windG: { g: GainNode; f: BiquadFilterNode; d1: GainNode; d2: GainNode; fd: GainNode; whistle: GainNode; whistleF: BiquadFilterNode };
  private readonly cicada: GainNode;
  private readonly cricketG: GainNode;
  private readonly frogG: GainNode;
  private readonly riverG: GainNode;
  private readonly falls: Fall[] = [];
  private readonly nearest = new Int16Array(FALL_VOICES);
  private readonly claimed = new Uint8Array(FALL_VOICES);
  private readonly shots: ShotPool;
  private readonly events: Ev[];
  /** Per-tick context shared by the event weights. */
  private readonly f = { night: 0, dayF: 0, dusk: 0, dawn: 0, birds: 0, settle: 0, rain: 0, forest: 0, river: 0, village: 0, town: 0 };
  private readonly modernListener: boolean;
  private readonly modernPanner: boolean;
  private volume = 1;
  private paused = false;
  private disposed = false;
  private acc = CONTROL_DT;
  private lastDay = -1;
  private rising = true;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    const white = whiteNoise(ctx, 2);
    const pink = pinkNoise(ctx, 4);
    const brown = brownNoise(ctx, 4);

    this.master = this.gain(1, destination);
    this.muffleG = this.gain(1, this.master);
    this.muffle = this.filter("lowpass", OUTSIDE_OPEN_HZ, 0.5);
    this.muffle.connect(this.muffleG);
    this.outside = this.gain(1, this.muffle);
    this.shots = new ShotPool(ctx, this.outside, white, brown, MAX_SHOTS);

    // Shared noise sources; each layer filters its own colour.
    const whiteSrc = this.loop(white);
    const pinkSrc = this.loop(pink);

    const light = this.gain(0, this.outside);
    whiteSrc.connect(this.filter("highpass", 3500, 0.7)).connect(light);
    const drops = this.gain(0, this.outside);
    this.loop(droplets(ctx, 3, 40)).connect(this.filter("highpass", 1500, 0.7)).connect(drops);
    const steady = this.gain(0, this.outside);
    whiteSrc.connect(this.filter("bandpass", 2200, 0.6)).connect(this.filter("lowpass", 9000, 0.7)).connect(steady);
    const heavy = this.gain(0, this.outside);
    pinkSrc.connect(this.filter("lowpass", 2500, 0.7)).connect(heavy);
    this.loop(brown).connect(this.filter("lowpass", 300, 0.7)).connect(this.gain(0.6, heavy));

    // Cab roof: impulses through metal-panel resonances plus a low thud; bypasses the muffle.
    const roof = this.gain(0, this.master);
    const roofIn = this.gain(1);
    roofIn.connect(this.filter("bandpass", 1150, 9)).connect(this.gain(0.8, roof));
    roofIn.connect(this.filter("bandpass", 2650, 12)).connect(this.gain(0.5, roof));
    roofIn.connect(this.filter("lowpass", 220, 0.7)).connect(this.gain(1.2, roof));
    roofIn.connect(this.filter("highpass", 4000, 0.7)).connect(this.gain(0.15, roof));
    const sparse = this.gain(0, roofIn);
    this.loop(roofHits(ctx, 3, 12)).connect(sparse);
    const dense = this.gain(0, roofIn);
    this.loop(roofHits(ctx, 3, 60)).connect(dense);
    this.rainG = { light, drops, steady, heavy, sparse, dense, roof };

    // Wind: band-passed pink noise; two slow LFOs make gusts and sweep the band.
    const wf = this.filter("bandpass", 500, 0.8);
    const gust = this.gain(1);
    const wg = this.gain(0, this.outside);
    pinkSrc.connect(wf).connect(gust).connect(wg);
    const lfo1 = this.osc(0.09, "sine");
    const lfo2 = this.osc(0.23, "sine");
    const d1 = this.gain(0, gust.gain);
    const d2 = this.gain(0, gust.gain);
    const fd = this.gain(0, wf.frequency);
    lfo1.connect(d1);
    lfo2.connect(d2);
    lfo1.connect(fd);
    // Whistle is airflow over the bus body, so it is heard inside the cab too.
    const whistleF = this.filter("bandpass", 1200, 28);
    const whistle = this.gain(0, this.master);
    whiteSrc.connect(whistleF).connect(whistle);
    lfo2.connect(this.gain(60, whistleF.frequency));
    this.windG = { g: wg, f: wf, d1, d2, fd, whistle, whistleF };

    // Cicadas: narrow noise band chopped by a fast square and slowly swelling.
    const cf = this.filter("bandpass", 5200, 5);
    const chop = this.gain(0.5);
    const swell = this.gain(0.7);
    this.cicada = this.gain(0, this.outside);
    whiteSrc.connect(cf).connect(chop).connect(swell).connect(this.cicada);
    this.osc(140, "square").connect(this.gain(0.5, chop.gain));
    this.osc(0.06, "sine").connect(this.gain(0.3, swell.gain));

    this.cricketG = this.gain(0, this.outside);
    for (const [rate, pan] of CRICKETS) {
      this.loop(crickets(ctx), rate).connect(this.pan(pan, this.cricketG));
    }
    this.frogG = this.gain(0, this.outside);
    const frogBuf = frogs(ctx, 6, 16);
    this.loop(frogBuf, 0.88).connect(this.pan(-0.6, this.frogG));
    this.loop(frogBuf, 1.1).connect(this.pan(0.6, this.frogG));

    this.riverG = this.gain(0, this.outside);
    const bub = bubbles(ctx, 4, 25);
    this.loop(bub, 0.8).connect(this.pan(-0.5, this.riverG));
    this.loop(bub, 1.25).connect(this.pan(0.5, this.riverG));
    pinkSrc.connect(this.filter("bandpass", 450, 0.7)).connect(this.gain(0.5, this.riverG));

    for (let i = 0; i < FALL_VOICES; i++) {
      const p = ctx.createPanner();
      p.panningModel = "equalpower";
      p.distanceModel = "inverse";
      p.refDistance = FALL_REF_M;
      p.maxDistance = FALL_MAX_M;
      p.rolloffFactor = 1;
      p.connect(this.outside);
      const g = this.gain(0, p);
      this.loop(pink).connect(this.filter("lowpass", 2800, 0.7)).connect(this.filter("highpass", 60, 0.7)).connect(g);
      this.falls.push({ g, p, x: 0, y: 0, z: 0, busy: false, freeAt: 0 });
    }
    this.modernPanner = "positionX" in this.falls[0].p;

    const l = ctx.listener;
    this.modernListener = "positionX" in l;
    if (this.modernListener) {
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
      l.forwardY.value = 0;
    }

    const f = this.f;
    const sh = this.shots;
    const ev = (mean: number, weight: () => number, play: (t: number) => void): Ev =>
      ({ mean, next: mean * Math.random(), weight, play });
    this.events = [
      ev(30, () => f.birds, (t) => calls.koel(sh, t, 1)),
      ev(7, () => f.birds, (t) => calls.bulbul(sh, t, 1)),
      ev(14, () => f.birds * (0.4 + f.settle), (t) => calls.myna(sh, t, 1)),
      ev(16, () => f.dayF * f.settle * (1 - 0.6 * f.rain), (t) => calls.crow(sh, t, 0.5 + 0.5 * f.settle)),
      ev(120, () => (0.3 * f.dayF + f.dusk) * f.forest * (1 - 0.4 * f.rain), (t) => calls.peacock(sh, t, 1)),
      ev(70, () => f.night * (0.3 + 0.7 * f.forest) * (1 - 0.7 * f.rain), (t) => calls.owl(sh, t, 1)),
      ev(5, () => (0.2 + 0.8 * f.river) * clamp01(0.4 * f.night + 0.8 * f.rain), (t) => calls.frog(sh, t, 0.5 + 0.5 * f.river)),
      ev(50, () => f.settle, (t) => calls.bell(sh, t, 0.5 + 0.5 * f.settle)),
      ev(22, () => f.settle * (0.6 + 0.6 * f.night), (t) => calls.dog(sh, t, 0.5 + 0.5 * f.settle)),
      ev(15, () => f.village * f.dawn * (this.rising ? 1 : 0.15), (t) => calls.rooster(sh, t, 0.5 + 0.5 * f.village)),
      ev(9, () => f.settle * (1 - 0.7 * f.night) * (1 - 0.5 * f.rain), (t) => calls.voices(sh, t, 0.5 + 0.5 * f.settle)),
      ev(150, () => f.settle * (1 - 0.8 * f.night), (t) => calls.cooker(sh, t, 0.5 + 0.5 * f.settle)),
      ev(12, () => f.town * (1 - 0.6 * f.night), (t) => calls.horn(sh, t, 0.5 + 0.5 * f.town)),
    ];
  }

  update(s: AmbientState): void {
    if (this.disposed) return;
    const t = this.ctx.currentTime;
    this.setListener(s.listener, t);
    if (s.paused !== this.paused) {
      this.paused = s.paused;
      this.master.gain.setTargetAtTime(this.paused ? 0 : this.volume, t, 0.15);
    }
    if (this.paused) return;
    this.acc += s.dt;
    if (this.acc < CONTROL_DT) return;
    const dt = Math.min(this.acc, 1);
    this.acc = 0;
    this.control(s, t, dt);
  }

  thunder(distanceM: number): void {
    if (this.disposed || this.paused) return;
    calls.thunder(this.shots, distanceM);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, v);
    if (!this.disposed && !this.paused) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.1);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.loops) {
      s.stop();
      s.disconnect();
    }
    this.master.disconnect();
  }

  private control(s: AmbientState, t: number, dt: number) {
    const f = this.f;
    const rain = clamp01(s.rain);
    const wind = clamp01(s.wind);
    const day = clamp01(s.day);
    if (this.lastDay >= 0 && Math.abs(day - this.lastDay) > 1e-5) this.rising = day > this.lastDay;
    this.lastDay = day;
    f.rain = rain;
    f.night = clamp01((0.45 - day) / 0.25);
    f.dayF = clamp01((day - 0.4) / 0.2);
    f.dusk = clamp01(1 - Math.abs(day - 0.42) / 0.14);
    f.dawn = clamp01(1 - Math.abs(day - 0.425) / 0.075);
    f.forest = clamp01(s.forest);
    f.river = clamp01(s.river);
    f.village = clamp01(s.village);
    f.town = clamp01(s.town);
    f.settle = Math.max(f.village, f.town);
    f.birds = f.dayF * (1 - 0.85 * rain) * (0.35 + 0.65 * f.forest);

    const tc = 0.5;
    this.muffle.frequency.setTargetAtTime(s.interior ? OUTSIDE_MUFFLED_HZ : OUTSIDE_OPEN_HZ, t, 0.08);
    this.muffleG.gain.setTargetAtTime(s.interior ? 0.55 : 1, t, 0.08);

    const r = this.rainG;
    r.light.gain.setTargetAtTime(0.1 * Math.min(1, rain * 4), t, tc);
    r.drops.gain.setTargetAtTime(0.35 * Math.min(1, rain * 4) * (1 - 0.5 * rain), t, tc);
    r.steady.gain.setTargetAtTime(0.16 * clamp01((rain - 0.15) / 0.45), t, tc);
    r.heavy.gain.setTargetAtTime(0.26 * clamp01((rain - 0.55) / 0.45), t, tc);
    r.sparse.gain.setTargetAtTime(0.6 * Math.min(1, rain * 3), t, tc);
    r.dense.gain.setTargetAtTime(0.6 * clamp01((rain - 0.4) / 0.6), t, tc);
    r.roof.gain.setTargetAtTime(s.interior ? 0.5 : 0, t, 0.08);

    const w = this.windG;
    const sp = Math.min(1, Math.abs(s.speed) / 30);
    const alt = 1 + 0.8 * clamp01(s.altitude / 1200);
    const gusty = 0.3 + 0.7 * wind;
    w.g.gain.setTargetAtTime((0.03 + 0.2 * wind + 0.06 * sp) * alt, t, tc);
    w.f.frequency.setTargetAtTime(380 + 600 * wind + 300 * sp, t, tc);
    w.d1.gain.setTargetAtTime(0.45 * gusty, t, tc);
    w.d2.gain.setTargetAtTime(0.25 * gusty, t, tc);
    w.fd.gain.setTargetAtTime(250 * wind, t, tc);
    w.whistle.gain.setTargetAtTime(clamp01((Math.abs(s.speed) - 14) / 16) * (0.15 + 0.25 * wind), t, tc);
    w.whistleF.frequency.setTargetAtTime(900 + Math.abs(s.speed) * 28, t, tc);

    const quiet = 1 - 0.6 * rain;
    this.cicada.gain.setTargetAtTime(0.05 * f.dusk * (this.rising ? 0.35 : 1) * (0.4 + 0.6 * f.forest) * (1 - 0.7 * rain), t, 1);
    this.cricketG.gain.setTargetAtTime(0.07 * f.night * quiet * (0.5 + 0.5 * f.forest), t, 1);
    this.frogG.gain.setTargetAtTime(0.12 * clamp01(0.25 * f.night + 0.6 * rain * (0.4 + 0.6 * f.night)) * (0.25 + 0.75 * f.river), t, 1);
    this.riverG.gain.setTargetAtTime(0.25 * f.river, t, 1);

    this.updateFalls(s, t);

    const evs = this.events;
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i];
      const wt = e.weight();
      if (wt <= 0) continue;
      e.next -= dt * wt;
      if (e.next > 0) continue;
      e.next = e.mean * (0.4 + Math.random() * 1.2);
      e.play(t + 0.05 + Math.random() * 0.4);
    }
  }

  /** Keep each pooled voice on its waterfall while it stays among the nearest; fade out before re-targeting. */
  private updateFalls(s: AmbientState, t: number) {
    const list = s.waterfalls;
    const L = s.listener;
    const near = this.nearest;
    const claimed = this.claimed;
    const n = Math.min(FALL_VOICES, list.length);
    for (let k = 0; k < n; k++) {
      let best = -1;
      let bd = Infinity;
      for (let i = 0; i < list.length; i++) {
        let taken = false;
        for (let j = 0; j < k; j++) if (near[j] === i) taken = true;
        if (taken) continue;
        const w = list[i];
        const d = (w.x - L.x) ** 2 + (w.y - L.y) ** 2 + (w.z - L.z) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      near[k] = best;
      claimed[k] = 0;
    }

    for (const v of this.falls) {
      if (!v.busy) continue;
      let kept = false;
      for (let k = 0; k < n; k++) {
        const w = list[near[k]];
        if (claimed[k] || (w.x - v.x) ** 2 + (w.y - v.y) ** 2 + (w.z - v.z) ** 2 > 1) continue;
        claimed[k] = 1;
        kept = true;
        v.g.gain.setTargetAtTime(FALL_LEVEL * clamp01(w.size), t, 0.5);
        break;
      }
      if (!kept) {
        v.busy = false;
        v.freeAt = t + FALL_RELEASE_S;
        v.g.gain.setTargetAtTime(0, t, 0.3);
      }
    }

    for (let k = 0; k < n; k++) {
      if (claimed[k]) continue;
      const w = list[near[k]];
      for (const v of this.falls) {
        if (v.busy || t < v.freeAt) continue;
        v.busy = true;
        v.x = w.x;
        v.y = w.y;
        v.z = w.z;
        this.place(v.p, w.x, w.y, w.z, t);
        v.g.gain.setTargetAtTime(FALL_LEVEL * clamp01(w.size), t, 0.8);
        break;
      }
    }
  }

  private place(p: PannerNode, x: number, y: number, z: number, t: number) {
    if (this.modernPanner) {
      p.positionX.setValueAtTime(x, t);
      p.positionY.setValueAtTime(y, t);
      p.positionZ.setValueAtTime(z, t);
    } else {
      p.setPosition(x, y, z);
    }
  }

  private setListener(L: AmbientState["listener"], t: number) {
    const l = this.ctx.listener;
    const fx = Math.sin(L.yaw);
    const fz = Math.cos(L.yaw);
    if (this.modernListener) {
      l.positionX.setTargetAtTime(L.x, t, 0.02);
      l.positionY.setTargetAtTime(L.y, t, 0.02);
      l.positionZ.setTargetAtTime(L.z, t, 0.02);
      l.forwardX.setTargetAtTime(fx, t, 0.02);
      l.forwardZ.setTargetAtTime(fz, t, 0.02);
    } else {
      l.setPosition(L.x, L.y, L.z);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  private gain(v: number, to?: AudioNode | AudioParam): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = v;
    if (to instanceof AudioParam) g.connect(to);
    else if (to) g.connect(to);
    return g;
  }

  private filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private pan(v: number, to: AudioNode): StereoPannerNode {
    const p = this.ctx.createStereoPanner();
    p.pan.value = v;
    p.connect(to);
    return p;
  }

  private loop(buf: AudioBuffer, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(0, Math.random() * buf.duration);
    this.loops.push(s);
    return s;
  }

  private osc(freq: number, type: OscillatorType): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start();
    this.loops.push(o);
    return o;
  }
}
