import * as THREE from "three";
import { mulberry32 } from "../../core/noise";
import { DEVANAGARI_FONT, LATIN_FONT, canvasTexture } from "../../vehicle/model/common";

export interface Tile {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

type Rect = readonly [x: number, y: number, w: number, h: number];

const ATLAS_SIZE = 1024;
const ATLAS_HEIGHT = 1792;
const INSET_PX = 3;

const RECTS = {
  kirana: [0, 0, 512, 128],
  vadaPav: [512, 0, 512, 128],
  medical: [0, 128, 512, 128],
  stdPco: [512, 128, 512, 128],
  hotel: [0, 256, 512, 128],
  general: [512, 256, 512, 128],
  chaiMr: [0, 384, 512, 128],
  chaiEn: [512, 384, 512, 128],
  busStand: [0, 512, 512, 128],
  garage: [512, 512, 512, 128],
  police: [0, 640, 512, 128],
  fuels: [512, 640, 512, 128],
  winBlue: [0, 768, 128, 128],
  winOrange: [128, 768, 128, 128],
  winBars: [256, 768, 128, 128],
  winDark: [384, 768, 128, 128],
  tube: [512, 768, 128, 128],
  shopInside: [640, 768, 128, 128],
  timetable: [0, 896, 256, 128],
  viewPoint: [256, 896, 256, 128],
  templeSign: [512, 896, 256, 128],
  totem: [768, 768, 128, 256],
  dispenser: [896, 768, 128, 256],
  kajalKirana: [0, 1024, 768, 128],
  hanumanBoard: [0, 1152, 768, 128],
  mosaic: [768, 1024, 256, 256],
  laterite: [0, 1280, 256, 256],
  rubble: [256, 1280, 256, 256],
  meshGreen: [512, 1280, 256, 256],
  templeGate: [768, 1280, 256, 256],
  mandirBoard: [0, 1536, 256, 128],
  shalaBoard: [256, 1536, 256, 128],
  gavKandhane: [512, 1536, 256, 128],
  gavJoran: [768, 1536, 256, 128],
  gavVatar: [0, 1664, 256, 128],
  gavDongrej: [256, 1664, 256, 128],
  gavNikwel: [512, 1664, 256, 128],
  gavVirgaon: [768, 1664, 256, 128],
} satisfies Record<string, Rect>;

export type TileName = keyof typeof RECTS;

export const SHOP_SIGNS: TileName[] = ["kirana", "vadaPav", "medical", "stdPco", "hotel", "general"];
export const WINDOW_TILES: TileName[] = ["winBlue", "winOrange", "winBars", "winDark", "winDark"];

export const TILES = Object.fromEntries(
  Object.entries(RECTS).map(([name, [x, y, w, h]]) => [
    name,
    {
      u0: (x + INSET_PX) / ATLAS_SIZE,
      u1: (x + w - INSET_PX) / ATLAS_SIZE,
      v0: 1 - (y + h - INSET_PX) / ATLAS_HEIGHT,
      v1: 1 - (y + INSET_PX) / ATLAS_HEIGHT,
    },
  ]),
) as Record<TileName, Tile>;

interface SignSpec {
  bg: string;
  fg: string;
  title: string;
  sub?: string;
  glow: number;
  accent?: string;
  /** Height of the second line against the board's. */
  subScale?: number;
}

const SIGN_SPECS: [TileName, SignSpec][] = [
  ["kirana", { bg: "#f2c230", fg: "#b01818", title: "किराणा स्टोअर", sub: "KIRANA · GENERAL STORES", glow: 0.75 }],
  ["vadaPav", { bg: "#c0392b", fg: "#fff3c4", title: "Vada Pav", sub: "वडा पाव · मिसळ · भजी", glow: 0.75 }],
  ["medical", { bg: "#ffffff", fg: "#1a7a3a", title: "+ Medical", sub: "मेडिकल अँड जनरल स्टोअर्स", glow: 0.9 }],
  ["stdPco", { bg: "#f7d117", fg: "#1a1a8a", title: "STD · ISD · PCO", sub: "Xerox · Recharge · झेरॉक्स", glow: 0.75 }],
  ["hotel", { bg: "#1f4e8c", fg: "#ffd94a", title: "Hotel Sahyadri", sub: "हॉटेल सह्याद्री · Pure Veg", glow: 0.8 }],
  ["general", { bg: "#ff8c1a", fg: "#3a0a0a", title: "श्री गणेश जनरल स्टोअर", sub: "SHREE GANESH GENERAL STORES", glow: 0.75 }],
  ["chaiMr", { bg: "#ffffff", fg: "#a0180c", title: "अमृततुल्य चहा", sub: "चहा · पोहे · बिस्कीट", glow: 0.85 }],
  ["chaiEn", { bg: "#0e5a9c", fg: "#ffffff", title: "Chai", sub: "Tea · Coffee · Poha", glow: 0.85, accent: "#ffd94a" }],
  ["busStand", { bg: "#c8102e", fg: "#ffffff", title: "एस.टी. स्थानक", sub: "BUS STAND · M.S.R.T.C.", glow: 0.8 }],
  ["garage", { bg: "#f5d400", fg: "#111111", title: "Motor Garage", sub: "Puncture · Tyre · Repair", glow: 0.6, accent: "#c8102e" }],
  ["police", { bg: "#1d3f91", fg: "#ffffff", title: "पोलीस चौकी", sub: "POLICE", glow: 0.85, accent: "#e03030" }],
  ["fuels", { bg: "#157347", fg: "#ffffff", title: "Sahyadri Fuels", sub: "सह्याद्री फ्युएल्स · 24 HRS", glow: 0.9, accent: "#ffd400" }],
  ["viewPoint", { bg: "#1f5f3a", fg: "#ffffff", title: "View Point", sub: "दरी दर्शन · Selfie Point", glow: 0 }],
  ["templeSign", { bg: "#f28c1b", fg: "#7a1010", title: "श्री हनुमान मंदिर", sub: "॥ जय बजरंगबली ॥", glow: 0.3 }],
  ["kajalKirana", { bg: "#17608c", fg: "#ffffff", title: "काजल किराणा सेंटर", glow: 0.8 }],
  ["mandirBoard", { bg: "#d8701c", fg: "#fff3d0", title: "मंदिर", glow: 0.35 }],
  ["shalaBoard", { bg: "#2f62a8", fg: "#ffffff", title: "प्राथमिक शाळा", glow: 0.15 }],
  ["gavKandhane", { bg: "#0b6b3b", fg: "#f4f4ef", title: "कंधाणे", sub: "Kandhane", subScale: 0.3, glow: 0.12 }],
  ["gavJoran", { bg: "#0b6b3b", fg: "#f4f4ef", title: "जोरण", sub: "Joran", subScale: 0.3, glow: 0.12 }],
  ["gavVatar", { bg: "#0b6b3b", fg: "#f4f4ef", title: "वटार", sub: "Vatar", subScale: 0.3, glow: 0.12 }],
  ["gavDongrej", { bg: "#0b6b3b", fg: "#f4f4ef", title: "डोंगरेज", sub: "Dongrej", subScale: 0.3, glow: 0.12 }],
  ["gavNikwel", { bg: "#0b6b3b", fg: "#f4f4ef", title: "निकवेल", sub: "Nikwel", subScale: 0.3, glow: 0.12 }],
  ["gavVirgaon", { bg: "#0b6b3b", fg: "#f4f4ef", title: "विरगाव", sub: "Virgaon", subScale: 0.3, glow: 0.12 }],
];

function fitText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, sizePx: number): void {
  const family = /[\u0900-\u097f]/.test(text) ? DEVANAGARI_FONT : LATIN_FONT;
  ctx.font = `bold ${Math.round(sizePx)}px ${family}`;
  const width = ctx.measureText(text).width;
  if (width > maxW) ctx.font = `bold ${Math.floor((sizePx * maxW) / width)}px ${family}`;
  ctx.fillText(text, cx, cy);
}

