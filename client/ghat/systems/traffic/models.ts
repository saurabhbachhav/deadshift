import * as THREE from "three";
import { box, mergeAll, tint } from "../../vehicle/model/common";
import type { VehicleKind } from "./sim";

/** Three parts per vehicle: body paint (tinted per instance), fixed trim, and lamps. Local +z forward, y up from the road. */
export interface VehicleParts {
  paint: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  lamps: THREE.BufferGeometry;
}

const WHITE = 0xffffff;
const GLASS = 0x1d2a33;
const TYRE = 0x1b1b1b;
const CHROME = 0x9aa0a6;
const HEAD = 0xfff2c8;
const TAIL = 0xff2a1a;

function wheel(x: number, z: number, r: number, w: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, w, 10).rotateZ(Math.PI / 2);
  g.translate(x, r, z);
  return tint(g, TYRE);
}

function wheels(halfTrack: number, zs: number[], r: number, w = 0.24) {
  return zs.flatMap((z) => [wheel(halfTrack, z, r, w), wheel(-halfTrack, z, r, w)]);
}

function lampPair(halfX: number, y: number, z: number, w: number, h: number, color: number) {
  return [tint(box(w, h, 0.06, halfX, y, z), color), tint(box(w, h, 0.06, -halfX, y, z), color)];
}

function car(): VehicleParts {
  const paint = mergeAll([
    tint(box(1.66, 0.62, 3.8, 0, 0.62, 0), WHITE),
    tint(box(1.5, 0.08, 1.9, 0, 1.55, -0.25), WHITE),
    tint(box(0.08, 0.6, 1.9, 0.72, 1.22, -0.25), WHITE),
    tint(box(0.08, 0.6, 1.9, -0.72, 1.22, -0.25), WHITE),
  ]);
  const trim = mergeAll([
    tint(box(1.4, 0.58, 1.8, 0, 1.22, -0.25), GLASS),
    tint(box(1.7, 0.18, 0.12, 0, 0.42, 1.9), CHROME),
    tint(box(1.7, 0.18, 0.12, 0, 0.42, -1.9), CHROME),
    ...wheels(0.72, [1.2, -1.2], 0.31),
  ]);
  const lamps = mergeAll([...lampPair(0.6, 0.75, 1.91, 0.3, 0.14, HEAD), ...lampPair(0.65, 0.8, -1.91, 0.25, 0.14, TAIL)]);
  return { paint, trim, lamps };
}

/** Tata-style goods truck: painted cab, wooden body, tarpaulin. */
function truck(): VehicleParts {
  const paint = mergeAll([
    tint(box(2.2, 1.5, 1.7, 0, 1.75, 2.75), WHITE),
    tint(box(2.25, 0.3, 0.2, 0, 1.0, 3.62), WHITE),
  ]);
  const trim = mergeAll([
    tint(box(2.0, 0.6, 0.06, 0, 2.15, 3.61), GLASS),
    tint(box(0.06, 0.5, 0.9, 1.11, 2.1, 3.0), GLASS),
    tint(box(0.06, 0.5, 0.9, -1.11, 2.1, 3.0), GLASS),
    tint(box(2.3, 0.25, 7.2, 0, 0.85, 0), 0x2b2b2b),
    tint(box(2.35, 1.2, 5.2, 0, 1.6, -0.95), 0x8a5a2b),
    tint(box(2.4, 0.55, 5.25, 0, 2.45, -0.95), 0x2f5d8a),
    tint(box(2.36, 0.08, 5.22, 0, 1.25, -0.95), 0xd8b23a),
    ...wheels(0.95, [2.6, -1.4, -2.5], 0.5, 0.32),
  ]);
  const lamps = mergeAll([...lampPair(0.85, 1.15, 3.66, 0.32, 0.2, HEAD), ...lampPair(1.0, 1.05, -3.58, 0.2, 0.16, TAIL)]);
  return { paint, trim, lamps };
}

/** Bajaj-style auto rickshaw: green tub, black canopy, yellow trim. */
function auto(): VehicleParts {
  const paint = mergeAll([
    tint(box(1.3, 0.65, 1.7, 0, 0.62, -0.25), WHITE),
    tint(box(0.95, 0.75, 0.6, 0, 0.75, 0.85), WHITE),
  ]);
  const trim = mergeAll([
    tint(box(1.36, 0.12, 2.3, 0, 1.78, -0.05), 0x161616),
    tint(box(0.06, 0.85, 0.06, 0.62, 1.3, 0.75), 0x161616),
    tint(box(0.06, 0.85, 0.06, -0.62, 1.3, 0.75), 0x161616),
    tint(box(1.34, 0.9, 0.06, 0, 1.3, -1.1), 0x161616),
    tint(box(1.0, 0.55, 0.05, 0, 1.35, 0.9), GLASS),
    tint(box(1.32, 0.08, 1.72, 0, 0.96, -0.25), 0xf2c21b),
    wheel(0, 1.05, 0.22, 0.14),
    ...wheels(0.58, [-0.75], 0.22, 0.14),
  ]);
  const lamps = mergeAll([tint(box(0.22, 0.14, 0.06, 0, 1.05, 1.17), HEAD), ...lampPair(0.5, 0.65, -1.12, 0.14, 0.1, TAIL)]);
  return { paint, trim, lamps };
}

/** Boxy Mahindra-style jeep. */
function jeep(): VehicleParts {
  const paint = mergeAll([
    tint(box(1.76, 0.8, 4.2, 0, 0.85, 0), WHITE),
    tint(box(1.7, 0.08, 2.5, 0, 1.97, -0.5), WHITE),
    tint(box(0.08, 0.72, 2.5, 0.83, 1.6, -0.5), WHITE),
    tint(box(0.08, 0.72, 2.5, -0.83, 1.6, -0.5), WHITE),
  ]);
  const trim = mergeAll([
    tint(box(1.6, 0.66, 2.45, 0, 1.6, -0.5), GLASS),
    tint(box(1.8, 0.22, 0.14, 0, 0.55, 2.1), 0x2a2a2a),
    tint(box(1.8, 0.22, 0.14, 0, 0.55, -2.1), 0x2a2a2a),
    tint(box(0.5, 0.5, 0.2, 0, 1.2, -2.2), 0x2a2a2a),
    ...wheels(0.8, [1.35, -1.35], 0.38, 0.28),
  ]);
  const lamps = mergeAll([...lampPair(0.62, 1.0, 2.11, 0.26, 0.2, HEAD), ...lampPair(0.75, 1.0, -2.11, 0.16, 0.22, TAIL)]);
  return { paint, trim, lamps };
}

export function vehicleParts(kind: VehicleKind): VehicleParts {
  switch (kind) {
    case "car":
      return car();
    case "truck":
      return truck();
    case "auto":
      return auto();
    default:
      return jeep();
  }
}
