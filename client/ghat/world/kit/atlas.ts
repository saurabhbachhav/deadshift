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
      v0: 1 - (y + h - INSET_PX) / ATLAS_SIZE,
      v1: 1 - (y + INSET_PX) / ATLAS_SIZE,
    },
  ]),
) as Record<TileName, Tile>;

interface SignSpec {
  bg: string;
  fg: string;
  title: string;
  sub: string;
  glow: number;
  accent?: string;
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
  fitText(ctx, spec.title, x + w / 2, y + h * 0.42, w - 48, h * 0.46);
  ctx.fillStyle = spec.accent ?? spec.fg;
  fitText(ctx, spec.sub, x + w / 2, y + h * 0.78, w - 64, h * 0.19);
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

function paintAtlas(day: CanvasRenderingContext2D, glow: CanvasRenderingContext2D): void {
  glow.fillStyle = "#000000";
  glow.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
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
}

let atlas: { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null = null;

/** Shared sign/window atlas (day colour + night emissive); null outside the browser. Never disposed. */
export function getAtlas(): { map: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null {
  if (atlas || typeof document === "undefined") return atlas;
  const canvases = [0, 1].map(() => {
    const canvas = document.createElement("canvas");
    canvas.width = ATLAS_SIZE;
    canvas.height = ATLAS_SIZE;
    return canvas;
  });
  const [day, glow] = canvases.map((canvas) => canvas.getContext("2d"));
  if (!day || !glow) return null;
  paintAtlas(day, glow);
  atlas = { map: canvasTexture(canvases[0]), glow: canvasTexture(canvases[1]) };
  return atlas;
}
