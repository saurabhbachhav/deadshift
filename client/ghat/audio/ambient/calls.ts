/** One-shot calls. Each takes the start time `t` and a loudness scale `k`. */
import { CRACK_RANGE_M, MAX_THUNDER_M, SPEED_OF_SOUND } from "./constants";
import { env, type ShotPool } from "./shots";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const int = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const side = () => rnd(-0.9, 0.9);

/** [start, duration] */
const OWL = [[0, 0.5], [0.85, 0.22], [1.15, 0.45]] as const;
/** [duration, start pitch, end pitch] relative to the base. */
const ROOSTER = [[0.11, 1, 1.05], [0.11, 1.1, 1.15], [0.2, 1.25, 1.4], [0.8, 1.4, 1.12]] as const;
/** [ratio, amplitude, decay s]: inharmonic brass partials. */
const BELL = [[1, 1, 3.5], [2.02, 0.5, 2.6], [2.76, 0.4, 1.8], [4.07, 0.22, 1.1], [5.43, 0.12, 0.7]] as const;

/** Asian koel: "ku-OO" repeated, each rising higher and coming faster. */
export function koel(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.05, 0.1) * k, rnd(3500, 8000));
  if (!s) return;
  const o = s.osc("sine", 700, t);
  const g = s.gain();
  o.connect(g).connect(s.out);
  let f = rnd(620, 720);
  let gap = rnd(0.7, 1);
  let ti = t;
  for (let i = int(4, 8); i > 0; i--) {
    o.frequency.setValueAtTime(f * 0.92, ti);
    o.frequency.exponentialRampToValueAtTime(f, ti + 0.09);
    env(g.gain, ti, 0.02, 0.5, 0.1);
    const t2 = ti + 0.16;
    o.frequency.setValueAtTime(f * 0.97, t2);
    o.frequency.exponentialRampToValueAtTime(f * 1.22, t2 + 0.34);
    env(g.gain, t2, 0.05, 1, 0.32);
    ti = t2 + 0.4 + gap;
    f *= 1.06;
    gap *= 0.82;
  }
  o.stop(ti);
}

/** Red-whiskered bulbul: a few short liquid up-down chirps. */
export function bulbul(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.08) * k, rnd(5000, 10000));
  if (!s) return;
  const o = s.osc("sine", 2000, t);
  const g = s.gain();
  o.connect(g).connect(s.out);
  let ti = t;
  for (let i = int(3, 6); i > 0; i--) {
    const f = rnd(1600, 2800);
    const d = rnd(0.06, 0.14);
    o.frequency.setValueAtTime(f, ti);
    o.frequency.linearRampToValueAtTime(f * rnd(1.2, 1.5), ti + d * 0.45);
    o.frequency.linearRampToValueAtTime(f * rnd(0.8, 1), ti + d);
    env(g.gain, ti, 0.01, rnd(0.6, 1), d - 0.01);
    ti += d + rnd(0.03, 0.12);
  }
  o.stop(ti + 0.05);
}

/** Common myna: harsh, varied chatter with the odd pause. */
export function myna(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.03, 0.06) * k, rnd(4000, 9000));
  if (!s) return;
  const o = s.osc("sawtooth", 1000, t);
  const bp = s.filter("bandpass", 1800, 3);
  const g = s.gain();
  o.connect(bp).connect(g).connect(s.out);
  let ti = t;
  for (let i = int(8, 18); i > 0; i--) {
    const f = rnd(500, 2400);
    const d = rnd(0.04, 0.13);
    o.frequency.setValueAtTime(f, ti);
    o.frequency.exponentialRampToValueAtTime(f * rnd(0.6, 1.6), ti + d);
    bp.frequency.setValueAtTime(f * rnd(1.5, 3), ti);
    env(g.gain, ti, 0.008, rnd(0.3, 1), d);
    ti += d + rnd(0.02, 0.15) + (Math.random() < 0.15 ? rnd(0.2, 0.5) : 0);
  }
  o.stop(ti + 0.05);
}