function dim(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect, glow: number): void {
  ctx.fillStyle = `rgba(0,0,0,${1 - glow})`;
  ctx.fillRect(x, y, w, h);
}

function paintSign(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect, spec: SignSpec): void {
  ctx.fillStyle = spec.bg;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = spec.accent ?? spec.fg;
  ctx.lineWidth = 5;
  ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = spec.fg;
  fitText(ctx, spec.title, x + w / 2, y + h * (spec.sub ? 0.42 : 0.54), w - 48, h * (spec.sub ? 0.46 : 0.62));
  if (!spec.sub) return;
  ctx.fillStyle = spec.accent ?? spec.fg;
  fitText(ctx, spec.sub, x + w / 2, y + h * 0.78, w - 64, h * (spec.subScale ?? 0.19));
}

function paintWindow(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect, pane: string, curtain: string | null): void {
  ctx.fillStyle = pane;
  ctx.fillRect(x, y, w, h);
  if (curtain) {
    ctx.fillStyle = curtain;
    ctx.fillRect(x, y, w * 0.36, h);
    ctx.fillRect(x + w * 0.8, y, w * 0.2, h);
    ctx.fillRect(x, y, w, h * 0.14);
    ctx.fillStyle = "rgba(0,0,0,0.2)";
    for (let fx = x + 6; fx < x + w * 0.36; fx += 11) ctx.fillRect(fx, y + h * 0.14, 3, h);
  }
  ctx.fillStyle = "#161412";
  for (let i = 1; i < 6; i++) ctx.fillRect(x + (i * w) / 6 - 2, y, 4, h);
  ctx.fillRect(x, y + h / 2 - 3, w, 6);
  ctx.strokeStyle = "#2a2018";
  ctx.lineWidth = 10;
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
}

