import * as THREE from "three";
import {
  COMPANIES, CORE, FLOORS, FLOOR_HEIGHT, MAP_H, MAP_W, NEIGHBOURS, PARKS, PLANS, STATIONS, STREET_F, STREETS, Station, hasStation, toWorld,
} from "../shared/game";
import { floorAccent, floorGlyph, floorTag, type RoomSkin } from "../shared/themes";
import type { Point } from "../shared/area";
import {
  FLOOR, GROUND_FLOOR, asphalt, books, carpet, ceilingTiles, concrete, exitDoor, floorPlate, fuseBox, grass, label, liftDoors, paving,
  servers, shopfronts, stain, stairSign, tiles, upperFloors, wallPaint, wood,
} from "./textures";

export const DARK = 0x040506;
export const FLOOR_TINTS = [0xb08d70, 0xa39a80, 0x6f8494, 0x7d6b86, 0x9a7a55, 0x8f8a88, 0xb4c4c0];
const HEIGHT = 3;
const TOP_LAB = FLOORS - 1;

export interface World {
  /** Meshes on the current floor that stop bullets. */
  solids: THREE.Object3D[];
  show(f: number): void;
  /** Rebuild storey meshes when match theme assignment changes. */
  resetThemes(): void;
  setPower(on: boolean): void;
  setTimeOfDay(day: boolean): void;
  /** Kills the ceiling lights on the current floor for a while. */
  blackout(until: number): void;
  update(now: number, eye: THREE.Vector3, floor?: number): void;
}

/** Unit-cube corners (index = x + 2y + 4z), wound so every face points outward. */
const BOX_FACES = [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]];

/** Collects triangles, so a whole layer is one draw call. */
class Builder {
  private pos: number[] = [];
  private uv: number[] = [];
  private normal: number[] = [];

  tri(points: number[][], uvs: number[][], n: number[]) {
    points.forEach((p, i) => {
      this.pos.push(p[0], p[1], p[2]);
      this.uv.push(uvs[i][0], uvs[i][1]);
      this.normal.push(n[0], n[1], n[2]);
    });
  }

  /** A transformed unit cube, UVs in world metres so textures don't stretch. */
  box(m: THREE.Matrix4, uvScale = 1.5) {
    const c = Array.from({ length: 8 }, (_, i) =>
      new THREE.Vector3((i & 1) - 0.5, ((i >> 1) & 1) - 0.5, ((i >> 2) & 1) - 0.5).applyMatrix4(m));
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    for (const [a, b, d, e] of BOX_FACES) {
      const n = e1.subVectors(c[b], c[a]).cross(e2.subVectors(c[d], c[a])).normalize().toArray();
      const v = c[a].distanceTo(c[b]) / uvScale;
      const u = c[a].distanceTo(c[e]) / uvScale;
      const p = [c[a], c[b], c[d], c[e]].map((q) => q.toArray());
      this.tri([p[0], p[1], p[2]], [[0, 0], [0, v], [u, v]], n);
      this.tri([p[0], p[2], p[3]], [[0, 0], [u, v], [u, 0]], n);
    }
  }

  mesh(mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    return new THREE.Mesh(g, mat);
  }
}

/** Repeated shapes grouped by geometry and material, each group drawn once. */
class Kit {
  private groups = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material; solid: boolean; shadow: boolean; at: THREE.Matrix4[] }>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, size: number[], pos: number[], solid = false, turn = 0, shadow = false) {
    const key = `${geo.uuid}${mat.uuid}${solid}${shadow}`;
    let g = this.groups.get(key);
    if (!g) this.groups.set(key, (g = { geo, mat, solid, shadow, at: [] }));
    g.at.push(new THREE.Matrix4().compose(
      new THREE.Vector3(pos[0], pos[1], pos[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)),
      new THREE.Vector3(size[0], size[1], size[2]),
    ));
  }

  finish(parent: THREE.Object3D, solids: THREE.Object3D[]) {
    for (const { geo, mat, solid, shadow, at } of this.groups.values()) {
      const mesh = new THREE.InstancedMesh(geo, mat, at.length);
      at.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.castShadow = shadow && !mat.transparent && !(mat instanceof THREE.MeshBasicMaterial);
      mesh.receiveShadow = solid || mesh.castShadow;
      parent.add(mesh);
      if (solid) solids.push(mesh);
    }
  }
}

