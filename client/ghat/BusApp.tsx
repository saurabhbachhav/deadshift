"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { BusGame, type BusHud, type BusSettings, type CameraMode } from "./game";
import type { TimeMode, Weather } from "./atmosphere";
import type { Quality } from "./world";

const SETTINGS_KEY = "ghat-express-settings";

const DEFAULTS: BusSettings = { quality: "medium", sensitivity: 1, master: 0.8, engine: 0.8, music: 0.6, musicOn: true };

function loadSettings(): BusSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultsForDevice();
    const parsed = JSON.parse(raw) as Partial<BusSettings>;
    return { ...DEFAULTS, ...parsed };
  } catch {
    return defaultsForDevice();
  }
}

function defaultsForDevice(): BusSettings {
  const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
  return { ...DEFAULTS, quality: coarse ? "low" : "medium" };
}

const CONTROLS: [string, string][] = [
  ["W / ↑", "Accelerate"],
  ["S / ↓", "Brake, then reverse"],
  ["A D / ← →", "Steer"],
  ["Space", "Handbrake"],
  ["H", "Horn (hold)"],
  ["L", "Headlights"],
  ["Q / E / X", "Left / right indicator, hazards"],
  ["C", "Camera: chase, driver's seat, drone"],
  ["T", "Time: day, night, cycle"],
  ["F", "Weather: clear, rain, fog"],
  ["M", "Music"],
  ["R", "Reset onto the road"],
  ["Esc", "Pause"],
];

const START = 140;
const SWEEP = 260;
const MAX_KMH = 100;

function arc(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}

function Speedometer({ hud }: { hud: BusHud }) {
  const kmhA = START + (Math.min(hud.kmh, MAX_KMH) / MAX_KMH) * SWEEP;
  const rpmA = START + Math.min(1, Math.max(0, (hud.rpm - 600) / 2100)) * SWEEP;
  const ticks = [];
  for (let v = 0; v <= MAX_KMH; v += 10) {
    const a = ((START + (v / MAX_KMH) * SWEEP - 90) * Math.PI) / 180;
    const major = v % 20 === 0;
    ticks.push(
      <g key={v}>
        <line x1={100 + Math.cos(a) * 78} y1={100 + Math.sin(a) * 78} x2={100 + Math.cos(a) * (major ? 68 : 72)} y2={100 + Math.sin(a) * (major ? 68 : 72)} className={major ? "gx-tick major" : "gx-tick"} />
        {major && <text x={100 + Math.cos(a) * 57} y={100 + Math.sin(a) * 57 + 4} className="gx-tick-label">{v}</text>}
      </g>,
    );
  }
  const na = ((kmhA - 90) * Math.PI) / 180;
  return (
    <div className="gx-speedo gx-glass">
      <svg viewBox="0 0 200 200">
        <path d={arc(100, 100, 88, START, START + SWEEP)} className="gx-rpm-track" />
        <path d={arc(100, 100, 88, START, Math.max(START + 0.5, rpmA))} className={hud.rpm > 2350 ? "gx-rpm hot" : "gx-rpm"} />
        {ticks}
        <line x1={100} y1={100} x2={100 + Math.cos(na) * 70} y2={100 + Math.sin(na) * 70} className="gx-needle" />
        <circle cx={100} cy={100} r={6} className="gx-hub" />
        <text x={100} y={140} className="gx-speed">{Math.round(hud.kmh)}</text>
        <text x={100} y={155} className="gx-unit">km/h</text>
      </svg>
      <div className="gx-gears">
        {["R", "N", "1", "2", "3", "4", "5"].map((g) => (
          <span key={g} className={hud.gear === g ? "on" : ""}>{g}</span>
        ))}
      </div>
      <div className="gx-tells">
        <span className={hud.indicator === 1 || hud.indicator === 2 ? "on blink" : ""} title="Left indicator">◀</span>
        <span className={hud.lights ? "on lights" : ""} title="Headlights">◉</span>
        <span className={hud.handbrake ? "on brake" : ""} title="Handbrake">(P)</span>
        <span className={hud.indicator === -1 || hud.indicator === 2 ? "on blink" : ""} title="Right indicator">▶</span>
      </div>
    </div>
  );
}

