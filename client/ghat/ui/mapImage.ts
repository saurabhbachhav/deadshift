import { clamp, lerp, smoothstep } from "../core/noise";
import type { RoadKind, RoadNet } from "../roads/network";
import { dryness, REGIONS } from "../regions/registry";
import { seasonDry } from "../regions/season";
import { PLATEAU_Y, rawHeight, WORLD } from "../world/layout";
import { allPlaces } from "../world/places";
import { getRivers } from "../world/rivers";

/** Map canvas pixels per world metre, and its size. */
export const MAP_PPM = 0.25;
export const MAP_W = Math.round((WORLD.maxX - WORLD.minX) * MAP_PPM);
export const MAP_H = Math.round((WORLD.maxZ - WORLD.minZ) * MAP_PPM);
/** Hillshade sample spacing in metres. */
const SHADE_STEP = 12.8;
const SHADE_W = Math.round((WORLD.maxX - WORLD.minX) / SHADE_STEP);
const SHADE_H = Math.round((WORLD.maxZ - WORLD.minZ) / SHADE_STEP);

export function worldToMap(x: number, z: number): [number, number] {
  return [(x - WORLD.minX) * MAP_PPM, (z - WORLD.minZ) * MAP_PPM];
}

const ROAD_STYLE: Record<RoadKind, { w: number; casing: string; fill: string; dash?: number[] }> = {
  highway: { w: 3.4, casing: "#3b2a14", fill: "#f4c64e" },
  ghat: { w: 3, casing: "#3b2a14", fill: "#f39a3d" },
  village: { w: 2.4, casing: "#2c2a22", fill: "#efe6cf" },
  dirt: { w: 2, casing: "#3a2716", fill: "#b9773f", dash: [6, 4] },
};

/** Hillshaded relief with roads and places, drawn once. */
export function renderMap(net: RoadNet): HTMLCanvasElement {
  const shade = document.createElement("canvas");
  shade.width = SHADE_W;
  shade.height = SHADE_H;
  const sctx = shade.getContext("2d")!;
  const img = sctx.createImageData(SHADE_W, SHADE_H);
  const step = SHADE_STEP;
  const row = SHADE_W + 1;
  const hs = new Float32Array(row * (SHADE_H + 1));
  for (let j = 0; j <= SHADE_H; j++) {
    for (let i = 0; i <= SHADE_W; i++) hs[j * row + i] = rawHeight(WORLD.minX + i * step, WORLD.minZ + j * step);
  }
  for (let j = 0; j < SHADE_H; j++) {
    for (let i = 0; i < SHADE_W; i++) {
      const h = hs[j * row + i];
      const dx = hs[j * row + i + 1] - h;
      const dz = hs[(j + 1) * row + i] - h;
      // Light from the north-west.
      const light = clamp(0.72 + (-dx * 0.7 - dz * 0.7) / step * 0.55, 0.25, 1.25);
      let r: number;
      let g: number;
      let b: number;
      if (h < 0) {
        const d = smoothstep(0, -40, h);
        r = lerp(70, 34, d);
        g = lerp(132, 84, d);
        b = lerp(150, 120, d);
      } else {
        const t = clamp(h / PLATEAU_Y, 0, 1.3);
        const steep = clamp(Math.hypot(dx, dz) / step, 0, 1.5);
        r = lerp(lerp(78, 120, t), 70, steep * 0.6);
        g = lerp(lerp(138, 132, t), 76, steep * 0.6);
        b = lerp(lerp(66, 74, t), 64, steep * 0.6);
        const dry = dryness(WORLD.minX + i * step, WORLD.minZ + j * step) * (0.3 + 0.7 * seasonDry());
        r = lerp(r, 168, dry * 0.7);
        g = lerp(g, 146, dry * 0.7);
        b = lerp(b, 96, dry * 0.7);
        r *= light;
        g *= light;
        b *= light;
      }
      const o = (j * SHADE_W + i) * 4;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);

  const c = document.createElement("canvas");
  c.width = MAP_W;
  c.height = MAP_H;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(shade, 0, 0, MAP_W, MAP_H);

  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // Rivers under the roads, widening toward the sea.
  ctx.strokeStyle = "#5f9fc4";
  for (const r of getRivers()) {
    for (let i = 0; i < r.n - 1; i++) {
      const [ax, ay] = worldToMap(r.x[i], r.z[i]);
      const [bx, by] = worldToMap(r.x[i + 1], r.z[i + 1]);
      ctx.lineWidth = Math.max(1.5, r.w[i] * MAP_PPM * 1.6);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }
  // Dry nalas: sandy beds, dashed.
  ctx.strokeStyle = "#8fb0b8";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  for (const { region } of REGIONS) {
    for (const n of region.data.nalas) {
      ctx.beginPath();
      for (let i = 0; i < n.pts.length; i += 2) {
        const [px, py] = worldToMap(n.pts[i], n.pts[i + 1]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  const order: RoadKind[] = ["dirt", "village", "ghat", "highway"];
  for (const pass of ["casing", "fill"] as const) {
    for (const kind of order) {
      const st = ROAD_STYLE[kind];
      for (const r of net.roads) {
        if (r.kind !== kind) continue;
        ctx.beginPath();
        for (let i = 0; i < r.n; i += 2) {
          const [px, py] = worldToMap(r.x[i], r.z[i]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        const [ex, ey] = worldToMap(r.x[r.n - 1], r.z[r.n - 1]);
        ctx.lineTo(ex, ey);
        ctx.setLineDash(pass === "fill" && st.dash ? st.dash : []);
        ctx.strokeStyle = pass === "casing" ? st.casing : st.fill;
        ctx.lineWidth = pass === "casing" ? st.w + 1.6 : st.w;
        ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);
  return c;
}

export const PLACE_ICON: Record<string, string> = {
  town: "#ffd66b",
  village: "#ffffff",
  viewpoint: "#7fe0ff",
  waterfall: "#9fd8ff",
  temple: "#ff9a5a",
};

/** Place markers and labels, drawn live so they stay crisp at any zoom. */
export function drawPlaces(ctx: CanvasRenderingContext2D, toScreen: (x: number, z: number) => [number, number], scale: number, labels: boolean) {
  ctx.save();
  ctx.font = `600 ${Math.round(clamp(11 * scale, 10, 15))}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  for (const p of allPlaces()) {
    const [sx, sy] = toScreen(p.x, p.z);
    const r = p.kind === "town" ? 6 : 4.5;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.arc(sx, sy, r + 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PLACE_ICON[p.kind] ?? "#fff";
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    if (labels) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(10,14,10,0.75)";
      ctx.strokeText(p.name, sx, sy - r - 6);
      ctx.fillStyle = "#fff8e6";
      ctx.fillText(p.name, sx, sy - r - 6);
    }
  }
  ctx.restore();
}