/** Repeatable "random" for dressing the set. */
const hash = (x: number, z: number, n: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7 + n * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

// ---- Outside: the real streets around the building, seen through the windows at night ----

function buildOutside() {
  const group = new THREE.Group();
  const night = (map: THREE.Texture | null, color = 0xffffff) =>
    new THREE.MeshLambertMaterial({ map, color, emissive: 0x10141f, fog: false, depthTest: false, depthWrite: false });
  let order = -20;
  const layer = (b: Builder, mat: THREE.Material) => {
    const mesh = b.mesh(mat);
    mesh.renderOrder = order++;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  const flat = (b: Builder, pts: Point[], scale: number) =>
    b.tri(pts.map(([x, z]) => [x, 0, z]), pts.map(([x, z]) => [x / scale, z / scale]), [0, 1, 0]);
  const ribbon = (b: Builder, line: Point[], width: number, scale: number) => {
    const edge = line.map((p, i): [Point, Point] => {
      const a = line[Math.max(0, i - 1)];
      const c = line[Math.min(line.length - 1, i + 1)];
      const d = new THREE.Vector2(c[0] - a[0], c[1] - a[1]).normalize().multiplyScalar(width / 2);
      return [[p[0] - d.y, p[1] + d.x], [p[0] + d.y, p[1] - d.x]];
    });
    for (let i = 1; i < edge.length; i++) {
      flat(b, [edge[i - 1][0], edge[i][0], edge[i][1]], scale);
      flat(b, [edge[i - 1][0], edge[i][1], edge[i - 1][1]], scale);
    }
  };
  const base = new Builder();
  flat(base, [[-600, -600], [-600, 600], [600, 600]], 4);
  flat(base, [[-600, -600], [600, 600], [600, -600]], 4);
  const slabs = paving();
  layer(base, night(slabs, 0x8a8078));
  const lawn = new Builder();
  for (const park of PARKS) {
    const pts = park.map(([x, z]) => new THREE.Vector2(x, z));
    if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) flat(lawn, [t[2], t[1], t[0]].map((i): Point => [pts[i].x, pts[i].y]), 5);
  }
  layer(lawn, night(grass()));
  const tar = new Builder();
  for (const r of STREETS) if (r.kind === "road") ribbon(tar, r.line, r.width, 7);
  layer(tar, night(asphalt()));

  const ground = new Builder();
  const upper = new Builder();
  const roof = new Builder();
  NEIGHBOURS.forEach(({ rings, levels }, index) => {
    // Unmapped heights are drawn as three storeys, which is what most of the mapped ones here are.
    const floors = Math.max(1, Math.round(levels ?? 3));
    const top = GROUND_FLOOR + (floors - 1) * FLOOR;
    for (const ring of rings) {
      let bay = index * 3;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length];
        const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
        const len = Math.hypot(dx, dz);
        if (len < 0.05) return;
        const bays = len < 2 ? 0 : Math.max(1, Math.round(len / 4));
        const wall = (b: Builder, y0: number, y1: number, v1: number, perTile: number) => {
          if (y1 <= y0) return;
          const [l, r] = [-bay / perTile, -(bay + (bays || 0.04)) / perTile];
          const n = [dz / len, 0, -dx / len];
          b.tri([[p[0], y0, p[1]], [q[0], y1, q[1]], [q[0], y0, q[1]]], [[l, 0], [r, v1], [r, 0]], n);
          b.tri([[p[0], y0, p[1]], [p[0], y1, p[1]], [q[0], y1, q[1]]], [[l, 0], [l, v1], [r, v1]], n);
        };
        wall(ground, 0, GROUND_FLOOR, 1, 8);
        wall(upper, GROUND_FLOOR, top, (floors - 1) / 4, 4);
        bay += bays;
      });
    }
    const contour = rings[0].map(([x, z]) => new THREE.Vector2(x, z));
    const holes = rings.slice(1).map((r) => r.map(([x, z]) => new THREE.Vector2(x, z)));
    const all = [...contour, ...holes.flat()];
    for (const t of THREE.ShapeUtils.triangulateShape(contour, holes)) {
      roof.tri([t[2], t[1], t[0]].map((i) => [all[i].x, top, all[i].y]), [[0, 0], [0, 1], [1, 1]], [0, 1, 0]);
    }
  });
  const facade = ({ map, glow }: { map: THREE.Texture; glow: THREE.Texture }) =>
    new THREE.MeshLambertMaterial({ map, emissiveMap: glow, emissive: 0xffffff, fog: false });
  group.add(ground.mesh(facade(shopfronts())), upper.mesh(facade(upperFloors("colonial"))));
  group.add(roof.mesh(new THREE.MeshLambertMaterial({ color: 0x4a4642, emissive: 0x0b0e15, fog: false })));
  return group;
}

