import { audio, isMuted, voice } from "./bus";

/** Looping office horror bed + optional heartbeat when stress is high. */
export class HorrorAmbience {
  private nodes: AudioScheduledSourceNode[] = [];
  private loops: { stop: () => void }[] = [];
  private heartGain: GainNode | null = null;
  private bedGain: GainNode | null = null;
  private heartTimer: ReturnType<typeof setInterval> | null = null;
  private stress = 0;
  private hunted = false;
  private duckUntil = 0;
  private disposed = false;

  start(): () => void {
    if (this.disposed) this.disposed = false;
    const { ctx, out } = audio();
    const bed = ctx.createGain();
    bed.gain.value = 0.1;
    bed.connect(out);
    this.bedGain = bed;

    for (const hz of [36.5, 37.2, 55]) {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = hz;
      o.connect(bed);
      o.start();
      this.nodes.push(o);
    }

    const hvac = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.35;
    hvac.buffer = buf;
    hvac.loop = true;
    const hf = ctx.createBiquadFilter();
    hf.type = "bandpass";
    hf.frequency.value = 180;
    hf.Q.value = 0.7;
    const hg = ctx.createGain();
    hg.gain.value = 0.035;
    hvac.connect(hf).connect(hg).connect(bed);
    hvac.start();
    this.nodes.push(hvac);

    this.heartGain = ctx.createGain();
    this.heartGain.gain.value = 0;
    this.heartGain.connect(out);

    this.heartTimer = setInterval(() => this.tickHeart(), 80);

    const stop = () => this.dispose();
    this.loops.push({ stop });
    return stop;
  }

  /** 0 = calm, 1 = critical */
  setStress(level: number, huntedNearby: boolean) {
    this.stress = Math.min(1, Math.max(0, level));
    this.hunted = huntedNearby;
    if (this.bedGain) this.bedGain.gain.value = isMuted() ? 0 : 0.08 + this.stress * 0.06;
  }

  duck(ms: number) {
    this.duckUntil = performance.now() + ms;
    if (this.bedGain) this.bedGain.gain.value *= 0.35;
  }

  private tickHeart() {
    if (this.disposed || !this.heartGain || this.stress <= 0.05) {
      if (this.heartGain) this.heartGain.gain.value = 0;
      return;
    }
    const { ctx } = audio();
    const now = performance.now();
    if (now < this.duckUntil && this.bedGain) return;

    const interval = this.hunted ? 520 : 680 - this.stress * 220;
    const phase = (now % interval) / interval;
    const target = phase < 0.12 ? 0.35 + this.stress * 0.5 : 0;
    this.heartGain.gain.setTargetAtTime(target, ctx.currentTime, 0.02);

    if (phase < 0.02 && !isMuted()) {
      voice(0.2, (c, n, out) => {
        const g = c.createGain();
        g.gain.value = 0.45 * this.stress;
        g.connect(this.heartGain!);
        const o = c.createOscillator();
        o.type = "sine";
        o.frequency.value = 68;
        o.connect(g);
        o.start();
        o.stop(c.currentTime + 0.18);
        const s = c.createBufferSource();
        s.buffer = n;
        const f = c.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 140;
        s.connect(f).connect(g);
        s.start();
        s.stop(c.currentTime + 0.06);
      });
    }
  }

  dispose() {
    this.disposed = true;
    if (this.heartTimer) clearInterval(this.heartTimer);
    this.heartTimer = null;
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    }
    this.nodes = [];
    this.heartGain?.disconnect();
    this.bedGain?.disconnect();
    this.heartGain = this.bedGain = null;
    this.loops = [];
  }
}