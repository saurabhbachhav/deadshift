import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  BUS_DIMS,
  DEVANAGARI_FONT,
  FRONT_Z,
  HALF_W,
  LATIN_FONT,
  REAR_Z,
  canvasTexture,
  makeCanvas,
  rng,
  roundRectPath,
} from "./common";

const BEVEL = 0.06;
const Y_BOT = 0.55;
const Y_ROOF = 3.05;
const CURVE_SEGMENTS = 10;
const ARCH_R = 0.62;
const ARCH_CY = 0.5;
const LENGTH = FRONT_Z - REAR_Z;

/** Openings are in profile coordinates (≈ world y / z). Glass meshes elsewhere must match these. */
export const WINDSCREEN = {
  bottom: 1.47,
  top: 2.7,
  halfW: 1.08,
  lineBottom: 1.4,
  lineTop: 2.74,
  rake: 0.15,
  boardBar: 2.5,
} as const;
export const WINDOW_BAND = { bottom: 1.8, top: 2.6 } as const;
export const REAR_WINDOW = { bottom: 1.85, top: 2.55, halfW: 0.7 } as const;
const SIDE_WINDOWS = { start: -5.38, end: 3.92, count: 9 } as const;

const RED = "#c8201e";
const RED_DARK = "#7e1210";
const YELLOW = "#f5c518";
const CREAM = "#f3e3a0";
const WHITE = "#f2f1ec";
const SKIRT = "#262626";
const CHROME = "#d9d9d6";
const RUBBER = "#141414";
const PLATE = "#f7d417";

// ---------------------------------------------------------------------------------------------
// Side profile (z, y). Drawn inset by the bevel; ExtrudeGeometry grows it back to the outer skin.

function bodyShape(): THREE.Shape {
  const zf = FRONT_Z - BEVEL;
  const zr = REAR_Z + BEVEL;
  const yb = Y_BOT + BEVEL;
  const yt = Y_ROOF - BEVEL;
  const r = ARCH_R + BEVEL;
  const a = Math.asin((yb - ARCH_CY) / r);
  const s = new THREE.Shape();
  const arch = (cz: number) => {
    s.lineTo(cz - r * Math.cos(a), yb);
    s.absarc(cz, ARCH_CY, r, Math.PI - a, a, true);
  };
  // Start under the floor so the UV seam is never visible.
  s.moveTo(0, yb);
  arch(BUS_DIMS.frontAxleZ);
  s.lineTo(zf - 0.1, yb);
  s.quadraticCurveTo(zf, yb, zf, yb + 0.1);
  s.lineTo(zf, WINDSCREEN.lineBottom);
  s.lineTo(zf - WINDSCREEN.rake, WINDSCREEN.lineTop);
  s.quadraticCurveTo(zf - WINDSCREEN.rake - 0.04, yt, zf - 0.55, yt);
  s.lineTo(zr + 0.42, yt);
  s.quadraticCurveTo(zr + 0.02, yt - 0.02, zr, yt - 0.38);
  s.lineTo(zr, yb + 0.1);
  s.quadraticCurveTo(zr, yb, zr + 0.1, yb);
  arch(BUS_DIMS.rearAxleZ);
  return s;
}

type Region = "front" | "rear" | "roof" | "under";

/** Arc-length parameterisation of the profile, weighted so front/rear faces get more texels. */
class Profile {
  readonly pts: THREE.Vector2[];
  readonly regions: Region[] = [];
  readonly startU: number[] = [];
  readonly endU: number[] = [];
  private readonly lens: number[] = [];