function buildSky() {
  const uniforms = { uDayMix: { value: 0 } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms,
      vertexShader: "varying vec3 dir; void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        uniform float uDayMix;
        varying vec3 dir;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 d = normalize(dir);
          float h = max(d.y, 0.0);
          vec3 sunDir = normalize(vec3(0.35, 0.62, -0.2));
          vec3 moonDir = normalize(vec3(-0.6, 0.42, 0.55));
          float sunDisc = max(dot(d, sunDir), 0.0);
          float moonDisc = max(dot(d, moonDir), 0.0);
          vec3 dayLow = vec3(0.52, 0.68, 0.86);
          vec3 dayHigh = vec3(0.74, 0.84, 0.95);
          vec3 daySky = mix(dayLow, dayHigh, smoothstep(0.0, 0.55, h));
          daySky += vec3(1.0, 0.95, 0.82) * smoothstep(0.998, 0.9992, sunDisc);
          daySky += vec3(0.25, 0.35, 0.5) * pow(sunDisc, 48.0);
          vec2 p = d.xz / (h + 0.2) * 1.6;
          float cloud = smoothstep(0.45, 0.95, noise(p) * 0.6 + noise(p * 2.7) * 0.3 + noise(p * 6.1) * 0.15);
          daySky = mix(daySky, vec3(0.82, 0.86, 0.9), cloud * 0.55 * smoothstep(0.08, 0.35, h));
          vec3 nightLow = mix(vec3(0.075, 0.045, 0.03), vec3(0.008, 0.012, 0.025), smoothstep(0.0, 0.45, h));
          vec3 nightSky = nightLow;
          nightSky += vec3(0.8, 0.85, 0.95) * smoothstep(0.9986, 0.999, moonDisc) * (1.0 - cloud * 0.8);
          nightSky += vec3(0.10, 0.12, 0.17) * pow(moonDisc, 14.0);
          nightSky = mix(nightSky, vec3(0.05, 0.05, 0.065) + pow(moonDisc, 8.0) * 0.12, cloud * 0.7 * smoothstep(0.02, 0.2, h));
          vec3 c = mix(nightSky, daySky, smoothstep(0.0, 1.0, uDayMix));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -30;
  sky.frustumCulled = false;
  return { mesh: sky, uniforms };
}

// ---- Inside ----

/** Shapes and finishes shared by every floor. */
function makeStock() {
  const paint = (color: number) => new THREE.MeshLambertMaterial({ color });
  const lit = (color: number) => new THREE.MeshBasicMaterial({ color });
  return {
    cube: new THREE.BoxGeometry(1, 1, 1),
    tube: new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
    ball: new THREE.IcosahedronGeometry(0.5, 1),
    wood: paint(0x7a5b3c), pale: paint(0xb9b2a0), metal: paint(0x4b5257), dark: paint(0x1a1d20), steel: paint(0x7d868b),
    paper: paint(0xd8d3c2), card: paint(0x9a7649), leaf: paint(0x33491f), pot: paint(0x7a3f28), skin: paint(0xcfc5b8), white: paint(0xc9cdcb),
    green: paint(0x1f8a43), mug: paint(0x9a2f20),
    glass: new THREE.MeshLambertMaterial({ color: 0x9fc3c4, transparent: true, opacity: 0.16, depthWrite: false }),
    pane: new THREE.MeshLambertMaterial({ color: 0x16242c, transparent: true, opacity: 0.28, depthWrite: false }),
    fluid: new THREE.MeshBasicMaterial({ color: 0x1fae74, transparent: true, opacity: 0.4, depthWrite: false }),
    screen: lit(0x2f6675), error: lit(0x8a1d12), led: lit(0x1fae5a), vend: lit(0x6b1712), marquee: lit(0x8d3fb0),
    books: new THREE.MeshLambertMaterial({ map: books() }),
    servers: new THREE.MeshLambertMaterial({ map: servers() }),
    stain: new THREE.MeshLambertMaterial({ map: stain(), transparent: true, depthWrite: false }),
    ceiling: new THREE.MeshLambertMaterial({ map: ceilingTiles() }),
    deadTube: paint(0x565b58),
    liveTube: lit(0xdfe8d0),
    liftFace: new THREE.MeshLambertMaterial({ map: liftDoors(), emissive: 0x220806 }),
    exit: new THREE.MeshLambertMaterial({ map: exitDoor() }),
    fuse: new THREE.MeshLambertMaterial({ map: fuseBox(), emissive: 0x1a1408 }),
    ...(() => {
      const grit = concrete();
      return {
        stairRock: new THREE.MeshLambertMaterial({ map: grit, color: 0x9a948c }),
        stairWall: new THREE.MeshLambertMaterial({ map: grit, color: 0x625e59 }),
      };
    })(),
    stairLamp: lit(0xffe2a8),
  };
}
type Stock = ReturnType<typeof makeStock>;

const FLOORING = [tiles, tiles, carpet, concrete, wood, concrete, tiles];
const WALL_TINT = ["#a89a80", "#9d9478", "#8a98a0", "#77708a", "#8f8468", "#a08a90", "#a9b5b0"];

interface Level { group: THREE.Group; solids: THREE.Object3D[]; lamps: THREE.Vector3[]; signs: THREE.Vector3[]; strips: THREE.Mesh[] }

function defaultSkin(f: number): RoomSkin {
  const c = COMPANIES[f];
  return { name: c.name, tagline: c.line, accent: floorAccent(f) };
}

/** Two flights of eight per storey, switching back at a half landing. */
const FLIGHT = 8;
const RISE = FLOOR_HEIGHT / (FLIGHT * 2);
const TREAD = 0.21;
/** Stairwell inside the core, three metres deep behind each stair door. */
const WELL_DEPTH = 3;
const WELL_HALF = (CORE.z1 + 1 - CORE.z0) / 2;
const DOOR_HALF = 0.7;

function inWell(f: number, x: number, z: number) {
  if (z < CORE.z0 || z > CORE.z1) return false;
  if (hasStation(f, "up") && x >= CORE.x0 && x < CORE.x0 + WELL_DEPTH) return true;
  return hasStation(f, "down") && x > CORE.x1 - WELL_DEPTH && x <= CORE.x1;
}

/**
 * The stairwell seen through the up (west) or down (east) door. Purely visual: the core stays
 * solid on the server and E at the door still moves you, but the steps line up with the doorway.
 */
function buildStairwell(
  f: number, dir: 1 | -1, s: Stock, wall: THREE.Material, kit: Kit, group: THREE.Group, solids: THREE.Object3D[],
  lamps: THREE.Vector3[], toSkin: RoomSkin, hereSkin: RoomSkin,
) {
  const up = dir > 0;
  const sx = up ? 1 : -1;
  const xd = up ? CORE.x0 : CORE.x1 + 1;
  const zc = CORE.z0 + WELL_HALF;
  const X = (d: number) => xd + sx * d;
  const W = WELL_HALF;
  const T = 0.18;
  const top = up ? FLOOR_HEIGHT + 2.6 : HEIGHT;
  const bottom = up ? -0.25 : -FLOOR_HEIGHT - 0.25;
  const accent = floorAccent(f);
  const target = f + dir;
  const rock = new Builder();
  const shell = new Builder();
  const steel = new Builder();
  const nosing = new Builder();
  const glow = new Builder();
  const m = new THREE.Matrix4();
  const flat = new THREE.Quaternion();
  const along = new THREE.Vector3(1, 0, 0);
  const box = (b: Builder, d0: number, y0: number, s0: number, d1: number, y1: number, s1: number) =>
    b.box(m.compose(
      new THREE.Vector3((X(d0) + X(d1)) / 2, (y0 + y1) / 2, zc + (s0 + s1) / 2),
      flat,
      new THREE.Vector3(Math.abs(d1 - d0), Math.abs(y1 - y0), Math.abs(s1 - s0)),
    ));
  /** A straight bar from a to b given as [depth, y, side]; w across, h up. */
  const bar = (b: Builder, a: number[], c: number[], w: number, h = w) => {
    const pa = new THREE.Vector3(X(a[0]), a[1], zc + a[2]);
    const pc = new THREE.Vector3(X(c[0]), c[1], zc + c[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(along, pc.clone().sub(pa).normalize());
    b.box(m.compose(pa.clone().add(pc).multiplyScalar(0.5), q, new THREE.Vector3(pa.distanceTo(pc), h, w)));
  };

  // Corridor-facing skin, painted like the rest of the floor, with the doorway left open.
  for (const [s0, s1] of [[-W, -W + 1], [-W + 1, -DOOR_HALF], [DOOR_HALF, W - 1], [W - 1, W]]) {
    kit.add(s.cube, wall, [0.06, HEIGHT, s1 - s0], [X(0.03), HEIGHT / 2, zc + (s0 + s1) / 2], true);
  }
  kit.add(s.cube, wall, [0.06, HEIGHT - 2.4, DOOR_HALF * 2], [X(0.03), 2.4 + (HEIGHT - 2.4) / 2, zc], true);
  for (let d = 0; d < WELL_DEPTH; d++) {
    for (const side of [-1, 1]) kit.add(s.cube, wall, [1, HEIGHT, 0.06], [X(d + 0.5), HEIGHT / 2, zc + side * (W - 0.03)], true);
  }

  // Concrete shell, floor and ceiling.
  box(shell, 0.06, bottom, -W + 0.06, T, top, -DOOR_HALF);
  box(shell, 0.06, bottom, DOOR_HALF, T, top, W - 0.06);
  box(shell, 0.06, 2.4, -DOOR_HALF, T, top, DOOR_HALF);
  if (!up) box(shell, 0.06, bottom, -DOOR_HALF, T, -0.3, DOOR_HALF);
  box(shell, WELL_DEPTH - 0.12, bottom, -W, WELL_DEPTH, top, W);
  for (const side of [-1, 1]) box(shell, 0.06, bottom, side * (W - 0.06), WELL_DEPTH, top, side * (W - T));
  box(shell, T, top, -W, WELL_DEPTH, top + 0.15, W);
  box(rock, T, bottom, -W + T, WELL_DEPTH - 0.12, bottom + 0.25, W - T);
  if (!up) box(rock, 0.06, -0.3, -W + T, 0.85, 0, W - T);
  // Floor-colour band at hand height round every landing.
  const band = new THREE.MeshBasicMaterial({ color: new THREE.Color(accent).multiplyScalar(0.55) });
  for (const y of [0, dir * FLIGHT * RISE, dir * FLIGHT * 2 * RISE]) {
    box(nosing, WELL_DEPTH - 0.125, y + 1.05, -W + T, WELL_DEPTH - 0.115, y + 1.17, W - T);
    for (const side of [-1, 1]) box(nosing, T, y + 1.05, side * (W - T), WELL_DEPTH - 0.12, y + 1.17, side * (W - T - 0.01));
  }

  // Door frame and threshold plate.
  box(steel, -0.03, -0.3, -DOOR_HALF, T + 0.02, 0.006, DOOR_HALF);
  for (const side of [-1, 1]) box(steel, -0.04, 0, side * DOOR_HALF, T + 0.02, 2.44, side * (DOOR_HALF + 0.07));
  box(steel, -0.04, 2.4, -DOOR_HALF - 0.07, T + 0.02, 2.48, DOOR_HALF + 0.07);

  /** Steps from y0 along depth d0 → d0 + n·step; each climbs RISE in the stair direction. */
  const flight = (d0: number, step: number, y0: number, s0: number, s1: number, fill: boolean) => {
    const edges: number[][] = [];
    for (let k = 0; k < FLIGHT - 1; k++) {
      const a = d0 + k * step;
      const b = a + step;
      const yTop = y0 + dir * (k + 1) * RISE;
      box(rock, a, fill ? 0 : yTop - 0.32, s0, b, yTop, s1);
      const edge = dir > 0 ? a : b;
      const inward = Math.sign(dir > 0 ? step : -step) * 0.05;
      box(nosing, edge, yTop, s0 + 0.04, edge + inward, yTop + 0.012, s1 - 0.04);
      edges.push([(a + b) / 2, yTop]);
    }
    for (const side of [s0, s1]) {
      const out = side === s0 ? -0.03 : 0.03;
      const first = edges[0];
      const last = edges[edges.length - 1];
      bar(steel, [first[0] - step / 2, first[1] - 0.2, side + out], [last[0] + step / 2, last[1] - 0.2, side + out], 0.05, 0.4);
    }
    return edges;
  };
  const rails = (edges: number[][], side: number, posts: boolean) => {
    const first = edges[0];
    const last = edges[edges.length - 1];
    bar(steel, [first[0], first[1] + 0.92, side], [last[0], last[1] + 0.92, side], 0.05);
    if (!posts) return;
    for (let k = 0; k < edges.length; k += 2) bar(steel, [edges[k][0], edges[k][1], side], [edges[k][0], edges[k][1] + 0.92, side], 0.035);
    bar(steel, [last[0], last[1], side], [last[0], last[1] + 0.92, side], 0.035);
  };

  const landingAt = 0.85 + (FLIGHT - 1) * TREAD;
  const halfY = dir * FLIGHT * RISE;
  const fullY = dir * FLIGHT * 2 * RISE;
  const centre = flight(0.85, TREAD, 0, -DOOR_HALF, DOOR_HALF, up);
  for (const side of [-1, 1]) rails(centre, side * (DOOR_HALF + 0.02), true);
  box(rock, landingAt, halfY - 0.25, -W + T, WELL_DEPTH - 0.12, halfY, W - T);
  for (const side of [-1, 1]) {
    const [s0, s1] = side < 0 ? [-W + T, -0.85] : [0.85, W - T];
    const back = flight(landingAt, -TREAD, halfY, s0, s1, false);
    rails(back, side * 0.83, true);
    rails(back, side * (W - T - 0.06), false);
  }
  if (up) {
    box(rock, T, fullY - 0.25, -W + T, 0.85, fullY, W - T);
    bar(steel, [0.85, fullY + 0.95, -0.85], [0.85, fullY + 0.95, 0.85], 0.05);
    for (const side of [-0.85, 0, 0.85]) bar(steel, [0.85, fullY, side], [0.85, fullY + 0.95, side], 0.035);
  } else {
    for (const side of [-1, 1]) {
      bar(steel, [0.85, 0.95, side * (DOOR_HALF + 0.02)], [0.85, 0.95, side * (W - T)], 0.05);
      bar(steel, [0.85, 0, side * 1.6], [0.85, 0.95, side * 1.6], 0.035);
    }
  }

  // One caged lamp per landing.
  for (const [d, y] of [[T + 0.04, 2.6], [WELL_DEPTH - 0.2, halfY + 2.25], ...(up ? [[T + 0.04, fullY + 2.2]] : [])]) {
    box(glow, d, y, -0.3, d + 0.06, y + 0.08, 0.3);
    box(steel, d - 0.01, y + 0.08, -0.34, d + 0.08, y + 0.1, 0.34);
  }
  lamps.push(new THREE.Vector3(X(WELL_DEPTH - 0.7), halfY + 2, zc));

  for (const [b, mat] of [[shell, s.stairWall], [rock, s.stairRock], [steel, s.steel], [nosing, band], [glow, s.stairLamp]] as const) {
    const mesh = b.mesh(mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    if (b === shell || b === rock) solids.push(mesh);
  }

  // Signs: where it goes above the door and on the half landing, which floor you're on beside it.
  const facing = -sx * Math.PI / 2;
  const sign = (map: THREE.Texture, w: number, h: number, d: number, y: number, side: number, turn = facing, tint = 0xffffff) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, color: tint }));
    mesh.position.set(X(d), y, zc + side);
    mesh.rotation.y = turn;
    group.add(mesh);
  };
  const arrow = `${up ? "↑" : "↓"} ${floorTag(target)}`;
  const where = stairSign(arrow, toSkin.name, floorAccent(target));
  sign(where, 1.6, 0.5, -0.02, 2.69, 0);
  sign(where, 1.9, 0.6, WELL_DEPTH - 0.13, halfY + 1.45, 0, facing, 0xd8d8d8);
  sign(floorPlate(floorGlyph(f), floorTag(f), hereSkin.name, accent), 1.0, 1.25, -0.02, 1.55, -1.6, facing, 0xe0e0e0);
  // A blade sign sticking out of the wall, readable from down the corridor.
  const blade = stairSign(`SEEDHI ${up ? "↑" : "↓"}`, floorTag(target), floorAccent(target));
  bar(steel, [0, 2.8, 1.45], [-0.95, 2.8, 1.45], 0.03);
  for (const turn of [0, Math.PI]) sign(blade, 0.86, 0.27, -0.5, 2.62, 1.45 + (turn ? -0.006 : 0.006), turn);
}

