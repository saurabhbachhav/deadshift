import { MAP_H, MAP_W, STREET_F, solid } from "../shared/game";
import type { PlayerSnap, Snapshot } from "../shared/game";

const SIZE = 132;
const PAD = 6;

/** Top-down schematic — GTA-style corner minimap. */
export function drawMinimap(
  canvas: HTMLCanvasElement | null,
  snap: Snapshot,
  me: PlayerSnap,
  beacon?: { kind: "card" | "up" | "down" | "enter"; x: number; z: number },
) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = "rgba(8, 12, 18, 0.82)";
  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 2;
  roundRect(ctx, 0, 0, w, h, 6);
  ctx.fill();
  ctx.stroke();

  const f = me.f;
  const scale = (Math.min(w, h) - PAD * 2) / Math.max(MAP_W, MAP_H);
  const ox = (w - MAP_W * scale) / 2;
  const oz = (h - MAP_H * scale) / 2;

  const step = f === STREET_F ? 2 : 1;
  if (f === STREET_F) {
    for (let cz = 0; cz < MAP_H; cz += step) {
      for (let cx = 0; cx < MAP_W; cx += step) {
        if (solid(0, cx, cz)) {
          ctx.fillStyle = "rgba(28, 32, 42, 0.95)";
          ctx.fillRect(ox + cx * scale, oz + cz * scale, scale * step + 0.5, scale * step + 0.5);
        }
      }
    }
  }
  for (let cz = 0; cz < MAP_H; cz += step) {
    for (let cx = 0; cx < MAP_W; cx += step) {
      if (solid(f, cx, cz)) continue;
      ctx.fillStyle = f === STREET_F ? "rgba(55, 95, 62, 0.92)" : "rgba(42, 48, 58, 0.95)";
      ctx.fillRect(ox + cx * scale, oz + cz * scale, scale * step + 0.5, scale * step + 0.5);
    }
  }

  const dot = (x: number, z: number, color: string, r = 2.5) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + x * scale, oz + z * scale, r, 0, Math.PI * 2);
    ctx.fill();
  };

  for (const z of snap.zombies) {
    if (z.f !== f) continue;
    dot(z.x, z.z, "rgba(220, 60, 50, 0.75)", 2);
  }
  for (const p of snap.players) {
    if (p.f !== f || p.id === me.id) continue;
    dot(p.x, p.z, "rgba(90, 180, 255, 0.9)", 2.2);
  }

  if (beacon) {
    const bx = ox + beacon.x * scale;
    const bz = oz + beacon.z * scale;
    const pulse = 5 + Math.sin(performance.now() * 0.006) * 1.5;
    ctx.strokeStyle = beacon.kind === "card" ? "#3ff3ff" : "#9ef0b0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, bz, pulse, 0, Math.PI * 2);
    ctx.stroke();
    if (beacon.kind === "card") {
      ctx.fillStyle = "#3ff3ff";
      ctx.fillRect(bx - 3.5, bz - 2.5, 7, 5);
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(bx - 3.5, bz - 1.5, 7, 1.2);
    } else {
      dot(beacon.x, beacon.z, "#9ef0b0", 2.5);
    }
  }

  dot(me.x, me.z, "#f4d03f", 3);
  const cx = ox + me.x * scale;
  const cz = oz + me.z * scale;
  ctx.strokeStyle = "#f4d03f";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cz);
  ctx.lineTo(cx - Math.sin(me.yaw) * 8, cz - Math.cos(me.yaw) * 8);
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "9px 'Share Tech Mono', monospace";
  ctx.fillText(f === STREET_F ? "OUTDOOR" : `F${f + 1}`, 8, 12);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}