/** House crow: raspy falling "caw"s. */
export function crow(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.08) * k, rnd(2500, 5000));
  if (!s) return;
  const o = s.osc("sawtooth", 450, t);
  const n = s.noise(t);
  const bp = s.filter("bandpass", 1300, 2.5);
  const nbp = s.filter("bandpass", 1600, 1.5);
  const ng = s.gain(0.35);
  const g = s.gain();
  o.connect(bp);
  n.connect(nbp).connect(ng).connect(bp);
  bp.connect(g).connect(s.out);
  const f = rnd(380, 520);
  let ti = t;
  for (let i = int(2, 4); i > 0; i--) {
    o.frequency.setValueAtTime(f * 1.1, ti);
    o.frequency.exponentialRampToValueAtTime(f * 0.85, ti + 0.32);
    env(g.gain, ti, 0.03, 1, 0.3);
    ti += rnd(0.45, 0.7);
  }
  o.stop(ti);
  n.stop(ti);
}

/** Distant peacock: nasal "may-AWE", repeated. */
export function peacock(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.08) * k, rnd(2500, 4500));
  if (!s) return;
  const o = s.osc("sawtooth", 600, t);
  const bp = s.filter("bandpass", 1500, 1.5);
  const hp = s.filter("highpass", 500, 0.7);
  const g = s.gain();
  o.connect(bp).connect(hp).connect(g).connect(s.out);
  const f = rnd(560, 640);
  let ti = t;
  for (let i = int(2, 3); i > 0; i--) {
    o.frequency.setValueAtTime(f, ti);
    o.frequency.exponentialRampToValueAtTime(f * 1.45, ti + 0.25);
    env(g.gain, ti, 0.04, 0.7, 0.25);
    const t2 = ti + 0.33;
    o.frequency.setValueAtTime(f * 1.5, t2);
    o.frequency.exponentialRampToValueAtTime(f * 1.05, t2 + 0.55);
    env(g.gain, t2, 0.05, 1, 0.55);
    ti = t2 + 0.6 + rnd(0.8, 1.6);
  }
  o.stop(ti);
}

/** Owl: soft low "hoo ... hoo-hoo". */
export function owl(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.07) * k, rnd(1200, 2500));
  if (!s) return;
  const o = s.osc("sine", 320, t);
  const g = s.gain();
  o.connect(g).connect(s.out);
  const f = rnd(280, 360);
  for (const [at, d] of OWL) {
    const ti = t + at;
    o.frequency.setValueAtTime(f * 1.04, ti);
    o.frequency.exponentialRampToValueAtTime(f * 0.94, ti + d);
    env(g.gain, ti, d * 0.35, 1, d * 0.65);
  }
  o.stop(t + 1.8);
}

/** Single foreground frog: a pulsed "rrrk" or two. */
export function frog(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.09) * k, rnd(1500, 4000));
  if (!s) return;
  const o = s.osc("sawtooth", rnd(110, 180), t);
  const bp = s.filter("bandpass", rnd(500, 1100), 4);
  const g = s.gain();
  o.connect(bp).connect(g).connect(s.out);
  const rate = rnd(0.03, 0.05);
  let ti = t;
  for (let c = int(1, 3); c > 0; c--) {
    for (let i = int(3, 8); i > 0; i--) {
      env(g.gain, ti, 0.004, 1, rate * 0.7);
      ti += rate;
    }
    ti += rnd(0.25, 0.5);
  }
  o.stop(ti);
}

/** Temple bell (ghanta): inharmonic partials re-struck a few times. */
export function bell(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.08) * k, rnd(3000, 7000));
  if (!s) return;
  const f = rnd(650, 1100);
  const strikes = int(1, 4);
  const spacing = rnd(0.7, 1.3);
  const end = t + (strikes - 1) * spacing + 5;
  for (const [ratio, amp, decay] of BELL) {
    const o = s.osc("sine", f * ratio * rnd(0.998, 1.002), t);
    const pg = s.gain();
    o.connect(pg).connect(s.out);
    for (let i = 0; i < strikes; i++) {
      const ti = t + i * spacing;
      pg.gain.setValueAtTime(amp, ti);
      pg.gain.setTargetAtTime(0, ti + 0.002, decay / 3);
    }
    o.stop(end);
  }
  const n = s.noise(t);
  const hp = s.filter("highpass", 3000, 0.7);
  const ng = s.gain();
  n.connect(hp).connect(ng).connect(s.out);
  for (let i = 0; i < strikes; i++) env(ng.gain, t + i * spacing, 0.001, 0.3, 0.03);
  n.stop(t + (strikes - 1) * spacing + 0.2);
}