function buildFloor(f: number, s: Stock, skin: RoomSkin, nameOf: (floor: number) => RoomSkin): Level {
  const group = new THREE.Group();
  const solids: THREE.Object3D[] = [];
  const kit = new Kit();
  const plan = PLANS[f];
  const { name, tagline: line } = skin;
  const accent = floorAccent(f);
  const trim = new THREE.MeshLambertMaterial({ color: accent });
  const neon = new THREE.MeshBasicMaterial({ color: new THREE.Color(accent).multiplyScalar(0.55) });
  const wall = new THREE.MeshLambertMaterial({ map: wallPaint(WALL_TINT[f], accent) });
  const ground = new Builder();
  const roof = new Builder();
  const lamps: THREE.Vector3[] = [];
  const same = (x: number, z: number, set: string) => set.includes(plan[z]?.[x] ?? " ");
  const plane = (mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, turn: number) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = turn;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  for (let z = 0; z < MAP_H; z++) {
    for (let x = 0; x < MAP_W; x++) {
      const kind = plan[z][x];
      if (kind === " ") continue;
      const [cx, cz] = [toWorld(x), toWorld(z)];
      const r = (n: number) => hash(x + f * 50, z, n);
      const add = (mat: THREE.Material, w: number, h: number, d: number, dx: number, y: number, dz: number, solid = false, turn = 0, geo: THREE.BufferGeometry = s.cube, shadow = false) =>
        kit.add(geo, mat, [w, h, d], [cx + dx, y, cz + dz], solid, turn, shadow);
      if (kind !== "#") {
        const uv = (px: number, pz: number) => [px / 4, pz / 4];
        const [a, b, c, d] = [[x, z], [x, z + 1], [x + 1, z + 1], [x + 1, z]];
        for (const t of [[a, b, c], [a, c, d]]) ground.tri(t.map(([px, pz]) => [px, 0, pz]), t.map(([px, pz]) => uv(px, pz)), [0, 1, 0]);
        for (const t of [[a, c, b], [a, d, c]]) roof.tri(t.map(([px, pz]) => [px, HEIGHT, pz]), t.map(([px, pz]) => [px / 2, pz / 2]), [0, -1, 0]);
      }
      switch (kind) {
        case ".":
          if (x % 6 === 3 && z % 5 === 4) {
            const live = r(1) < 0.4;
            add(live ? s.liveTube : s.deadTube, 1.3, 0.05, 0.3, 0, HEIGHT - 0.03, 0);
            if (live) lamps.push(new THREE.Vector3(cx, HEIGHT - 0.35, cz));
          }
          if (r(2) < 0.05) add(s.paper, 0.21, 0.01, 0.3, r(3) - 0.5, 0.008, r(4) - 0.5, false, r(5) * 6);
          if (r(6) < 0.018) {
            const spot = plane(s.stain, 1.4 + r(7) * 1.6, 1.4 + r(7) * 1.6, cx, 0.014, cz, 0);
            spot.rotation.set(-Math.PI / 2, 0, r(8) * 6);
          }
          break;
        case "#":
          if (inWell(f, x, z)) break;
          add(wall, 1, HEIGHT, 1, 0, HEIGHT / 2, 0, true, 0, s.cube, true);
          break;
        case "W": {
          add(wall, 1, 0.9, 1, 0, 0.45, 0, true);
          add(wall, 1, 0.6, 1, 0, HEIGHT - 0.3, 0, true);
          const alongX = same(x - 1, z, "#W") || same(x + 1, z, "#W");
          add(s.pane, alongX ? 1 : 0.06, 1.5, alongX ? 0.06 : 1, 0, 1.65, 0, true);
          add(s.dark, 0.07, 1.5, 0.07, alongX ? -0.46 : 0, 1.65, alongX ? 0 : -0.46);
          add(s.dark, alongX ? 1 : 0.07, 0.05, alongX ? 0.07 : 1, 0, 1.75, 0);
          break;
        }
        case "G": {
          const run = [same(x - 1, z, "G#W") || same(x + 1, z, "G#W"), same(x, z - 1, "G#W") || same(x, z + 1, "G#W")];
          for (const [i, on] of run.entries()) {
            if (!on) continue;
            const [w, d] = i ? [0.07, 1] : [1, 0.07];
            add(s.glass, w, 2.6, d, 0, 1.3, 0, true);
            add(s.dark, w, 0.08, d, 0, 2.64, 0);
            add(s.dark, w, 0.08, d, 0, 0.04, 0);
            add(trim, w * 1.02, 0.1, d * 1.02, 0, 1.25, 0);
          }
          break;
        }
        case "S":
          add(f === TOP_LAB ? s.servers : s.books, 1, 2.3, 0.9, 0, 1.15, 0, true);
          add(s.dark, 1.02, 0.06, 0.95, 0, 2.33, 0);
          break;
        case "V":
          add(s.steel, 0.98, 2.1, 0.9, 0, 1.05, 0, true);
          for (const dz of [-0.46, 0.46]) {
            for (const y of [0.55, 1.2, 1.85]) add(s.dark, 0.86, 0.02, 0.01, 0, y - 0.3, dz);
            add(s.metal, 0.06, 0.16, 0.05, 0.3, 1.2, dz);
          }
          break;
        case "A":
          add(s.dark, 0.82, 1.85, 0.8, 0, 0.92, 0, true);
          for (const dz of [-0.41, 0.41]) {
            add(r(1) < 0.5 ? s.screen : s.error, 0.62, 0.46, 0.01, 0, 1.3, dz);
            add(s.marquee, 0.76, 0.18, 0.01, 0, 1.73, dz);
          }
          add(trim, 0.84, 0.06, 0.92, 0, 0.98, 0);
          break;
        case "M":
          add(s.metal, 0.96, 2, 0.86, 0, 1, 0, true);
          for (const dz of [-0.44, 0.44]) add(s.vend, 0.7, 1.3, 0.01, -0.08, 1.2, dz);
          break;
        case "K":
          add(s.metal, 0.96, 0.4, 0.96, 0, 0.2, 0, true, 0, s.tube);
          add(s.fluid, 0.86, 1.9, 0.86, 0, 1.35, 0, true, 0, s.tube);
          add(s.dark, 0.3, 0.85, 0.24, 0, 1.25, 0, false, r(1) * 6, s.ball);
          add(s.dark, 0.26, 0.28, 0.26, 0.03, 1.78, 0.02, false, 0, s.ball);
          add(s.metal, 0.96, 0.3, 0.96, 0, 2.4, 0, true, 0, s.tube);
          break;
        case "Z":
          add(s.green, 0.25, 2.7, 1, 0.2, 1.35, 0, true);
          break;
        case "D":
          add(s.wood, 1, 0.05, 0.86, 0, 0.74, 0, true);
          add(s.metal, 1, 0.7, 0.05, 0, 0.36, -0.36, true);
          add(s.dark, 0.05, 0.72, 0.8, -0.46, 0.36, 0);
          if (r(1) < 0.8) {
            const tip = r(2) < 0.15;
            add(s.dark, 0.62, 0.38, 0.04, 0, tip ? 0.95 : 1.04, -0.2, false, (r(3) - 0.5) * 0.7);
            if (!tip && r(4) < 0.3) add(r(5) < 0.7 ? s.screen : s.error, 0.56, 0.32, 0.01, 0, 1.04, -0.17);
            add(s.dark, 0.08, 0.12, 0.08, 0, 0.81, -0.22);
          }
          add(s.dark, 0.42, 0.02, 0.15, 0, 0.775, 0.12);
          if (r(6) < 0.6) add(s.paper, 0.21, 0.02, 0.3, 0.34, 0.775, 0.1, false, r(7));
          if (r(8) < 0.4) add(s.mug, 0.08, 0.1, 0.08, -0.36, 0.82, 0.2, false, 0, s.tube);
          break;
        case "T":
          add(s.wood, 1, 0.06, 1, 0, 0.76, 0, true);
          add(s.metal, 0.1, 0.74, 0.1, 0, 0.37, 0);
          if (r(1) < 0.5) add(s.mug, 0.08, 0.1, 0.08, r(2) * 0.6 - 0.3, 0.84, r(3) * 0.6 - 0.3, false, 0, s.tube);
          if (r(4) < 0.4) add(s.paper, 0.21, 0.01, 0.3, 0.1, 0.8, 0.1, false, r(5) * 6);
          break;
        case "C":
          add(s.wood, 1, 1.02, 0.8, 0, 0.51, 0, true);
          add(s.pale, 1.02, 0.06, 0.95, 0, 1.05, 0);
          add(trim, 1, 0.12, 0.82, 0, 0.82, 0);
          break;
        case "B":
          add(s.white, 1, 0.88, 0.8, 0, 0.44, 0, true);
          add(s.dark, 1.01, 0.05, 0.9, 0, 0.9, 0);
          if (r(1) < 0.55) add(s.glass, 0.13, 0.24, 0.13, r(2) * 0.6 - 0.3, 1.04, 0, false, 0, s.tube);
          if (r(3) < 0.3) add(s.led, 0.09, 0.1, 0.09, 0.3, 0.98, 0.15, false, 0, s.tube);
          break;
        case "F":
          add(trim, 1, 0.42, 0.9, 0, 0.21, 0, true);
          add(trim, 1, 0.5, 0.24, 0, 0.65, -0.33, true);
          break;
        case "P":
          add(s.pot, 0.5, 0.5, 0.5, 0, 0.25, 0, true, 0, s.tube);
          add(s.leaf, 0.9, 1.1, 0.9, 0, 1.05, 0, false, r(1) * 6, s.ball);
          add(s.leaf, 0.6, 0.7, 0.6, 0.2, 1.55, 0.1, false, r(2) * 6, s.ball);
          break;
        case "R":
          add(s.card, 0.8, 0.4, 0.7, 0, 0.2, 0, true, r(1) * 0.3);
          add(s.card, 0.74, 0.4, 0.64, 0, 0.6, 0, true, r(2) * 0.6);
          if (r(3) < 0.6) add(s.card, 0.7, 0.36, 0.6, 0.04, 0.98, 0, true, r(4));
          break;
        case "Q": {
          // Shop dummies, facing wherever they like.
          const turn = r(1) * 6.28;
          add(s.skin, 0.4, 0.72, 0.26, 0, 1.12, 0, true, turn, s.tube);
          add(s.skin, 0.24, 0.32, 0.26, 0, 1.68, 0, true, turn, s.ball);
          add(s.skin, 0.1, 0.16, 0.1, 0, 1.52, 0, false, 0, s.tube);
          for (const side of [-1, 1]) {
            const [c, n] = [Math.cos(turn) * side, -Math.sin(turn) * side];
            add(s.skin, 0.14, 0.78, 0.14, c * 0.1, 0.4, n * 0.1, false, 0, s.tube);
            add(s.skin, 0.1, 0.7, 0.1, c * 0.27, 1.1, n * 0.27, false, 0, s.tube);
          }
          add(s.metal, 0.5, 0.03, 0.5, 0, 0.015, 0, false, 0, s.tube);
          break;
        }
      }
    }
  }
  if (hasStation(f, "up")) buildStairwell(f, 1, s, wall, kit, group, solids, lamps, nameOf(f + 1), skin);
  if (hasStation(f, "down")) buildStairwell(f, -1, s, wall, kit, group, solids, lamps, nameOf(f - 1), skin);
  kit.finish(group, solids);
  const floorMap = FLOORING[f]();
  const floorTint = new THREE.Color(FLOOR_TINTS[f]).lerp(new THREE.Color(accent), 0.16);
  const carpetMesh = ground.mesh(new THREE.MeshLambertMaterial({ map: floorMap, color: floorTint }));
  const ceilingMesh = roof.mesh(s.ceiling);
  for (const mesh of [carpetMesh, ceilingMesh]) {
    mesh.receiveShadow = true;
    group.add(mesh);
    solids.push(mesh);
  }

  // Doors and signs on the stair and lift core.
  const text = (words: string, bg: string, fg: string) => new THREE.MeshBasicMaterial({ map: label(words, bg, fg) });
  const north = CORE.z0 - 0.02;
  const south = CORE.z1 + 1.02;
  plane(s.liftFace, 1.8, 2.4, 22.5, 1.2, south, 0);
  plane(text("LIFT", "#141210", accent), 1.2, 0.36, 25.2, 1.92, south, 0);
  plane(text(`${floorTag(f)} · ${name.toUpperCase()}`, "#141210", accent), 5.4, 0.68, 23, 1.95, north, Math.PI);
  plane(text(line, "#141210", "#a8a294"), 4, 0.36, 23, 1.38, north, Math.PI);
  const bar = new THREE.Mesh(s.cube, neon);
  bar.scale.set(5.6, 0.05, 0.05);
  bar.position.set(23, 2.42, north - 0.03);
  group.add(bar);
  if (hasStation(f, "exit")) {
    const [x, z] = STATIONS.exit.cell;
    plane(s.exit, 2, 2.4, toWorld(x), 1.2, z + 0.98, Math.PI);
    plane(text("WAY OUT", "#0b3a22", "#8dffb9"), 1.8, 0.4, toWorld(x), 2.68, z + 0.97, Math.PI);
  }
  if (f === 0) {
    const courtyardDoor = (station: Station) => {
      if (!hasStation(0, station)) return;
      const [x, z] = STATIONS[station].cell;
      const wx = toWorld(x);
      const wz = toWorld(z);
      plane(text("STREET / COURTYARD", "#153628", "#b8ffd8"), 2.6, 0.38, wx, 2.55, wz, station === "streetWest" ? Math.PI / 2 : station === "streetEast" ? -Math.PI / 2 : Math.PI);
    };
    courtyardDoor("street");
    courtyardDoor("streetWest");
    courtyardDoor("streetEast");
  }
  if (hasStation(f, "fuse")) {
    const [x, z] = STATIONS.fuse.cell;
    plane(s.fuse, 1.5, 1.7, toWorld(x), 1.35, z + 0.02, 0);
    plane(text("MAIN POWER", "#5a1208", "#ffd9a0"), 1.7, 0.36, toWorld(x), 2.5, z + 0.03, 0);
  }
  const signs = (Object.keys(STATIONS) as Station[]).filter((k) => hasStation(f, k))
    .map((k) => new THREE.Vector3(toWorld(STATIONS[k].cell[0]), 2.5, toWorld(STATIONS[k].cell[1])));
  const strips: THREE.Mesh[] = [];
  const stripGeo = new THREE.BoxGeometry(0.07, 0.05, 0.92);
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xff2a10 });
  for (let z = CORE.z0; z <= CORE.z1; z++) {
    for (const x of [CORE.x0 - 0.45, CORE.x1 + 1.45]) {
      const mesh = new THREE.Mesh(stripGeo, stripMat.clone());
      mesh.position.set(toWorld(x), 2.84, toWorld(z));
      group.add(mesh);
      strips.push(mesh);
    }
  }
  return { group, solids, lamps, signs, strips };
}

