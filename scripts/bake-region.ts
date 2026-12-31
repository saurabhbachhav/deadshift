/**
 * Bakes a real place into a compact region module for the Ghat world:
 * OpenStreetMap roads, nalas, farm buildings and named landmarks plus SRTM heights.
 *
 *   node --import tsx scripts/bake-region.ts vinchure
 *
 * Downloads are cached in the OS temp folder, so re-baking is offline after the first run.
 * Map data © OpenStreetMap contributors (ODbL). Heights: SRTM/GMTED via AWS Terrain Tiles.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import type { RegionData, RegionRoad } from "../client/ghat/regions/types";

interface Village {
  id: string;
  name: string;
  marathi?: string;
  lat: number;
  lon: number;
  pop2011?: number;
  kind: "town" | "village";
  home?: boolean;
  /** Road ref (e.g. "MDR3") the village's stop sits on, at that road's nearest point to the census point. */
  onRoad?: string;
}
interface Lane {
  name: string;
  cls: "road" | "lane" | "track";
  /** Metres east/south of this village's census point. */
  village: string;
  /** Moves the first point onto the nearest real road. */
  snap?: boolean;
  pts: [number, number][];
}
interface Config {
  id: string;
  name: string;
  bbox: { south: number; north: number; west: number; east: number };
  originX: number;
  targetMedianY: number;
  cell: number;
  inset: number;
  villages: Village[];
  lanes?: Lane[];
}
interface Element {
  type: "way" | "node";
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: { lat: number; lon: number }[];
}
type P = [number, number];

const id = process.argv[2] ?? "vinchure";
const cfg = JSON.parse(readFileSync(new URL(`./regions/${id}.json`, import.meta.url), "utf8")) as Config;
const CACHE = join(tmpdir(), "ghat-region-cache", id);
mkdirSync(CACHE, { recursive: true });

// ---- Frame: x east, z south, metres; the bbox centre latitude sits on z = 0.
const B = cfg.bbox;
const LAT0 = (B.south + B.north) / 2;
const phi = (LAT0 * Math.PI) / 180;
const M_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const toGame = (lat: number, lon: number): P => [cfg.originX + (lon - B.west) * M_LON, (LAT0 - lat) * M_LAT];
const toLatLon = (x: number, z: number) => ({ lat: LAT0 - z / M_LAT, lon: B.west + (x - cfg.originX) / M_LON });
const X0 = cfg.originX;
const X1 = toGame(LAT0, B.east)[0];
const Z0 = toGame(B.north, B.west)[1];
const Z1 = toGame(B.south, B.west)[1];
const IN = { x0: X0 + cfg.inset, x1: X1 - cfg.inset, z0: Z0 + cfg.inset, z1: Z1 - cfg.inset };
const inside = ([x, z]: P) => x >= IN.x0 && x <= IN.x1 && z >= IN.z0 && z <= IN.z1;

const r1 = (v: number) => Math.round(v * 10) / 10;
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

async function cached(name: string, url: string, init?: RequestInit): Promise<Buffer> {
  const file = join(CACHE, name);
  if (existsSync(file)) return readFileSync(file);
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buf);
  return buf;
}

// ---- PNG (8-bit RGB/RGBA, non-interlaced) — all the terrarium tiles need.
function decodePng(buf: Buffer): { w: number; h: number; ch: number; px: Uint8Array } {
  let o = 8;
  let w = 0;
  let h = 0;
  let ch = 0;
  const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString("ascii", o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      const ct = data[9];
      if (data[8] !== 8 || data[12] !== 0 || (ct !== 2 && ct !== 6)) throw new Error("Unsupported PNG tile format");
      ch = ct === 6 ? 4 : 3;
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const px = new Uint8Array(w * h * ch);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? px[dst + i - ch] : 0;
      const b = y > 0 ? px[dst - stride + i] : 0;
      const c = y > 0 && i >= ch ? px[dst - stride + i - ch] : 0;
      let v = raw[src + i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[dst + i] = v & 255;
    }
  }
  return { w, h, ch, px };
}

