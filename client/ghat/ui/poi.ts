import type { DepotKind } from "../systems/depots";

export interface Poi {
  kind: DepotKind;
  name: string;
  x: number;
  z: number;
}

const STYLE: Record<DepotKind, { fill: string; glyph: string; label: string }> = {
  stand: { fill: "#c8372d", glyph: "B", label: "Bus stand" },
  pump: { fill: "#e9a321", glyph: "P", label: "Petrol pump" },
  garage: { fill: "#5f6f7d", glyph: "G", label: "Garage" },
  checkpost: { fill: "#2a4ea0", glyph: "C", label: "Police checkpost" },
};

export const POI_LEGEND = (Object.keys(STYLE) as DepotKind[]).map((k) => ({ kind: k, ...STYLE[k] }));

export function drawPoi(ctx: CanvasRenderingContext2D, x: number, y: number, kind: DepotKind, scale = 1) {
  const s = STYLE[kind];
  const r = 7 * scale;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = s.fill;
  ctx.fill();
  ctx.lineWidth = 1.5 * scale;
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = `700 ${Math.round(9 * scale)}px system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(s.glyph, x, y + 0.5);
  ctx.textBaseline = "alphabetic";
}

/** Pulsing ring for the next stop. */
export function drawTarget(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, scale = 1) {
  const r = (10 + 3 * Math.sin(t * 4)) * scale;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = 3 * scale;
  ctx.strokeStyle = "#ffd23a";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, 3.5 * scale, 0, Math.PI * 2);
  ctx.fillStyle = "#ffd23a";
  ctx.fill();
}