function paintShop(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect, light: number): void {
  const rgb = (c: number[], k = light): string => `rgb(${(c[0] * k) | 0},${(c[1] * k) | 0},${(c[2] * k) | 0})`;
  const goods = [[220, 60, 50], [240, 200, 60], [60, 120, 220], [70, 170, 90], [240, 140, 40], [230, 230, 220]];
  const rand = mulberry32(7);
  ctx.fillStyle = rgb([120, 90, 60]);
  ctx.fillRect(x, y, w, h);
  for (let shelf = 0; shelf < 4; shelf++) {
    const sy = y + 10 + shelf * 28;
    for (let gx = x + 6; gx < x + w - 10; gx += 8 + rand() * 6) {
      const gh = 10 + rand() * 12;
      ctx.fillStyle = rgb(goods[Math.floor(rand() * goods.length)]);
      ctx.fillRect(gx, sy + 22 - gh, 6, gh);
    }
    ctx.fillStyle = rgb([70, 45, 25]);
    ctx.fillRect(x, sy + 22, w, 4);
  }
}

function paintTimetable(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  ctx.fillStyle = "#f4f1e6";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#c8102e";
  ctx.fillRect(x, y, w, 26);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  fitText(ctx, "वेळापत्रक · TIME TABLE", x + w / 2, y + 13, w - 12, 18);
  const rows = [["पुणे", "07:30"], ["मुंबई", "08:15"], ["महाड", "09:40"], ["रत्नागिरी", "11:05"], ["कोल्हापूर", "13:20"]];
  rows.forEach(([destination, time], i) => {
    const ry = y + 38 + i * 18;
    ctx.fillStyle = "#1a1a1a";
    ctx.textAlign = "left";
    fitText(ctx, destination, x + 12, ry, 120, 14);
    ctx.textAlign = "right";
    fitText(ctx, time, x + w - 12, ry, 80, 14);
    ctx.fillStyle = "#b0aa98";
    ctx.fillRect(x + 8, ry + 8, w - 16, 1);
  });
}

function paintTotem(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  ctx.fillStyle = "#157347";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#ffd400";
  ctx.fillRect(x, y + 92, w, 8);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  fitText(ctx, "Sahyadri", x + w / 2, y + 34, w - 14, 28);
  fitText(ctx, "FUELS", x + w / 2, y + 66, w - 20, 26);
  [["PETROL", "104.21"], ["DIESEL", "92.15"], ["CNG", "89.50"]].forEach(([label, price], i) => {
    const py = y + 112 + i * 46;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(x + 8, py, w - 16, 38);
    ctx.fillStyle = "#ffffff";
    fitText(ctx, label, x + w / 2, py + 10, w - 24, 12);
    ctx.fillStyle = "#ff9a1a";
    fitText(ctx, price, x + w / 2, py + 27, w - 24, 18);
  });
}

function paintDispenser(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect, isGlow: boolean): void {
  ctx.fillStyle = isGlow ? "#000000" : "#e8eaec";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#0b0f0b";
  ctx.fillRect(x + 12, y + 20, w - 24, 120);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#6dff7a";
  ["₹ 500.00", "4.80 L", "104.21"].forEach((line, i) => fitText(ctx, line, x + w / 2, y + 44 + i * 36, w - 36, 22));
  if (isGlow) return;
  ctx.fillStyle = "#157347";
  ctx.fillRect(x, y + h - 60, w, 60);
  ctx.fillStyle = "#555a5e";
  for (let i = 0; i < 3; i++) ctx.fillRect(x + 20 + i * 32, y + 160, 22, 22);
}