  constructor(readonly shape: THREE.Shape) {
    const raw = shape.extractPoints(CURVE_SEGMENTS).shape;
    const pts: THREE.Vector2[] = [];
    for (const p of raw) if (!pts.length || pts[pts.length - 1].distanceTo(p) > 1e-5) pts.push(p.clone());
    if (pts.length > 1 && pts[0].distanceTo(pts[pts.length - 1]) < 1e-5) pts.pop();
    this.pts = pts;

    const weights: number[] = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const mz = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const region: Region =
        mz > FRONT_Z - BEVEL - 0.75 ? "front" : mz < REAR_Z + BEVEL + 0.6 ? "rear" : my > 2.5 ? "roof" : "under";
      const w = region === "front" || region === "rear" ? 4 : region === "roof" ? 1 : 0.25;
      const len = a.distanceTo(b);
      this.regions.push(region);
      this.lens.push(len);
      weights.push(w);
      this.startU.push(total);
      total += len * w;
      this.endU.push(total);
    }
    for (let i = 0; i < pts.length; i++) {
      this.startU[i] /= total;
      this.endU[i] /= total;
    }
  }

  /** Texture u of the profile point nearest to (z, y). */
  u(z: number, y: number): number {
    let best = Infinity;
    let bestU = 0;
    const n = this.pts.length;
    for (let i = 0; i < n; i++) {
      const a = this.pts[i];
      const b = this.pts[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? THREE.MathUtils.clamp(((z - a.x) * dx + (y - a.y) * dy) / l2, 0, 1) : 0;
      const ex = a.x + dx * t - z;
      const ey = a.y + dy * t - y;
      const d = ex * ex + ey * ey;
      if (d < best) {
        best = d;
        bestU = this.startU[i] + (this.endU[i] - this.startU[i]) * t;
      }
    }
    return bestU;
  }

  /** Profile z where a horizontal line at y crosses the front (max z) or rear (min z) face. */
  crossing(y: number, front: boolean): number | null {
    let res: number | null = null;
    const n = this.pts.length;
    for (let i = 0; i < n; i++) {
      const a = this.pts[i];
      const b = this.pts[(i + 1) % n];
      if ((a.y - y) * (b.y - y) > 0 || a.y === b.y) continue;
      const z = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (front ? z > 0 && (res === null || z > res) : z < 0 && (res === null || z < res)) res = z;
    }
    return res;
  }
}

const PROFILE = new Profile(bodyShape());

/** Outer-skin z of the front face at height y. */
export function frontSurfaceZ(y: number): number {
  return (PROFILE.crossing(y, true) ?? FRONT_Z - BEVEL) + BEVEL;
}

export const WINDSCREEN_RAKE = Math.atan2(WINDSCREEN.rake, WINDSCREEN.lineTop - WINDSCREEN.lineBottom);

// ---------------------------------------------------------------------------------------------
// Texture layouts.

const SIDE_W = 2048;
const SIDE_H = 1024;
const SIDE_Y0 = 0.35;
const SIDE_Y1 = 3.25;
const WALL_W = 2048;
const WALL_H = 512;
const ART_W = 512;
const ART_H = 512;
const ART_Y0 = 0.6;
const ART_Y1 = 2.98;

function capUV(z: number, y: number, left: boolean): THREE.Vector2 {
  const u = (left ? FRONT_Z - z : z - REAR_Z) / LENGTH;
  const t = (y - SIDE_Y0) / (SIDE_Y1 - SIDE_Y0);
  return new THREE.Vector2(u, left ? 0.5 + 0.5 * t : 0.5 * t);
}

function buildGeometry(): THREE.BufferGeometry {
  const depth = BUS_DIMS.width - 2 * BEVEL;
  const uvGen: THREE.UVGenerator = {
    generateTopUV(_g, v, a, b, c) {
      return [a, b, c].map((i) => capUV(v[i * 3], v[i * 3 + 1], v[i * 3 + 2] < depth / 2));
    },
    generateSideWallUV(_g, v, a, b, c, d) {
      const uvs = [a, b, c, d].map(
        (i) => new THREE.Vector2(PROFILE.u(v[i * 3], v[i * 3 + 1]), (v[i * 3 + 2] + BEVEL) / (depth + 2 * BEVEL)),
      );
      const us = uvs.map((p) => p.x);
      if (Math.max(...us) - Math.min(...us) > 0.5) uvs.forEach((p) => p.x < 0.5 && (p.x += 1));
      return uvs;
    },
  };
  const extruded = new THREE.ExtrudeGeometry(PROFILE.shape, {
    depth,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 3,
    curveSegments: CURVE_SEGMENTS,
    UVGenerator: uvGen,
  });
  const g = toCreasedNormals(extruded, THREE.MathUtils.degToRad(40));
  if (g !== extruded) extruded.dispose();
  // Flat normals on the big side caps; smoothing would smear shading across the long triangles.
  const caps = g.groups.find((gr) => gr.materialIndex === 0);
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  if (caps) {
    for (let i = caps.start; i < caps.start + caps.count; i++) nrm.setXYZ(i, 0, 0, pos.getZ(i) < depth / 2 ? -1 : 1);
  }
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, 0, 0);
  return g;
}

// ---------------------------------------------------------------------------------------------
// Canvas painter working in metres through an arbitrary axis mapping.

interface TextOpts {
  font?: string;
  weight?: string;
  stroke?: string;
  maxW?: number;
}

