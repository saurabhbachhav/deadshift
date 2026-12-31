import type { Season } from "../regions/season";

export type Quality = "low" | "medium" | "high" | "ultra";
export type CameraMode = "chase" | "driver" | "bumper" | "orbit";

export interface Settings {
  quality: Quality;
  /** Terrain draw distance in metres. */
  drawDistance: number;
  shadows: boolean;
  /** Fraction of the device pixel ratio to render at. */
  renderScale: number;
  master: number;
  engine: number;
  ambience: number;
  music: number;
  musicOn: boolean;
  transmission: "auto" | "manual";
  /** Look of the real regions (Vinchure): monsoon green or dry winter. */
  season: Season;
  showFps: boolean;
  traffic: TrafficLevel;
  /** Live side mirrors in the cab view. */
  mirrors: boolean;
  /** Fuel use and body damage. */
  wear: boolean;
  /** Chase camera field of view, degrees. */
  fov: number;
  showHud: boolean;
  /** Quality is still the automatic pick, so it may be lowered when frame rate stays poor. */
  autoQuality: boolean;
}

export type TrafficLevel = "off" | "light" | "normal" | "busy";
export const TRAFFIC_COUNT: Record<TrafficLevel, number> = { off: 0, light: 10, normal: 20, busy: 34 };

export interface QualityPreset {
  drawDistance: number;
  /** Multiplier on the terrain LOD switch distances. */
  detail: number;
  floraDistance: number;
  shadows: boolean;
  shadowMap: number;
  renderScale: number;
  post: "low" | "medium" | "high";
  /** Grass radius around the camera (m) and blade-count multiplier. */
  grass: { radius: number; density: number };
}

export const PRESETS: Record<Quality, QualityPreset> = {
  low: { drawDistance: 1400, detail: 0.6, floraDistance: 320, shadows: false, shadowMap: 1024, renderScale: 0.75, post: "low", grass: { radius: 35, density: 0.25 } },
  medium: { drawDistance: 2200, detail: 0.85, floraDistance: 520, shadows: true, shadowMap: 1024, renderScale: 0.9, post: "medium", grass: { radius: 55, density: 0.45 } },
  high: { drawDistance: 3200, detail: 1, floraDistance: 760, shadows: true, shadowMap: 2048, renderScale: 1, post: "high", grass: { radius: 75, density: 0.7 } },
  ultra: { drawDistance: 4500, detail: 1.35, floraDistance: 1000, shadows: true, shadowMap: 4096, renderScale: 1, post: "high", grass: { radius: 100, density: 1.1 } },
};

const KEY = "ghat-express:settings:v2";

export function defaultSettings(): Settings {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  const touch = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
  // Start conservative; the game steps down further on its own if frame rate stays low.
  const quality: Quality = cores >= 8 && !touch ? "medium" : "low";
  const p = PRESETS[quality];
  return {
    quality,
    drawDistance: p.drawDistance,
    shadows: p.shadows,
    renderScale: p.renderScale,
    master: 0.8,
    engine: 0.8,
    ambience: 0.7,
    music: 0.45,
    musicOn: false,
    transmission: "auto",
    season: "monsoon",
    showFps: false,
    traffic: "normal",
    mirrors: true,
    wear: true,
    fov: 58,
    showHud: true,
    autoQuality: true,
  };
}

export function applyPreset(s: Settings, q: Quality): Settings {
  const p = PRESETS[q];
  return { ...s, quality: q, drawDistance: p.drawDistance, shadows: p.shadows, renderScale: p.renderScale, autoQuality: false };
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return base;
    const s = saved as Record<string, unknown>;
    const num = (k: keyof Settings, lo: number, hi: number) => {
      const v = s[k];
      return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : (base[k] as number);
    };
    const bool = (k: keyof Settings) => (typeof s[k] === "boolean" ? (s[k] as boolean) : (base[k] as boolean));
    return {
      quality: typeof s.quality === "string" && s.quality in PRESETS ? (s.quality as Quality) : base.quality,
      drawDistance: num("drawDistance", 800, 6000),
      shadows: bool("shadows"),
      renderScale: num("renderScale", 0.5, 1),
      master: num("master", 0, 1),
      engine: num("engine", 0, 1),
      ambience: num("ambience", 0, 1),
      music: num("music", 0, 1),
      musicOn: bool("musicOn"),
      transmission: s.transmission === "manual" || s.transmission === "auto" ? s.transmission : base.transmission,
      season: s.season === "dry" || s.season === "monsoon" ? s.season : base.season,
      showFps: bool("showFps"),
      traffic: typeof s.traffic === "string" && s.traffic in TRAFFIC_COUNT ? (s.traffic as TrafficLevel) : base.traffic,
      mirrors: bool("mirrors"),
      wear: bool("wear"),
      fov: num("fov", 45, 80),
      showHud: bool("showHud"),
      autoQuality: bool("autoQuality"),
    };
  } catch (err) {
    console.error("Ghat Express: ignoring unreadable saved settings", err);
    return base;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: settings simply won't persist */
  }
}