/** Painted gable of the Pawanputra Hanuman mandir: name either side of the deity's panel. */
function paintHanumanBoard(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  ctx.fillStyle = "#c98246";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#cdc6b6";
  ctx.fillRect(x + 10, y + 8, w - 20, h - 16);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#a81c0c";
  fitText(ctx, "पवनपुत्र", x + w * 0.24, y + h * 0.44, w * 0.38, h * 0.54);
  fitText(ctx, "हनुमान", x + w * 0.76, y + h * 0.44, w * 0.38, h * 0.54);
  ctx.fillStyle = "#1a1a1a";
  fitText(ctx, "मंदिर", x + w * 0.38, y + h * 0.83, w * 0.14, h * 0.2);
  fitText(ctx, "विंचुरे", x + w * 0.62, y + h * 0.83, w * 0.14, h * 0.2);
  const cx = x + w / 2;
  ctx.fillStyle = "#1c1a18";
  ctx.fillRect(cx - 36, y + 4, 72, h - 8);
  const sky = ctx.createLinearGradient(0, y + 8, 0, y + h - 8);
  sky.addColorStop(0, "#f4ead2");
  sky.addColorStop(0.7, "#e8b060");
  sky.addColorStop(1, "#3a7aa8");
  ctx.fillStyle = sky;
  ctx.fillRect(cx - 31, y + 9, 62, h - 18);
  ctx.fillStyle = "#d8641e";
  for (const [dx, dy, rx, ry] of [[0, 34, 8, 9], [0, 60, 12, 19], [-6, 90, 5, 15], [6, 90, 5, 15], [15, 48, 4, 13], [-14, 58, 4, 13]]) {
    ctx.beginPath();
    ctx.ellipse(cx + dx, y + dy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "#d9a520";
  ctx.beginPath();
  ctx.moveTo(cx - 9, y + 28);
  ctx.lineTo(cx, y + 14);
  ctx.lineTo(cx + 9, y + 28);
  ctx.fill();
}

const channel = (hex: number, shift: number, factor: number): number => Math.min(255, ((hex >> shift) & 255) * factor) | 0;
const tone = (hex: number, factor: number): string => `rgb(${channel(hex, 16, factor)},${channel(hex, 8, factor)},${channel(hex, 0, factor)})`;

/** Cut laterite blocks in running bond with pale mortar; repeats seamlessly. */
function paintLaterite(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  const rand = mulberry32(31);
  ctx.fillStyle = "#5e3a2c";
  ctx.fillRect(x, y, w, h);
  const courseHeight = h / 6;
  const blockWidth = w / 4;
  for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 4; i++) {
      const factor = 0.8 + rand() * 0.45;
      const bx = i * blockWidth + (row % 2 ? blockWidth / 2 : 0);
      for (const wrapX of [bx, bx - w]) {
        const x0 = Math.max(0, wrapX + 2);
        const x1 = Math.min(w, wrapX + blockWidth - 2);
        if (x1 <= x0) continue;
        ctx.fillStyle = tone(0x9c5638, factor);
        ctx.fillRect(x + x0, y + row * courseHeight + 2, x1 - x0, courseHeight - 4);
      }
    }
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rand() < 0.6 ? "rgba(50,22,14,0.35)" : "rgba(214,140,90,0.3)";
    ctx.fillRect(x + rand() * (w - 4), y + rand() * (h - 4), 1 + rand() * 3, 1 + rand() * 3);
  }
}

/** Dry-stone rubble: jittered lumps over dark gaps. */
function paintRubble(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  const rand = mulberry32(47);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = "#2c231d";
  ctx.fillRect(x, y, w, h);
  for (let row = 0; row < 8; row++) {
    for (let i = 0; i < 7; i++) {
      const cx = x + ((i + 0.5 + (row % 2) * 0.5) * w) / 7 + (rand() - 0.5) * 8;
      const cy = y + ((row + 0.5) * h) / 8 + (rand() - 0.5) * 5;
      const [rx, ry, turn] = [17 + rand() * 6, 13 + rand() * 5, (rand() - 0.5) * 0.7];
      const stone = rand() < 0.55 ? 0x86604a : 0x7c756c;
      const factor = 0.75 + rand() * 0.45;
      ctx.fillStyle = tone(stone, factor);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, turn, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tone(stone, factor * 1.25);
      ctx.beginPath();
      ctx.ellipse(cx - 3, cy - 4, rx * 0.6, ry * 0.45, turn, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Green agricultural shade net with sagging folds and dotted eyelets. */
function paintMesh(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  ctx.fillStyle = "#0a5239";
  ctx.fillRect(x, y, w, h);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "rgba(4,44,32,0.22)" : "rgba(60,160,120,0.1)";
    ctx.fillRect(x + (i * w) / 8, y, w / 14, h);
  }
  ctx.fillStyle = "rgba(190,230,210,0.35)";
  for (let gy = 16; gy < h; gy += 32) for (let gx = 16; gx < w; gx += 32) ctx.fillRect(x + gx, y + gy, 3, 3);
}

/** Brown, tan and cream split-face tiles of the house beside the shop. */
function paintMosaic(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  const rand = mulberry32(53);
  const tiles = [0x4a2a20, 0x92755e, 0xb8ab96, 0x6e4436, 0xa8947c];
  for (let row = 0; row < 16; row++) {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = tone(tiles[Math.floor(rand() * tiles.length)], 0.9 + rand() * 0.2);
      ctx.fillRect(x + i * 32, y + row * 16, 31, 15);
    }
  }
}

/** Double-leaf cream grille with a sunburst arch, dark hall behind. */
function paintGate(ctx: CanvasRenderingContext2D, [x, y, w, h]: Rect): void {
  ctx.fillStyle = "#1d1512";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#6a1c1c";
  ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
  ctx.strokeStyle = "#e2cf8e";
  ctx.lineWidth = 6;
  ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
  ctx.lineWidth = 4;
  const [cx, cy] = [x + w / 2, y + h * 0.5];
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    ctx.moveTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26);
    ctx.lineTo(cx + Math.cos(a) * 112, cy + Math.sin(a) * 112);
  }
  for (const r of [26, 70, 112]) {
    ctx.moveTo(cx - r, cy);
    ctx.arc(cx, cy, r, Math.PI, Math.PI * 2);
  }
  for (let i = 1; i < 12; i++) {
    ctx.moveTo(x + (i * w) / 12, cy);
    ctx.lineTo(x + (i * w) / 12, y + h);
  }
  for (const f of [0.5, 0.74]) {
    ctx.moveTo(x, y + h * f);
    ctx.lineTo(x + w, y + h * f);
  }
  ctx.stroke();
}

