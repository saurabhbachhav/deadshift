import * as THREE from "three";
import { TILES, type TileName } from "./atlas";

export const VCOL = 0;
export const METAL = 1;
export const ATLAS = 2;
export type Layer = typeof VCOL | typeof METAL | typeof ATLAS;
export type Paint = number | THREE.Color;
export type Vec3 = readonly [number, number, number];

export class LayerBuffer {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly uvs: number[] = [];

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  toGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    if (this.colors.length) geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    if (this.uvs.length) geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

const templates = new Map<string, THREE.BufferGeometry>();

/** Unit primitives shared by every batch; never disposed. */
function template(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geometry = templates.get(key);
  if (!geometry) {
    const made = make();
    geometry = made.index ? made.toNonIndexed() : made;
    if (geometry !== made) made.dispose();
    templates.set(key, geometry);
  }
  return geometry;
}

function prismGeometry(): THREE.BufferGeometry {
  const l0 = [-0.5, 0, -0.5], l1 = [-0.5, 0, 0.5], l2 = [-0.5, 1, 0];
  const r0 = [0.5, 0, -0.5], r1 = [0.5, 0, 0.5], r2 = [0.5, 1, 0];
  const corners = [l0, l1, l2, r0, r2, r1, l0, r0, r1, l0, r1, l1, l1, r1, r2, l1, r2, l2, l0, l2, r2, l0, r2, r0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.computeVertexNormals();
  return geometry;
}

const boxGeometry = (): THREE.BufferGeometry => template("box", () => new THREE.BoxGeometry(1, 1, 1));
const quadGeometry = (): THREE.BufferGeometry => template("quad", () => new THREE.PlaneGeometry(1, 1));
const ballGeometry = (): THREE.BufferGeometry => template("ball", () => new THREE.IcosahedronGeometry(1, 1));
const wedgeGeometry = (): THREE.BufferGeometry => template("prism", prismGeometry);
const cylinderGeometry = (segments: number, topRatio: number): THREE.BufferGeometry => {
  const ratio = Math.round(topRatio * 100) / 100;
  return template(`cyl:${segments}:${ratio}`, () => new THREE.CylinderGeometry(ratio, 1, 1, segments).translate(0, 0.5, 0));
};

const linearColors = new Map<number, THREE.Color>();

export function toColor(paint: Paint): THREE.Color {
  if (typeof paint !== "number") return paint;
  let color = linearColors.get(paint);
  if (!color) {
    color = new THREE.Color(paint);
    linearColors.set(paint, color);
  }
  return color;
}

export const shade = (paint: Paint, factor: number): THREE.Color => toColor(paint).clone().multiplyScalar(factor);

const _local = new THREE.Matrix4();
const _world = new THREE.Matrix4();
const _normalMatrix = new THREE.Matrix3();
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, "YXZ");
const _vertex = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Appends transformed primitives straight into per-material vertex buffers. Euler order is YXZ: yaw, then tilt. */
export class Builder {
  readonly layers = [new LayerBuffer(), new LayerBuffer(), new LayerBuffer()];
  rand: () => number = () => 0.5;
  /** Offset to the pole this one's wires run to, in the local frame. */
  wire: Vec3 | null = null;
  /** Atlas tile lettered on this placement's board. */
  label: TileName | null = null;
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  begin(base: THREE.Matrix4, rand: () => number): void {
    this.stack = [base.clone()];
    this.rand = rand;
  }

  push(x: number, y: number, z: number, ry = 0, rx = 0): void {
    _local.compose(_position.set(x, y, z), _quaternion.setFromEuler(_euler.set(rx, ry, 0)), _scale.set(1, 1, 1));
    this.stack.push(this.top().clone().multiply(_local));
  }

  /** Right-handed basis: local x/y/z map to ax/ay/az. */
  pushBasis(x: number, y: number, z: number, ax: Vec3, ay: Vec3, az: Vec3): void {
    _local.makeBasis(new THREE.Vector3(...ax), new THREE.Vector3(...ay), new THREE.Vector3(...az)).setPosition(x, y, z);
    this.stack.push(this.top().clone().multiply(_local));
  }

