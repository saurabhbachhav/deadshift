import * as THREE from "three";
import { rawHeight } from "../world/layout";
import { PORTAL_SHELF, type Portal, type Terrain } from "../terrain/terrain";
import { bridgeHalfWidth, type Road, type RoadNet, STRUCT_BRIDGE, STRUCT_TUNNEL, TUNNEL_HEIGHT, tunnelHalfWidth } from "./network";
import { tunnelShade } from "./RoadView";

/** Height of the straight tunnel walls; above them the vault is half an ellipse up to TUNNEL_HEIGHT. */
const WALL_H = 3.6;
const DECK_DEPTH = 1.5;
const LAMP_EVERY = 3;

type RGB = [number, number, number];

const lin = (hex: number): RGB => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

const COL = {
  concrete: lin(0x9c978c),
  stained: lin(0x6f6a60),
  white: lin(0xeceae2),
  black: lin(0x1b1b1b),
  yellow: lin(0xf0b90f),
  shotcrete: lin(0x77736b),
  basalt: lin(0x3a3632),
  ring: lin(0xb9b3a5),
};

/** Accumulates triangles with per-vertex colour; normals are computed at the end (flat-ish via unshared quads). */
class Builder {
  pos: number[] = [];
  col: number[] = [];

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, ca: RGB, cb: RGB = ca) {
    // a-b along the bottom edge, d-c along the top edge.
    this.tri(a, b, c, ca, ca, cb);
    this.tri(a, c, d, ca, cb, cb);
  }

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ca: RGB, cb: RGB, cc: RGB) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.col.push(...ca, ...cb, ...cc);
  }

  /** Oriented box: centre, half extents along (right, up, forward) for heading h. */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, h: number, color: RGB) {
    const c = Math.cos(h);
    const s = Math.sin(h);
    const p = (x: number, y: number, z: number) =>
      new THREE.Vector3(cx + c * x + s * z, cy + y, cz - s * x + c * z);
    const v = [
      p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz),
      p(-hx, hy, -hz), p(hx, hy, -hz), p(hx, hy, hz), p(-hx, hy, hz),
    ];
    const faces = [
      [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7], [3, 2, 1, 0],
    ];
    for (const [a, b, cc, d] of faces) this.quad(v[a], v[b], v[cc], v[d], color);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** Point on the road at sample k, lateral offset lat (+ left), height offset dy. */
function at(r: Road, k: number, lat: number, dy: number, out = new THREE.Vector3()): THREE.Vector3 {
  const h = r.h[k];
  return out.set(r.x[k] + Math.cos(h) * lat, r.y[k] + dy, r.z[k] - Math.sin(h) * lat);
}

/** Sweeps a 2D profile polyline (lateral, height) along samples a..b; colour per profile edge. */
function sweep(b: Builder, r: Road, a: number, z: number, profile: [number, number][], colors: RGB[] | ((k: number, e: number) => RGB)) {
  for (let k = a; k < z; k++) {
    for (let e = 0; e < profile.length - 1; e++) {
      const [l0, y0] = profile[e];
      const [l1, y1] = profile[e + 1];
      const c = typeof colors === "function" ? colors(k, e) : colors[Math.min(e, colors.length - 1)];
      b.quad(at(r, k, l0, y0), at(r, k + 1, l0, y0), at(r, k + 1, l1, y1), at(r, k, l1, y1), c);
    }
  }
}

function runs(r: Road, kind: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < r.n; i++) {
    if (r.struct[i] !== kind) continue;
    let j = i;
    while (j + 1 < r.n && r.struct[j + 1] === kind) j++;
    if (j > i) out.push([i, j]);
    i = j;
  }
  return out;
}

function tunnelProfile(half: number, segs = 14): [number, number][] {
  const pts: [number, number][] = [[-half, -0.3], [-half, WALL_H]];
  const ry = TUNNEL_HEIGHT - WALL_H;
  for (let s = 1; s < segs; s++) {
    const a = Math.PI - (s / segs) * Math.PI;
    pts.push([Math.cos(a) * half, WALL_H + Math.sin(a) * ry]);
  }
  pts.push([half, WALL_H], [half, -0.3]);
  return pts;
}

/** Bridges (deck, railings, piers, abutments) and tunnels (lined bore, lamps, portal headwalls). */
export class StructureView {
  readonly group = new THREE.Group();
  private concrete: THREE.MeshStandardMaterial;
  private lining: THREE.MeshStandardMaterial;
  private lamp: THREE.MeshStandardMaterial;
  private disposables: { dispose(): void }[] = [];