function paintAtlas(day: CanvasRenderingContext2D, glow: CanvasRenderingContext2D): void {
  glow.fillStyle = "#000000";
  glow.fillRect(0, 0, ATLAS_SIZE, ATLAS_HEIGHT);
  for (const [name, spec] of SIGN_SPECS) {
    paintSign(day, RECTS[name], spec);
    paintSign(glow, RECTS[name], spec);
    dim(glow, RECTS[name], spec.glow);
  }
  const windows: [TileName, string | null, string | null][] = [
    ["winBlue", "#2c4f8a", "#7aa8ff"],
    ["winOrange", "#a04a1e", "#ff8a3a"],
    ["winBars", null, null],
    ["winDark", "#5a3a2a", null],
  ];
  for (const [name, dayCurtain, litCurtain] of windows) {
    paintWindow(day, RECTS[name], "#24323a", dayCurtain);
    if (name === "winDark") continue;
    paintWindow(glow, RECTS[name], "#ffb46b", litCurtain);
  }
  const [tx, ty, tw, th] = RECTS.tube;
  day.fillStyle = "#7c8186";
  day.fillRect(tx, ty, tw, th);
  day.fillStyle = "#e6ecef";
  day.fillRect(tx + 8, ty + th * 0.2, tw - 16, th * 0.6);
  glow.fillStyle = "#eaf4ff";
  glow.fillRect(tx + 8, ty + th * 0.2, tw - 16, th * 0.6);
  paintShop(day, RECTS.shopInside, 0.4);
  paintShop(glow, RECTS.shopInside, 1);
  paintTimetable(day, RECTS.timetable);
  paintTimetable(glow, RECTS.timetable);
  dim(glow, RECTS.timetable, 0.35);
  paintTotem(day, RECTS.totem);
  paintTotem(glow, RECTS.totem);
  dim(glow, RECTS.totem, 0.9);
  paintDispenser(day, RECTS.dispenser, false);
  paintDispenser(glow, RECTS.dispenser, true);
  paintHanumanBoard(day, RECTS.hanumanBoard);
  paintHanumanBoard(glow, RECTS.hanumanBoard);
  dim(glow, RECTS.hanumanBoard, 0.35);
  paintMosaic(day, RECTS.mosaic);
  paintLaterite(day, RECTS.laterite);
  paintRubble(day, RECTS.rubble);
  paintMesh(day, RECTS.meshGreen);
  paintGate(day, RECTS.templeGate);
}

let atlas: { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null = null;

/** Shared sign/window atlas (day colour + night emissive); null outside the browser. Never disposed. */
export function getAtlas(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null {
  if (atlas || typeof document === "undefined") return atlas;
  const canvases = [0, 1].map(() => {
    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_HEIGHT;
    return canvas;
  });
  const [day, glow] = canvases.map((canvas) => canvas.getContext("2d"));
  if (!day || !glow) return null;
  paintAtlas(day, glow);
  atlas = { map: canvasTexture(canvases[0]), glow: canvasTexture(canvases[1]) };
  return atlas;
}
