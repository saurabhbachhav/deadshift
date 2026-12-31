import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mulberry32 } from "../core/noise";
import { KIND_COUNT } from "./scatter";

function colored(g: THREE.BufferGeometry, hex: number, jitter = 0, seed = 1): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(hex);
  const rng = mulberry32(seed);
  for (let i = 0; i < n; i += 3) {
    const v = 1 + (rng() - 0.5) * jitter;
    for (let k = 0; k < 3 && i + k < n; k++) {
      col[(i + k) * 3] = c.r * v;
      col[(i + k) * 3 + 1] = c.g * v;
      col[(i + k) * 3 + 2] = c.b * v;
    }
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute("uv");
  return geo;
}

/** Lumpy blob for canopies and boulders. */
function blob(r: number, detail: number, seed: number, squash = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position;
  const rng = mulberry32(seed);
  const bumps = Array.from({ length: 5 }, () => new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize());
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const dir = v.clone().normalize();
    let k = 1;
    for (const b of bumps) k += Math.max(0, dir.dot(b)) * 0.18;
    v.multiplyScalar(k);
    v.y *= squash;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function trunk(h: number, r0: number, r1: number, segs = 6): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, segs, 1, true);
  g.translate(0, h / 2, 0);
  return g;
}

const BARK = 0x4a3524;
const LEAF = 0x3d7a1e;
const LEAF_DARK = 0x2b5d16;
const LEAF_TALL = 0x4f8a25;

function broadleaf(near: boolean): THREE.BufferGeometry {
  const parts = [colored(trunk(5.5, 0.42, 0.28, near ? 7 : 5), BARK, 0.2, 2)];
  const blobs: [number, number, number, number][] = near
    ? [[0, 7.2, 0, 3.4], [1.8, 6.2, 0.6, 2.4], [-1.6, 6.4, -0.8, 2.6], [0.3, 8.6, -0.4, 2.3], [-0.5, 5.8, 1.7, 2.1]]
    : [[0, 7, 0, 4.2]];
  blobs.forEach(([x, y, z, r], i) => {
    const b = blob(r, near ? 1 : 0, 10 + i, 0.8);
    b.translate(x, y, z);
    parts.push(colored(b, i % 2 ? LEAF : LEAF_DARK, 0.25, 20 + i));
  });
  return mergeGeometries(parts)!;
}

function tall(near: boolean): THREE.BufferGeometry {
  const parts = [colored(trunk(9, 0.3, 0.16, near ? 6 : 4), 0x6b5a48, 0.15, 3)];
  const layers = near ? 4 : 1;
  for (let i = 0; i < layers; i++) {
    const r = near ? 2.3 - i * 0.35 : 2.6;
    const b = blob(r, near ? 1 : 0, 40 + i, near ? 0.7 : 1.9);
    b.translate(0, near ? 8 + i * 2.1 : 11, 0);
    parts.push(colored(b, LEAF_TALL, 0.25, 50 + i));
  }
  return mergeGeometries(parts)!;
}

function bush(near: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const n = near ? 3 : 1;
  for (let i = 0; i < n; i++) {
    const b = blob(near ? 1.1 - i * 0.15 : 1.4, near ? 1 : 0, 60 + i, 0.7);
    b.translate(i === 1 ? 0.9 : i === 2 ? -0.7 : 0, 0.8, i === 2 ? 0.6 : 0);
    parts.push(colored(b, i ? LEAF : 0x5a8a2a, 0.3, 70 + i));
  }
  return mergeGeometries(parts)!;
}

