"use client";

import type { HudState } from "../game/GhatGame";
import { rupees } from "../systems/career";

const SPEED_MAX = 140;
const RPM_MAX = 3000;
const RPM_RED = 2800;
const GEARS = ["R", "N", "1", "2", "3"];

/** Arc from 225° to −45° (clockwise), as an SVG path. */
function arc(cx: number, cy: number, r: number, from: number, to: number) {
  const a0 = ((225 - from * 270) * Math.PI) / 180;
  const a1 = ((225 - to * 270) * Math.PI) / 180;
  const x0 = cx + r * Math.cos(a0);
  const y0 = cy - r * Math.sin(a0);
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy - r * Math.sin(a1);
  const large = (to - from) * 270 > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

function Speedo({ h }: { h: HudState }) {
  const s = Math.min(1, h.kmh / SPEED_MAX);
  const r = Math.min(1, h.rpm / RPM_MAX);
  const ticks = [];
  for (let k = 0; k <= SPEED_MAX; k += 10) {
    const a = ((225 - (k / SPEED_MAX) * 270) * Math.PI) / 180;
    const major = k % 20 === 0;
    ticks.push(
      <line
        key={k}
        x1={100 + Math.cos(a) * (major ? 70 : 74)}
        y1={100 - Math.sin(a) * (major ? 70 : 74)}
        x2={100 + Math.cos(a) * 80}
        y2={100 - Math.sin(a) * 80}
        className={major ? "gx-tick major" : "gx-tick"}
      />,
    );
    if (major)
      ticks.push(
        <text key={`t${k}`} x={100 + Math.cos(a) * 58} y={100 - Math.sin(a) * 58 + 4} className="gx-ticklabel">
          {k}
        </text>,
      );
  }
  return (
    <svg className="gx-speedo" viewBox="0 0 200 200" aria-label={`${Math.round(h.kmh)} kilometres per hour`}>
      <circle cx="100" cy="100" r="96" className="gx-dial-bg" />
      <path d={arc(100, 100, 88, 0, 1)} className="gx-rpm-track" />
      <path d={arc(100, 100, 88, RPM_RED / RPM_MAX, 1)} className="gx-rpm-red" />
      {r > 0.01 && <path d={arc(100, 100, 88, 0, r)} className={h.rpm > RPM_RED ? "gx-rpm hot" : "gx-rpm"} />}
      {ticks}
      <path d={arc(100, 100, 80, 0, Math.max(0.002, s))} className="gx-speed-arc" />
      <text x="100" y="108" className="gx-kmh">
        {Math.round(h.kmh)}
      </text>
      <text x="100" y="126" className="gx-unit">
        km/h
      </text>
      <g transform="translate(100 160)">
        <rect x="-26" y="-15" width="52" height="28" rx="7" className="gx-gearbox" />
        <text x="-8" y="6" className={h.gear === "R" ? "gx-gear rev" : "gx-gear"}>
          {h.gear}
        </text>
        <text x="13" y="4" className="gx-mode">
          {h.transmission === "auto" ? "A" : "M"}
        </text>
        {GEARS.map((g, i) => (
          <text key={g} x={(i - 2) * 11} y="26" className={h.gear === g ? (g === "R" ? "gx-gearpip on rev" : "gx-gearpip on") : "gx-gearpip"}>
            {g}
          </text>
        ))}
      </g>
    </svg>
  );
}

function Bar({ label, value, warn }: { label: string; value: number; warn: boolean }) {
  return (
    <div className={warn ? "gx-bar warn" : "gx-bar"}>
      <span>{label}</span>
      <div>
        <i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
      </div>
    </div>
  );
}

function compass(heading: number) {
  // Heading 0 faces south; convert to a bearing clockwise from north.
  const bearing = ((180 - (heading * 180) / Math.PI) % 360 + 360) % 360;
  const names = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return { bearing, name: names[Math.round(bearing / 45) % 8] };
}

function distance(m: number) {
  return m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}

function RouteCard({ r }: { r: NonNullable<HudState["route"]> }) {
  return (
    <div className="gx-route">
      <div className="gx-route-name">{r.name}</div>
      <div className="gx-route-next">
        <span>
          Stop {r.stop}/{r.stops}
        </span>
        <b>{r.next}</b>
        <em>{r.boarding ? (r.waiting > 0 ? `${r.waiting} boarding` : "Doors open") : distance(r.dist)}</em>
      </div>
      <div className="gx-route-meta">
        <span>
          Aboard {r.aboard}/{r.capacity}
        </span>
        <span className={r.comfort < 60 ? "bad" : ""}>Comfort {Math.round(r.comfort)}%</span>
        <span>Fares {rupees(r.earned)}</span>
      </div>
    </div>
  );
}

export default function Hud({ h, minimapRef, toast }: { h: HudState; minimapRef: (c: HTMLCanvasElement | null) => void; toast: string | null }) {
  const c = compass(h.heading);
  return (
    <div className="gx-hud">
      {h.route && <RouteCard r={h.route} />}
      <div className={h.money < 0 ? "gx-money bad" : "gx-money"}>{rupees(h.money)}</div>
      {h.prompt && <div className="gx-prompt">{h.prompt}</div>}
      <div className="gx-location">
        {h.place && <div className="gx-place">{h.place}</div>}
        <div className="gx-road">{h.road ?? "Off road"}</div>
        <div className="gx-alt">
          {c.name} · {Math.round(h.altitude)} m
        </div>
      </div>

      <div className="gx-minimap-wrap">
        <canvas ref={minimapRef} width={220} height={220} className="gx-minimap" />
        <div className="gx-north" style={{ transform: `rotate(${-c.bearing}deg) translateY(-118px)` }}>
          N
        </div>
      </div>

      <div className="gx-cluster">
        <Speedo h={h} />
        <div className="gx-bars">
          <Bar label="Fuel" value={h.fuel} warn={h.fuel < 0.15} />
          <Bar label="Body" value={1 - h.damage} warn={h.damage > 0.7} />
          <div className="gx-tells">
            <span className={h.indicator === 1 || h.indicator === 2 ? "on blink" : ""}>◀</span>
            <span className={h.lights ? "on lamp" : ""}>◉</span>
            <span className={h.indicator === -1 || h.indicator === 2 ? "on blink" : ""}>▶</span>
          </div>
        </div>
      </div>

      {toast && <div className="gx-toast">{toast}</div>}
    </div>
  );
}