class Painter {
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly fx: (a: number) => number,
    readonly fy: (b: number) => number,
  ) {}

  get sx(): number {
    return Math.abs(this.fx(1) - this.fx(0));
  }

  get sy(): number {
    return Math.abs(this.fy(1) - this.fy(0));
  }

  private box(a0: number, a1: number, b0: number, b1: number): [number, number, number, number] {
    const xa = this.fx(a0);
    const xb = this.fx(a1);
    const ya = this.fy(b0);
    const yb = this.fy(b1);
    return [Math.min(xa, xb), Math.min(ya, yb), Math.abs(xb - xa), Math.abs(yb - ya)];
  }

  rect(a0: number, a1: number, b0: number, b1: number, fill: string | CanvasGradient): void {
    const [x, y, w, h] = this.box(a0, a1, b0, b1);
    this.ctx.fillStyle = fill;
    this.ctx.fillRect(x, y, w, h);
  }

  rrect(a0: number, a1: number, b0: number, b1: number, r: number, fill: string | CanvasGradient): void {
    const [x, y, w, h] = this.box(a0, a1, b0, b1);
    roundRectPath(this.ctx, x, y, w, h, r * this.sx);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  outline(a0: number, a1: number, b0: number, b1: number, color: string, wM: number, r = 0): void {
    const [x, y, w, h] = this.box(a0, a1, b0, b1);
    roundRectPath(this.ctx, x, y, w, h, r * this.sx);
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = Math.max(1, wM * this.sx);
    this.ctx.stroke();
  }

  hole(a0: number, a1: number, b0: number, b1: number, r: number): void {
    this.ctx.save();
    this.ctx.globalCompositeOperation = "destination-out";
    this.rrect(a0, a1, b0, b1, r, "#000");
    this.ctx.restore();
  }

  circle(a: number, b: number, rM: number, fill: string): void {
    this.ctx.beginPath();
    this.ctx.ellipse(this.fx(a), this.fy(b), rM * this.sx, rM * this.sy, 0, 0, Math.PI * 2);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  ring(a: number, b: number, rM: number, wM: number, color: string): void {
    this.ctx.beginPath();
    this.ctx.ellipse(this.fx(a), this.fy(b), rM * this.sx, rM * this.sy, 0, 0, Math.PI * 2);
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = wM * this.sx;
    this.ctx.stroke();
  }

  text(str: string, a: number, b: number, hM: number, fill: string, o: TextOpts = {}): void {
    const ctx = this.ctx;
    const px = hM * this.sy;
    ctx.font = `${o.weight ?? "900"} ${px}px ${o.font ?? LATIN_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const maxW = o.maxW !== undefined ? o.maxW * this.sx : undefined;
    if (o.stroke) {
      ctx.lineJoin = "round";
      ctx.lineWidth = px * 0.14;
      ctx.strokeStyle = o.stroke;
      ctx.strokeText(str, this.fx(a), this.fy(b), maxW);
    }
    ctx.fillStyle = fill;
    ctx.fillText(str, this.fx(a), this.fy(b), maxW);
  }

  /** Multi-colour words on one line, centred and scaled down to fit maxW metres. */
  wordsCentered(words: [string, string][], a: number, b: number, hM: number, maxW: number): void {
    const ctx = this.ctx;
    let px = hM * this.sy;
    ctx.font = `900 ${px}px ${LATIN_FONT}`;
    const gap = px * 0.35;
    const widths = words.map(([w]) => ctx.measureText(w).width);
    const total = widths.reduce((s, w) => s + w, 0) + gap * (words.length - 1);
    const scale = Math.min(1, (maxW * this.sx) / total);
    px *= scale;
    ctx.font = `900 ${px}px ${LATIN_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = px * 0.14;
    ctx.strokeStyle = "#fff";
    let x = this.fx(a) - (total * scale) / 2;
    words.forEach(([w, color], i) => {
      ctx.strokeText(w, x, this.fy(b));
      ctx.fillStyle = color;
      ctx.fillText(w, x, this.fy(b));
      x += (widths[i] + gap) * scale;
    });
  }

  gradientY(b0: number, b1: number, c0: string, c1: string): CanvasGradient {
    const g = this.ctx.createLinearGradient(0, this.fy(b0), 0, this.fy(b1));
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    return g;
  }

  /** Invented operator emblem: mountain and winding ghat road in a roundel. */
  emblem(a: number, b: number, r: number): void {
    const ctx = this.ctx;
    this.circle(a, b, r, YELLOW);
    this.circle(a, b, r * 0.84, RED_DARK);
    ctx.beginPath();
    ctx.moveTo(this.fx(a - r * 0.62), this.fy(b - r * 0.3));
    ctx.lineTo(this.fx(a - r * 0.1), this.fy(b + r * 0.5));
    ctx.lineTo(this.fx(a + r * 0.15), this.fy(b + r * 0.18));
    ctx.lineTo(this.fx(a + r * 0.35), this.fy(b + r * 0.38));
    ctx.lineTo(this.fx(a + r * 0.66), this.fy(b - r * 0.3));
    ctx.closePath();
    ctx.fillStyle = CREAM;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(this.fx(a - r * 0.5), this.fy(b - r * 0.62));
    ctx.bezierCurveTo(
      this.fx(a + r * 0.5),
      this.fy(b - r * 0.5),
      this.fx(a - r * 0.5),
      this.fy(b - r * 0.2),
      this.fx(a + r * 0.25),
      this.fy(b - r * 0.05),
    );
    ctx.strokeStyle = YELLOW;
    ctx.lineWidth = r * 0.12 * this.sx;
    ctx.stroke();
  }
}

function sidePainter(ctx: CanvasRenderingContext2D, left: boolean): Painter {
  return new Painter(
    ctx,
    (z) => ((left ? FRONT_Z - z : z - REAR_Z) / LENGTH) * SIDE_W,
    (y) => {
      const t = (y - SIDE_Y0) / (SIDE_Y1 - SIDE_Y0);
      return (left ? 0.5 * (1 - t) : 1 - 0.5 * t) * SIDE_H;
    },
  );
}

/** Front/rear art: horizontal axis is metres across the face as seen by a viewer facing it. */
function artPainter(ctx: CanvasRenderingContext2D): Painter {
  return new Painter(
    ctx,
    (h) => ((h + HALF_W) / (2 * HALF_W)) * ART_W,
    (y) => ((ART_Y1 - y) / (ART_Y1 - ART_Y0)) * ART_H,
  );
}

function withClip(ctx: CanvasRenderingContext2D, left: boolean, fn: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, left ? 0 : SIDE_H / 2, SIDE_W, SIDE_H / 2);
  ctx.clip();
  fn();
  ctx.restore();
}

function paintBands(p: Painter, a0: number, a1: number): void {
  p.rect(a0, a1, 2.77, 3.6, WHITE);
  p.rect(a0, a1, 1.7, 2.74, YELLOW);
  p.rect(a0, a1, 2.74, 2.77, RED);
  p.rect(a0, a1, 0.66, 1.7, RED);
  p.rect(a0, a1, 0.66, 1.05, p.gradientY(0.66, 1.05, "rgba(0,0,0,0.28)", "rgba(0,0,0,0)"));
  p.rect(a0, a1, 1.35, 1.66, p.gradientY(1.35, 1.66, "rgba(255,255,255,0)", "rgba(255,255,255,0.10)"));
  p.rect(a0, a1, 1.66, 1.7, CREAM);
  p.rect(a0, a1, 0.68, 0.76, YELLOW);
  p.rect(a0, a1, 0.0, 0.66, SKIRT);
  p.rect(a0, a1, 2.9, 2.92, "rgba(0,0,0,0.12)");
}

function slidingWindow(p: Painter, z0: number, z1: number, divider = true): void {
  p.rrect(z0 - 0.035, z1 + 0.035, WINDOW_BAND.bottom - 0.04, WINDOW_BAND.top + 0.04, 0.05, CHROME);
  p.rrect(z0 - 0.015, z1 + 0.015, WINDOW_BAND.bottom - 0.02, WINDOW_BAND.top + 0.02, 0.04, "#555");
  p.hole(z0, z1, WINDOW_BAND.bottom, WINDOW_BAND.top, 0.035);
  if (divider) {
    const m = (z0 + z1) / 2;
    p.rect(m - 0.018, m + 0.018, WINDOW_BAND.bottom, WINDOW_BAND.top, CHROME);
  }
}

function paintSide(ctx: CanvasRenderingContext2D, left: boolean): void {
  const p = sidePainter(ctx, left);
  const z0 = REAR_Z - 0.3;
  const z1 = FRONT_Z + 0.3;
  paintBands(p, z0, z1);

  const pitch = (SIDE_WINDOWS.end - SIDE_WINDOWS.start) / SIDE_WINDOWS.count;
  // Panel seams and rivet lines on the lower body.
  for (let i = 0; i <= SIDE_WINDOWS.count; i++) {
    const z = SIDE_WINDOWS.start + i * pitch;
    p.rect(z - 0.004, z + 0.004, 0.76, 1.66, "rgba(0,0,0,0.22)");
  }
  for (let z = REAR_Z + 0.1; z < FRONT_Z - 0.1; z += 0.12) {
    p.circle(z, 1.62, 0.007, "rgba(0,0,0,0.25)");
    p.circle(z, 0.8, 0.007, "rgba(0,0,0,0.25)");
  }
  p.rect(z0, z1, 1.595, 1.605, "rgba(255,255,255,0.35)");

  for (let i = 0; i < SIDE_WINDOWS.count; i++) {
    const za = SIDE_WINDOWS.start + i * pitch;
    slidingWindow(p, za + 0.06, za + pitch - 0.06);
  }

  for (const cz of [BUS_DIMS.frontAxleZ, BUS_DIMS.rearAxleZ]) p.ring(cz, ARCH_CY, ARCH_R + 0.03, 0.06, "#151515");

  if (left) {
    // Two-leaf passenger door with glazed upper and lower panels.
    p.outline(4.18, 5.12, 0.6, 2.69, "#111", 0.014, 0.03);
    p.rect(4.645, 4.655, 0.6, 2.69, "#111");
    for (const [a, b] of [
      [4.23, 4.62],
      [4.68, 5.07],
    ]) {
      slidingWindow(p, a + 0.015, b - 0.015, false);
      p.rrect(a + 0.02, b - 0.02, 0.98, 1.6, 0.03, CHROME);
      p.rrect(a + 0.035, b - 0.035, 1.0, 1.58, 0.025, "#1c2328");
    }
    p.rect(4.6, 4.62, 1.0, 2.2, CHROME);
    p.rect(4.68, 4.7, 1.0, 2.2, CHROME);
    slidingWindow(p, 5.19, 5.41, false);
    p.emblem(1.35, 1.2, 0.3);
    p.text("4127", 3.62, 1.45, 0.13, WHITE, { stroke: RED_DARK });
  } else {
    p.outline(4.25, 5.12, 0.74, 2.69, "#111", 0.014, 0.03);
    p.rect(4.33, 4.5, 1.55, 1.58, CHROME);
    p.rect(4.45, 4.85, 0.74, 0.8, "#1a1a1a");
    slidingWindow(p, 4.15, 5.4);
    p.outline(-4.95, -4.15, 0.78, 2.69, "#111", 0.012, 0.03);
    p.text("आपत्कालीन द्वार", -4.55, 1.26, 0.085, CREAM, { font: DEVANAGARI_FONT, weight: "700" });
    p.text("EMERGENCY EXIT", -4.55, 1.12, 0.06, CREAM, { weight: "700" });
    p.emblem(1.35, 1.2, 0.3);
    p.text("4127", 3.75, 1.45, 0.13, WHITE, { stroke: RED_DARK });
  }

  p.text("GHAT EXPRESS", -0.9, 1.38, 0.26, CREAM, { stroke: RED_DARK, maxW: 3.6 });
  p.text("घाट एक्सप्रेस", -0.9, 1.0, 0.24, YELLOW, { font: DEVANAGARI_FONT, weight: "800", stroke: RED_DARK, maxW: 3.2 });
  p.text("प्रवाशांच्या सेवेसाठी", left ? -3.55 : -3.0, 1.42, 0.1, CREAM, { font: DEVANAGARI_FONT, weight: "700" });
}

function plate(p: Painter, b0: number, b1: number): void {
  p.rrect(-0.31, 0.31, b0 - 0.01, b1 + 0.01, 0.02, "#111");
  p.rect(-0.295, 0.295, b0, b1, PLATE);
  p.text("MH 14 GX 1947", 0, (b0 + b1) / 2 + 0.003, (b1 - b0) * 0.62, "#111", { weight: "800", maxW: 0.56 });
}

function paintFront(ctx: CanvasRenderingContext2D): void {
  const p = artPainter(ctx);
  paintBands(p, -1.4, 1.4);
  // Windscreen surround, opening and centre pillar.
  p.rrect(-1.13, 1.13, WINDSCREEN.bottom - 0.05, WINDSCREEN.top + 0.05, 0.08, RUBBER);
  p.hole(-WINDSCREEN.halfW, WINDSCREEN.halfW, WINDSCREEN.bottom, WINDSCREEN.top, 0.06);
  // Centre pillar stops at the bar under the destination-board compartment.
  p.rect(-0.03, 0.03, WINDSCREEN.bottom - 0.01, WINDSCREEN.boardBar + 0.01, RUBBER);
  p.rect(-WINDSCREEN.halfW, WINDSCREEN.halfW, WINDSCREEN.boardBar - 0.012, WINDSCREEN.boardBar + 0.012, RUBBER);
  // Grille.
  p.rrect(-0.44, 0.44, 0.94, 1.25, 0.04, CHROME);
  p.rect(-0.41, 0.41, 0.97, 1.22, "#1b1b1b");
  for (let k = 0; k < 5; k++) p.rect(-0.41, 0.41, 0.995 + k * 0.045, 0.995 + k * 0.045 + 0.016, "#b9b9b6");
  p.emblem(0, 1.095, 0.08);
  // Headlamp housings (lenses and bezels are 3D).
  p.rrect(0.48, 1.17, 0.9, 1.14, 0.06, RUBBER);
  p.rrect(-1.17, -0.48, 0.9, 1.14, 0.06, RUBBER);
  plate(p, 0.8, 0.92);
  p.text("GHAT EXPRESS", 0, 1.33, 0.1, CREAM, { stroke: RED_DARK, maxW: 1.2 });
  p.text("4127", -0.85, 1.29, 0.08, WHITE, { stroke: RED_DARK });
  p.text("4127", 0.85, 1.29, 0.08, WHITE, { stroke: RED_DARK });
}

function paintRear(ctx: CanvasRenderingContext2D): void {
  const p = artPainter(ctx);
  paintBands(p, -1.4, 1.4);
  p.rrect(-REAR_WINDOW.halfW - 0.05, REAR_WINDOW.halfW + 0.05, REAR_WINDOW.bottom - 0.05, REAR_WINDOW.top + 0.05, 0.07, RUBBER);
  p.hole(-REAR_WINDOW.halfW, REAR_WINDOW.halfW, REAR_WINDOW.bottom, REAR_WINDOW.top, 0.05);
  p.text("घाट एक्सप्रेस", 0, 2.665, 0.08, RED_DARK, { font: DEVANAGARI_FONT, weight: "800" });
  // Truck-art panel.
  p.rrect(-0.68, 0.68, 1.26, 1.64, 0.06, RED_DARK);
  p.rrect(-0.66, 0.66, 1.28, 1.62, 0.05, CREAM);
  p.wordsCentered(
    [
      ["HORN", "#1f4fb5"],
      ["OK", "#11843a"],
      ["PLEASE", "#c0157a"],
    ],
    0,
    1.45,
    0.11,
    1.0,
  );
  for (const s of [-1, 1]) {
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2;
      p.circle(s * 0.6 + Math.cos(ang) * 0.025, 1.45 + Math.sin(ang) * 0.025, 0.017, "#e85d04");
    }
    p.circle(s * 0.6, 1.45, 0.012, YELLOW);
  }
  p.text("4127", 0, 1.72, 0.07, WHITE, { stroke: RED_DARK });
  // Speed-limit roundel.
  p.circle(-0.95, 2.1, 0.12, "#fff");
  p.ring(-0.95, 2.1, 0.105, 0.03, "#d01010");
  p.text("60", -0.95, 2.1, 0.09, "#111");
  // Lamp housings (lenses are 3D).
  for (const s of [-1, 1]) {
    p.rrect(s * 1.0 - 0.14, s * 1.0 + 0.14, 0.78, 1.38, 0.03, RUBBER);
    p.rrect(s * 0.72 - 0.08, s * 0.72 + 0.08, 0.87, 1.03, 0.02, RUBBER);
  }
  plate(p, 0.82, 0.97);
}

