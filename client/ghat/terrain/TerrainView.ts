import * as THREE from "three";
import { floraGeometries, floraMaterial } from "../world/flora";
import { WORLD } from "../world/layout";
import { Kind, KIND_COUNT, STRIDE } from "../world/scatter";
import { CHUNK, CHUNKS_X, CHUNKS_Z, chunkIndices, chunkOrigin, LOD_SEGS, type ChunkData } from "./chunkData";
import type { ChunkRequest } from "./terrain.worker";
import { dryness } from "../regions/registry";
import { type Season, seasonDry } from "../regions/season";

export interface TerrainSettings {
  /** Metres of terrain drawn around the camera. */
  drawDistance: number;
  /** Multiplier on LOD switch distances (quality). */
  detail: number;
  /** Foliage radius in metres. */
  floraDistance: number;
  shadows: boolean;
  /** Colours of the real regions; changing it repaints chunks in place. */
  season: Season;
}

interface ChunkState {
  ix: number;
  iz: number;
  mesh: THREE.Mesh | null;
  lod: number;
  pending: number;
  trees: Float32Array | null;
  treesPending: boolean;
  flora: THREE.InstancedMesh[];
  floraLod: number;
  lastWanted: number;
}

const LOD_DIST = [330, 760, 1600];

function detailTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const img = g.createImageData(size, size);
  // Tileable value noise: blades, pebbles and soil grain, centred on ~0.9 grey.
  const grid = (n: number, seed: number) => {
    const v = new Float32Array(n * n);
    let s = seed;
    for (let i = 0; i < v.length; i++) {
      s = (s * 16807) % 2147483647;
      v[i] = s / 2147483647;
    }
    return (x: number, y: number) => {
      const fx = (x / size) * n;
      const fy = (y / size) * n;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const at = (i: number, j: number) => v[((j % n) + n) % n * n + (((i % n) + n) % n)];
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      return a + (b - a) * ty;
    };
  };
  const n1 = grid(8, 7);
  const n2 = grid(32, 13);
  const n3 = grid(128, 29);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = 0.78 + 0.1 * n1(x, y) + 0.1 * n2(x, y) + 0.14 * n3(x, y);
      const o = (y * size + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.min(255, v * 255);
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Streams terrain chunks and their foliage around the camera, built off the main thread. */
export class TerrainView {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  readonly floraTime = { value: 0 };
  private floraMat: THREE.MeshStandardMaterial;
  private floraGeo: THREE.BufferGeometry[][];
  private indices: THREE.BufferAttribute[];
  private chunks = new Map<number, ChunkState>();
  private workers: Worker[] = [];
  private ready = 0;
  private inflight = 0;
  private nextId = 1;
  private requests = new Map<number, { key: number; lod: number; trees: boolean; season: Season }>();
  private sea: THREE.Mesh;
  private frame = 0;
  private detail: THREE.Texture;
  onFirstReady: (() => void) | null = null;
  private firstReadyFired = false;

  constructor(public settings: TerrainSettings) {
    this.detail = detailTexture();
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, map: this.detail, roughness: 0.92, metalness: 0 });
    this.floraMat = floraMaterial(this.floraTime);
    this.floraGeo = floraGeometries();
    this.indices = LOD_SEGS.map((s) => new THREE.BufferAttribute(chunkIndices(s), 1));
    const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e) => this.onMessage(e.data);
      this.workers.push(w);
    }
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(20000, 20000),
      new THREE.MeshStandardMaterial({ color: 0x2c5866, roughness: 0.12, metalness: 0.1 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = 0;
    sea.receiveShadow = true;
    this.sea = sea;
    this.group.add(sea);
  }

  get isReady() {
    return this.ready === this.workers.length;
  }

  /** Fraction of the chunks currently wanted that have arrived. */
  progress = 0;

  private onMessage(msg: { type: string; id?: number; data?: ChunkData; trees?: Float32Array | null }) {
    if (msg.type === "ready") {
      this.ready++;
      return;
    }
    const req = this.requests.get(msg.id!);
    this.requests.delete(msg.id!);
    this.inflight--;
    if (!req) return;
    const st = this.chunks.get(req.key);
    if (!st) return;
    st.pending = -1;
    if (msg.trees) {
      st.trees = msg.trees;
      st.treesPending = false;
      st.floraLod = -1;
    } else if (req.trees) st.treesPending = false;
    this.applyGeometry(st, msg.data!);
    // Painted in the old season: ask again.
    if (req.season !== this.settings.season) st.lod = -2;
  }

  private applyGeometry(st: ChunkState, d: ChunkData) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(d.positions, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(d.normals, 3));
    g.setAttribute("color", new THREE.BufferAttribute(d.colors, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(d.uvs, 2));
    g.setIndex(d.indices ? new THREE.BufferAttribute(d.indices, 1) : this.indices[d.lod]);
    const [ox, oz] = chunkOrigin(d.ix, d.iz);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(ox, d.minY, oz), new THREE.Vector3(ox + CHUNK, d.maxY, oz + CHUNK));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    if (st.mesh) {
      st.mesh.geometry.dispose();
      st.mesh.geometry = g;
    } else {
      st.mesh = new THREE.Mesh(g, this.material);
      st.mesh.matrixAutoUpdate = false;
      st.mesh.receiveShadow = true;
      this.group.add(st.mesh);
    }
    st.lod = d.lod;
  }

  /** Call every frame with the camera position. */
  update(cx: number, cz: number, dt: number) {
    this.floraTime.value += dt;
    this.sea.position.x = cx;
    this.sea.position.z = cz;
    if (!this.isReady) return;
    this.frame++;
    const s = this.settings;
    const range = s.drawDistance;
    const i0 = Math.max(0, Math.floor((cx - range - WORLD.minX) / CHUNK));
    const i1 = Math.min(CHUNKS_X - 1, Math.floor((cx + range - WORLD.minX) / CHUNK));
    const j0 = Math.max(0, Math.floor((cz - range - WORLD.minZ) / CHUNK));
    const j1 = Math.min(CHUNKS_Z - 1, Math.floor((cz + range - WORLD.minZ) / CHUNK));
    const wanted: { st: ChunkState; lod: number; d: number; trees: boolean }[] = [];
    let have = 0;
    let total = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [ox, oz] = chunkOrigin(i, j);
        const dx = Math.max(ox - cx, 0, cx - (ox + CHUNK));
        const dz = Math.max(oz - cz, 0, cz - (oz + CHUNK));
        const d = Math.hypot(dx, dz);
        if (d > range) continue;
        const key = j * CHUNKS_X + i;
        let st = this.chunks.get(key);
        if (!st) {
          st = { ix: i, iz: j, mesh: null, lod: -1, pending: -1, trees: null, treesPending: false, flora: [], floraLod: -1, lastWanted: 0 };
          this.chunks.set(key, st);
        }
        st.lastWanted = this.frame;
        const lod = d < LOD_DIST[0] * s.detail ? 0 : d < LOD_DIST[1] * s.detail ? 1 : d < LOD_DIST[2] * s.detail ? 2 : 3;
        const needTrees = d < s.floraDistance && !st.trees && !st.treesPending;
        total++;
        if (st.lod >= 0) have++;
        if ((st.lod !== lod || needTrees) && st.pending < 0) wanted.push({ st, lod, d, trees: needTrees });
        this.updateFlora(st, d);
      }
    }
    this.progress = total ? have / total : 0;
    if (!this.firstReadyFired && total > 0 && have === total) {
      this.firstReadyFired = true;
      this.onFirstReady?.();
    }
    // Missing chunks first, then nearest refinements.
    wanted.sort((a, b) => (a.st.lod < 0 ? -1e6 : 0) + a.d - ((b.st.lod < 0 ? -1e6 : 0) + b.d));
    const cap = this.workers.length * 3;
    for (const w of wanted) {
      if (this.inflight >= cap) break;
      const id = this.nextId++;
      const req: ChunkRequest = { id, ix: w.st.ix, iz: w.st.iz, lod: w.lod, trees: w.trees, season: s.season };
      w.st.pending = w.lod;
      if (w.trees) w.st.treesPending = true;
      this.requests.set(id, { key: w.st.iz * CHUNKS_X + w.st.ix, lod: w.lod, trees: w.trees, season: s.season });
      this.workers[id % this.workers.length].postMessage(req);
      this.inflight++;
    }
    // Forget chunks well outside the range.
    if (this.frame % 30 === 0) {
      for (const [key, st] of this.chunks) {
        if (this.frame - st.lastWanted > 60 && st.pending < 0) {
          this.dropChunk(st);
          this.chunks.delete(key);
        }
      }
    }
  }

  private updateFlora(st: ChunkState, d: number) {
    const want = !st.trees || d > this.settings.floraDistance ? -1 : d < this.settings.floraDistance * 0.4 ? 0 : 1;
    if (want === st.floraLod) return;
    for (const m of st.flora) {
      this.group.remove(m);
      m.dispose();
    }
    st.flora = [];
    st.floraLod = want;
    if (want < 0 || !st.trees) return;
    const t = st.trees;
    const n = t.length / STRIDE;
    const counts = new Array(KIND_COUNT).fill(0);
    for (let i = 0; i < n; i++) counts[t[i * STRIDE + 5]]++;
    const meshes: THREE.InstancedMesh[] = [];
    for (let k = 0; k < KIND_COUNT; k++) {
      if (!counts[k]) {
        meshes.push(null as unknown as THREE.InstancedMesh);
        continue;
      }
      const m = new THREE.InstancedMesh(this.floraGeo[k][want], this.floraMat, counts[k]);
      m.castShadow = this.settings.shadows && want === 0 && k !== Kind.Rock && k < Kind.Pomegranate;
      m.receiveShadow = false;
      m.count = 0;
      meshes.push(m);
    }
    const mat = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE;
      const k = t[o + 5];
      const m = meshes[k];
      const s = t[o + 3];
      pos.set(t[o], t[o + 1] - 0.3, t[o + 2]);
      q.setFromAxisAngle(up, t[o + 4]);
      scl.set(s, s * (k === Kind.Rock ? 0.8 : 1), s);
      mat.compose(pos, q, scl);
      m.setMatrixAt(m.count, mat);
      const tint = t[o + 6];
      col.setRGB(0.82 + tint * 0.36, 0.86 + tint * 0.28, 0.8 + tint * 0.3);
      // Region trees and bushes: dusty in the dry winter, flushed green in the monsoon.
      const dry = k === Kind.Rock ? 0 : dryness(t[o], t[o + 2]);
      if (dry > 0) {
        const sd = seasonDry();
        col.r *= 1 + dry * (sd * 0.1 - (1 - sd) * 0.16);
        col.g *= 1 + dry * (1 - sd) * 0.14 - dry * sd * 0.04;
        col.b *= 1 - dry * (sd * 0.3 + (1 - sd) * 0.18);
      }
      m.setColorAt(m.count, col);
      m.count++;
    }
    for (const m of meshes) {
      if (!m) continue;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      this.group.add(m);
      st.flora.push(m);
    }
  }

  private dropChunk(st: ChunkState) {
    if (st.mesh) {
      this.group.remove(st.mesh);
      st.mesh.geometry.dispose();
    }
    for (const m of st.flora) {
      this.group.remove(m);
      m.dispose();
    }
  }

  setSettings(s: TerrainSettings) {
    const shadowsChanged = s.shadows !== this.settings.shadows;
    const seasonChanged = s.season !== this.settings.season;
    this.settings = s;
    if (shadowsChanged || seasonChanged) for (const st of this.chunks.values()) st.floraLod = -2;
    if (seasonChanged) for (const st of this.chunks.values()) if (st.lod >= 0) st.lod = -2;
  }

  dispose() {
    for (const w of this.workers) w.terminate();
    for (const st of this.chunks.values()) this.dropChunk(st);
    this.chunks.clear();
    this.material.dispose();
    this.detail.dispose();
    this.floraMat.dispose();
    for (const pair of this.floraGeo) for (const g of pair) g.dispose();
    this.sea.geometry.dispose();
    (this.sea.material as THREE.Material).dispose();
  }
}