/** Distant dog: a short run of barks. */
export function dog(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.03, 0.07) * k, rnd(1500, 3000));
  if (!s) return;
  const o = s.osc("sawtooth", 300, t);
  const n = s.noise(t);
  const bp = s.filter("bandpass", rnd(700, 1100), 1.5);
  const nbp = s.filter("bandpass", 1200, 1);
  const ng = s.gain(0.5);
  const g = s.gain();
  o.connect(bp);
  n.connect(nbp).connect(ng).connect(bp);
  bp.connect(g).connect(s.out);
  const f = rnd(250, 420);
  let ti = t;
  for (let i = int(2, 5); i > 0; i--) {
    o.frequency.setValueAtTime(f * 1.25, ti);
    o.frequency.exponentialRampToValueAtTime(f * 0.8, ti + 0.12);
    env(g.gain, ti, 0.008, 1, 0.13);
    ti += rnd(0.22, 0.5);
  }
  o.stop(ti);
  n.stop(ti);
}

/** Rooster: "ku-ku-ruu-kooo". */
export function rooster(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.04, 0.08) * k, rnd(2500, 5000));
  if (!s) return;
  const o = s.osc("sawtooth", 500, t);
  const bp = s.filter("bandpass", 1400, 2);
  const hp = s.filter("highpass", 400, 0.7);
  const g = s.gain();
  o.connect(bp).connect(hp).connect(g).connect(s.out);
  const f = rnd(480, 560);
  let ti = t;
  for (const [d, a, b] of ROOSTER) {
    o.frequency.setValueAtTime(f * a, ti);
    o.frequency.exponentialRampToValueAtTime(f * b, ti + d);
    env(g.gain, ti, 0.02, 1, d - 0.02);
    ti += d + 0.05;
  }
  o.stop(ti);
}

/** Distant voices: a voiced buzz plus breath through two wandering formants. */
export function voices(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.025, 0.05) * k, rnd(1200, 2200));
  if (!s) return;
  const f0 = rnd(110, 220);
  const o = s.osc("sawtooth", f0, t);
  const n = s.noise(t);
  const ng = s.gain(0.3);
  const f1 = s.filter("bandpass", 500, 5);
  const f2 = s.filter("bandpass", 1500, 6);
  const f2g = s.gain(0.6);
  const g = s.gain();
  o.connect(f1);
  o.connect(f2);
  n.connect(ng);
  ng.connect(f1);
  ng.connect(f2);
  f1.connect(g);
  f2.connect(f2g).connect(g);
  g.connect(s.out);
  let ti = t;
  for (let i = int(6, 18); i > 0; i--) {
    const d = rnd(0.08, 0.22);
    f1.frequency.setValueAtTime(rnd(300, 800), ti);
    f2.frequency.setValueAtTime(rnd(900, 2300), ti);
    o.frequency.setTargetAtTime(f0 * rnd(0.9, 1.15), ti, 0.05);
    env(g.gain, ti, 0.02, rnd(0.4, 1), d);
    ti += d + rnd(0.02, 0.18);
  }
  o.stop(ti + 0.05);
  n.stop(ti + 0.05);
}

