"use client";

import { useState } from "react";
import { applyPreset, type Quality, type Settings, type TrafficLevel } from "../core/settings";
import type { GhatGame } from "../game/GhatGame";
import { rupees } from "../systems/career";
import { allPlaces } from "../world/places";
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

const TRAFFIC: { t: TrafficLevel; label: string }[] = [
  { t: "off", label: "Off" },
  { t: "light", label: "Light" },
  { t: "normal", label: "Normal" },
  { t: "busy", label: "Busy" },
];

const TABS = ["routes", "travel", "journal", "graphics", "audio", "driving", "controls"] as const;
type Tab = (typeof TABS)[number];

function Routes({ game, onResume }: { game: GhatGame; onResume: () => void }) {
  const [, bump] = useState(0);
  const trip = game.trip;
  return (
    <>
      {trip && (
        <div className="gx-card current">
          <div>
            <b>{trip.service.name}</b>
            <span className="gx-muted">
              Next: {trip.stop?.name ?? "—"} · {trip.aboard.length} aboard · fares {rupees(trip.earned)}
            </span>
          </div>
          <button
            type="button"
            className="gx-btn"
            onClick={() => {
              game.abandonService();
              bump((n) => n + 1);
            }}
          >
            Cancel service
          </button>
        </div>
      )}
      <p className="gx-muted">Pick a service, drive to the first bus stand and stop beside it. Passengers pay their fare when they get off; smooth driving earns a comfort bonus.</p>
      <ul className="gx-services">
        {game.services.map((s) => (
          <li key={s.id} className="gx-card">
            <div>
              <b>{s.name}</b>
              <span className="gx-muted">
                {s.stops.length} stops · about {s.km.toFixed(1)} km
              </span>
            </div>
            <button
              type="button"
              className="gx-btn primary"
              disabled={trip?.service.id === s.id}
              onClick={() => {
                game.startService(s.id);
                onResume();
              }}
            >
              {trip?.service.id === s.id ? "Running" : "Start"}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Travel({ game, onResume }: { game: GhatGame; onResume: () => void }) {
  const stops = game.travelStops();
  return (
    <>
      <p className="gx-muted">Jump to the bus stand of any place you have discovered. New regions are open from the start.</p>
      <ul className="gx-services">
        {stops.map((s) => (
          <li key={s.id} className="gx-card">
            <div>
              <b>{s.name}</b>
              <span className="gx-muted">{s.open ? "Bus stand" : "Drive there first to unlock"}</span>
            </div>
            <button
              type="button"
              className="gx-btn primary"
              disabled={!s.open}
              onClick={() => {
                game.travelTo(s.id);
                onResume();
              }}
            >
              Travel
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function hours(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

function Journal({ game }: { game: GhatGame }) {
  const [confirm, setConfirm] = useState(false);
  const [, bump] = useState(0);
  const st = game.career.stats;
  const places = allPlaces();
  const found = new Set(game.career.data.discovered);
  const rows: [string, string][] = [
    ["Wallet", rupees(game.career.money)],
    ["Distance driven", `${st.distanceKm.toFixed(1)} km`],
    ["Time at the wheel", hours(st.driveSeconds)],
    ["Top speed", `${Math.round(st.topKmh)} km/h`],
    ["Diesel burned", `${Math.round(st.fuelLitres)} L`],
    ["Trips completed", String(st.trips)],
    ["Passengers carried", String(st.passengers)],
    ["Fares earned", rupees(st.earned)],
    ["Spent on diesel", rupees(st.spentFuel)],
    ["Spent on repairs & tows", rupees(st.spentRepairs)],
    ["Fines", `${rupees(st.fines)} (${st.finesCount})`],
    ["Collisions", String(st.crashes)],
    ["Photos taken", String(st.photos)],
  ];
  return (
    <div className="gx-journal">
      <dl className="gx-stats">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3>
          Places discovered {places.filter((p) => found.has(p.id)).length}/{places.length}
        </h3>
        <ul className="gx-discover">
          {places.map((p) => (
            <li key={p.id} className={found.has(p.id) ? "found" : ""}>
              <i>{found.has(p.id) ? "✓" : "?"}</i>
              <b>{found.has(p.id) ? p.name : "Undiscovered"}</b>
              <span>{p.kind}</span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="gx-btn ghost"
          onClick={() => {
            if (!confirm) return setConfirm(true);
            game.career.reset();
            setConfirm(false);
            bump((n) => n + 1);
          }}
        >
          {confirm ? "Tap again to wipe all progress" : "Start a new career"}
        </button>
      </div>
    </div>
  );
}

export default function PauseMenu({
  settings,
  game,
  onChange,
  onResume,
  onMap,
  onPhoto,
  onReset,
}: {
  settings: Settings;
  game: GhatGame;
  onChange: (s: Settings) => void;
  onResume: () => void;
  onMap: () => void;
  onPhoto: () => void;
  onReset: () => void;
}) {
  const [tab, setTab] = useState<Tab>("routes");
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
            <button type="button" className="gx-btn" onClick={onPhoto}>
              Photo mode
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
          {TABS.map((t) => (
            <button type="button" key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </nav>
        <section className="gx-tabbody">
          {tab === "routes" && <Routes game={game} onResume={onResume} />}
          {tab === "travel" && <Travel game={game} onResume={onResume} />}
          {tab === "journal" && <Journal game={game} />}
          {tab === "graphics" && (
            <>
              <div className="gx-row">
                <span title={settings.autoQuality ? "Picked for this device; lowered automatically if the frame rate stays low. Choose one to keep it fixed." : undefined}>
                  Quality{settings.autoQuality && <em className="gx-auto"> auto</em>}
                </span>
                <div className="gx-seg">
                  {QUALITIES.map(({ q, label }) => (
                    <button type="button" key={q} className={settings.quality === q ? "on" : ""} onClick={() => onChange(applyPreset(settings, q))}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="gx-row">
                <span title="How the Baglan plateau looks: green in the monsoon, tawny in the dry winter">Season</span>
                <div className="gx-seg">
                  <button type="button" className={settings.season === "monsoon" ? "on" : ""} onClick={() => set({ season: "monsoon" })}>
                    Monsoon
                  </button>
                  <button type="button" className={settings.season === "dry" ? "on" : ""} onClick={() => set({ season: "dry" })}>
                    Dry winter
                  </button>
                </div>
              </div>
              <Slider label="Draw distance" value={settings.drawDistance} min={1000} max={5000} step={100} fmt={(v) => `${(v / 1000).toFixed(1)} km`} onChange={(v) => set({ drawDistance: v })} />
              <Slider label="Render scale" value={settings.renderScale} min={0.5} max={1} step={0.05} fmt={pct} onChange={(v) => set({ renderScale: v })} />
              <Toggle label="Shadows" on={settings.shadows} onChange={(v) => set({ shadows: v })} />
              <Toggle label="Live mirrors" on={settings.mirrors} onChange={(v) => set({ mirrors: v })} />
              <Slider label="Field of view" value={settings.fov} min={45} max={80} step={1} fmt={(v) => `${v}°`} onChange={(v) => set({ fov: v })} />
              <Toggle label="Show HUD" on={settings.showHud} onChange={(v) => set({ showHud: v })} />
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
            <>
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
              <div className="gx-row">
                <span>Traffic</span>
                <div className="gx-seg">
                  {TRAFFIC.map(({ t, label }) => (
                    <button type="button" key={t} className={settings.traffic === t ? "on" : ""} onClick={() => set({ traffic: t })}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <Toggle label="Fuel & damage" on={settings.wear} onChange={(v) => set({ wear: v })} />
            </>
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