// ---- Heights from AWS Terrain Tiles (terrarium encoding), zoom 13 ≈ 18 m/px here.
const Z = 13;
const N = 2 ** Z;
const tileXf = (lon: number) => ((lon + 180) / 360) * N;
const tileYf = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N;
};

async function heightGrid() {
  const m = 0.01;
  const tx0 = Math.floor(tileXf(B.west - m));
  const tx1 = Math.floor(tileXf(B.east + m));
  const ty0 = Math.floor(tileYf(B.north + m));
  const ty1 = Math.floor(tileYf(B.south - m));
  const tiles = new Map<string, Float32Array>();
  for (let tx = tx0; tx <= tx1; tx++)
    for (let ty = ty0; ty <= ty1; ty++) {
      const png = decodePng(
        await cached(`t${Z}_${tx}_${ty}.png`, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${tx}/${ty}.png`),
      );
      const e = new Float32Array(256 * 256);
      for (let i = 0; i < 256 * 256; i++) {
        const k = i * png.ch;
        e[i] = png.px[k] * 256 + png.px[k + 1] + png.px[k + 2] / 256 - 32768;
      }
      tiles.set(`${tx},${ty}`, e);
    }
  const px = (gx: number, gy: number) => {
    const tx = Math.floor(gx / 256);
    const ty = Math.floor(gy / 256);
    return tiles.get(`${tx},${ty}`)![(gy - ty * 256) * 256 + (gx - tx * 256)];
  };
  const elev = (lat: number, lon: number) => {
    const fx = tileXf(lon) * 256 - 0.5;
    const fy = tileYf(lat) * 256 - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const u = fx - ix;
    const v = fy - iy;
    return (px(ix, iy) * (1 - u) + px(ix + 1, iy) * u) * (1 - v) + (px(ix, iy + 1) * (1 - u) + px(ix + 1, iy + 1) * u) * v;
  };

  const cell = cfg.cell;
  const nx = Math.ceil((X1 - X0) / cell) + 1;
  const nz = Math.ceil((Z1 - Z0) / cell) + 1;
  let g = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const { lat, lon } = toLatLon(X0 + i * cell, Z0 + j * cell);
      g[j * nx + i] = elev(lat, lon);
    }
  // SRTM is 30 m data with speckle; a light blur keeps the slopes and drops the stair-steps.
  const sigma = 25 / cell;
  const rad = Math.ceil(sigma * 3);
  const kern = Array.from({ length: rad * 2 + 1 }, (_, k) => Math.exp(-((k - rad) ** 2) / (2 * sigma * sigma)));
  const ks = kern.reduce((a, b) => a + b, 0);
  for (const axis of [0, 1]) {
    const out = new Float32Array(g.length);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        let s = 0;
        for (let k = -rad; k <= rad; k++) {
          const ii = axis === 0 ? Math.min(nx - 1, Math.max(0, i + k)) : i;
          const jj = axis === 1 ? Math.min(nz - 1, Math.max(0, j + k)) : j;
          s += g[jj * nx + ii] * kern[k + rad];
        }
        out[j * nx + i] = s / ks;
      }
    g = out;
  }
  const sorted = Float32Array.from(g).sort();
  const median = sorted[sorted.length >> 1];
  const offset = cfg.targetMedianY - median;
  const dm = new Int16Array(nx * nz);
  for (let i = 0; i < g.length; i++) dm[i] = Math.round((g[i] + offset) * 10);
  console.log(
    `heights: ${nx}×${nz} @ ${cell} m, real ${sorted[0].toFixed(0)}–${sorted[sorted.length - 1].toFixed(0)} m, median ${median.toFixed(0)} m, offset ${offset.toFixed(1)} m`,
  );
  return { nx, nz, cell, offset: r1(offset), dm: Buffer.from(dm.buffer).toString("base64") };
}

// ---- OpenStreetMap.
async function osm(): Promise<Element[]> {
  const m = 0.004;
  const bb = `${B.south - m},${B.west - m},${B.north + m},${B.east + m}`;
  const query =
    `[out:json][timeout:120];(` +
    `way["highway"](${bb});way["waterway"~"^(river|stream|canal|drain|ditch)$"](${bb});way["building"](${bb});` +
    `node["place"](${bb});node["amenity"](${bb});node["highway"="bus_stop"](${bb});node["shop"](${bb});` +
    `);out geom;`;
  const buf = await cached("osm.json", "https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "User-Agent": "ghat-express-region-bake/1.0", "Content-Type": "application/x-www-form-urlencoded" },
    body: `data=${encodeURIComponent(query)}`,
  });
  const body = JSON.parse(buf.toString("utf8")) as { elements: Element[]; remark?: string };
  if (body.remark) throw new Error(`OpenStreetMap returned a partial result: ${body.remark}`);
  return body.elements;
}

// ---- Road classes. SH ≈ 7 m two-lane, MDR ≈ 5.8 m, village roads 4.6–5.2 m, lanes 4 m, tracks 3.8 m.
interface Cls {
  rank: number;
  cls: RegionRoad["cls"];
  kind: RegionRoad["kind"];
  hw: number;
  rmin: number;
}
const CLASSES: Record<RegionRoad["cls"], Cls> = {
  sh: { rank: 0, cls: "sh", kind: "highway", hw: 3.5, rmin: 32 },
  mdr: { rank: 1, cls: "mdr", kind: "highway", hw: 2.9, rmin: 24 },
  odr: { rank: 2, cls: "odr", kind: "village", hw: 2.6, rmin: 18 },
  road: { rank: 3, cls: "road", kind: "village", hw: 2.3, rmin: 14 },
  lane: { rank: 4, cls: "lane", kind: "village", hw: 2.0, rmin: 11 },
  track: { rank: 5, cls: "track", kind: "dirt", hw: 1.9, rmin: 10 },
};
function classify(t: Record<string, string>): Cls | null {
  const ref = (t.ref ?? "").toUpperCase().replace(/\s+/g, "");
  if (ref.startsWith("SH") || ref.startsWith("NH")) return CLASSES.sh;
  if (ref.startsWith("MDR")) return CLASSES.mdr;
  if (ref.startsWith("ODR")) return CLASSES.odr;
  const hwy = (t.highway ?? "").replace(/_link$/, "");
  if (hwy === "trunk" || hwy === "primary") return CLASSES.sh;
  if (hwy === "secondary") return CLASSES.mdr;
  if (hwy === "tertiary") return CLASSES.odr;
  if (hwy === "unclassified") return CLASSES.road;
  if (hwy === "residential" || hwy === "living_street") return CLASSES.lane;
  if (hwy === "track") return CLASSES.track;
  return null;
}

// ---- Polyline helpers.
function resample(pts: P[], step: number): P[] {
  const out: P[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const L = dist(a, b);
    let s = step - carry;
    while (s <= L) {
      out.push([a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L]);
      s += step;
    }
    carry = L - (s - step);
  }
  const last = pts[pts.length - 1];
  if (dist(out[out.length - 1], last) > step * 0.35) out.push(last);
  else out[out.length - 1] = last;
  return out;
}
const lengthOf = (pts: P[]) => pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1], p) : 0), 0);

function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, az] = pts[a];
    const dx = pts[b][0] - ax;
    const dz = pts[b][1] - az;
    const L2 = dx * dx + dz * dz || 1;
    let worst = -1;
    let wi = -1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - az) * dz) / L2));
      const d = Math.hypot(pts[i][0] - ax - dx * t, pts[i][1] - az - dz * t);
      if (d > worst) [worst, wi] = [d, i];
    }
    if (worst > tol) {
      keep[wi] = 1;
      stack.push([a, wi], [wi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function circumR(a: P, b: P, c: P) {
  const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return cross < 1e-9 ? Infinity : (dist(a, b) * dist(b, c) * dist(c, a)) / (2 * cross);
}

/** Opens up curves tighter than rmin, ends fixed. Returns the tightest radius left. */
function easeCurves(input: P[], rmin: number): { pts: P[]; tightest: number } {
  let p = resample(input, 4);
  for (let it = 0; it < 600; it++) {
    const n = p.length;
    const mark = new Uint8Array(n);
    let any = false;
    for (let i = 2; i < n - 2; i++)
      if (circumR(p[i - 2], p[i], p[i + 2]) < rmin) {
        any = true;
        for (let k = Math.max(1, i - 4); k <= Math.min(n - 2, i + 4); k++) mark[k] = 1;
      }
    if (!any) break;
    const q = p.map((v) => [v[0], v[1]] as P);
    for (let i = 1; i < n - 1; i++)
      if (mark[i]) {
        q[i][0] += 0.5 * ((p[i - 1][0] + p[i + 1][0]) / 2 - p[i][0]);
        q[i][1] += 0.5 * ((p[i - 1][1] + p[i + 1][1]) / 2 - p[i][1]);
      }
    p = it % 6 === 5 ? resample(q, 4) : q;
  }
  p = resample(p, 4);
  let tightest = Infinity;
  for (let i = 2; i < p.length - 2; i++) tightest = Math.min(tightest, circumR(p[i - 2], p[i], p[i + 2]));
  return { pts: p, tightest };
}

/** Segment a-b vs c-d; returns t along a-b, or -1. */
function cross(a: P, b: P, c: P, d: P): number {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return -1;
  const qp = [c[0] - a[0], c[1] - a[1]];
  const t = (qp[0] * s[1] - qp[1] * s[0]) / den;
  const u = (qp[0] * r[1] - qp[1] * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}

/** Nearest point on any emitted road. */
function nearestOn(roads: P[][], q: P): { d: number; p: P } {
  let best = { d: Infinity, p: q };
  for (const r of roads)
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1];
      const b = r[i];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const p: P = [a[0] + dx * t, a[1] + dz * t];
      const d = dist(p, q);
      if (d < best.d) best = { d, p };
    }
  return best;
}

/**
 * Cuts a polyline wherever it meets an already emitted road, so every junction is a road end that
 * pins onto the earlier road's height. Pieces that run along an earlier road are dropped.
 */
function cutAtJunctions(line: P[], emitted: P[][]): P[][] {
  const pts = resample(line, 2);
  const cuts: { i: number; p: P }[] = [];
  for (let i = 1; i < pts.length; i++)
    for (const r of emitted)
      for (let k = 1; k < r.length; k++) {
        const t = cross(pts[i - 1], pts[i], r[k - 1], r[k]);
        if (t >= 0) cuts.push({ i, p: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t] });
      }
  // Ends that stop just short of (or touch) an earlier road join it.
  for (const end of [0, pts.length - 1]) {
    const near = nearestOn(emitted, pts[end]);
    if (near.d < 14) cuts.push({ i: end === 0 ? 0 : pts.length, p: near.p });
  }
  cuts.sort((a, b) => a.i - b.i);
  const merged: typeof cuts = [];
  for (const c of cuts) if (!merged.length || c.i - merged[merged.length - 1].i > 6) merged.push(c);

  const pieces: P[][] = [];
  let cur: P[] = [];
  let ci = 0;
  const cutHere = (i: number) => {
    while (ci < merged.length && merged[ci].i === i) {
      cur.push(merged[ci].p);
      if (cur.length > 1) pieces.push(cur);
      cur = [merged[ci].p];
      ci++;
    }
  };
  for (let i = 0; i < pts.length; i++) {
    cutHere(i);
    if (!cur.length || dist(cur[cur.length - 1], pts[i]) > 0.5) cur.push(pts[i]);
  }
  cutHere(pts.length);
  if (cur.length > 1 && dist(cur[0], cur[cur.length - 1]) > 1) pieces.push(cur);

  return pieces.filter((piece) => {
    if (lengthOf(piece) < 40) return false;
    const mid = resample(piece, 8);
    return mid.filter((q) => nearestOn(emitted, q).d < 7).length / mid.length < 0.5;
  });
}

/** Joins ways of one class/ref into long strokes, preferring the straightest continuation. */
function strokes(runs: { key: string; pts: P[] }[]): { key: string; pts: P[] }[] {
  const used = new Uint8Array(runs.length);
  const keyOf = (p: P) => `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
  const ends = new Map<string, number[]>();
  runs.forEach((r, i) => {
    for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) {
      const k = `${r.key}|${keyOf(p)}`;
      ends.set(k, [...(ends.get(k) ?? []), i]);
    }
  });
  const heading = (a: P, b: P) => Math.atan2(b[0] - a[0], b[1] - a[1]);
  const out: { key: string; pts: P[] }[] = [];
  const order = runs.map((_, i) => i).sort((a, b) => lengthOf(runs[b].pts) - lengthOf(runs[a].pts));
  for (const seed of order) {
    if (used[seed]) continue;
    used[seed] = 1;
    let line = [...runs[seed].pts];
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const end = line[line.length - 1];
        const h0 = heading(line[line.length - 2], end);
        let best = -1;
        let bestTurn = 1.2;
        let flip = false;
        for (const j of ends.get(`${runs[seed].key}|${keyOf(end)}`) ?? []) {
          if (used[j]) continue;
          const q = runs[j].pts;
          const fwd = keyOf(q[0]) === keyOf(end);
          const h1 = fwd ? heading(q[0], q[1]) : heading(q[q.length - 1], q[q.length - 2]);
          const turn = Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
          if (turn < bestTurn) [best, bestTurn, flip] = [j, turn, !fwd];
        }
        if (best < 0) break;
        used[best] = 1;
        const q = flip ? [...runs[best].pts].reverse() : runs[best].pts;
        line = [...line, ...q.slice(1)];
      }
      line.reverse();
    }
    out.push({ key: runs[seed].key, pts: line });
  }
  return out;
}

