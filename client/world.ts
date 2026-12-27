import * as THREE from "three";
import {
  COMPANIES, CORE, FLOORS, FLOOR_HEIGHT, MAP_H, MAP_W, NEIGHBOURS, PARKS, PLANS, STATIONS, STREET_F, STREETS, Station, hasStation, toWorld,
} from "../shared/game";
import type { RoomSkin } from "../shared/themes";
import type { Point } from "../shared/area";
import {
  FLOOR, GROUND_FLOOR, asphalt, books, carpet, ceilingTiles, concrete, exitDoor, fuseBox, grass, label, liftDoors, paving,
  servers, shopfronts, stairDoor, stain, tiles, upperFloors, wallPaint, wood,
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
    door: new THREE.MeshLambertMaterial({ map: stairDoor() }),
    exit: new THREE.MeshLambertMaterial({ map: exitDoor() }),
    fuse: new THREE.MeshLambertMaterial({ map: fuseBox(), emissive: 0x1a1408 }),
  };
}
type Stock = ReturnType<typeof makeStock>;

const FLOORING = [tiles, tiles, carpet, concrete, wood, concrete, tiles];
const WALL_TINT = ["#a89a80", "#9d9478", "#8a98a0", "#77708a", "#8f8468", "#a08a90", "#a9b5b0"];

interface Level { group: THREE.Group; solids: THREE.Object3D[]; lamps: THREE.Vector3[]; signs: THREE.Vector3[]; strips: THREE.Mesh[] }

function defaultSkin(f: number): RoomSkin {
  const c = COMPANIES[f];
  return { name: c.name, tagline: c.line, accent: c.accent };
}

function buildFloor(f: number, s: Stock, skin: RoomSkin, nameOf: (floor: number) => RoomSkin): Level {
  const group = new THREE.Group();
  const solids: THREE.Object3D[] = [];
  const kit = new Kit();
  const plan = PLANS[f];
  const { name, tagline: line, accent } = skin;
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
  kit.finish(group, solids);
  const floorMap = FLOORING[f]();
  const carpetMesh = ground.mesh(new THREE.MeshLambertMaterial({ map: floorMap, color: FLOOR_TINTS[f] }));
  const ceilingMesh = roof.mesh(s.ceiling);
  for (const mesh of [carpetMesh, ceilingMesh]) {
    mesh.receiveShadow = true;
    group.add(mesh);
    solids.push(mesh);
  }

  // Doors and signs on the stair and lift core.
  const text = (words: string, bg: string, fg: string) => new THREE.MeshBasicMaterial({ map: label(words, bg, fg) });
  const west = CORE.x0 - 0.02;
  const east = CORE.x1 + 1.02;
  const north = CORE.z0 - 0.02;
  const south = CORE.z1 + 1.02;
  const stairMat = new THREE.MeshLambertMaterial({ color: 0x4a443c });
  if (hasStation(f, "up")) {
    plane(s.door, 1.5, 2.3, west, 1.15, 14.5, -Math.PI / 2);
    const up = nameOf(f + 1).name.slice(0, 20).toUpperCase();
    plane(text(`→ ${up}`, "#0b3a22", "#c9f5d8"), 2.2, 0.36, west, 2.55, 14.5, -Math.PI / 2);
    plane(text("SEEDHI ↑", "#0f2d18", "#9ef0b0"), 1.35, 0.42, west - 0.85, 2.35, 13.2, -Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const step = new THREE.Mesh(s.cube, stairMat);
      step.scale.set(1.25, 0.12, 0.42);
      step.position.set(west - 0.55, 0.06 + i * 0.12, 13.4 + i * 0.11);
      step.receiveShadow = true;
      group.add(step);
    }
  }
  if (hasStation(f, "down")) {
    plane(s.door, 1.5, 2.3, east, 1.15, 14.5, Math.PI / 2);
    const dn = nameOf(f - 1).name.slice(0, 20).toUpperCase();
    plane(text(`→ ${dn}`, "#0b3a22", "#c9f5d8"), 2.2, 0.36, east, 2.55, 14.5, Math.PI / 2);
    plane(text("SEEDHI ↓", "#0f2d18", "#9ef0b0"), 1.35, 0.42, east + 1.85, 2.35, 15.6, Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const step = new THREE.Mesh(s.cube, stairMat);
      step.scale.set(1.25, 0.12, 0.42);
      step.position.set(east + 1.55, 0.06 + i * 0.12, 15.6 - i * 0.11);
      step.receiveShadow = true;
      group.add(step);
    }
  }
  plane(s.liftFace, 1.8, 2.4, 22.5, 1.2, south, 0);
  plane(text("LIFT", "#141210", accent), 1.2, 0.36, 25.2, 1.92, south, 0);
  plane(text(name.toUpperCase(), "#141210", accent), 5.4, 0.68, 23, 1.95, north, Math.PI);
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
      stock.liveTube.color.setHex(0xdfe8d0).multiplyScalar(dark ? 0.03 : (power ? 1 : 0.55) * lamps[0].level);
    },
  };
}