  pop(): void {
    this.stack.pop();
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.rand() * items.length)];
  }

  chance(probability: number): boolean {
    return this.rand() < probability;
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.rand();
  }

  color(hex: number, jitter: number): THREE.Color {
    return shade(hex, 1 + (this.rand() - 0.5) * jitter);
  }

  box(layer: Layer, paint: Paint, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
    _local.compose(_position.set(x, y, z), _quaternion.setFromEuler(_euler.set(rx, ry, rz)), _scale.set(w, h, d));
    this.add(layer, boxGeometry(), _local, paint);
  }

  /** Axis-aligned box from min/max; bottomShade darkens the lower vertices (monsoon grime). */
  block(layer: Layer, paint: Paint, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, bottomShade = 1): void {
    _local.compose(_position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), _quaternion.identity(), _scale.set(x1 - x0, y1 - y0, z1 - z0));
    this.add(layer, boxGeometry(), _local, paint, undefined, bottomShade);
  }

  cyl(layer: Layer, paint: Paint, r: number, x: number, y0: number, y1: number, z: number, segments = 8, topRatio = 1, ry = 0): void {
    _local.compose(_position.set(x, y0, z), _quaternion.setFromEuler(_euler.set(0, ry, 0)), _scale.set(r, y1 - y0, r));
    this.add(layer, cylinderGeometry(segments, topRatio), _local, paint);
  }

  rod(layer: Layer, paint: Paint, from: Vec3, to: Vec3, r: number, segments = 6, topRatio = 1): void {
    const direction = new THREE.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const length = direction.length();
    _local.compose(_position.set(...from), _quaternion.setFromUnitVectors(_up, direction.normalize()), _scale.set(r, length, r));
    this.add(layer, cylinderGeometry(segments, topRatio), _local, paint);
  }

  ball(layer: Layer, paint: Paint, r: number, x: number, y: number, z: number, squashY = 1): void {
    _local.compose(_position.set(x, y, z), _quaternion.identity(), _scale.set(r, r * squashY, r));
    this.add(layer, ballGeometry(), _local, paint);
  }

  /** Triangular prism with its ridge along x (or along z when alongZ). */
  prism(layer: Layer, paint: Paint, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, alongZ = false): void {
    _position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
    if (alongZ) _local.compose(_position, _quaternion.setFromAxisAngle(_up, Math.PI / 2), _scale.set(z1 - z0, y1 - y0, x1 - x0));
    else _local.compose(_position, _quaternion.identity(), _scale.set(x1 - x0, y1 - y0, z1 - z0));
    this.add(layer, wedgeGeometry(), _local, paint);
  }

  /** Triangular pennant: base along local y at (x, y, z), apex pointing +x after yaw ry. */
  pennant(paint: Paint, x: number, y: number, z: number, length: number, height: number, ry = 0): void {
    _local.compose(_position.set(x, y, z), _quaternion.setFromEuler(_euler.set(Math.PI / 2, ry, -Math.PI / 2)), _scale.set(0.02, length, height));
    this.add(VCOL, wedgeGeometry(), _local, paint);
  }

  /** Atlas quad facing local +z after yaw ry and tilt rx. */
  quad(tile: TileName, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0): void {
    _local.compose(_position.set(x, y, z), _quaternion.setFromEuler(_euler.set(rx, ry, 0)), _scale.set(w, h, 1));
    this.add(ATLAS, quadGeometry(), _local, null, tile);
  }

  /** Corrugated sheet in the local xz plane (normal +y), ribs along z from 0 to length, centred across x. */
  corrugated(layer: Layer, paint: Paint, width: number, length: number): void {
    const faces = Math.max(2, Math.round(width / 0.1));
    const step = width / faces;
    const amplitude = 0.035;
    const positions: number[] = [];
    const normals: number[] = [];
    const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, normal: Vec3): void => {
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (let i = 0; i < 6; i++) normals.push(...normal);
    };
    for (let k = 0; k < faces; k++) {
      const xa = -width / 2 + k * step;
      const xb = xa + step;
      const ya = (k % 2) * amplitude;
      const yb = ((k + 1) % 2) * amplitude;
      const len = Math.hypot(step, yb - ya);
      quad([xa, ya, 0], [xa, ya, length], [xb, yb, length], [xb, yb, 0], [-(yb - ya) / len, step / len, 0]);
    }
    const hw = width / 2;
    quad([-hw, -0.004, 0], [hw, -0.004, 0], [hw, -0.004, length], [-hw, -0.004, length], [0, -1, 0]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    this.add(layer, geometry, _local.identity(), paint);
    geometry.dispose();
  }

  private top(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1];
  }

  private add(layer: Layer, geometry: THREE.BufferGeometry, local: THREE.Matrix4, paint: Paint | null, tile?: TileName, bottomShade = 1): void {
    _world.multiplyMatrices(this.top(), local);
    _normalMatrix.getNormalMatrix(_world);
    const buffer = this.layers[layer];
    const positions = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const uvs = geometry.getAttribute("uv");
    const color = paint === null ? null : toColor(paint);
    const rect = tile ? TILES[tile] : null;
    for (let i = 0; i < positions.count; i++) {
      _vertex.fromBufferAttribute(positions, i).applyMatrix4(_world);
      buffer.positions.push(_vertex.x, _vertex.y, _vertex.z);
      _vertex.fromBufferAttribute(normals, i).applyMatrix3(_normalMatrix).normalize();
      buffer.normals.push(_vertex.x, _vertex.y, _vertex.z);
      if (color) {
        const k = positions.getY(i) < 0 ? bottomShade : 1;
        buffer.colors.push(color.r * k, color.g * k, color.b * k);
      }
      if (rect) buffer.uvs.push(rect.u0 + uvs.getX(i) * (rect.u1 - rect.u0), rect.v0 + uvs.getY(i) * (rect.v1 - rect.v0));
    }
  }
}
