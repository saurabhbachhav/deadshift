import * as THREE from "three";
import {
  DEVANAGARI_FONT,
  FLOOR_Y,
  FRONT_Z,
  REAR_Z,
  type SharedMaterials,
  box,
  canvasTexture,
  makeCanvas,
  mergeAll,
  rod,
  tint,
  v3,
} from "./common";

export interface GaugeInput {
  speedKmh: number;
  rpm: number;
  fuel: number;
  gear: string;
  lights: boolean;
  leftArrow: boolean;
  rightArrow: boolean;
  night: number;
}

const PANEL_LOW = "#7fa89c";
const PANEL_HIGH = "#e7e2d0";
const FLOOR = "#3b3f3b";
const DASH = "#262626";
const SEAT = "#7a1a24";
const SEAT_DARK = "#4a0f16";
const STEEL = "#9a9a96";
const WOOD = "#5b3418";
const BRASS = "#c9a227";

const IW = 1.18; // inner half-width
const ROW_Z0 = 3.5;
const ROW_PITCH = 0.88;
const ROWS = 10;

function shellGeometry(): THREE.BufferGeometry {
  const zMid = (FRONT_Z - 0.15 + REAR_Z + 0.12) / 2;
  const len = FRONT_Z - 0.15 - (REAR_Z + 0.12);
  const rz = REAR_Z + 0.12;
  const parts: THREE.BufferGeometry[] = [
    tint(box(IW * 2, 0.04, len, 0, FLOOR_Y - 0.02, zMid), FLOOR),
    // Lower side panels (left one split around the door well).
    tint(box(0.02, 0.66, 4.15 - rz, IW, FLOOR_Y + 0.33, (4.15 + rz) / 2), PANEL_LOW),
    tint(box(0.02, 0.66, 0.3, IW, FLOOR_Y + 0.33, 5.3), PANEL_LOW),
    tint(box(0.02, 0.66, len, -IW, FLOOR_Y + 0.33, zMid), PANEL_LOW),
    // Upper panels, ceiling, parcel shelves.
    tint(box(0.02, 0.3, len, IW, 2.77, zMid), PANEL_HIGH),
    tint(box(0.02, 0.3, len, -IW, 2.77, zMid), PANEL_HIGH),
    tint(box(IW * 2, 0.03, len, 0, 2.935, zMid), PANEL_HIGH),
    tint(box(0.26, 0.02, 8.9, IW - 0.13, 2.56, -0.85), STEEL),
    tint(box(0.26, 0.02, 8.9, -IW + 0.13, 2.56, -0.85), STEEL),
    // Rear wall around the rear window.
    tint(box(IW * 2, 0.73, 0.02, 0, FLOOR_Y + 0.365, rz), PANEL_LOW),
    tint(box(IW * 2, 0.37, 0.02, 0, 2.74, rz), PANEL_HIGH),
    tint(box(0.46, 0.7, 0.02, 0.95, 2.2, rz), PANEL_HIGH),
    tint(box(0.46, 0.7, 0.02, -0.95, 2.2, rz), PANEL_HIGH),
    // Front: header above the windscreen, dashboards, engine hood.
    tint(box(IW * 2, 0.22, 0.04, 0, 2.82, FRONT_Z - 0.2), PANEL_HIGH),
    tint(box(1.03, 0.7, 0.3, -0.665, FLOOR_Y + 0.35, 5.37), DASH),
    tint(box(1.03, 0.05, 0.42, -0.665, FLOOR_Y + 0.72, 5.3), DASH),
    tint(box(1.05, 0.56, 0.25, 0.375, FLOOR_Y + 0.28, 5.4), DASH),
    tint(box(0.7, 0.38, 1.0, 0.15, FLOOR_Y + 0.19, 4.75), "#4a2a18"),
    // Driver partition, platform and seat.
    tint(box(0.95, 0.9, 0.03, -0.7, FLOOR_Y + 0.45, 4.02), PANEL_LOW),
    tint(box(0.6, 0.2, 0.6, -0.62, FLOOR_Y + 0.1, 4.62), DASH),
    tint(box(0.5, 0.12, 0.48, -0.62, 1.58, 4.62), "#23345c"),
    tint(box(0.5, 0.66, 0.09, -0.62, 1.97, 4.36, -0.12), "#23345c"),
    // Steering column and gear lever.
    tint(rod(v3(-0.62, 1.6, 5.34), v3(-0.62, 1.95, 5.1), 0.035), "#1a1a1a"),
    tint(rod(v3(-0.24, FLOOR_Y, 4.95), v3(-0.3, 1.82, 4.74), 0.014), "#2a2a2a"),
    tint(new THREE.SphereGeometry(0.035, 10, 8).translate(-0.3, 1.84, 4.74), "#111"),
    // Shrine shelf with brass lamp.
    tint(box(0.32, 0.04, 0.12, 0.25, 1.7, 5.4), WOOD),
    tint(new THREE.CylinderGeometry(0.03, 0.018, 0.03, 10).translate(0.07, 1.735, 5.38), BRASS),
  ];
  return mergeAll(parts);
}