function buildStreetLevel(stock: ReturnType<typeof makeStock>): Level {
  const group = new THREE.Group();
  const solids: THREE.Object3D[] = [];
  const s = stock;
  const kit = new Kit();
  const [ex, ez] = STATIONS.enter.cell;
  kit.add(s.cube, s.metal, [3.2, 2.6, 0.45], [toWorld(ex), 1.3, ez + 0.6], true);
  kit.add(s.cube, s.wood, [1.9, 0.5, 0.65], [toWorld(ex) - 3.5, 0.25, ez + 3.5], true);
  kit.add(s.cube, s.wood, [1.9, 0.5, 0.65], [toWorld(ex) + 3.5, 0.25, ez + 3.5], true);
  kit.finish(group, solids);
  const plane = (mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, ry = 0) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    group.add(mesh);
  };
  const sign = (words: string, bg: string, fg: string) =>
    new THREE.MeshBasicMaterial({ map: label(words, bg, fg) });
  const doorSign = (station: "enter" | "enterWest" | "enterEast", flip = 0) => {
    if (!hasStation(STREET_F, station)) return;
    const [dx, dz] = STATIONS[station].cell;
    plane(sign("LOBBY — E to re-enter", "#1b3a22", "#b9ffd0"), 3.1, 0.52, toWorld(dx), 2.35, dz + 1.1, flip);
  };
  doorSign("enter");
  doorSign("enterWest", Math.PI / 2);
  doorSign("enterEast", -Math.PI / 2);
  plane(sign("OSM STREETS & PARK — walk freely", "#1a1c24", "#d6dce8"), 4.6, 0.5, toWorld(ex), 3.1, ez + 4, Math.PI);
  const signs = (["enter", "enterWest", "enterEast"] as const)
    .filter((s) => hasStation(STREET_F, s))
    .map((s) => {
      const [dx, dz] = STATIONS[s].cell;
      return new THREE.Vector3(toWorld(dx), 2.5, dz + 1);
    });
  return { group, solids, lamps: [], signs, strips: [] };
}