function palm(near: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const segs = near ? 6 : 3;
  let x = 0;
  let y = 0;
  for (let i = 0; i < segs; i++) {
    const h = 11 / segs;
    const t = trunk(h, 0.24 - i * 0.015, 0.22 - i * 0.015, near ? 6 : 4);
    const lean = 0.06 * i;
    t.rotateZ(-lean);
    t.translate(x, y, 0);
    parts.push(colored(t, 0x7a6a55, 0.2, 80 + i));
    x += Math.sin(lean) * h;
    y += Math.cos(lean) * h;
  }
  const fronds = near ? 9 : 5;
  for (let i = 0; i < fronds; i++) {
    const f = new THREE.PlaneGeometry(0.9, 4.2, 1, near ? 3 : 1);
    const p = f.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const yy = p.getY(k) + 2.1;
      p.setXYZ(k, p.getX(k) * (1 - yy / 5), -0.12 * yy * yy, yy);
    }
    f.rotateY((i / fronds) * Math.PI * 2);
    f.translate(x, y, 0);
    parts.push(colored(f, 0x4c8a2a, 0.3, 90 + i));
  }
  return mergeGeometries(parts)!;
}

function rock(near: boolean): THREE.BufferGeometry {
  const b = blob(1, near ? 1 : 0, 99, 0.6);
  b.translate(0, 0.25, 0);
  return colored(b, 0x3b3936, 0.35, 100);
}

const OLIVE = 0x5a6a2c;
const OLIVE_DARK = 0x46552a;
const DUST = 0x7d8442;

/** Neem / mango / tamarind: dense, rounded, dusty olive crown on a short thick trunk. */
function dryTree(near: boolean): THREE.BufferGeometry {
  const parts = [colored(trunk(3.6, 0.5, 0.32, near ? 7 : 5), 0x54412f, 0.2, 4)];
  const blobs: [number, number, number, number][] = near
    ? [[0, 5.6, 0, 3.6], [2.4, 5.0, 0.8, 2.6], [-2.2, 5.2, -0.9, 2.8], [0.6, 6.9, -0.6, 2.5], [-0.8, 4.9, 2.1, 2.3]]
    : [[0, 5.4, 0, 4.4]];
  blobs.forEach(([x, y, z, r], i) => {
    const b = blob(r, near ? 1 : 0, 110 + i, 0.72);
    b.translate(x, y, z);
    parts.push(colored(b, i % 2 ? OLIVE : OLIVE_DARK, 0.3, 120 + i));
  });
  return mergeGeometries(parts)!;
}

/** Babul (Acacia nilotica): crooked thin trunk, wide flat umbrella of sparse feathery foliage. */
function babul(near: boolean): THREE.BufferGeometry {
  const t = trunk(3.4, 0.2, 0.12, near ? 5 : 4);
  t.rotateZ(0.12);
  const parts = [colored(t, 0x3e3226, 0.2, 5)];
  if (near) for (const a of [0.3, 2.4, 4.4]) {
    const br = trunk(1.8, 0.09, 0.05, 4);
    br.rotateZ(0.9);
    br.rotateY(a);
    br.translate(0.4, 3.0, 0);
    parts.push(colored(br, 0x3e3226, 0.2, 6));
  }
  const n = near ? 4 : 1;
  for (let i = 0; i < n; i++) {
    const b = blob(near ? 2.2 : 3.2, near ? 1 : 0, 130 + i, 0.28);
    const a = (i / n) * Math.PI * 2;
    b.translate(near ? Math.cos(a) * 1.4 : 0, 4.2 + (i % 2) * 0.3, near ? Math.sin(a) * 1.4 : 0);
    parts.push(colored(b, DUST, 0.35, 140 + i));
  }
  return mergeGeometries(parts)!;
}

/** Pomegranate bush in an orchard row, a few red fruit. */
function pomegranate(near: boolean): THREE.BufferGeometry {
  const parts = [colored(trunk(0.6, 0.08, 0.06, 4), 0x4a3524, 0.2, 7)];
  const b = blob(1.1, near ? 1 : 0, 150, 0.85);
  b.translate(0, 1.4, 0);
  parts.push(colored(b, 0x3f5f25, 0.3, 151));
  if (near) for (let i = 0; i < 5; i++) {
    const f = new THREE.IcosahedronGeometry(0.11, 0);
    const a = i * 1.3;
    f.translate(Math.cos(a) * 0.95, 1.1 + (i % 3) * 0.3, Math.sin(a) * 0.95);
    parts.push(colored(f, 0xb3202a, 0.2, 152 + i));
  }
  return mergeGeometries(parts)!;
}