// ---------------------------------------------------------------------------------------------
// Damage marks: scraped paint, dents and road grime, drawn only where paint exists.

interface Mark {
  a: number;
  b: number;
  len: number;
  ang: number;
  dent: boolean;
  r: number;
}

function makeMarks(n: number, a: () => number, b: () => number, rand: () => number): Mark[] {
  const out: Mark[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ a: a(), b: b(), len: 0.15 + rand() * 0.55, ang: (rand() - 0.5) * 0.5, dent: rand() < 0.3, r: 0.08 + rand() * 0.16 });
  }
  return out;
}

function drawMarks(p: Painter, marks: Mark[], count: number, damage: number, mudFrom: number, mudTo: number): void {
  const ctx = p.ctx;
  for (let i = 0; i < Math.min(count, marks.length); i++) {
    const m = marks[i];
    if (m.dent) {
      const x = p.fx(m.a);
      const y = p.fy(m.b);
      const g = ctx.createRadialGradient(x, y, 0, x, y, m.r * p.sx);
      g.addColorStop(0, "rgba(25,0,0,0.5)");
      g.addColorStop(0.6, "rgba(25,0,0,0.18)");
      g.addColorStop(1, "rgba(25,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - m.r * p.sx, y - m.r * p.sy, m.r * p.sx * 2, m.r * p.sy * 2);
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const off = k * 0.012;
      ctx.beginPath();
      ctx.moveTo(p.fx(m.a), p.fy(m.b + off));
      ctx.lineTo(p.fx(m.a + Math.cos(m.ang) * m.len), p.fy(m.b + off + Math.sin(m.ang) * m.len));
      ctx.strokeStyle = k === 1 ? "rgba(60,20,15,0.45)" : "rgba(238,228,214,0.7)";
      ctx.lineWidth = Math.max(1, 0.006 * p.sx);
      ctx.stroke();
    }
  }
  p.rect(-20, 20, mudFrom, mudTo, p.gradientY(mudFrom, mudTo, `rgba(72,52,30,${0.65 * damage})`, "rgba(72,52,30,0)"));
}

// ---------------------------------------------------------------------------------------------

export class BodyShell {
  readonly mesh: THREE.Mesh;
  readonly materials: [THREE.MeshPhysicalMaterial, THREE.MeshPhysicalMaterial];
  private readonly sideCtx: CanvasRenderingContext2D;
  private readonly sideBase: HTMLCanvasElement;
  private readonly wallCtx: CanvasRenderingContext2D;
  private readonly frontArt: HTMLCanvasElement;
  private readonly rearArt: HTMLCanvasElement;
  private readonly scratchFront: CanvasRenderingContext2D;
  private readonly scratchRear: CanvasRenderingContext2D;
  private readonly sideTex: THREE.CanvasTexture;
  private readonly wallTex: THREE.CanvasTexture;
  private readonly sideMarks: Mark[];
  private readonly frontMarks: Mark[];
  private damageLevel = 0;

  constructor() {
    const side = makeCanvas(SIDE_W, SIDE_H);
    side.ctx.fillStyle = WHITE;
    side.ctx.fillRect(0, 0, SIDE_W, SIDE_H);
    withClip(side.ctx, true, () => paintSide(side.ctx, true));
    withClip(side.ctx, false, () => paintSide(side.ctx, false));
    this.sideCtx = side.ctx;
    this.sideBase = makeCanvas(SIDE_W, SIDE_H).canvas;
    this.sideBase.getContext("2d")?.drawImage(side.canvas, 0, 0);

    const front = makeCanvas(ART_W, ART_H);
    paintFront(front.ctx);
    const rear = makeCanvas(ART_W, ART_H);
    paintRear(rear.ctx);
    this.frontArt = front.canvas;
    this.rearArt = rear.canvas;
    this.scratchFront = makeCanvas(ART_W, ART_H).ctx;
    this.scratchRear = makeCanvas(ART_W, ART_H).ctx;

    const wall = makeCanvas(WALL_W, WALL_H);
    this.wallCtx = wall.ctx;
    this.composeWalls(this.frontArt, this.rearArt);

    this.sideTex = canvasTexture(side.canvas);
    this.wallTex = canvasTexture(wall.canvas);
    this.wallTex.wrapS = THREE.RepeatWrapping;

    const paint = (map: THREE.Texture) =>
      new THREE.MeshPhysicalMaterial({
        map,
        roughness: 0.35,
        metalness: 0.05,
        clearcoat: 0.6,
        clearcoatRoughness: 0.18,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      });
    this.materials = [paint(this.sideTex), paint(this.wallTex)];
    this.mesh = new THREE.Mesh(buildGeometry(), this.materials);
    this.mesh.name = "bus-body";

    const r = rng(1947);
    this.sideMarks = makeMarks(90, () => FRONT_Z - LENGTH * Math.pow(r(), 1.7), () => 0.72 + r() * 1.0, r);
    this.frontMarks = makeMarks(40, () => (r() - 0.5) * 2.3, () => 0.62 + r() * 0.85, r);
  }

  /** Quantised to tenths so canvases are re-uploaded at most ~10 times over a session. */
  setDamage(damage: number): void {
    const d = THREE.MathUtils.clamp(damage, 0, 1);
    const level = Math.round(d * 10);
    for (const m of this.materials) {
      m.roughness = 0.35 + d * 0.3;
      m.clearcoat = 0.6 * (1 - 0.75 * d);
    }
    if (level === this.damageLevel) return;
    this.damageLevel = level;
    const dl = level / 10;

    const ctx = this.sideCtx;
    ctx.globalCompositeOperation = "copy";
    ctx.drawImage(this.sideBase, 0, 0);
    ctx.globalCompositeOperation = "source-atop";
    for (const left of [true, false]) {
      withClip(ctx, left, () =>
        drawMarks(sidePainter(ctx, left), this.sideMarks, Math.round(this.sideMarks.length * dl), dl, 0.55, 1.15),
      );
    }
    ctx.globalCompositeOperation = "source-over";
    this.sideTex.needsUpdate = true;

    const dmgArt = (sctx: CanvasRenderingContext2D, src: HTMLCanvasElement, marks: Mark[], count: number) => {
      sctx.globalCompositeOperation = "copy";
      sctx.drawImage(src, 0, 0);
      sctx.globalCompositeOperation = "source-atop";
      drawMarks(artPainter(sctx), marks, count, dl, 0.6, 1.05);
      sctx.globalCompositeOperation = "source-over";
      return sctx.canvas;
    };
    const f = dmgArt(this.scratchFront, this.frontArt, this.frontMarks, Math.round(this.frontMarks.length * dl));
    const b = dmgArt(this.scratchRear, this.rearArt, this.frontMarks, Math.round(this.frontMarks.length * dl * 0.35));
    this.composeWalls(f, b);
    this.wallTex.needsUpdate = true;
  }

  /** Paints roof/underside and re-projects the flat front and rear art onto the profile strip. */
  private composeWalls(front: HTMLCanvasElement, rear: HTMLCanvasElement): void {
    const ctx = this.wallCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, WALL_W, WALL_H);
    PROFILE.regions.forEach((region, i) => {
      ctx.fillStyle = region === "under" ? "#1c1c1c" : WHITE;
      const x0 = PROFILE.startU[i] * WALL_W;
      ctx.fillRect(x0, 0, PROFILE.endU[i] * WALL_W - x0 + 1, WALL_H);
    });
    // Roof seams, gutter lines and a little grime.
    const roofY = Y_ROOF - BEVEL;
    for (let z = REAR_Z + 0.6; z < FRONT_Z - 0.6; z += 0.9) {
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(PROFILE.u(z, roofY) * WALL_W, 0, 2, WALL_H);
    }
    const ur0 = PROFILE.u(REAR_Z + 0.5, roofY) * WALL_W;
    const ur1 = PROFILE.u(FRONT_Z - 0.6, roofY) * WALL_W;
    ctx.fillStyle = "rgba(0,0,0,0.14)";
    ctx.fillRect(Math.min(ur0, ur1), WALL_H * 0.05, Math.abs(ur1 - ur0), 3);
    ctx.fillRect(Math.min(ur0, ur1), WALL_H * 0.95, Math.abs(ur1 - ur0), 3);
    const grime = ctx.createLinearGradient(0, 0, 0, WALL_H);
    grime.addColorStop(0, "rgba(90,80,60,0.18)");
    grime.addColorStop(0.5, "rgba(90,80,60,0)");
    grime.addColorStop(1, "rgba(90,80,60,0.18)");
    ctx.fillStyle = grime;
    ctx.fillRect(Math.min(ur0, ur1), 0, Math.abs(ur1 - ur0), WALL_H);

    this.blit(front, true);
    this.blit(rear, false);
  }

  private blit(art: HTMLCanvasElement, front: boolean): void {
    const ctx = this.wallCtx;
    const rows: { j: number; x: number }[] = [];
    for (let j = 0; j < ART_H; j++) {
      const y = ART_Y1 - ((j + 0.5) / ART_H) * (ART_Y1 - ART_Y0);
      const z = PROFILE.crossing(y, front);
      if (z !== null) rows.push({ j, x: PROFILE.u(z, y) * WALL_W });
    }
    if (!rows.length) return;
    const xs = rows.map((r) => r.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    ctx.clearRect(minX, 0, maxX - minX + 1, WALL_H);
    // Canvas x ↔ profile u, canvas y ↔ world x (top = right side, -x). Rear art is mirrored in y.
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      const nx = k + 1 < rows.length ? rows[k + 1].x : r.x;
      const x0 = Math.min(r.x, nx);
      const w = Math.abs(nx - r.x) + 1;
      if (front) ctx.setTransform(0, 1, 1, 0, x0, 0);
      else ctx.setTransform(0, -1, 1, 0, x0, WALL_H);
      ctx.drawImage(art, 0, r.j, ART_W, 1, 0, 0, WALL_H, w);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