function seatGeometry(): THREE.BufferGeometry {
  return mergeAll([
    tint(box(1, 0.1, 0.44, 0, 0.43, 0), SEAT),
    tint(box(1, 0.56, 0.07, 0, 0.76, -0.21, -0.12), SEAT),
    tint(box(1, 0.05, 0.08, 0, 1.05, -0.245), SEAT_DARK),
    tint(rod(v3(-0.5, 1.1, -0.22), v3(0.5, 1.1, -0.22), 0.013), STEEL),
    tint(box(0.04, 0.38, 0.04, 0.44, 0.19, 0.05), "#222"),
    tint(box(0.04, 0.38, 0.04, -0.44, 0.19, 0.05), "#222"),
    tint(box(1, 0.04, 0.04, 0, 0.36, -0.18), "#222"),
  ]);
}

function steeringGeometry(): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(0.24, 0.022, 8, 32);
  ring.rotateX(Math.PI / 2);
  const parts: THREE.BufferGeometry[] = [ring, new THREE.CylinderGeometry(0.05, 0.05, 0.05, 16)];
  for (const a of [0, Math.PI, Math.PI / 2]) {
    const s = new THREE.BoxGeometry(0.2, 0.022, 0.04);
    s.translate(0.12, 0, 0);
    s.rotateY(a);
    parts.push(s);
  }
  return mergeAll(parts);
}

function photoTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 160);
  ctx.fillStyle = "#b8860b";
  ctx.fillRect(0, 0, 128, 160);
  ctx.fillStyle = "#e6c35c";
  ctx.fillRect(5, 5, 118, 150);
  const sky = ctx.createLinearGradient(0, 12, 0, 110);
  sky.addColorStop(0, "#ff7b39");
  sky.addColorStop(1, "#ffd27a");
  ctx.fillStyle = sky;
  ctx.fillRect(12, 12, 104, 104);
  ctx.fillStyle = "#fff3b0";
  ctx.beginPath();
  ctx.arc(64, 62, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#2f5d34";
  ctx.beginPath();
  ctx.moveTo(12, 116);
  ctx.lineTo(12, 80);
  ctx.lineTo(40, 58);
  ctx.lineTo(62, 84);
  ctx.lineTo(88, 62);
  ctx.lineTo(116, 86);
  ctx.lineTo(116, 116);
  ctx.fill();
  ctx.fillStyle = "#fdf1d6";
  ctx.fillRect(12, 120, 104, 28);
  ctx.fillStyle = "#b3201c";
  ctx.font = `700 18px ${DEVANAGARI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("शुभ यात्रा", 64, 135, 100);
  return canvasTexture(canvas);
}

/** Bead positions hanging along a parabola between a and b. */
function catenary(a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(new THREE.Vector3().lerpVectors(a, b, t).setY(THREE.MathUtils.lerp(a.y, b.y, t) - sag * 4 * t * (1 - t)));
  }
  return out;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function rodMatrix(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.Matrix4 {
  const dir = tmpV.subVectors(b, a);
  const len = dir.length();
  tmpQ.setFromUnitVectors(UP, dir.normalize());
  return tmpM.compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), tmpQ, new THREE.Vector3(r, len, r));
}

export class Interior {
  readonly group = new THREE.Group();
  /** Shown only in cockpit view. */
  readonly cockpitOnly: THREE.Object3D[] = [];
  private readonly wheel: THREE.Mesh;
  private readonly lightsMat: THREE.MeshBasicMaterial;
  private readonly vcol: THREE.MeshStandardMaterial;
  private readonly gaugeCtx: CanvasRenderingContext2D;
  private readonly gaugeTex: THREE.CanvasTexture;
  private readonly gaugeMat: THREE.MeshBasicMaterial;
  private gaugeKey = "";
  private gaugeTime = -Infinity;
  private night = -1;

  constructor(mats: SharedMaterials, driverEye: THREE.Vector3) {
    this.group.name = "bus-interior";
    this.vcol = mats.vcol;
    this.group.add(new THREE.Mesh(shellGeometry(), mats.vcol));

    // Passenger seats: 10 rows of 3 (door side) + 2, plus a rear bench.
    const seats = new THREE.InstancedMesh(seatGeometry(), mats.vcol, ROWS * 2 + 1);
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const id = new THREE.Quaternion();
    let n = 0;
    for (let i = 0; i < ROWS; i++) {
      const z = ROW_Z0 - i * ROW_PITCH;
      seats.setMatrixAt(n++, tmpM.compose(p.set(0.585, FLOOR_Y, z), id, s.set(1.17, 1, 1)));
      seats.setMatrixAt(n++, tmpM.compose(p.set(-0.78, FLOOR_Y, z), id, s.set(0.78, 1, 1)));
    }
    seats.setMatrixAt(n++, tmpM.compose(p.set(0, FLOOR_Y, REAR_Z + 0.55), id, s.set(2.3, 1, 1)));
    this.group.add(seats);

    // Grab rails, window bars, parcel-rack rods, poles and the bell cord.
    const rails: [THREE.Vector3, THREE.Vector3, number, string][] = [
      [v3(-0.42, 2.7, -5.2), v3(-0.42, 2.7, 3.9), 0.016, STEEL],
      [v3(0.02, 2.7, -5.2), v3(0.02, 2.7, 3.9), 0.016, STEEL],
      [v3(1.15, 2.02, -5.4), v3(1.15, 2.02, 3.95), 0.01, STEEL],
      [v3(-1.15, 2.02, -5.4), v3(-1.15, 2.02, 3.95), 0.01, STEEL],
      [v3(0.95, 2.62, -5.3), v3(0.95, 2.62, 3.6), 0.012, STEEL],
      [v3(-0.95, 2.62, -5.3), v3(-0.95, 2.62, 3.6), 0.012, STEEL],
      [v3(0.92, FLOOR_Y, 4.12), v3(0.92, 2.92, 4.12), 0.018, STEEL],
      [v3(0.92, FLOOR_Y + 0.56, 5.22), v3(0.92, 2.8, 5.22), 0.018, STEEL],
      [v3(-0.22, FLOOR_Y, 4.04), v3(-0.22, 2.92, 4.04), 0.018, STEEL],
      [v3(-0.4, FLOOR_Y, -0.2), v3(-0.4, 2.7, -0.2), 0.016, STEEL],
      [v3(0.02, FLOOR_Y, -2.85), v3(0.02, 2.7, -2.85), 0.016, STEEL],
      [v3(0.62, 2.88, -5.3), v3(0.62, 2.88, 4.0), 0.004, "#5a3412"],
    ];
    const railMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1), mats.steel, rails.length);
    const c = new THREE.Color();
    rails.forEach(([a, b, r, col], i) => {
      railMesh.setMatrixAt(i, rodMatrix(a, b, r));
      railMesh.setColorAt(i, c.set(col === STEEL ? "#ffffff" : col));
    });
    this.group.add(railMesh);

    // Ceiling lights.
    this.lightsMat = new THREE.MeshBasicMaterial({ color: 0xcfcfc8, toneMapped: false });
    const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.025, 0.1), this.lightsMat, 12);
    for (let i = 0; i < 6; i++) {
      for (const [k, x] of [
        [0, 0.62],
        [1, -0.62],
      ]) {
        lights.setMatrixAt(i * 2 + k, tmpM.makeTranslation(x, 2.905, 3.4 - i * 1.7));
      }
    }
    this.group.add(lights);

    // Steering wheel: pivot tilted like a bus wheel; the mesh spins about the column (local y).
    const pivot = new THREE.Group();
    pivot.position.set(-0.62, 1.98, 5.08);
    pivot.rotation.x = -0.6;
    this.wheel = new THREE.Mesh(steeringGeometry(), mats.black);
    pivot.add(this.wheel);
    this.group.add(pivot);

    // Gauge cluster.
    const g = makeCanvas(256, 128);
    this.gaugeCtx = g.ctx;
    this.gaugeTex = canvasTexture(g.canvas);
    this.gaugeMat = new THREE.MeshBasicMaterial({ map: this.gaugeTex });
    const gauges = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), this.gaugeMat);
    gauges.position.set(-0.62, 1.9, 5.25);
    this.group.add(gauges);
    gauges.lookAt(driverEye);
    this.cockpitOnly.push(gauges);

    // Shrine photo frame.
    const photo = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.25), new THREE.MeshStandardMaterial({ map: photoTexture(), roughness: 0.5 }));
    photo.position.set(0.25, 1.85, 5.42);
    photo.rotation.y = Math.PI;
    this.group.add(photo);
    this.cockpitOnly.push(photo);

    this.group.add(this.garland());
    this.draw({ speedKmh: 0, rpm: 0, fuel: 1, gear: "N", lights: false, leftArrow: false, rightArrow: false, night: 0 });
  }

  /** Marigold garlands (shrine + windscreen header) and the nimbu-mirchi charm on the front bumper. */
  private garland(): THREE.InstancedMesh {
    const beads: { p: THREE.Vector3; s: THREE.Vector3; c: string }[] = [];
    const flowers = ["#ff8c00", "#ffc300", "#ff8c00", "#ffb000", "#d62828"];
    const string = (pts: THREE.Vector3[], r: number) =>
      pts.forEach((p, i) => beads.push({ p, s: v3(r, r, r), c: flowers[i % flowers.length] }));
    string(catenary(v3(0.13, 1.97, 5.37), v3(0.37, 1.97, 5.37), 0.12, 12), 0.018);
    string(catenary(v3(-1.02, 2.7, 5.36), v3(1.02, 2.7, 5.36), 0.12, 44), 0.022);
    const cz = FRONT_Z + 0.19;
    beads.push({ p: v3(0.45, 0.62, cz), s: v3(0.003, 0.17, 0.003), c: "#111" });
    beads.push({ p: v3(0.45, 0.6, cz), s: v3(0.03, 0.035, 0.03), c: "#d4e157" });
    for (let i = 0; i < 4; i++) {
      beads.push({ p: v3(0.45 + (i % 2 ? 0.014 : -0.014), 0.53 - Math.floor(i / 2) * 0.06, cz), s: v3(0.008, 0.032, 0.008), c: "#2e7d32" });
    }

    const mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.85 }),
      beads.length,
    );
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    beads.forEach((b, i) => {
      mesh.setMatrixAt(i, tmpM.compose(b.p, q, b.s));
      mesh.setColorAt(i, c.set(b.c));
    });
    mesh.frustumCulled = false;
    return mesh;
  }

  setSteering(angle: number): void {
    this.wheel.rotation.y = angle;
  }

  setNight(night: number): void {
    if (Math.abs(night - this.night) < 0.01) return;
    this.night = night;
    const k = 0.72 + night * 2.2;
    this.lightsMat.color.setRGB(k, k * 0.95, k * 0.84);
    this.vcol.emissive.setRGB(night * 0.42, night * 0.4, night * 0.34);
    this.gaugeMat.color.setScalar(0.85 + night * 0.4);
  }

  /** Redraws the cluster at most 10×/s and only when the displayed values change. */
  updateGauges(input: GaugeInput, time: number): void {
    if (time - this.gaugeTime < 0.1) return;
    const key = [
      Math.round(input.speedKmh),
      Math.round(input.rpm / 25),
      Math.round(input.fuel * 200),
      input.gear,
      input.lights,
      input.leftArrow,
      input.rightArrow,
      input.night > 0.5,
    ].join("|");
    if (key === this.gaugeKey) return;
    this.gaugeTime = time;
    this.draw(input, key);
  }

  private draw(s: GaugeInput, key = ""): void {
    this.gaugeKey = key;
    const ctx = this.gaugeCtx;
    const backlit = s.night > 0.5;
    const ink = backlit ? "#d8ffe9" : "#f2f2f2";
    ctx.fillStyle = "#0c0e0f";
    ctx.fillRect(0, 0, 256, 128);
    dial(ctx, 64, 66, 56, Math.abs(s.speedKmh) / 100, 10, 2, (i) => String(i * 10), null, ink);
    dial(ctx, 180, 58, 44, s.rpm / 3500, 7, 2, (i) => String(i / 2), 2800 / 3500, ink);
    ctx.fillStyle = "#9aa";
    ctx.font = "700 8px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("x1000", 180, 80);
    ctx.fillText("km/h", 64, 86);

    // Gear readout.
    ctx.fillStyle = "#1c1c1c";
    ctx.fillRect(50, 94, 28, 22);
    ctx.fillStyle = s.gear === "R" ? "#ff5a4a" : "#ffb02e";
    ctx.font = "700 18px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(s.gear, 64, 106);

    // Fuel bar.
    const fuel = THREE.MathUtils.clamp(s.fuel, 0, 1);
    ctx.fillStyle = "#222";
    ctx.fillRect(150, 106, 90, 10);
    ctx.fillStyle = fuel < 0.15 ? "#ff3b2f" : "#5fd35f";
    ctx.fillRect(151, 107, 88 * fuel, 8);
    ctx.fillStyle = ink;
    ctx.font = "700 9px Arial, sans-serif";
    ctx.fillText("E", 144, 111);
    ctx.fillText("F", 246, 111);

    // Tell-tales.
    const arrow = (x: number, dir: number, on: boolean) => {
      ctx.fillStyle = on ? "#3dff6a" : "#1f3a25";
      ctx.beginPath();
      ctx.moveTo(x + dir * 9, 12);
      ctx.lineTo(x, 5);
      ctx.lineTo(x, 19);
      ctx.fill();
    };
    arrow(120, -1, s.leftArrow);
    arrow(136, 1, s.rightArrow);
    ctx.fillStyle = s.lights ? "#3d8bff" : "#1a2a40";
    ctx.beginPath();
    ctx.arc(128, 30, 5, 0, Math.PI * 2);
    ctx.fill();
    this.gaugeTex.needsUpdate = true;
  }
}

function dial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  frac: number,
  ticks: number,
  labelEvery: number,
  label: (i: number) => string,
  redFrom: number | null,
  ink: string,
): void {
  const ang = (f: number) => Math.PI * 0.75 + THREE.MathUtils.clamp(f, 0, 1.02) * Math.PI * 1.5;
  ctx.fillStyle = "#15181a";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#8a8a8a";
  ctx.lineWidth = 2;
  ctx.stroke();
  if (redFrom !== null) {
    ctx.strokeStyle = "#d32f2f";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.88, ang(redFrom), ang(1));
    ctx.stroke();
  }
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(r * 0.2)}px Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i <= ticks; i++) {
    const a = ang(i / ticks);
    const major = i % labelEvery === 0;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * (major ? 0.74 : 0.8), cy + Math.sin(a) * r * (major ? 0.74 : 0.8));
    ctx.lineTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93);
    ctx.stroke();
    if (major) ctx.fillText(label(i), cx + Math.cos(a) * r * 0.56, cy + Math.sin(a) * r * 0.56);
  }
  const a = ang(frac);
  ctx.strokeStyle = "#ff3b2f";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(a) * r * 0.12, cy - Math.sin(a) * r * 0.12);
  ctx.lineTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86);
  ctx.stroke();
  ctx.fillStyle = "#333";
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.09, 0, Math.PI * 2);
  ctx.fill();
}