export function buildWorld(scene: THREE.Scene, skinOf: (f: number) => RoomSkin): World {
  const outside = buildOutside();
  const sky = buildSky();
  const stock = makeStock();
  const sun = new THREE.DirectionalLight(0xfff2dc, 0);
  sun.position.set(48, 92, 36);
  sun.castShadow = false;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 8;
  sun.shadow.camera.far = 140;
  const shadowSpan = 58;
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.018;
  sun.target.position.set(23, 0, 14);
  scene.add(sun.target, sun);
  const levels: (Level | undefined)[] = [];
  const builtAs: string[] = [];
  let current = -99;
  let power = false;
  let darkUntil = 0;
  const nameOf = (f: number) => (f >= 0 && f < FLOORS ? skinOf(f) : defaultSkin(Math.max(0, Math.min(FLOORS - 1, f))));
  let activeStrips: THREE.Mesh[] = [];
  const hemi = new THREE.HemisphereLight(0x8fa3b5, 0x2b2622, 0.14);
  scene.add(sky.mesh, outside, hemi);
  let dayMode = false;

  // Few real lights, because each one is paid for on every pixel. They move to whatever is closest.
  const lamps = [0, 1].map((i) => {
    const light = new THREE.PointLight(0xdfe8c8, 0, 11);
    scene.add(light);
    return { light, dimUntil: 0, next: 2000 + 1500 * i, level: 1, flicker: 1 };
  });
  const beacon = new THREE.PointLight(0xff2a18, 5, 7);
  const liftGlow = new THREE.PointLight(0xff3b18, 0, 10);
  liftGlow.position.set(22.5, 2.35, toWorld(CORE.z1 + 1));
  scene.add(beacon, liftGlow);
  const accentNow = new THREE.Color(floorAccent(0));

  return {
    solids: [],
    resetThemes() {
      for (const key of Object.keys(levels)) {
        const i = Number(key);
        const level = levels[i];
        if (!level) continue;
        scene.remove(level.group);
        levels[i] = undefined;
        builtAs[i] = "";
      }
      if (levels[current]) levels[current]!.group.visible = false;
      current = -99;
    },
    show(f) {
      const label = f === STREET_F ? "Connaught Courtyard" : nameOf(f).name;
      if (levels[f] && builtAs[f] !== label) {
        scene.remove(levels[f]!.group);
        levels[f] = undefined;
      }
      if (f === current) return;
      if (levels[current]) levels[current]!.group.visible = false;
      let level = levels[f];
      if (!level) {
        level = levels[f] = f === STREET_F
          ? buildStreetLevel(stock)
          : buildFloor(f, stock, nameOf(f), nameOf);
        builtAs[f] = label;
        scene.add(level.group);
      }
      level.group.visible = true;
      current = f;
      this.solids = level.solids;
      activeStrips = level.strips;
      outside.position.y = f === STREET_F ? 0 : -Math.max(0, f) * FLOOR_HEIGHT - 0.2;
      darkUntil = 0;
      accentNow.set(floorAccent(f));
      for (const lamp of lamps) lamp.light.color.setHex(0xdfe8c8).lerp(accentNow, 0.15);
      const tint = new THREE.Color(f === STREET_F ? 0x6b8f71 : FLOOR_TINTS[f] ?? FLOOR_TINTS[0]);
      hemi.color.lerpColors(new THREE.Color(f === STREET_F ? 0x9ab0c4 : 0x6a7888), tint, f === STREET_F ? 0.5 : 0.35);
      hemi.groundColor.setHex(0x1a1412).lerp(tint, 0.12);
    },
    setPower(on) {
      power = on;
      beacon.color.set(on ? 0x35ff8a : 0xff2a18);
    },
    setTimeOfDay(day) {
      dayMode = day;
      sky.uniforms.uDayMix.value = day ? 1 : 0;
      hemi.intensity = day ? 0.42 : 0.14;
      hemi.color.setHex(day ? 0xffe8c8 : 0x8fa3b5);
      hemi.groundColor.setHex(day ? 0x6a5a4a : 0x2b2622);
      sun.intensity = day ? 1.05 : 0.06;
      sun.color.setHex(day ? 0xfff0dc : 0xa8b8d8);
      sun.castShadow = day;
    },
    blackout(until) {
      darkUntil = until;
    },
    update(now, eye, floor = current) {
      sky.mesh.position.set(eye.x, 0, eye.z);
      const level = levels[floor] ?? levels[current];
      if (!level) return;
      const closest = (a: THREE.Vector3, b: THREE.Vector3) => a.distanceToSquared(eye) - b.distanceToSquared(eye);
      level.lamps.sort(closest);
      level.signs.sort(closest);
      if (level.signs[0]) beacon.position.copy(level.signs[0]);
      const dark = now < darkUntil;
      const liftPulse = 0.5 + 0.5 * Math.sin(now * 0.0042);
      liftGlow.intensity = dark ? 2 * liftPulse : (power ? 5 : 14) * liftPulse;
      lamps.forEach((lamp, i) => {
        const at = level.lamps[i];
        if (at) lamp.light.position.copy(at);
        // Slow, uneven dips rather than fast flashing.
        if (now > lamp.next) {
          const dip = lamp.level === 1;
          lamp.level = dip ? 0.12 + Math.random() * 0.35 : 1;
          lamp.flicker = dip ? 0.4 + Math.random() * 0.4 : 1;
          lamp.next = now + (dip ? 280 + Math.random() * 650 : 1400 + Math.random() * 7000);
        }
        const wave = 0.92 + 0.08 * Math.sin(now * 0.006 + i * 2.1);
        const dayBoost = dayMode ? 2.1 : 1;
        lamp.light.intensity = !at || dark ? 0 : (power ? 26 : 8) * dayBoost * lamp.level * lamp.flicker * wave;
      });
      for (let i = 0; i < activeStrips.length; i++) {
        const mat = activeStrips[i].material as THREE.MeshBasicMaterial;
        const phase = Math.sin(now * 0.011 + i * 0.7);
        const on = dark ? 0.03 : 0.25 + phase * 0.12;
        mat.color.setRGB(1, 0.08 + on * 0.35, on * 0.05);
      }
      stock.liveTube.color.setHex(0xdfe8d0).lerp(accentNow, 0.18).multiplyScalar(dark ? 0.03 : (power ? 1 : 0.55) * lamps[0].level);
      const buzz = Math.sin(now * 0.031) * Math.sin(now * 0.0117) > 0.9 ? 0.35 : 0.9 + 0.1 * Math.sin(now * 0.02);
      stock.stairLamp.color.setHex(0xffe2a8).multiplyScalar(dark ? 0.05 : buzz);
    },
  };
}
