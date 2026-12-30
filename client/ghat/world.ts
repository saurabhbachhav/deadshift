import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { disposeTree } from "./busModel";
import { fbm, mulberry32, smoothstep } from "./noise";
import { EDGE, ROAD_HALF, VALLEY_Y, type Road, type RoadFeature } from "./road";

export type Quality = "low" | "medium" | "high";

const CH = 96;
const RES = 32;
const STEP = CH / RES;
const ROAD_CHUNK = 40;
const SNOW_Y = 250;
const tkey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

interface TerrainChunk { cx: number; cz: number; mesh: THREE.Mesh | null; trees: THREE.InstancedMesh | null }

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function roadTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 512);
  g.fillStyle = "#47474a";
  g.fillRect(0, 0, 256, 512);
  const rng = mulberry32(9);
  for (let i = 0; i < 9000; i++) {
    const v = Math.round(50 + rng() * 40);
    g.fillStyle = `rgba(${v},${v},${v + 2},${0.35 + rng() * 0.4})`;
    g.fillRect(rng() * 256, rng() * 512, 1 + rng() * 2, 1 + rng() * 2);
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(20,20,22,${0.1 + rng() * 0.15})`;
    g.beginPath();
    g.ellipse(rng() * 256, rng() * 512, 10 + rng() * 30, 20 + rng() * 60, rng() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#e9e6dc";
  g.fillRect(8, 0, 6, 512);
  g.fillRect(242, 0, 6, 512);
  g.fillStyle = "#f2d15c";
  g.fillRect(124, 0, 8, 190);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function cloudTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 128);
  const rng = mulberry32(4);
  for (let i = 0; i < 9; i++) {
    const x = 34 + rng() * 60;
    const y = 44 + rng() * 40;
    const r = 18 + rng() * 26;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function treeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (geo: THREE.BufferGeometry, col: THREE.Color) => {
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.toArray(arr, i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(arr, 3));
    return geo;
  };
  const trunk = new THREE.CylinderGeometry(0.18, 0.3, 3, 6);
  trunk.translate(0, 1.5, 0);
  parts.push(paint(trunk, new THREE.Color(0x4a3524)));
  const tiers = [[2.4, 3.2, 2.2], [1.9, 3, 4.0], [1.4, 2.8, 5.8], [0.9, 2.4, 7.4], [0.45, 1.8, 8.8]];
  tiers.forEach(([r, h, y], i) => {
    const cone = new THREE.ConeGeometry(r, h, 7, 1);
    cone.translate(0, y + h / 2 - 0.3, 0);
    parts.push(paint(cone, new THREE.Color().setHSL(0.36, 0.32, 0.15 + i * 0.012)));
  });
  return mergeGeometries(parts)!;
}

export class World {
  group = new THREE.Group();
  private terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  private asphalt: THREE.MeshStandardMaterial;
  private shoulderMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  private stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  private steelMat = new THREE.MeshStandardMaterial({ color: 0xc4c9cc, roughness: 0.35, metalness: 0.85, side: THREE.DoubleSide });
  private postMat = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.6, metalness: 0.4 });
  private rockMat = new THREE.MeshStandardMaterial({ color: 0x77736c, roughness: 0.95, flatShading: true });
  private flagMat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.9 });
  private bulbMat = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xffc860, emissiveIntensity: 0.3 });
  private treeGeo = treeGeometry();
  private treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  private sharedMats: Set<THREE.Material>;
  private tchunks = new Map<number, TerrainChunk>();
  private rchunks = new Map<number, THREE.Group>();
  private textures = new Map<string, THREE.Texture>();
  private water: THREE.Mesh;
  private ring: THREE.Mesh;
  private ringMat: THREE.ShaderMaterial;
  private clouds: { sprite: THREE.Sprite; layer: "valley" | "high" | "mist"; ox: number; oz: number; y: number }[] = [];
  private cloudMat: THREE.SpriteMaterial;
  private highCloudMat: THREE.SpriteMaterial;
  private viewR = 560;
  private treeStep = 7;
  private shadows = true;
  private wet = 0;

  constructor(private road: Road, quality: Quality) {
    this.asphalt = new THREE.MeshStandardMaterial({ map: roadTexture(), roughness: 0.88, metalness: 0 });
    this.sharedMats = new Set<THREE.Material>([
      this.terrainMat, this.asphalt, this.shoulderMat, this.stoneMat, this.steelMat, this.postMat,
      this.rockMat, this.flagMat, this.bulbMat, this.treeMat,
    ]);
    this.setQuality(quality);

    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000),
      new THREE.MeshStandardMaterial({ color: 0x4f7f7c, roughness: 0.18, metalness: 0.2 }),
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = VALLEY_Y + 1;
    this.group.add(this.water);

    this.ringMat = new THREE.ShaderMaterial({
      uniforms: {
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color(1, 1, 1) },
        uAmb: { value: new THREE.Color(0.4, 0.45, 0.55) },
        uFog: { value: new THREE.Color(0.7, 0.8, 0.9) },
        uHaze: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uAmb;
        varying vec3 vCol; varying float vAer;
        void main() {
          vec3 n = normalize(normal);
          vCol = color * (uAmb + uSunCol * max(dot(n, uSun), 0.0));
          vAer = smoothstep(1200.0, 6500.0, length(position.xz));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFog; uniform float uHaze;
        varying vec3 vCol; varying float vAer;
        void main() {
          float a = clamp(0.25 + vAer * 0.6 + uHaze, 0.0, 1.0);
          gl_FragColor = vec4(mix(vCol, uFog, a), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.ring = new THREE.Mesh(this.ringGeometry(), this.ringMat);
    this.ring.frustumCulled = false;
    this.group.add(this.ring);

    const ct = cloudTexture();
    this.cloudMat = new THREE.SpriteMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0.8, fog: true });
    this.highCloudMat = new THREE.SpriteMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0.85, fog: false });
    const rng = mulberry32(21);
    const add = (layer: "valley" | "high" | "mist", n: number) => {
      for (let i = 0; i < n; i++) {
        const sprite = new THREE.Sprite(layer === "high" ? this.highCloudMat : this.cloudMat);
        const s = layer === "high" ? 500 + rng() * 500 : layer === "valley" ? 220 + rng() * 260 : 50 + rng() * 60;
        sprite.scale.set(s, s * 0.45, 1);
        const span = layer === "mist" ? 400 : 2600;
        this.clouds.push({
          sprite, layer, ox: (rng() - 0.5) * span, oz: (rng() - 0.5) * span,
          y: layer === "high" ? 700 + rng() * 350 : layer === "valley" ? VALLEY_Y + 50 + rng() * 90 : rng() * 22 - 6,
        });
        this.group.add(sprite);
      }
    };
    add("valley", 26);
    add("high", 14);
    add("mist", 18);
  }

  setQuality(q: Quality) {
    this.viewR = q === "high" ? 600 : q === "medium" ? 500 : 400;
    this.treeStep = q === "high" ? 6.5 : q === "medium" ? 8.5 : 12;
    this.shadows = q === "high";
  }

  /** Drops terrain so it is rebuilt with the current quality on the next updates. */
  rebuild() {
    for (const c of this.tchunks.values()) this.dropTerrain(c);
    this.tchunks.clear();
  }

  get fogFar() {
    return this.viewR * 1.45;
  }

  private ringGeometry(): THREE.BufferGeometry {
    const segs = 200;
    const rings = 9;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const rock = new THREE.Color(0x6a6560);
    const forest = new THREE.Color(0x2f4128);
    const snow = new THREE.Color(0xf4f7fb);
    const c = new THREE.Color();
    for (let j = 0; j <= rings; j++) {
      const r = 1500 + (j / rings) ** 1.3 * 5200;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const ridge = 1 - Math.abs(fbm(ca * 3 + 10, sa * 3 + r / 1400, 4, 5));
        const peak = smoothstep(1500, 2900, r) * (450 + 2300 * ridge ** 2.2) * (j === rings ? 0.6 : 1);
        const y = VALLEY_Y - 25 + peak;
        pos.push(ca * r, y, sa * r);
        const rel = y - VALLEY_Y;
        c.copy(forest).lerp(rock, smoothstep(400, 1000, rel));
        c.lerp(snow, smoothstep(1250, 1550, rel + fbm(ca * 9, sa * 9, 2, 8) * 150));
        col.push(c.r, c.g, c.b);
      }
    }
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < segs; i++) {
        const a = j * segs + i;
        const b = j * segs + ((i + 1) % segs);
        idx.push(a, a + segs, b, b, a + segs, b + segs);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** Builds what's near the bus and recycles what's far, within a per-frame time budget. */
  update(bx: number, bz: number, busId: number, budgetMs: number) {
    const t0 = performance.now();
    const cur = Math.floor(busId / ROAD_CHUNK);
    const wantRoad = new Set<number>();
    const back = Math.ceil(260 / (ROAD_CHUNK * 4));
    const fwd = Math.ceil((this.viewR + 200) / (ROAD_CHUNK * 4));
    for (let c = cur - back; c <= cur + fwd; c++) {
      if ((c + 1) * ROAD_CHUNK < this.road.first.id) continue;
      wantRoad.add(c);
    }
    for (const [c, g] of this.rchunks) {
      if (!wantRoad.has(c)) {
        this.group.remove(g);
        disposeOwned(g, this.sharedMats);
        this.rchunks.delete(c);
      }
    }
    const roadOrder = [...wantRoad].filter((c) => !this.rchunks.has(c)).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur));
    for (const c of roadOrder) {
      const g = this.buildRoadChunk(c);
      this.rchunks.set(c, g);
      this.group.add(g);
      if (performance.now() - t0 > budgetMs * 0.5) break;
    }

    // Terrain chunks: only those hugging the road corridor near the bus.
    const want = new Map<number, number>();
    const R = this.viewR;
    const first = Math.max(this.road.first.id, busId - 100);
    const last = Math.min(this.road.last.id, busId + Math.ceil((R + 900) / 4));
    for (let id = first; id <= last; id += 4) {
      const p = this.road.at(id);
      if (Math.hypot(p.x - bx, p.z - bz) > R + 180) continue;
      const c0x = Math.floor((p.x - 180) / CH);
      const c1x = Math.floor((p.x + 180) / CH);
      const c0z = Math.floor((p.z - 180) / CH);
      const c1z = Math.floor((p.z + 180) / CH);
      for (let cx = c0x; cx <= c1x; cx++) {
        for (let cz = c0z; cz <= c1z; cz++) {
          const mx = (cx + 0.5) * CH;
          const mz = (cz + 0.5) * CH;
          if (Math.hypot(mx - p.x, mz - p.z) > 180) continue;
          const db = Math.hypot(mx - bx, mz - bz);
          if (db > R) continue;
          want.set(tkey(cx, cz), db);
        }
      }
    }
    for (const [k, c] of this.tchunks) {
      if (want.has(k)) continue;
      const mx = (c.cx + 0.5) * CH;
      const mz = (c.cz + 0.5) * CH;
      if (Math.hypot(mx - bx, mz - bz) > R + 140) {
        this.dropTerrain(c);
        this.tchunks.delete(k);
      }
    }
    const order = [...want.entries()].filter(([k]) => !this.tchunks.has(k)).sort((a, b) => a[1] - b[1]);
    for (const [k] of order) {
      if (performance.now() - t0 > budgetMs) break;
      const cx = Math.floor(k / 65536) - 32768;
      const cz = (k % 65536) - 32768;
      this.tchunks.set(k, this.buildTerrain(cx, cz));
    }
  }

  private dropTerrain(c: TerrainChunk) {
    if (c.mesh) {
      this.group.remove(c.mesh);
      c.mesh.geometry.dispose();
    }
    if (c.trees) {
      this.group.remove(c.trees);
      c.trees.dispose();
    }
  }

  private buildTerrain(cx: number, cz: number): TerrainChunk {
    const x0 = cx * CH;
    const z0 = cz * CH;
    const cands = this.road.gather(x0 - STEP, z0 - STEP, x0 + CH + STEP, z0 + CH + STEP);
    if (!cands.length) return { cx, cz, mesh: null, trees: null };
    const pads = this.road.padsNear(x0, z0, x0 + CH, z0 + CH);
    const N = RES + 1;
    const E = N + 2;
    const H = new Float32Array(E * E);
    const D = new Float32Array(E * E);
    for (let j = 0; j < E; j++) {
      for (let i = 0; i < E; i++) {
        const r = this.road.heightFrom(cands, pads, x0 + (i - 1) * STEP, z0 + (j - 1) * STEP);
        H[j * E + i] = r.y;
        D[j * E + i] = r.d;
      }
    }
    const pos = new Float32Array(N * N * 3);
    const nor = new Float32Array(N * N * 3);
    const col = new Float32Array(N * N * 3);
    const grassA = new THREE.Color(0x3c5226);
    const grassB = new THREE.Color(0x56602f);
    const rock = new THREE.Color(0x6e675e);
    const dark = new THREE.Color(0x4a443e);
    const snow = new THREE.Color(0xeef2f7);
    const dirt = new THREE.Color(0x6b5a44);
    const bed = new THREE.Color(0x7d7f74);
    const c = new THREE.Color();
    const n = new THREE.Vector3();
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const e = (j + 1) * E + (i + 1);
        const y = H[e];
        const x = x0 + i * STEP;
        const z = z0 + j * STEP;
        const k = j * N + i;
        pos[k * 3] = i * STEP;
        pos[k * 3 + 1] = y;
        pos[k * 3 + 2] = j * STEP;
        n.set(H[e - 1] - H[e + 1], 2 * STEP, H[e - E] - H[e + E]).normalize();
        nor[k * 3] = n.x;
        nor[k * 3 + 1] = n.y;
        nor[k * 3 + 2] = n.z;
        const slope = 1 - n.y;
        const v = fbm(x / 40, z / 40, 3, 2);
        c.copy(grassA).lerp(grassB, v * 0.5 + 0.5);
        c.lerp(rock, smoothstep(0.22, 0.48, slope + v * 0.08));
        c.lerp(dark, smoothstep(0.55, 0.8, slope) * 0.6);
        c.lerp(snow, smoothstep(SNOW_Y - 30, SNOW_Y + 40, y + v * 50) * smoothstep(0.75, 0.45, slope));
        c.lerp(bed, smoothstep(VALLEY_Y + 14, VALLEY_Y + 4, y));
        c.lerp(dirt, smoothstep(EDGE + 3, EDGE + 0.5, D[e]));
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
      }
    }
    const idx = new Uint16Array(RES * RES * 6);
    let q = 0;
    for (let j = 0; j < RES; j++) {
      for (let i = 0; i < RES; i++) {
        const a = j * N + i;
        idx[q++] = a; idx[q++] = a + N; idx[q++] = a + 1;
        idx[q++] = a + 1; idx[q++] = a + N; idx[q++] = a + N + 1;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // Deodars on the gentler, snow-free ground away from the tarmac.
    const rng = mulberry32(cx * 7919 + cz * 104729);
    const mats: THREE.Matrix4[] = [];
    const tint: THREE.Color[] = [];
    const m = new THREE.Matrix4();
    const qn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const sc = new THREE.Vector3();
    const tp = new THREE.Vector3();
    for (let tz = 0; tz < CH; tz += this.treeStep) {
      for (let tx = 0; tx < CH; tx += this.treeStep) {
        const lx = tx + rng() * this.treeStep;
        const lz = tz + rng() * this.treeStep;
        const fi = Math.min(RES - 1, Math.floor(lx / STEP));
        const fj = Math.min(RES - 1, Math.floor(lz / STEP));
        const e = (fj + 1) * E + (fi + 1);
        const d = D[e];
        const y = H[e];
        const slope = Math.abs(H[e + 1] - H[e]) / STEP + Math.abs(H[e + E] - H[e]) / STEP;
        const dens = fbm((x0 + lx) / 90, (z0 + lz) / 90, 2, 13);
        if (d < EDGE + 4 || slope > 1.25 || y < VALLEY_Y + 6 || y > SNOW_Y + 20 || dens < -0.15) continue;
        if (rng() > 0.75) continue;
        const s = 0.7 + rng() * 0.8;
        tp.set(x0 + lx, y - 0.4, z0 + lz);
        qn.setFromAxisAngle(up, rng() * Math.PI * 2);
        sc.set(s, s * (0.85 + rng() * 0.3), s);
        mats.push(m.compose(tp, qn, sc).clone());
        tint.push(new THREE.Color().setHSL(0.3 + rng() * 0.08, 0.3, 0.75 + rng() * 0.35));
      }
    }
    let trees: THREE.InstancedMesh | null = null;
    if (mats.length) {
      const t = new THREE.InstancedMesh(this.treeGeo, this.treeMat, mats.length);
      mats.forEach((mm, i) => {
        t.setMatrixAt(i, mm);
        t.setColorAt(i, tint[i]);
      });
      t.castShadow = this.shadows;
      t.computeBoundingSphere();
      this.group.add(t);
      trees = t;
    }
    return { cx, cz, mesh, trees };
  }

  private buildRoadChunk(c: number): THREE.Group {
    const g = new THREE.Group();
    const road = this.road;
    const startId = Math.max(c * ROAD_CHUNK, road.first.id);
    const endId = Math.min(c * ROAD_CHUNK + ROAD_CHUNK, road.last.id);
    if (endId <= startId) return g;
    const o = road.at(startId);
    g.position.set(o.x, 0, o.z);
    const ox = o.x;
    const oz = o.z;

    // Tarmac ribbon and gravel shoulders with skirts reaching into the hillside.
    const aPos: number[] = [];
    const aUv: number[] = [];
    const aIdx: number[] = [];
    const sPos: number[] = [];
    const sCol: number[] = [];
    const sIdx: number[] = [];
    const gravel = new THREE.Color(0x7a6e5e);
    const skirt = new THREE.Color(0x4f463c);
    const lats = [EDGE + 0.6, EDGE, ROAD_HALF, -ROAD_HALF, -EDGE, -EDGE - 0.6];
    const drops = [-1.8, 0, 0, 0, 0, -1.8];
    let row = 0;
    for (let id = startId; id <= endId; id++) {
      const p = road.at(id);
      const cs = Math.cos(p.h);
      const sn = Math.sin(p.h);
      const pts = lats.map((l, i) => [p.x + cs * l - ox, p.y - p.bank * l + 0.03 + drops[i], p.z - sn * l - oz]);
      aPos.push(...pts[2], ...pts[3]);
      aUv.push(0, p.s / 8, 1, p.s / 8);
      for (let i = 0; i < 6; i++) {
        sPos.push(pts[i][0], pts[i][1] - (i === 2 || i === 3 ? 0.01 : 0), pts[i][2]);
        const cc = i === 0 || i === 5 ? skirt : gravel;
        sCol.push(cc.r, cc.g, cc.b);
      }
      if (row > 0) {
        const a = (row - 1) * 2;
        aIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        const b = (row - 1) * 6;
        for (const [u, v] of [[0, 1], [1, 2], [3, 4], [4, 5]]) {
          sIdx.push(b + u, b + 6 + u, b + v, b + v, b + 6 + u, b + 6 + v);
        }
      }
      row++;
    }
    const aGeo = new THREE.BufferGeometry();
    aGeo.setAttribute("position", new THREE.Float32BufferAttribute(aPos, 3));
    aGeo.setAttribute("uv", new THREE.Float32BufferAttribute(aUv, 2));
    aGeo.setIndex(aIdx);
    aGeo.computeVertexNormals();
    const asphalt = new THREE.Mesh(aGeo, this.asphalt);
    asphalt.receiveShadow = true;
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.Float32BufferAttribute(sPos, 3));
    sGeo.setAttribute("color", new THREE.Float32BufferAttribute(sCol, 3));
    sGeo.setIndex(sIdx);
    sGeo.computeVertexNormals();
    const shoulder = new THREE.Mesh(sGeo, this.shoulderMat);
    shoulder.receiveShadow = true;
    g.add(asphalt, shoulder);

    // Stone parapets (black-and-white) on the drop side, steel crash barriers through bends.
    const blocks: THREE.Matrix4[] = [];
    const posts: THREE.Matrix4[] = [];
    const beam: number[] = [];
    const m = new THREE.Matrix4();
    const qn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const v = new THREE.Vector3();
    for (let id = startId; id < endId; id++) {
      const p = road.at(id);
      const nx = road.at(id + 1);
      if (!p.parapet) continue;
      const side = -p.upL;
      if (p.barrier) {
        const l = side * (EDGE - 0.3);
        posts.push(m.compose(v.set(p.x + Math.cos(p.h) * l - ox, p.y - p.bank * l + 0.45, p.z - Math.sin(p.h) * l - oz), qn.setFromAxisAngle(up, p.h), one).clone());
        if (nx.parapet && nx.barrier && -nx.upL === side) {
          const l2 = side * (EDGE - 0.24);
          const ax = p.x + Math.cos(p.h) * l2 - ox;
          const az = p.z - Math.sin(p.h) * l2 - oz;
          const ay = p.y - p.bank * l2;
          const bx = nx.x + Math.cos(nx.h) * l2 - ox;
          const bz = nx.z - Math.sin(nx.h) * l2 - oz;
          const by = nx.y - nx.bank * l2;
          beam.push(ax, ay + 0.5, az, bx, by + 0.5, bz, ax, ay + 0.85, az, ax, ay + 0.85, az, bx, by + 0.5, bz, bx, by + 0.85, bz);
        }
      } else {
        for (const t of [0, 0.5]) {
          const l = side * (EDGE - 0.35);
          const x = p.x + (nx.x - p.x) * t + Math.cos(p.h) * l - ox;
          const z = p.z + (nx.z - p.z) * t - Math.sin(p.h) * l - oz;
          const y = p.y + (nx.y - p.y) * t - p.bank * l + 0.32;
          blocks.push(m.compose(v.set(x, y, z), qn.setFromAxisAngle(up, p.h), one).clone());
        }
      }
    }
    if (blocks.length) {
      const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.38, 0.64, 1.25), this.stoneMat, blocks.length);
      const white = new THREE.Color(0xf2f0ea);
      const black = new THREE.Color(0x1c1c1c);
      blocks.forEach((mm, i) => {
        inst.setMatrixAt(i, mm);
        inst.setColorAt(i, i % 2 ? black : white);
      });
      inst.castShadow = this.shadows;
      inst.receiveShadow = true;
      g.add(inst);
    }
    if (posts.length) {
      const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), this.postMat, posts.length);
      posts.forEach((mm, i) => inst.setMatrixAt(i, mm));
      g.add(inst);
    }
    if (beam.length) {
      const bg = new THREE.BufferGeometry();
      bg.setAttribute("position", new THREE.Float32BufferAttribute(beam, 3));
      bg.computeVertexNormals();
      g.add(new THREE.Mesh(bg, this.steelMat));
    }

    // Occasional fallen rocks at the foot of the cut.
    const rng = mulberry32(c * 31337);
    if (rng() < 0.6) {
      const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.6, 0), this.rockMat, 4);
      const e = new THREE.Euler();
      const sc = new THREE.Vector3();
      for (let i = 0; i < 4; i++) {
        const p = road.at(startId + Math.floor(rng() * (endId - startId)));
        const l = p.upL * (EDGE + 0.2 + rng() * 0.6);
        const s = 0.5 + rng() * 1.1;
        rocks.setMatrixAt(i, m.compose(
          v.set(p.x + Math.cos(p.h) * l - ox, p.y + 0.1, p.z - Math.sin(p.h) * l - oz),
          qn.setFromEuler(e.set(rng() * 3, rng() * 3, rng() * 3)),
          sc.set(s, s * 0.7, s),
        ));
      }
      rocks.castShadow = this.shadows;
      g.add(rocks);
    }

    for (const f of road.features) {
      if (f.id < startId || f.id >= endId) continue;
      const obj = this.buildFeature(f);
      if (!obj) continue;
      obj.position.x -= ox;
      obj.position.z -= oz;
      g.add(obj);
    }
    return g;
  }

  private canvasTex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.Texture {
    let t = this.textures.get(key);
    if (!t) {
      const [c, g] = makeCanvas(w, h);
      draw(g);
      const ct = new THREE.CanvasTexture(c);
      ct.colorSpace = THREE.SRGBColorSpace;
      ct.anisotropy = 4;
      this.textures.set(key, (t = ct));
    }
    return t;
  }

  private place(obj: THREE.Object3D, id: number, lateral: number) {
    const p = this.road.pointAt(id, lateral);
    obj.position.set(p.x, p.y, p.z);
    obj.rotation.y = p.h;
    return obj;
  }

  private buildFeature(f: RoadFeature): THREE.Object3D | null {
    if (!this.road.get(f.id)) return null;
    switch (f.kind) {
      case "km": {
        const face = this.canvasTex(`km:${f.text}:${f.sub}`, 128, 160, (g) => {
          g.fillStyle = "#f4f2ea";
          g.fillRect(0, 0, 128, 160);
          g.fillStyle = "#f2c230";
          g.fillRect(0, 0, 128, 56);
          g.fillStyle = "#1a1a1a";
          g.textAlign = "center";
          g.font = "700 20px 'Rajdhani', sans-serif";
          g.fillText(f.text ?? "", 64, 36, 120);
          g.font = "700 64px 'Rajdhani', sans-serif";
          g.fillText(f.sub ?? "", 64, 128);
        });
        const grp = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({ map: face, roughness: 0.8 });
        const side = new THREE.MeshStandardMaterial({ color: 0xf0eee6, roughness: 0.8 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.62, 0.16), [side, side, side, side, mat, mat]);
        body.position.y = 0.31;
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 16, 1, false, 0, Math.PI), new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.7 }));
        top.rotation.set(Math.PI / 2, 0, Math.PI / 2);
        top.position.y = 0.62;
        grp.add(body, top);
        return this.place(grp, f.id, f.side * (ROAD_HALF + 0.7));
      }
      case "board": {
        const face = this.canvasTex(`board:${f.text}:${f.sub}`, 512, 240, (g) => {
          g.fillStyle = "#f5c518";
          g.fillRect(0, 0, 512, 240);
          g.strokeStyle = "#111";
          g.lineWidth = 10;
          g.strokeRect(8, 8, 496, 224);
          g.fillStyle = "#111";
          g.textAlign = "center";
          g.font = "800 58px 'Rajdhani', sans-serif";
          g.fillText(f.text ?? "", 256, 100, 470);
          g.font = "700 44px 'Rajdhani', sans-serif";
          g.fillText(f.sub ?? "", 256, 165, 470);
          g.font = "600 22px 'Rajdhani', sans-serif";
          g.fillText("— BORDER ROADS ORGANISATION —", 256, 212);
        });
        return this.signBoard(face, 2.6, 1.2, f, 2.0);
      }
      case "horn": {
        const face = this.canvasTex("horn", 256, 256, (g) => {
          g.fillStyle = "#fff";
          g.beginPath();
          g.arc(128, 128, 120, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "#c62020";
          g.lineWidth = 22;
          g.stroke();
          g.fillStyle = "#111";
          g.textAlign = "center";
          g.font = "800 44px 'Rajdhani', sans-serif";
          g.fillText("BLOW", 128, 118);
          g.fillText("HORN", 128, 166);
        });
        return this.signBoard(face, 0.9, 0.9, f, 1.6);
      }
      case "chevron": {
        const face = this.canvasTex(`chev:${f.side}`, 256, 192, (g) => {
          g.fillStyle = "#f5c518";
          g.fillRect(0, 0, 256, 192);
          g.fillStyle = "#111";
          const dir = f.side > 0 ? -1 : 1;
          for (let i = 0; i < 2; i++) {
            const x = 60 + i * 80;
            g.beginPath();
            g.moveTo(x - dir * 30, 30);
            g.lineTo(x + dir * 30, 96);
            g.lineTo(x - dir * 30, 162);
            g.lineTo(x, 162);
            g.lineTo(x + dir * 60, 96);
            g.lineTo(x, 30);
            g.fill();
          }
        });
        const grp = new THREE.Group();
        for (let i = 0; i < 3; i++) {
          const b = this.signBoard(face, 1.1, 0.8, { ...f, id: f.id + i * 3 }, 1.0);
          if (b) grp.add(b);
        }
        return grp;
      }
      case "flags":
        return this.prayerFlags(f.id);
      case "tapri":
        return this.tapri(f);
    }
    return null;
  }

  private signBoard(face: THREE.Texture, w: number, h: number, f: RoadFeature, height: number): THREE.Object3D | null {
    if (!this.road.get(f.id)) return null;
    const grp = new THREE.Group();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: face, roughness: 0.6 }));
    board.position.y = height + h / 2;
    board.rotation.y = Math.PI + f.side * 0.25;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.postMat);
    back.position.copy(board.position);
    back.rotation.y = f.side * 0.25;
    grp.add(board, back);
    for (const dx of w > 1.5 ? [-w / 2 + 0.2, w / 2 - 0.2] : [0]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, height + h / 2, 0.07), this.postMat);
      post.position.set(dx, (height + h / 2) / 2, 0.02);
      grp.add(post);
    }
    return this.place(grp, f.id, f.side * (EDGE - 0.15));
  }

  private prayerFlags(id: number): THREE.Object3D | null {
    if (!this.road.get(id)) return null;
    const grp = new THREE.Group();
    const a = this.road.pointAt(id, EDGE - 0.1);
    const b = this.road.pointAt(id, -(EDGE - 0.1));
    const top = 6.2;
    for (const p of [a, b]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, top + 0.4, 6), this.postMat);
      pole.position.set(p.x, p.y + (top + 0.4) / 2, p.z);
      grp.add(pole);
    }
    const colors = [0x1f5fd6, 0xffffff, 0xd62828, 0x2a9d47, 0xf4c20d].map((x) => new THREE.Color(x));
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const count = Math.floor(len / 0.38) * 2;
    const flags = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.28, 0.36), this.flagMat, count);
    const m = new THREE.Matrix4();
    const qn = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
    const rng = mulberry32(id);
    for (let i = 0; i < count; i++) {
      const strand = i % 2;
      const t = (Math.floor(i / 2) + 0.5) / (count / 2);
      const sag = Math.sin(t * Math.PI) * (strand ? 1.1 : 0.7);
      v.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + top - 0.38 - sag - strand * 0.5, a.z + (b.z - a.z) * t);
      qn.setFromEuler(e.set((rng() - 0.5) * 0.5, yaw + (rng() - 0.5) * 0.4, 0));
      flags.setMatrixAt(i, m.compose(v, qn, one));
      flags.setColorAt(i, colors[Math.floor(i / 2) % 5]);
    }
    grp.add(flags);
    return grp;
  }

  private tapri(f: RoadFeature): THREE.Object3D | null {
    const p = this.road.get(f.id);
    if (!p) return null;
    const grp = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.9 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x2f6fb5, roughness: 0.7, side: THREE.DoubleSide });
    const red = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: 0.3, metalness: 0.9 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 0.12), wood);
    back.position.set(0, 1.3, -1.3);
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 2.6), wood);
    left.position.set(-1.8, 1.3, 0);
    const right = left.clone();
    right.position.x = 1.8;
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.4), blue);
    roof.rotation.x = -Math.PI / 2 + 0.22;
    roof.position.set(0, 2.85, 0.25);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 0.6), wood);
    counter.position.set(0, 0.5, 0.9);
    const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.32, 12), steel);
    kettle.position.set(-0.8, 1.16, 0.9);
    const stove = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    stove.position.set(-0.8, 1.04, 0.9);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), this.bulbMat);
    glow.position.set(0, 2.45, 0.6);
    grp.add(back, left, right, roof, counter, kettle, stove, glow);
    const jarCols = [0xf1c40f, 0xe67e22, 0xe74c3c, 0x27ae60, 0x8e44ad];
    for (let i = 0; i < 5; i++) {
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 10), new THREE.MeshStandardMaterial({ color: jarCols[i], transparent: true, opacity: 0.85 }));
      jar.position.set(0.1 + i * 0.26, 1.11, 0.85);
      grp.add(jar);
    }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.45), wood);
    bench.position.set(0.6, 0.45, 2.3);
    grp.add(bench);
    for (const dx of [-1, 1]) {
      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.8, 0.45), red);
      chair.position.set(dx * 1.6 + 0.2, 0.4, 2.8);
      grp.add(chair);
    }
    const sign = this.canvasTex("chai", 512, 128, (g) => {
      g.fillStyle = "#c0392b";
      g.fillRect(0, 0, 512, 128);
      g.fillStyle = "#fff6d5";
      g.textAlign = "center";
      g.font = "800 60px 'Rajdhani', sans-serif";
      g.fillText("CHAI · चाय", 256, 66);
      g.font = "600 26px 'Rajdhani', sans-serif";
      g.fillText("MAGGI · OMELETTE · PARATHA", 256, 106);
    });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.6 }));
    board.position.set(0, 3.0, 1.75);
    grp.add(board);
    grp.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = this.shadows; });
    // Face the road from the mountain side.
    const pt = this.road.pointAt(f.id, f.side * (EDGE + 4.8));
    grp.position.set(pt.x, pt.y - 0.15, pt.z);
    grp.rotation.y = Math.atan2(-f.side * Math.cos(p.h), f.side * Math.sin(p.h));
    return grp;
  }

  /** Per-frame: follow the camera with the far scenery and drift the clouds. */
  frame(o: {
    cam: THREE.Vector3; dt: number; sunDir: THREE.Vector3; sunCol: THREE.Color; amb: THREE.Color;
    fog: THREE.Color; night: number; overcast: number; mist: number; wind: number;
  }) {
    this.water.position.x = o.cam.x;
    this.water.position.z = o.cam.z;
    this.ring.position.set(o.cam.x, 0, o.cam.z);
    const u = this.ringMat.uniforms;
    (u.uSun.value as THREE.Vector3).copy(o.sunDir);
    (u.uSunCol.value as THREE.Color).copy(o.sunCol);
    (u.uAmb.value as THREE.Color).copy(o.amb);
    (u.uFog.value as THREE.Color).copy(o.fog);
    u.uHaze.value = o.overcast * 0.45 + o.mist * 0.6;

    const dayTint = 1 - o.night * 0.82;
    this.cloudMat.color.setRGB(dayTint, dayTint, dayTint * 1.04);
    this.highCloudMat.color.copy(this.cloudMat.color).lerp(o.fog, 0.35);
    this.highCloudMat.opacity = 0.75 * (1 - o.mist);
    for (const c of this.clouds) {
      c.ox += o.wind * o.dt * (c.layer === "high" ? 4 : 2);
      const span = c.layer === "mist" ? 400 : 2600;
      const x = wrap(c.ox - o.cam.x, span) + o.cam.x;
      const z = wrap(c.oz - o.cam.z, span) + o.cam.z;
      const y = c.layer === "mist" ? o.cam.y + c.y : c.y;
      c.sprite.position.set(x, y, z);
      c.sprite.visible = c.layer !== "mist" || o.mist > 0.05;
    }

    this.bulbMat.emissiveIntensity = 0.3 + o.night * 4;
  }

  setWet(w: number) {
    if (Math.abs(w - this.wet) < 0.01) return;
    this.wet = w;
    this.asphalt.roughness = 0.88 - w * 0.62;
    this.asphalt.color.setScalar(1 - w * 0.35);
    this.asphalt.envMapIntensity = 0.6 + w * 1.4;
    this.shoulderMat.roughness = 1 - w * 0.35;
  }

  dispose() {
    for (const c of this.tchunks.values()) this.dropTerrain(c);
    this.tchunks.clear();
    for (const g of this.rchunks.values()) disposeOwned(g, this.sharedMats);
    this.rchunks.clear();
    this.treeGeo.dispose();
    for (const t of this.textures.values()) t.dispose();
    disposeTree(this.group);
    this.asphalt.map?.dispose();
    for (const m of this.sharedMats) m.dispose();
  }
}

function wrap(v: number, span: number) {
  return ((((v + span / 2) % span) + span) % span) - span / 2;
}

/** Disposes geometries and per-object materials under a road chunk; shared materials and cached textures survive. */
function disposeOwned(g: THREE.Object3D, shared: Set<THREE.Material>) {
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) if (!shared.has(m)) m.dispose();
  });
}
