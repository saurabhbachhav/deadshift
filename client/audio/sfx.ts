import { audio, voice } from "./bus";

/**
 * Optional samples in `public/audio/`, tried before the synth. Only list files that are actually
 * shipped (e.g. `card: "/audio/card.webm"`); every entry is fetched on load.
 */
const FILE_SAMPLES: Partial<Record<SfxName, string>> = {};

const sampleBuf = new Map<string, AudioBuffer>();
const sampleFailed = new Set<string>();

function prefetchSamples() {
  if (typeof fetch === "undefined") return;
  for (const path of new Set(Object.values(FILE_SAMPLES))) {
    if (!path || sampleBuf.has(path) || sampleFailed.has(path)) continue;
    void fetch(path)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((ab) => audio().ctx.decodeAudioData(ab))
      .then((buf) => sampleBuf.set(path, buf))
      .catch(() => sampleFailed.add(path));
  }
}
if (typeof window !== "undefined") prefetchSamples();

function playFileSample(name: SfxName, volume: number): boolean {
  const path = FILE_SAMPLES[name];
  if (!path) return false;
  const buf = sampleBuf.get(path);
  if (!buf) {
    prefetchSamples();
    return false;
  }
  const { ctx, out } = audio();
  const g = ctx.createGain();
  g.gain.value = volume;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(g).connect(out);
  s.start();
  return true;
}

function env(out: GainNode, ctx: AudioContext, vol: number, sec: number) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, vol), ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + sec);
  g.connect(out);
  return g;
}

function osc(
  ctx: AudioContext, type: OscillatorType, f0: number, f1: number, sec: number, vol: number, out: GainNode, cutoff = 9000,
) {
  const o = ctx.createOscillator();
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = cutoff;
  o.type = type;
  o.frequency.setValueAtTime(f0, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), ctx.currentTime + sec);
  o.connect(f).connect(env(out, ctx, vol, sec));
  o.start();
  o.stop(ctx.currentTime + sec);
}

function noise(
  ctx: AudioContext, buf: AudioBuffer, cutoff: number, sec: number, vol: number, out: GainNode, falloff = 6,
) {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.setValueAtTime(cutoff, ctx.currentTime);
  f.frequency.exponentialRampToValueAtTime(cutoff / falloff, ctx.currentTime + sec);
  s.connect(f).connect(env(out, ctx, vol, sec));
  s.start();
  s.stop(ctx.currentTime + sec);
}

function layeredGun(vol: number, crackCut: number, tailCut: number, thump: number, crackVol: number, tailSec: number): boolean {
  return voice(tailSec, (ctx, n, out) => {
    osc(ctx, "square", 1800, 400, 0.02, vol * 0.15, out, 6000);
    noise(ctx, n, crackCut, 0.08, vol * crackVol, out);
    noise(ctx, n, tailCut, tailSec, vol * 0.35, out, 4);
    osc(ctx, "sine", thump, 35, tailSec * 0.7, vol * 0.45, out, 400);
  });
}

/** AK-47: low punch, sharp crack and a short room slap, detuned a little every shot so a spray never sounds looped. */
function akShot(vol: number): boolean {
  const j = () => 0.9 + Math.random() * 0.2;
  return voice(0.32, (ctx, n, out) => {
    osc(ctx, "square", 2100 * j(), 380, 0.018, vol * 0.16, out, 7000);
    noise(ctx, n, 5200 * j(), 0.06, vol * 0.7, out, 5);
    osc(ctx, "sine", 150 * j(), 38, 0.16, vol * 0.7, out, 500);
    osc(ctx, "sawtooth", 95 * j(), 45, 0.09, vol * 0.18, out, 900);
    noise(ctx, n, 1500 * j(), 0.28, vol * 0.3, out, 5);
  });
}