function Slider({ label, value, onChange, min = 0, max = 1, step = 0.05 }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number;
}) {
  return (
    <label className="gx-slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <b>{Math.round(((value - min) / (max - min)) * 100)}%</b>
    </label>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="gx-seg" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const QUALITY_OPTIONS: [Quality, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"]];

function PauseMenu({ settings, onSettings, onResume, onReset }: {
  settings: BusSettings; onSettings: (s: BusSettings) => void; onResume: () => void; onReset: () => void;
}) {
  const [tab, setTab] = useState<"settings" | "controls">("settings");
  const set = (p: Partial<BusSettings>) => onSettings({ ...settings, ...p });
  return (
    <div className="gx-modal" role="dialog" aria-label="Paused">
      <div className="gx-pause gx-glass">
        <h2>Paused</h2>
        <Segmented value={tab} options={[["settings", "Settings"], ["controls", "Controls"]]} onChange={setTab} />
        {tab === "settings" ? (
          <div className="gx-settings">
            <div className="gx-row">
              <span>Graphics</span>
              <Segmented value={settings.quality} options={QUALITY_OPTIONS} onChange={(quality) => set({ quality })} />
            </div>
            <Slider label="Steering sensitivity" value={settings.sensitivity} min={0.5} max={1.5} onChange={(sensitivity) => set({ sensitivity })} />
            <Slider label="Master volume" value={settings.master} onChange={(master) => set({ master })} />
            <Slider label="Engine & effects" value={settings.engine} onChange={(engine) => set({ engine })} />
            <Slider label="Music" value={settings.music} onChange={(music) => set({ music })} />
            <label className="gx-check">
              <input type="checkbox" checked={settings.musicOn} onChange={(e) => set({ musicOn: e.target.checked })} />
              <span>Play music</span>
            </label>
          </div>
        ) : (
          <dl className="gx-controls">
            {CONTROLS.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
        )}
        <div className="gx-actions">
          <button type="button" className="gx-btn primary" onClick={onResume}>Resume</button>
          <button type="button" className="gx-btn" onClick={onReset}>Reset onto road</button>
          <a className="gx-btn ghost" href="/">← Game Store</a>
        </div>
      </div>
    </div>
  );
}

function TouchControls({ game }: { game: React.RefObject<BusGame | null> }) {
  const wheel = useRef<HTMLDivElement>(null);
  const [angle, setAngle] = useState(0);
  const pointer = useRef<number | null>(null);

  const steerFrom = (e: RPointerEvent<HTMLDivElement>) => {
    const r = wheel.current!.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    const s = Math.max(-1, Math.min(1, dx));
    setAngle(s * 120);
    game.current?.setTouch({ steer: -s });
  };
  const release = () => {
    pointer.current = null;
    setAngle(0);
    game.current?.setTouch({ steer: 0 });
  };
  const pedal = (key: "throttle" | "brake") => ({
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      game.current?.setTouch({ [key]: 1 });
    },
    onPointerUp: () => game.current?.setTouch({ [key]: 0 }),
    onPointerCancel: () => game.current?.setTouch({ [key]: 0 }),
  });

  return (
    <div className="gx-touch">
      <div
        ref={wheel}
        className="gx-wheel"
        style={{ transform: `rotate(${angle}deg)` }}
        onPointerDown={(e) => {
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          steerFrom(e);
        }}
        onPointerMove={(e) => { if (pointer.current === e.pointerId) steerFrom(e); }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <span />
      </div>
      <div className="gx-pedals">
        <button type="button" className="gx-pedal horn" onPointerDown={() => game.current?.hornDown()} onPointerUp={() => game.current?.hornUp()} onPointerCancel={() => game.current?.hornUp()}>Horn</button>
        <button
          type="button"
          className="gx-pedal hb"
          onPointerDown={() => game.current?.setTouch({ handbrake: true })}
          onPointerUp={() => game.current?.setTouch({ handbrake: false })}
          onPointerCancel={() => game.current?.setTouch({ handbrake: false })}
        >
          Hand&shy;brake
        </button>
        <button type="button" className="gx-pedal brake" {...pedal("brake")}>Brake</button>
        <button type="button" className="gx-pedal gas" {...pedal("throttle")}>Gas</button>
      </div>
    </div>
  );
}

const WEATHER_LABEL: Record<Weather, string> = { clear: "☀ Clear", rain: "🌧 Rain", fog: "🌫 Fog" };
const TIME_LABEL: Record<TimeMode, string> = { day: "Day", night: "Night", cycle: "Cycle" };
const CAMERA_LABEL: Record<CameraMode, string> = { chase: "Chase", cockpit: "Driver", drone: "Drone" };

export default function BusApp() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<BusGame | null>(null);
  const [settings, setSettings] = useState<BusSettings>(DEFAULTS);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<BusHud | null>(null);
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  const [touch, setTouch] = useState(false);
  const [error, setError] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    const s = loadSettings();
    setSettings(s);
    setTouch(window.matchMedia("(pointer: coarse)").matches);
    let g: BusGame;
    try {
      g = new BusGame(canvas.current!, s, {
        onHud: setHud,
        onToast: (text) => setToast({ text, key: performance.now() }),
        onEscape: () => { if (startedRef.current) setPaused((p) => !p); },
        onReady: () => setReady(true),
      });
    } catch (err) {
      console.error("Ghat Express failed to start", err);
      setError(true);
      return;
    }
    game.current = g;
    return () => {
      g.dispose();
      game.current = null;
    };
  }, []);

  useEffect(() => {
    game.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const updateSettings = useCallback((s: BusSettings) => {
    setSettings(s);
    game.current?.setSettings(s);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      /* storage unavailable: settings last for this session */
    }
  }, []);

  const start = () => {
    game.current?.start();
    startedRef.current = true;
    setStarted(true);
  };

  const minimapRef = useCallback((el: HTMLCanvasElement | null) => {
    game.current?.setMinimap(el);
  }, []);

  return (
    <div className="gx-root">
      <canvas ref={canvas} className="gx-canvas" />

      {error && (
        <div className="gx-modal">
          <div className="gx-pause gx-glass">
            <h2>Can&apos;t start the drive</h2>
            <p>Your browser couldn&apos;t start 3D graphics. Try another browser or enable hardware acceleration.</p>
            <div className="gx-actions"><a className="gx-btn primary" href="/">← Game Store</a></div>
          </div>
        </div>
      )}

      {!started && !error && (
        <div className="gx-start">
          <a className="gx-back" href="/">← Game Store</a>
          <div className="gx-start-card gx-glass">
            <p className="gx-kicker">पहाड़ी सफ़र · Himalayan ghat drive</p>
            <h1>Ghat Express</h1>
            <p className="gx-lede">
              Take the old state bus up the switchbacks. Hairpins, chai stops, prayer flags and a long drop past the parapet.
              No timer, no traffic — just the road.
            </p>
            <div className="gx-row">
              <span>Graphics</span>
              <Segmented value={settings.quality} options={QUALITY_OPTIONS} onChange={(quality) => updateSettings({ ...settings, quality })} />
            </div>
            <button type="button" className="gx-btn primary big" disabled={!ready} onClick={start}>
              {ready ? "Start driving" : "Building the road…"}
            </button>
            <ul className="gx-mini-controls">
              <li><kbd>W A S D</kbd> drive</li>
              <li><kbd>Space</kbd> handbrake</li>
              <li><kbd>H</kbd> horn</li>
              <li><kbd>C</kbd> camera</li>
              <li><kbd>Esc</kbd> pause</li>
            </ul>
          </div>
        </div>
      )}

      {started && hud && (
        <>
          <div className="gx-top">
            <div className="gx-chip gx-glass">
              <small>Next town</small>
              <b>{hud.town}</b>
              <span>{hud.townKm} km</span>
            </div>
            <div className="gx-chip gx-glass clock"><b>{hud.clock}</b></div>
            <div className="gx-toolbar gx-glass">
              <button type="button" onClick={() => game.current?.cycleCamera()} title="Camera (C)">🎥 {CAMERA_LABEL[hud.camera]}</button>
              <button type="button" onClick={() => game.current?.cycleTime()} title="Time (T)">🕒 {TIME_LABEL[hud.timeMode]}</button>
              <button type="button" onClick={() => game.current?.cycleWeather()} title="Weather (F)">{WEATHER_LABEL[hud.weather]}</button>
              <button type="button" className={hud.lights ? "on" : ""} onClick={() => game.current?.toggleLights()} title="Headlights (L)">💡</button>
              <button
                type="button"
                className={hud.musicOn ? "on" : ""}
                onClick={() => {
                  const on = game.current?.toggleMusic();
                  if (on !== undefined) updateSettings({ ...settings, musicOn: on });
                }}
                title="Music (M)"
              >
                ♪
              </button>
              <button type="button" onClick={() => setPaused(true)} title="Pause (Esc)">❚❚</button>
            </div>
          </div>

          {toast && <div key={toast.key} className="gx-toast">{toast.text}</div>}

          <Speedometer hud={hud} />

          <div className="gx-nav gx-glass">
            <canvas ref={minimapRef} className="gx-minimap" />
            <dl>
              <div><dt>Altitude</dt><dd>{hud.altitude.toLocaleString("en-IN")} m</dd></div>
              <div><dt>Driven</dt><dd>{hud.km.toFixed(1)} km</dd></div>
              <div><dt>Heading</dt><dd>{hud.heading}</dd></div>
            </dl>
          </div>

          {!touch && <div className="gx-hint">Esc to pause · H horn · C camera</div>}
          {touch && !paused && <TouchControls game={game} />}
        </>
      )}

      {paused && (
        <PauseMenu
          settings={settings}
          onSettings={updateSettings}
          onResume={() => setPaused(false)}
          onReset={() => {
            game.current?.resetToRoad();
            setPaused(false);
          }}
        />
      )}
    </div>
  );
}
