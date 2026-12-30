"use client";

import { useState } from "react";
import { applyPreset, type Quality, type Settings } from "../core/settings";
import { CONTROLS } from "./controls";

const QUALITIES: { q: Quality; label: string }[] = [
  { q: "low", label: "Low" },
  { q: "medium", label: "Medium" },
  { q: "high", label: "High" },
  { q: "ultra", label: "Ultra" },
];

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="gx-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <em>{fmt(value)}</em>
    </label>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="gx-row">
      <span>{label}</span>
      <button type="button" className={on ? "gx-switch on" : "gx-switch"} aria-pressed={on} onClick={() => onChange(!on)}>
        <i />
      </button>
      <em>{on ? "On" : "Off"}</em>
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function PauseMenu({ settings, onChange, onResume, onMap, onReset }: { settings: Settings; onChange: (s: Settings) => void; onResume: () => void; onMap: () => void; onReset: () => void }) {
  const [tab, setTab] = useState<"graphics" | "audio" | "driving" | "controls">("graphics");
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  return (
    <div className="gx-overlay gx-pause" role="dialog" aria-label="Paused">
      <div className="gx-panel">
        <header>
          <h2>Paused</h2>
          <div className="gx-actions">
            <button type="button" className="gx-btn primary" onClick={onResume}>
              Resume
            </button>
            <button type="button" className="gx-btn" onClick={onMap}>
              Map
            </button>
            <button type="button" className="gx-btn" onClick={onReset}>
              Back to road
            </button>
            <a className="gx-btn ghost" href="/">
              Game Store
            </a>
          </div>
        </header>
        <nav className="gx-tabs">
          {(["graphics", "audio", "driving", "controls"] as const).map((t) => (
            <button type="button" key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </nav>
        <section className="gx-tabbody">
          {tab === "graphics" && (
            <>
              <div className="gx-row">
                <span>Quality</span>
                <div className="gx-seg">
                  {QUALITIES.map(({ q, label }) => (
                    <button type="button" key={q} className={settings.quality === q ? "on" : ""} onClick={() => onChange(applyPreset(settings, q))}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <Slider label="Draw distance" value={settings.drawDistance} min={1000} max={5000} step={100} fmt={(v) => `${(v / 1000).toFixed(1)} km`} onChange={(v) => set({ drawDistance: v })} />
              <Slider label="Render scale" value={settings.renderScale} min={0.5} max={1} step={0.05} fmt={pct} onChange={(v) => set({ renderScale: v })} />
              <Toggle label="Shadows" on={settings.shadows} onChange={(v) => set({ shadows: v })} />
              <Toggle label="Show FPS" on={settings.showFps} onChange={(v) => set({ showFps: v })} />
            </>
          )}
          {tab === "audio" && (
            <>
              <Slider label="Master" value={settings.master} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set({ master: v })} />
              <Slider label="Engine & effects" value={settings.engine} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set({ engine: v })} />
              <Slider label="Ambience" value={settings.ambience} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set({ ambience: v })} />
              <Slider label="Music" value={settings.music} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set({ music: v })} />
              <Toggle label="Music on" on={settings.musicOn} onChange={(v) => set({ musicOn: v })} />
            </>
          )}
          {tab === "driving" && (
            <div className="gx-row">
              <span>Gearbox</span>
              <div className="gx-seg">
                <button type="button" className={settings.transmission === "auto" ? "on" : ""} onClick={() => set({ transmission: "auto" })}>
                  Automatic
                </button>
                <button type="button" className={settings.transmission === "manual" ? "on" : ""} onClick={() => set({ transmission: "manual" })}>
                  Manual
                </button>
              </div>
            </div>
          )}
          {tab === "controls" && (
            <ul className="gx-keys">
              {CONTROLS.map(([k, v]) => (
                <li key={k}>
                  <kbd>{k}</kbd>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
