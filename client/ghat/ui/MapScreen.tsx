"use client";

import { useEffect, useRef, useState } from "react";
import { allPlaces } from "../world/places";
import { drawPlaces, MAP_H, MAP_PPM, MAP_W, worldToMap } from "./mapImage";
import { drawPoi, drawTarget, type Poi, POI_LEGEND } from "./poi";

const LEGEND: [string, string][] = [
  ["#f4c64e", "Highway"],
  ["#f39a3d", "Ghat road"],
  ["#efe6cf", "Village road"],
  ["#b9773f", "Kaccha track"],
];

/** Full-screen map: drag to pan, wheel to zoom, centred on the bus when opened. */
export default function MapScreen({
  map,
  bus,
  pois,
  target,
  discovered,
  gps,
  waypoint,
  onWaypoint,
  onClose,
}: {
  map: HTMLCanvasElement;
  bus: { x: number; z: number; heading: number };
  pois: Poi[];
  target: { x: number; z: number; name: string } | null;
  discovered: string[];
  gps: { name: string; km: number; pts: { x: number; z: number }[] } | null;
  waypoint: string | null;
  onWaypoint: (placeId: string | null) => void;
  onClose: () => void;
}) {
  const found = new Set(discovered);
  const ref = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState(() => ({ cx: bus.x, cz: bus.z, scale: 0.5 }));
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [sel, setSel] = useState<string | null>(waypoint);
  const selPlace = allPlaces().find((p) => p.id === sel) ?? null;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#1d3a4a";
    ctx.fillRect(0, 0, w, h);
    // view.scale is screen px per map px.
    const [mx, my] = worldToMap(view.cx, view.cz);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(map, w / 2 - mx * view.scale, h / 2 - my * view.scale, MAP_W * view.scale, MAP_H * view.scale);
    const ppm = MAP_PPM * view.scale;
    const toScreen = (x: number, z: number): [number, number] => [w / 2 + (x - view.cx) * ppm, h / 2 + (z - view.cz) * ppm];
    drawPlaces(ctx, toScreen, 1.2, true);
    if (gps && gps.pts.length > 1) {
      ctx.lineJoin = ctx.lineCap = "round";
      for (const [lw, col] of [[7, "rgba(10,30,60,0.8)"], [4, "#3cc8ff"]] as const) {
        ctx.beginPath();
        gps.pts.forEach((q, k) => {
          const [px, py] = toScreen(q.x, q.z);
          if (k) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        });
        ctx.lineWidth = lw;
        ctx.strokeStyle = col;
        ctx.stroke();
      }
    }
    const iconScale = Math.max(0.9, Math.min(1.4, view.scale * 1.2));
    for (const p of pois) {
      const [px, py] = toScreen(p.x, p.z);
      drawPoi(ctx, px, py, p.kind, iconScale);
    }
    if (target) {
      const [tx, ty] = toScreen(target.x, target.z);
      drawTarget(ctx, tx, ty, 0, 1.3);
    }
    const [bx, by] = toScreen(bus.x, bus.z);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(bus.heading - Math.PI);
    ctx.fillStyle = "#ffcf3a";
    ctx.strokeStyle = "#5a1d12";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(10, 11);
    ctx.lineTo(0, 5);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [map, bus, view, pois, target, gps]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyM" || e.code === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const metresPerPx = 1 / MAP_PPM / view.scale;
  return (
    <div className="gx-overlay gx-map">
      <canvas
        ref={ref}
        className="gx-mapcanvas"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY };
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x;
          const dy = e.clientY - drag.current.y;
          drag.current = { x: e.clientX, y: e.clientY };
          setView((v) => ({ ...v, cx: v.cx - dx * metresPerPx, cz: v.cz - dy * metresPerPx }));
        }}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => setView((v) => ({ ...v, scale: Math.max(0.25, Math.min(3, v.scale * Math.exp(-e.deltaY * 0.0015))) }))}
      />
      <div className="gx-mapside">
        <h2>Sahyadri Ghats</h2>
        <p className="gx-muted">Drag to pan · scroll to zoom · M to close</p>
        <p className="gx-muted">Baglan roads and nalas © OpenStreetMap contributors · terrain from SRTM</p>
        <ul className="gx-legend">
          {LEGEND.map(([c, l]) => (
            <li key={l}>
              <i style={{ background: c }} />
              {l}
            </li>
          ))}
          {POI_LEGEND.map((l) => (
            <li key={l.kind}>
              <i className="dot" style={{ background: l.fill }}>
                {l.glyph}
              </i>
              {l.label}
            </li>
          ))}
        </ul>
        {target && (
          <button type="button" className="gx-btn primary" onClick={() => setView((v) => ({ ...v, cx: target.x, cz: target.z, scale: Math.max(v.scale, 1) }))}>
            Next stop: {target.name}
          </button>
        )}
        {gps && (
          <p className="gx-muted">
            GPS: {gps.name} · {gps.km.toFixed(1)} km by road
          </p>
        )}
        {selPlace && (
          <button type="button" className="gx-btn primary" onClick={() => onWaypoint(waypoint === selPlace.id ? null : selPlace.id)}>
            {waypoint === selPlace.id ? `Clear GPS to ${selPlace.name}` : `Set GPS to ${selPlace.name}`}
          </button>
        )}
        {waypoint && waypoint !== sel && (
          <button type="button" className="gx-btn" onClick={() => onWaypoint(null)}>
            Clear GPS
          </button>
        )}
        <h3>
          Places · {allPlaces().filter((p) => found.has(p.id)).length}/{allPlaces().length} discovered
        </h3>
        <ul className="gx-places">
          {allPlaces().map((p) => (
            <li key={p.id} className={found.has(p.id) ? "found" : ""}>
              <button
                type="button"
                onClick={() => {
                  setSel(p.id);
                  setView((v) => ({ ...v, cx: p.x, cz: p.z, scale: Math.max(v.scale, 1) }));
                }}
              >
                <b>
                  {found.has(p.id) ? "✓ " : ""}
                  {p.name}
                </b>
                <span>{p.kind}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="gx-actions">
          <button type="button" className="gx-btn" onClick={() => setView({ cx: bus.x, cz: bus.z, scale: 1 })}>
            Find my bus
          </button>
          <button type="button" className="gx-btn primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