/** Pressure-cooker whistle from a nearby kitchen. */
export function cooker(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.02, 0.04) * k, rnd(5000, 9000));
  if (!s) return;
  const f = rnd(2600, 3300);
  const dur = rnd(1.4, 2.6);
  const n = s.noise(t);
  const bp = s.filter("bandpass", f, 18);
  const hp = s.filter("highpass", 5000, 0.7);
  const hg = s.gain(0.2);
  const o = s.osc("sine", f, t);
  const og = s.gain(0.3);
  const g = s.gain();
  n.connect(bp).connect(g);
  n.connect(hp).connect(hg).connect(g);
  o.connect(og).connect(g);
  g.connect(s.out);
  o.frequency.setValueAtTime(f * 0.9, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.5);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1, t + 0.5);
  g.gain.setValueAtTime(1, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.4);
  o.stop(t + dur + 0.5);
  n.stop(t + dur + 0.5);
}

/** Distant two-tone vehicle horn in town. */
export function horn(p: ShotPool, t: number, k: number) {
  const s = p.open(side(), rnd(0.02, 0.05) * k, rnd(1500, 3000));
  if (!s) return;
  const base = rnd(380, 470);
  const o1 = s.osc("square", base, t);
  const o2 = s.osc("square", base * 1.26, t);
  const bp = s.filter("bandpass", 900, 1);
  const g = s.gain();
  o1.connect(bp);
  o2.connect(bp);
  bp.connect(g).connect(s.out);
  let ti = t;
  for (let i = int(1, 3); i > 0; i--) {
    const d = i === 1 ? rnd(0.3, 0.8) : rnd(0.1, 0.2);
    g.gain.setValueAtTime(0.0001, ti);
    g.gain.exponentialRampToValueAtTime(1, ti + 0.03);
    g.gain.setValueAtTime(1, ti + d);
    g.gain.exponentialRampToValueAtTime(0.0001, ti + d + 0.05);
    ti += d + rnd(0.12, 0.25);
  }
  o1.stop(ti);
  o2.stop(ti);
}

/** Crack (close strikes only) then a long rumble; arrives after distance / speed of sound. */
export function thunder(p: ShotPool, distanceM: number) {
  const dist = Math.max(0, distanceM);
  if (!(dist <= MAX_THUNDER_M)) return;
  const t0 = p.ctx.currentTime + 0.02 + dist / SPEED_OF_SOUND;
  const near = Math.max(0, 1 - dist / 8000);
  const pan = rnd(-0.6, 0.6);
  let tr = t0;
  if (dist < CRACK_RANGE_M) {
    const c = 1 - dist / CRACK_RANGE_M;
    const s = p.open(pan, 0.2 + 0.6 * c, 3000 + 12000 * c, true);
    if (s) {
      const n = s.noise(t0);
      const hp = s.filter("highpass", 600, 0.7);
      const g = s.gain();
      n.connect(hp).connect(g).connect(s.out);
      let ti = t0;
      for (let i = int(2, 6); i > 0; i--) {
        const d = rnd(0.02, 0.08);
        env(g.gain, ti, 0.002, rnd(0.3, 0.8), d);
        ti += d + rnd(0.005, 0.04);
      }
      env(g.gain, ti, 0.003, 1, 0.6 + 0.4 * c);
      n.stop(ti + 1.2);
      tr = t0 + 0.05;
    }
  }
  const s = p.open(pan * 0.5, 0.15 + 0.55 * near, 20000, true);
  if (!s) return;
  const dur = 3.5 + Math.min(10, dist / 900);
  const n = s.noise(tr, true);
  const lp = s.filter("lowpass", 100 + 1100 * near * near, 0.9);
  const g = s.gain();
  n.connect(lp).connect(g).connect(s.out);
  lp.frequency.setTargetAtTime(70 + 250 * near, tr + 0.3, dur * 0.4);
  const att = 0.04 + 0.25 * (1 - near);
  const steps = Math.ceil(dur / 0.3);
  g.gain.setValueAtTime(0, tr);
  for (let i = 0; i < steps; i++) {
    const x = i / steps;
    const e = Math.min(1, (x + 0.02) / att) * Math.pow(1 - x, 1.4);
    g.gain.setTargetAtTime(e * rnd(0.35, 1), tr + x * dur, rnd(0.06, 0.25));
  }
  g.gain.setTargetAtTime(0, tr + dur, 0.5);
  n.stop(tr + dur + 3);
}
