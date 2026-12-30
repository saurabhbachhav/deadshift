import * as THREE from "three";
import { BUS_DIMS, canvasTexture, makeCanvas } from "./common";

/** Lathe profile (radius, axial), inner face → tread → outer face; outer face is local +x after rotation. */
const PROFILE: [number, number][] = [
  [0.0, -0.03], [0.2, -0.03], [0.285, -0.075],
  [0.3, -0.11], [0.36, -0.13], [0.43, -0.13], [0.48, -0.112],
  [0.5, -0.09], [0.505, -0.05], [0.505, 0.05], [0.5, 0.09],
  [0.48, 0.112], [0.43, 0.13], [0.36, 0.13], [0.3, 0.11],
  [0.285, 0.075], [0.275, 0.05], [0.25, 0.035],
  [0.13, 0.03],
  [0.1, 0.045], [0.07, 0.07], [0.0, 0.075],
];
const SEGS = PROFILE.length - 1;
const DUAL_OFFSET = 0.145;
const NUTS_PER_WHEEL = 8;
const NUT_RADIUS = 0.16;

function wheelTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 256;
  const { canvas, ctx } = makeCanvas(W, H);
  const rowOf = (j: number) => (1 - j / SEGS) * H;
  const band = (j0: number, j1: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, rowOf(j1), W, rowOf(j0) - rowOf(j1));
  };
  band(0, 2, "#3a3a3a");
  band(2, 6, "#161616");
  band(6, 10, "#1d1d1d");
  band(10, 14, "#181818");
  band(14, 17, "#d8d8d4");
  band(17, 18, "#e9e7e0");
  band(18, 21, "#b3201c");

  // Tread blocks.
  ctx.fillStyle = "#0b0b0b";
  for (let i = 0; i < 48; i++) {
    const x = (i / 48) * W;
    ctx.fillRect(x, rowOf(9), 2, rowOf(7) - rowOf(9));
    ctx.fillRect(x + 2.5, rowOf(8.55), 2.5, rowOf(8.45) - rowOf(8.55) + 1);
  }
  // Sidewall lettering (makes rotation readable).
  ctx.fillStyle = "#5a5a5a";
  ctx.font = `700 ${Math.round(rowOf(11.4) - rowOf(12.6))}px Arial, sans-serif`;
  ctx.textBaseline = "middle";
  for (let k = 0; k < 2; k++) ctx.fillText("GHAT RADIAL 10.00R20", k * (W / 2) + 6, rowOf(12), W / 2 - 12);
  // Hand holes in the disc, between the wheel nuts.
  ctx.fillStyle = "#2b2b2b";
  const y0 = rowOf(18);
  const y1 = rowOf(17);
  for (let k = 0; k < 8; k++) {
    ctx.beginPath();
    ctx.ellipse(((k + 0.5) / 8) * W, (y0 + y1) / 2, 6, (y1 - y0) * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvasTexture(canvas);
}

export class Wheels {
  readonly tyres: THREE.InstancedMesh;
  readonly nuts: THREE.InstancedMesh;
  private readonly nutLocal: THREE.Matrix4[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly t = new THREE.Matrix4();
  private readonly tmp = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(nutMaterial: THREE.Material) {
    const lathe = new THREE.LatheGeometry(
      PROFILE.map(([r, a]) => new THREE.Vector2(r, a)),
      28,
    );
    lathe.rotateZ(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map: wheelTexture(), roughness: 0.82, metalness: 0.05 });
    this.tyres = new THREE.InstancedMesh(lathe, mat, 6);
    this.tyres.name = "bus-wheels";
    this.tyres.frustumCulled = false;

    const nut = new THREE.CylinderGeometry(0.022, 0.022, 0.045, 6);
    nut.rotateZ(-Math.PI / 2);
    this.nuts = new THREE.InstancedMesh(nut, nutMaterial, 4 * NUTS_PER_WHEEL);
    this.nuts.name = "bus-wheel-nuts";
    this.nuts.frustumCulled = false;
    for (let j = 0; j < NUTS_PER_WHEEL; j++) {
      const a = (j / NUTS_PER_WHEEL) * Math.PI * 2;
      this.nutLocal.push(new THREE.Matrix4().makeTranslation(0.05, Math.cos(a) * NUT_RADIUS, Math.sin(a) * NUT_RADIUS));
    }
    const R = BUS_DIMS.wheelRadius;
    this.update([R, R, R, R], [0, 0, 0, 0], 0);
  }

  /** Wheel index: 0 FL(+x), 1 FR(-x), 2 RL(+x), 3 RR(-x). */
  update(wheelY: readonly number[], spin: readonly number[], steer: number): void {
    let ti = 0;
    let ni = 0;
    for (let k = 0; k < 4; k++) {
      const left = k % 2 === 0;
      const front = k < 2;
      const half = (front ? BUS_DIMS.trackFront : BUS_DIMS.trackRear) / 2;
      this.p.set(left ? half : -half, wheelY[k] ?? BUS_DIMS.wheelRadius, front ? BUS_DIMS.frontAxleZ : BUS_DIMS.rearAxleZ);
      // Right-side wheels are yawed 180° so their hub faces outward; spin is negated to keep world rotation.
      this.e.set((spin[k] ?? 0) * (left ? 1 : -1), (front ? steer : 0) + (left ? 0 : Math.PI), 0, "YXZ");
      this.q.setFromEuler(this.e);
      this.m.compose(this.p, this.q, this.one);
      if (front) {
        this.tyres.setMatrixAt(ti++, this.m);
      } else {
        this.tyres.setMatrixAt(ti++, this.tmp.multiplyMatrices(this.m, this.t.makeTranslation(-DUAL_OFFSET, 0, 0)));
        this.m.multiply(this.t.makeTranslation(DUAL_OFFSET, 0, 0));
        this.tyres.setMatrixAt(ti++, this.m);
      }
      for (const local of this.nutLocal) this.nuts.setMatrixAt(ni++, this.tmp.multiplyMatrices(this.m, local));
    }
    this.tyres.instanceMatrix.needsUpdate = true;
    this.nuts.instanceMatrix.needsUpdate = true;
  }

  setShadows(on: boolean): void {
    this.tyres.castShadow = on;
  }
}