export type SfxName =
  | "pistol" | "shotgun" | "smg" | "rifle" | "explosion" | "throw"
  | "hit" | "head" | "kill" | "hurt" | "reload" | "reloadMag" | "reloadSlide" | "empty" | "dry"
  | "pickup" | "ammo" | "medkit" | "card" | "gunPickup" | "power" | "door" | "elevator"
  | "stepTile" | "stepCarpet" | "stepWood" | "stepConcrete" | "step"
  | "growl" | "growl2" | "groan"
  | "heart" | "creak" | "thud" | "blackout" | "burst" | "stalker" | "win" | "over"
  | "scareSting" | "scareWhisper" | "scareLunge";

export type StepSurface = "tile" | "carpet" | "wood" | "concrete" | "generic";

const STEPS: Record<StepSurface, SfxName> = {
  tile: "stepTile",
  carpet: "stepCarpet",
  wood: "stepWood",
  concrete: "stepConcrete",
  generic: "step",
};

const STEP_FLOORS: StepSurface[] = ["tile", "carpet", "carpet", "concrete", "wood", "concrete", "tile"];

export function stepForFloor(floorIndex: number): StepSurface {
  return STEP_FLOORS[floorIndex] ?? "generic";
}

function playNamed(name: SfxName, volume: number): boolean {
  const v = volume;
  switch (name) {
    case "pistol":
      return layeredGun(v, 5200, 2400, 210, 0.55, 0.2);
    case "shotgun":
      return layeredGun(v, 3200, 900, 120, 0.85, 0.45);
    case "smg":
      return layeredGun(v, 6200, 3800, 260, 0.45, 0.1);
    case "rifle":
      return akShot(v);
    case "explosion":
      return voice(2.2, (ctx, n, out) => {
        noise(ctx, n, 7000, 0.12, v * 0.9, out, 6);
        osc(ctx, "sine", 85, 24, 1.1, v * 1.1, out, 260);
        osc(ctx, "sawtooth", 60, 22, 0.7, v * 0.35, out, 500);
        noise(ctx, n, 1400, 1.9, v * 0.55, out, 8);
        noise(ctx, n, 300, 2.1, v * 0.4, out, 3);
      });
    case "throw":
      return voice(0.3, (ctx, n, out) => {
        osc(ctx, "square", 1600, 1200, 0.03, v * 0.05, out, 5000);
        noise(ctx, n, 2600, 0.25, v * 0.12, out, 3);
      });
    case "hit":
      return voice(0.06, (ctx, _, out) => {
        osc(ctx, "square", 1200, 720, 0.04, v * 0.08, out, 4000);
        osc(ctx, "triangle", 2400, 1800, 0.05, v * 0.05, out);
      });
    case "head":
      return voice(0.18, (ctx, n, out) => {
        osc(ctx, "triangle", 2100, 900, 0.12, v * 0.22, out);
        noise(ctx, n, 6000, 0.06, v * 0.12, out);
      });
    case "kill":
      return voice(0.45, (ctx, _, out) => osc(ctx, "sawtooth", 220, 40, 0.38, v * 0.14, out, 900));
    case "hurt":
      return voice(0.28, (ctx, n, out) => {
        osc(ctx, "sawtooth", 160, 65, 0.2, v * 0.28, out, 1400);
        noise(ctx, n, 400, 0.15, v * 0.1, out);
      });
    case "reloadMag":
      return voice(0.12, (ctx, n, out) => noise(ctx, n, 900, 0.07, v * 0.12, out));
    case "reloadSlide":
      return voice(0.14, (ctx, _, out) => {
        osc(ctx, "square", 280, 620, 0.1, v * 0.1, out, 2000);
        osc(ctx, "sine", 90, 40, 0.12, v * 0.08, out, 600);
      });
    case "reload": {
      const ok = voice(0.35, (ctx, n, out) => {
        noise(ctx, n, 700, 0.09, v * 0.1, out);
        osc(ctx, "square", 320, 540, 0.08, v * 0.07, out);
      });
      setTimeout(() => playNamed("reloadSlide", v * 0.85), 220);
      return ok;
    }
    case "empty":
    case "dry":
      return voice(0.1, (ctx, _, out) => {
        osc(ctx, "square", 200, 140, 0.05, v * 0.09, out, 1200);
        osc(ctx, "triangle", 800, 400, 0.04, v * 0.04, out);
      });
    case "pickup":
      if (playFileSample("pickup", v)) return true;
      return voice(0.28, (ctx, n, out) => {
        osc(ctx, "sine", 480, 1180, 0.12, v * 0.14, out);
        osc(ctx, "triangle", 960, 1520, 0.1, v * 0.07, out);
        noise(ctx, n, 1800, 0.04, v * 0.05, out);
      });
    case "ammo":
      return voice(0.2, (ctx, n, out) => {
        osc(ctx, "sine", 380, 720, 0.1, v * 0.12, out);
        noise(ctx, n, 2400, 0.06, v * 0.06, out);
      });
    case "medkit":
      return voice(0.35, (ctx, _, out) => {
        osc(ctx, "sine", 440, 880, 0.2, v * 0.15, out);
        osc(ctx, "sine", 554, 1108, 0.25, v * 0.1, out);
        osc(ctx, "triangle", 330, 440, 0.3, v * 0.06, out);
      });
    case "card":
      if (playFileSample("card", v)) return true;
      return voice(0.6, (ctx, n, out) => {
        osc(ctx, "square", 720, 1440, 0.06, v * 0.1, out, 5000);
        osc(ctx, "sine", 988, 1976, 0.32, v * 0.16, out);
        noise(ctx, n, 4200, 0.03, v * 0.04, out);
      });
    case "gunPickup":
      return voice(0.3, (ctx, n, out) => {
        osc(ctx, "sawtooth", 120, 80, 0.15, v * 0.08, out, 500);
        noise(ctx, n, 1200, 0.12, v * 0.1, out);
        osc(ctx, "sine", 200, 400, 0.18, v * 0.1, out);
      });
    case "power":
      return voice(2.8, (ctx, n, out) => {
        osc(ctx, "sawtooth", 42, 95, 2.4, v * 0.22, out, 600);
        noise(ctx, n, 800, 1.2, v * 0.08, out, 3);
        osc(ctx, "sine", 60, 120, 2.6, v * 0.35, out, 300);
      });
    case "door":
      if (playFileSample("door", v)) return true;
      return voice(0.72, (ctx, n, out) => {
        noise(ctx, n, 320, 0.5, v * 0.32, out, 6);
        noise(ctx, n, 900, 0.12, v * 0.08, out, 4);
        osc(ctx, "sawtooth", 260, 88, 0.5, v * 0.07, out, 900);
        osc(ctx, "sine", 48, 32, 0.35, v * 0.12, out, 220);
      });
    case "elevator":
      return voice(0.9, (ctx, n, out) => {
        osc(ctx, "sine", 180, 320, 0.5, v * 0.12, out, 800);
        noise(ctx, n, 600, 0.6, v * 0.2, out);
        osc(ctx, "square", 420, 380, 0.15, v * 0.05, out);
      });
    case "step":
    case "stepTile":
      return voice(0.14, (ctx, n, out) => {
        noise(ctx, n, 320, 0.1, v * 0.22, out);
        osc(ctx, "sine", 95, 50, 0.08, v * 0.15, out, 400);
      });
    case "stepCarpet":
      return voice(0.14, (ctx, n, out) => {
        noise(ctx, n, 180, 0.12, v * 0.18, out, 8);
        osc(ctx, "sine", 70, 40, 0.1, v * 0.1, out, 300);
      });
    case "stepWood":
      return voice(0.14, (ctx, n, out) => {
        noise(ctx, n, 420, 0.08, v * 0.2, out);
        osc(ctx, "triangle", 140, 70, 0.1, v * 0.14, out, 600);
      });
    case "stepConcrete":
      return voice(0.14, (ctx, n, out) => {
        noise(ctx, n, 500, 0.09, v * 0.24, out);
        osc(ctx, "sine", 110, 45, 0.07, v * 0.18, out, 500);
      });
    case "growl":
      return voice(0.95, (ctx, n, out) => {
        const f0 = 75 + Math.random() * 40;
        osc(ctx, "sawtooth", f0, f0 * 0.6, 0.85, v * 0.22, out, 380);
        noise(ctx, n, 280, 0.5, v * 0.08, out);
      });
    case "growl2":
      return voice(0.7, (ctx, _, out) => osc(ctx, "sawtooth", 55, 35, 0.65, v * 0.2, out, 320));
    case "groan":
      return voice(1.1, (ctx, n, out) => {
        osc(ctx, "sawtooth", 48, 28, 1, v * 0.15, out, 260);
        noise(ctx, n, 200, 0.4, v * 0.05, out, 10);
      });
    case "heart":
      return voice(0.22, (ctx, _, out) => {
        osc(ctx, "sine", 72, 38, 0.16, v * 0.55, out, 200);
        noise(ctx, requireNoise(ctx), 120, 0.04, v * 0.08, out);
      });
    case "creak":
      return voice(1.35, (ctx, _, out) => osc(ctx, "sawtooth", 140 + Math.random() * 90, 70, 1.2, v * 0.05, out, 650));
    case "thud":
      return voice(0.38, (ctx, _, out) => osc(ctx, "sine", 58, 28, 0.32, v * 0.85, out, 180));
    case "blackout":
      return voice(2, (ctx, n, out) => {
        noise(ctx, n, 2000, 0.22, v * 0.45, out);
        osc(ctx, "sawtooth", 130, 22, 1.6, v * 0.28, out, 450);
      });
    case "burst":
      return voice(1, (ctx, _, out) => {
        osc(ctx, "sawtooth", 540, 220, 0.85, v * 0.28, out, 2600);
        osc(ctx, "square", 580, 240, 0.8, v * 0.1, out, 2200);
      });
    case "stalker":
      return voice(3, (ctx, _, out) => {
        osc(ctx, "sawtooth", 62, 34, 2.8, v * 0.45, out, 280);
        osc(ctx, "sine", 392, 362, 2.4, v * 0.07, out);
        osc(ctx, "sine", 415, 385, 2.4, v * 0.07, out);
      });
    case "win":
      return voice(1.8, (ctx, _, out) => {
        osc(ctx, "triangle", 262, 523, 1.3, v * 0.22, out);
        osc(ctx, "triangle", 330, 659, 1.5, v * 0.18, out);
      });
    case "over":
      return voice(2.4, (ctx, _, out) => osc(ctx, "sawtooth", 220, 28, 2.1, v * 0.28, out, 750));
    case "scareSting":
      return voice(1.2, (ctx, n, out) => {
        osc(ctx, "sawtooth", 180, 40, 0.9, v * 0.35, out, 1200);
        noise(ctx, n, 5000, 0.15, v * 0.2, out);
      });
    case "scareWhisper":
      return voice(0.8, (ctx, n, out) => {
        noise(ctx, n, 400, 0.5, v * 0.06, out, 12);
        osc(ctx, "sine", 120, 80, 0.5, v * 0.04, out, 400);
      });
    case "scareLunge":
      return voice(0.5, (ctx, n, out) => {
        noise(ctx, n, 800, 0.25, v * 0.35, out);
        osc(ctx, "sawtooth", 200, 60, 0.2, v * 0.2, out, 900);
      });
    default:
      return false;
  }
}

let noiseCache: AudioBuffer | null = null;
function requireNoise(ctx: AudioContext) {
  if (!noiseCache || noiseCache.sampleRate !== ctx.sampleRate) {
    noiseCache = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate);
    const d = noiseCache.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseCache;
}

/** @param variant step surface for footstep sounds */
export function playSfx(name: SfxName, volume = 1, variant?: StepSurface): boolean {
  if (name === "step" && variant) return playSfx(STEPS[variant], volume);
  return playNamed(name, volume);
}