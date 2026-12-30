/** One-shot voices: each call owns a few nodes that are disconnected when its last source ends. */

export function env(p: AudioParam, t: number, attack: number, peak: number, decay: number) {
  p.setValueAtTime(0.0001, t);
  p.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  p.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

export class ShotPool {
  active = 0;

  constructor(
    readonly ctx: AudioContext,
    readonly dest: AudioNode,
    readonly white: AudioBuffer,
    readonly brown: AudioBuffer,
    private readonly max: number,
  ) {}

  /** `force` skips the voice cap (thunder must never be dropped). */
  open(pan: number, level: number, lowpass: number, force = false): Shot | null {
    if (!force && this.active >= this.max) return null;
    this.active++;
    return new Shot(this, pan, level, lowpass);
  }
}

export class Shot {
  readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private live = 0;

  constructor(private readonly pool: ShotPool, pan: number, level: number, lowpass: number) {
    const p = pool.ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(pool.dest);
    this.nodes.push(p);
    this.out = this.gain(level);
    this.out.connect(this.filter("lowpass", lowpass, 0.7)).connect(p);
  }

  gain(v = 0): GainNode {
    const g = this.pool.ctx.createGain();
    g.gain.value = v;
    this.nodes.push(g);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q: number): BiquadFilterNode {
    const f = this.pool.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.nodes.push(f);
    return f;
  }

  /** Started at `t`; the caller must `stop()` it. */
  osc(type: OscillatorType, freq: number, t: number): OscillatorNode {
    const o = this.pool.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.track(o);
    o.start(t);
    return o;
  }

  /** Looping noise started at `t`; the caller must `stop()` it. */
  noise(t: number, brown = false): AudioBufferSourceNode {
    const buf = brown ? this.pool.brown : this.pool.white;
    const s = this.pool.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    this.track(s);
    s.start(t, Math.random() * buf.duration);
    return s;
  }

  private track(n: AudioScheduledSourceNode) {
    this.nodes.push(n);
    this.live++;
    n.onended = this.ended;
  }

  private readonly ended = () => {
    if (--this.live > 0) return;
    for (const n of this.nodes) n.disconnect();
    this.pool.active--;
  };
}