/** Splits a way into the parts inside the playable rect, ending exactly on the rect edge. */
function clip(pts: P[]): P[][] {
  const out: P[][] = [];
  let run: P[] = [];
  const edgeHit = (a: P, b: P): P => {
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (inside([a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m]) === inside(a)) lo = m;
      else hi = m;
    }
    return [a[0] + (b[0] - a[0]) * lo, a[1] + (b[1] - a[1]) * lo];
  };
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (inside(p)) {
      if (!run.length && i > 0) run.push(edgeHit(pts[i - 1], p));
      run.push(p);
    } else if (run.length) {
      run.push(edgeHit(pts[i - 1], p));
      out.push(run);
      run = [];
    }
  }
  if (run.length) out.push(run);
  return out.filter((r) => r.length > 1);
}

function lengthOfFlat(f: number[]) {
  let s = 0;
  for (let i = 2; i < f.length; i += 2) s += Math.hypot(f[i] - f[i - 2], f[i + 1] - f[i - 1]);
  return s;
}

async function main() {
  const heights = await heightGrid();
  const els = await osm();
  const ways = els.filter((e) => e.type === "way" && e.geometry);
  const nodes = els.filter((e) => e.type === "node");

  // Roads: real OSM first (highest class first), then the hand-placed lanes.
  const runs: { key: string; pts: P[]; c: Cls; name: string; ref: string }[] = [];
  for (const w of ways) {
    const t = w.tags ?? {};
    if (!t.highway) continue;
    const c = classify(t);
    if (!c) continue;
    const ref = (t.ref ?? "").replace(/\s+/g, "").toUpperCase();
    const name = t.name ?? "";
    for (const piece of clip(w.geometry!.map((g) => toGame(g.lat, g.lon)))) runs.push({ key: `${c.cls}|${ref || name}`, pts: piece, c, name, ref });
  }
  const meta = new Map(runs.map((r) => [r.key, r]));
  const strokeList = strokes(runs).sort((a, b) => meta.get(a.key)!.c.rank - meta.get(b.key)!.c.rank || lengthOf(b.pts) - lengthOf(a.pts));

  const villages = cfg.villages.map((v) => ({ ...v, at: toGame(v.lat, v.lon) }));
  const nearestVillage = (p: P) => villages.reduce((a, b) => (dist(a.at, p) < dist(b.at, p) ? a : b));

  const emitted: P[][] = [];
  const roads: RegionRoad[] = [];
  let tightestReport = "";
  const emit = (line: P[], c: Cls, label: { name: string; ref: string }, approx: boolean) => {
    for (const piece of cutAtJunctions(line, emitted)) {
      const { pts, tightest } = easeCurves(piece, c.rmin);
      if (tightest < c.rmin * 0.8) tightestReport += `  ${label.ref || label.name || c.cls}: tightest ${tightest.toFixed(1)} m (min ${c.rmin})\n`;
      emitted.push(pts);
      const ref = label.ref;
      const name =
        label.name ||
        (ref ? `${ref.replace(/^([A-Z]+)(\d+)$/, "$1 $2")} road` : c.cls === "track" ? "Farm track" : c.cls === "lane" ? "Village lane" : "Village road");
      roads.push({
        name,
        ref,
        cls: c.cls,
        kind: c.kind,
        hw: c.hw,
        to: nearestVillage(pts[pts.length - 1]).name,
        approx,
        pts: simplify(pts, 0.15).flatMap(([x, z]) => [r1(x), r1(z)]),
      });
    }
  };
  for (const s of strokeList) emit(s.pts, meta.get(s.key)!.c, meta.get(s.key)!, false);

  const roadPts = (max: number) => emitted.filter((_, i) => CLASSES[roads[i].cls].rank <= max);
  const real = roadPts(3);
  for (const lane of cfg.lanes ?? []) {
    const v = villages.find((q) => q.id === lane.village)!;
    const pts = lane.pts.map(([x, z]) => [v.at[0] + x, v.at[1] + z] as P);
    if (lane.snap) pts[0] = nearestOn(real, pts[0]).p;
    emit(pts, CLASSES[lane.cls], { name: lane.name, ref: "" }, true);
  }

  // Places: at the census point, unless the village's stop is known to be on a particular road.
  const places = villages.map((v) => {
    const on = v.onRoad ? emitted.filter((_, i) => roads[i].ref === v.onRoad) : [];
    if (v.onRoad && !on.length) throw new Error(`${v.id}: no road with ref ${v.onRoad}`);
    const snap = on.length ? nearestOn(on, v.at) : { p: v.at, d: 0 };
    return {
      id: v.id,
      name: v.name,
      marathi: v.marathi,
      kind: v.kind,
      pop2011: v.pop2011,
      x: r1(snap.p[0]),
      z: r1(snap.p[1]),
      census: [r1(v.at[0]), r1(v.at[1])] as [number, number],
      offset: Math.round(snap.d),
    };
  });

  // Nalas: rivers and streams (seasonal, dry in winter), clipped to the region.
  const nalas = ways
    .filter((w) => w.tags?.waterway && ["river", "stream", "canal", "drain", "ditch"].includes(w.tags.waterway))
    .flatMap((w) =>
      clip(w.geometry!.map((g) => toGame(g.lat, g.lon)))
        .filter((p) => lengthOf(p) > 80)
        .map((p) => {
          const big = w.tags!.waterway === "river";
          return { name: w.tags!.name ?? "", hw: big ? 7 : 3.5, depth: big ? 2.6 : 1.6, pts: simplify(resample(p, 8), 0.6).flatMap(([x, z]) => [r1(x), r1(z)]) };
        }),
    );

  // Farm buildings: oriented boxes from OSM outlines.
  const farms = ways
    .filter((w) => w.tags?.building)
    .map((w) => {
      const ring = w.geometry!.map((g) => toGame(g.lat, g.lon));
      const c: P = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
      let longest = 0;
      let rot = 0;
      for (let i = 1; i < ring.length; i++) {
        const L = dist(ring[i - 1], ring[i]);
        if (L > longest) [longest, rot] = [L, Math.atan2(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1])];
      }
      const ax: P = [Math.sin(rot), Math.cos(rot)];
      let u = 0;
      let v = 0;
      for (const p of ring) {
        u = Math.max(u, Math.abs((p[0] - c[0]) * ax[0] + (p[1] - c[1]) * ax[1]));
        v = Math.max(v, Math.abs((p[0] - c[0]) * ax[1] - (p[1] - c[1]) * ax[0]));
      }
      return { x: r1(c[0]), z: r1(c[1]), rot: Math.round(rot * 1000) / 1000, len: r1(u * 2), wid: r1(v * 2), tag: w.tags!.building };
    })
    .filter((f) => inside([f.x, f.z]) && f.len > 3 && f.len < 40);

  // Named landmarks (temples, schools, stops) — only where OSM actually has them.
  const landmarks = nodes
    .filter((n) => n.tags && (n.tags.amenity || n.tags.highway === "bus_stop" || n.tags.shop) && inside(toGame(n.lat!, n.lon!)))
    .map((n) => {
      const [x, z] = toGame(n.lat!, n.lon!);
      return { x: r1(x), z: r1(z), what: n.tags!.amenity ?? (n.tags!.shop ? "shop" : "bus_stop"), name: n.tags!.name ?? "" };
    });

  const data: RegionData = {
    id: cfg.id,
    name: cfg.name,
    bounds: { x0: r1(X0), z0: r1(Z0), x1: r1(X1), z1: r1(Z1) },
    inner: { x0: r1(IN.x0), z0: r1(IN.z0), x1: r1(IN.x1), z1: r1(IN.z1) },
    geo: { lat0: LAT0, lon0: B.west, mLat: r1(M_LAT), mLon: r1(M_LON) },
    heights,
    roads,
    nalas,
    places,
    farms,
    landmarks,
  };
  const out = new URL(`../client/ghat/regions/${cfg.id}/data.ts`, import.meta.url);
  mkdirSync(new URL(".", out), { recursive: true });
  const body =
    `// Generated by scripts/bake-region.ts from scripts/regions/${cfg.id}.json — do not edit by hand.\n` +
    `// Map data © OpenStreetMap contributors (ODbL 1.0). Heights: SRTM/GMTED via AWS Terrain Tiles (public domain).\n` +
    `import type { RegionData } from "../types";\n\n` +
    `export const DATA: RegionData = ${JSON.stringify(data)};\n`;
  writeFileSync(out, body);

  const km = (cls: string) => (roads.filter((r) => r.cls === cls).reduce((s, r) => s + lengthOfFlat(r.pts), 0) / 1000).toFixed(1);
  console.log(`region ${cfg.id}: x ${X0.toFixed(0)}–${X1.toFixed(0)}, z ${Z0.toFixed(0)}–${Z1.toFixed(0)}`);
  console.log(`roads: ${roads.length} (sh ${km("sh")} km, mdr ${km("mdr")}, odr ${km("odr")}, road ${km("road")}, lane ${km("lane")}, track ${km("track")})`);
  if (tightestReport) console.log(`curves still under 80% of target radius:\n${tightestReport}`);
  console.log(`nalas: ${nalas.length}, farms: ${farms.length}, landmarks: ${landmarks.length}`);
  for (const p of places) console.log(`  ${p.name}: (${p.x}, ${p.z}) — ${p.offset} m from census point`);
  console.log(`wrote ${out.pathname} (${(body.length / 1024).toFixed(0)} KB)`);
}

void main();