  constructor(net: RoadNet, terrain: Terrain, shadows: boolean) {
    this.concrete = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    // Inside the hill the sky's image lighting barely reaches.
    this.lining = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.15 });
    this.lamp = new THREE.MeshStandardMaterial({ color: 0x2a2015, emissive: 0xffb04a, emissiveIntensity: 5 });
    this.disposables.push(this.concrete, this.lining, this.lamp);
    for (const r of net.roads) {
      for (const [a, z] of runs(r, STRUCT_BRIDGE)) this.add(this.bridge(r, a, z), shadows);
      for (const [a, z] of runs(r, STRUCT_TUNNEL)) {
        const [tube, lamps] = this.tunnel(r, a, z);
        this.add(tube, shadows, this.lining);
        this.add(lamps, false, this.lamp);
      }
    }
    for (const p of terrain.portals) this.add(this.portal(p, terrain), shadows);
  }

  private add(g: THREE.BufferGeometry | null, shadows: boolean, mat: THREE.Material = this.concrete) {
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadows;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    this.group.add(m);
    this.disposables.push(g);
  }

  private bridge(r: Road, a: number, z: number): THREE.BufferGeometry | null {
    const b = new Builder();
    const rail = bridgeHalfWidth(r);
    const edge = rail + 0.35;
    const drop = 0.06 * r.spec.shoulder;
    // Deck slab under the ribbon: fascia, soffit, fascia.
    sweep(b, r, a, z, [[-edge, -drop], [-edge, -DECK_DEPTH], [edge, -DECK_DEPTH], [edge, -drop]], [COL.stained, COL.concrete, COL.stained]);
    // Kerbs painted black and yellow in alternate 4 m bays, then white railings.
    for (const side of [1, -1]) {
      const kerb: [number, number][] = [[side * (rail - 0.2), -drop], [side * (rail - 0.2), 0.28], [side * edge, 0.28], [side * edge, -drop]];
      sweep(b, r, a, z, kerb, (k) => (k % 2 === 0 ? COL.yellow : COL.black));
      const top: [number, number][] = [[side * (rail - 0.05), 0.95], [side * (rail - 0.05), 1.12], [side * (rail + 0.25), 1.12], [side * (rail + 0.25), 0.95], [side * (rail - 0.05), 0.95]];
      sweep(b, r, a, z, top, [COL.white]);
      // A post every 2 m.
      for (let k = a; k <= z; k++) {
        const p = at(r, k, side * (rail + 0.1), 0.62);
        b.box(p.x, p.y, p.z, 0.13, 0.34, 0.13, r.h[k], COL.white);
        if (k === z) continue;
        const q = at(r, k + 1, side * (rail + 0.1), 0.62).lerp(p, 0.5);
        b.box(q.x, q.y, q.z, 0.13, 0.34, 0.13, r.h[k], COL.white);
      }
    }
    // Piers every ~20 m wherever the valley falls away, plus abutments at both ends.
    const half = edge * 0.7;
    for (let k = a + 3; k <= z - 3; k += 5) {
      const ground = Math.min(rawHeight(r.x[k], r.z[k]), r.y[k] - DECK_DEPTH);
      const top = r.y[k] - DECK_DEPTH;
      if (top - ground < 1) continue;
      const h = top - ground + 2;
      b.box(r.x[k], top - h / 2, r.z[k], half, h / 2, 0.75, r.h[k], COL.concrete);
      b.box(r.x[k], top - 0.35, r.z[k], edge, 0.35, 1.0, r.h[k], COL.stained);
    }
    for (const [k, dir] of [[a, 1], [z, -1]] as const) {
      const fwd = Math.min(r.n - 1, Math.max(0, k + dir));
      const ground = Math.min(rawHeight(r.x[fwd], r.z[fwd]), rawHeight(r.x[k], r.z[k]), r.y[k] - DECK_DEPTH);
      const h = r.y[k] - ground + 2;
      const p = at(r, k, 0, 0);
      const f = Math.sin(r.h[k]) * dir * 1.6;
      const g = Math.cos(r.h[k]) * dir * 1.6;
      b.box(p.x + f, r.y[k] - 0.1 - h / 2, p.z + g, edge + 0.4, h / 2, 1.8, r.h[k], COL.stained);
    }
    return b.build();
  }

  private tunnel(r: Road, a: number, z: number): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
    const b = new Builder();
    const half = tunnelHalfWidth(r);
    const prof = tunnelProfile(half);
    // Shotcrete lining, grimier low down and darker toward the middle where daylight never reaches.
    sweep(b, r, a, z, prof, (k, e) => {
      const shade = tunnelShade(r, k);
      const base = e === 0 || e === prof.length - 2 ? COL.stained : COL.shotcrete;
      return [base[0] * shade, base[1] * shade, base[2] * shade];
    });
    // Raised walkways along both walls.
    for (const side of [1, -1]) {
      sweep(b, r, a, z, [[side * (half - 0.9), -0.05], [side * (half - 0.9), 0.3], [side * half, 0.3]], (k) => {
        const s = tunnelShade(r, k);
        return [COL.concrete[0] * s, COL.concrete[1] * s, COL.concrete[2] * s];
      });
    }
    const lamps = new Builder();
    const ly = WALL_H + (TUNNEL_HEIGHT - WALL_H) * Math.sin(Math.acos(0.55)) - 0.12;
    for (let k = a + 1; k < z; k += LAMP_EVERY) {
      for (const side of [1, -1]) {
        const p = at(r, k, side * half * 0.55, ly);
        lamps.box(p.x, p.y, p.z, 0.22, 0.06, 0.45, r.h[k], [1, 1, 1]);
      }
    }
    return [b.build(), lamps.build()];
  }

  /** Basalt headwall following the hill's silhouette, with a concrete arch ring, covering the hillside hole at the mouth. */
  private portal(p: Portal, terrain: Terrain): THREE.BufferGeometry | null {
    const half = p.half;
    const W = half + 5;
    const H = PORTAL_SHELF + 1.6;
    const ry = TUNNEL_HEIGHT - WALL_H;
    const archPath = (path: THREE.Path, grow: number) => {
      path.moveTo(-half - grow, -0.4);
      path.lineTo(-half - grow, WALL_H);
      path.absellipse(0, WALL_H, half + grow, ry + grow, Math.PI, 0, true);
      path.lineTo(half + grow, -0.4);
      path.lineTo(-half - grow, -0.4);
    };
    // Shape space after rotation: x → (cos h, −sin h), y up, z → into the hill (sin h, cos h).
    const fx = Math.sin(p.h);
    const fz = Math.cos(p.h);
    const top = (x: number) => {
      // Rock just behind the face; over the bore the wall always rises past the vault.
      const wx = p.x + fx * 3 + fz * x;
      const wz = p.z + fz * 3 - fx * x;
      const ground = terrain.height(wx, wz) - p.y + 0.4;
      const min = Math.abs(x) <= half + 1.5 ? TUNNEL_HEIGHT + 1.4 : 0.6;
      return Math.max(min, Math.min(H, ground));
    };
    const wall = new THREE.Shape();
    wall.moveTo(-W, -0.4);
    wall.lineTo(W, -0.4);
    for (let x = W; x >= -W; x -= 1) wall.lineTo(x, top(x));
    wall.lineTo(-W, -0.4);
    const hole = new THREE.Path();
    archPath(hole, 0.9);
    wall.holes.push(hole);
    const ring = new THREE.Shape();
    archPath(ring, 0.9);
    const ringHole = new THREE.Path();
    archPath(ringHole, 0);
    ring.holes.push(ringHole);

    const out = new Builder();
    const place = (geo: THREE.BufferGeometry, along: number, color: RGB) => {
      // Shape space: x across (toward the road's left when looking into the hill is -x), y up, z along the extrusion.
      const m = new THREE.Matrix4().makeRotationY(p.h).setPosition(p.x + Math.sin(p.h) * along, p.y, p.z + Math.cos(p.h) * along);
      geo.applyMatrix4(m);
      const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
      const pos = nonIndexed.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        out.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        out.col.push(...color);
      }
      geo.dispose();
      if (nonIndexed !== geo) nonIndexed.dispose();
    };
    place(new THREE.ExtrudeGeometry(wall, { depth: 1.6, bevelEnabled: false, curveSegments: 10 }), -1.2, COL.basalt);
    place(new THREE.ExtrudeGeometry(ring, { depth: 0.5, bevelEnabled: false, curveSegments: 10 }), -1.45, COL.ring);
    // Apron filling the ground hole in front of the mouth.
    out.box(p.x - fx * 4.5, p.y - 0.62, p.z - fz * 4.5, half + 2.5, 0.55, 4.5, p.h, COL.stained);
    return out.build();
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