/** One bay of a grape trellis: two posts, a wire and the leafy canopy along local z. */
function vine(near: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (near) for (const z of [-1.5, 1.5]) {
    const p = new THREE.BoxGeometry(0.08, 1.9, 0.08);
    p.translate(0, 0.95, z);
    parts.push(colored(p, 0x8a8270, 0.1, 160));
  }
  const canopy = new THREE.BoxGeometry(1.1, 0.55, 3.0, 1, 1, near ? 3 : 1);
  canopy.translate(0, 1.75, 0);
  parts.push(colored(canopy, 0x4d6e24, 0.35, 161));
  return mergeGeometries(parts)!;
}

/** A clump of sugarcane: tall leaning stalk-blades. */
function cane(near: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const n = near ? 7 : 3;
  const rng = mulberry32(170);
  for (let i = 0; i < n; i++) {
    const p = new THREE.PlaneGeometry(0.5, 3.0, 1, 1);
    p.translate(0, 1.5, 0);
    p.rotateZ((rng() - 0.5) * 0.3);
    p.rotateY((i / n) * Math.PI + rng() * 0.4);
    p.translate((rng() - 0.5) * 1.6, 0, (rng() - 0.5) * 1.6);
    parts.push(colored(p, i % 2 ? 0x6a8f2a : 0x83a03a, 0.25, 171 + i));
  }
  return mergeGeometries(parts)!;
}

/** Banana clump: three soft stems with broad arching leaves. */
function banana(near: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stems = near ? [[0, 0, 2.3], [0.9, 0.5, 1.7], [-0.6, 0.8, 1.3]] : [[0, 0, 2.2]];
  const leaves = near ? 7 : 5;
  stems.forEach(([x, z, h], s) => {
    const stem = trunk(h, 0.15, 0.1, near ? 6 : 4);
    stem.translate(x, 0, z);
    parts.push(colored(stem, 0x8a8a4a, 0.25, 180 + s));
    for (let i = 0; i < leaves; i++) {
      const leaf = new THREE.PlaneGeometry(0.6, 2.1, 1, near ? 4 : 2);
      const p = leaf.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const along = p.getY(k) + 1.05;
        p.setXYZ(k, p.getX(k) * Math.sin(Math.PI * (0.12 + 0.8 * (along / 2.1))), 0.95 * along - 0.42 * along * along, along * 0.85);
      }
      leaf.rotateY((i / leaves) * Math.PI * 2 + s);
      leaf.translate(x, h - 0.1, z);
      parts.push(colored(leaf, i % 3 ? 0x5f9a2e : 0x7aa83a, 0.2, 190 + s * 10 + i));
    }
  });
  return mergeGeometries(parts)!;
}

/** [kind][0 = near, 1 = far] geometries. */
export function floraGeometries(): THREE.BufferGeometry[][] {
  const makers = [broadleaf, tall, bush, palm, rock, dryTree, babul, pomegranate, vine, cane, banana];
  const out: THREE.BufferGeometry[][] = [];
  for (let k = 0; k < KIND_COUNT; k++) out.push([makers[k](true), makers[k](false)]);
  for (const pair of out) for (const g of pair) g.computeBoundingSphere();
  return out;
}

/** Vertex-coloured foliage material with a gentle height-weighted wind sway. */
export function floraMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph = instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
          float sway = max(0.0, transformed.y - 2.0) * 0.012;
          transformed.x += sin(uTime * 1.3 + ph) * sway;
          transformed.z += cos(uTime * 1.1 + ph) * sway * 0.6;
        #endif`,
      );
  };
  return m;
}
