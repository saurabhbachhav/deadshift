import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  BUS_DIMS,
  FRONT_Z,
  HALF_W,
  LATIN_FONT,
  REAR_Z,
  type SharedMaterials,
  box,
  canvasTexture,
  disposeObject,
  makeCanvas,
  mergeAll,
  rod,
  v3,
} from "./common";
import { Interior } from "./interior";
import { BodyShell, DESTINATION_BOARD, REAR_WINDOW, WINDOW_BAND, frontSurfaceZ } from "./livery";
import { Wheels } from "./wheels";
import { Windscreen } from "./windscreen";

export { BUS_DIMS, disposeObject };

export const DRIVER_EYE = new THREE.Vector3(-0.62, 2.35, FRONT_Z - 0.9);
export const BUMPER_CAM = new THREE.Vector3(0, 0.92, FRONT_Z + 0.2);

const MIRROR_X = 1.52;
const MIRROR_Y = 2.2;
const MIRROR_Z = FRONT_Z - 0.112;
export const MIRROR_ANCHORS = {
  left: new THREE.Vector3(MIRROR_X, MIRROR_Y, MIRROR_Z),
  right: new THREE.Vector3(-MIRROR_X, MIRROR_Y, MIRROR_Z),
};

export type WheelId = 0 | 1 | 2 | 3;

export interface BusVisualState {
  dt: number;
  time: number;
  steerAngle: number;
  steeringWheel: number;
  wheelSpin: number[];
  wheelY: number[];
  speedKmh: number;
  rpm: number;
  fuel: number;
  gear: string;
  lights: boolean;
  braking: boolean;
  reversing: boolean;
  indicator: number;
  rain: number;
  night: number;
  damage: number;
}

type LampKind = "head" | "indL" | "indR" | "tail" | "rev";

interface Lamp {
  kind: LampKind;
  pos: THREE.Vector3;
  size: THREE.Vector3;
}

const LAMP_OFF: Record<LampKind, THREE.Color> = {
  head: new THREE.Color(0.55, 0.56, 0.52),
  indL: new THREE.Color(0.42, 0.2, 0.02),
  indR: new THREE.Color(0.42, 0.2, 0.02),
  tail: new THREE.Color(0.28, 0.02, 0.02),
  rev: new THREE.Color(0.5, 0.5, 0.5),
};
const HEAD_ON = new THREE.Color(7, 6.8, 6);
const IND_ON = new THREE.Color(6, 2.6, 0.15);
const TAIL_ON = new THREE.Color(1.6, 0.06, 0.05);
const BRAKE_ON = new THREE.Color(7, 0.25, 0.18);
const REV_ON = new THREE.Color(6, 6, 6);
const MIRROR_DARK = 0x1d262b;
const SPOT_INTENSITY = 60;

function lampList(): { round: Lamp[]; rect: Lamp[] } {
  const fz = FRONT_Z + 0.012;
  const rz = REAR_Z - 0.012;
  const round: Lamp[] = [];
  const rect: Lamp[] = [];
  for (const s of [1, -1]) {
    const ind: LampKind = s > 0 ? "indL" : "indR";
    round.push({ kind: "head", pos: v3(s * 0.62, 1.02, fz), size: v3(0.082, 0.082, 0.03) });
    round.push({ kind: "head", pos: v3(s * 0.9, 1.02, fz), size: v3(0.082, 0.082, 0.03) });
    round.push({ kind: ind, pos: v3(s * 1.08, 1.02, fz - 0.005), size: v3(0.045, 0.045, 0.03) });
    rect.push({ kind: "tail", pos: v3(s * 1.0, 0.98, rz), size: v3(0.22, 0.26, 0.03) });
    rect.push({ kind: ind, pos: v3(s * 1.0, 1.26, rz), size: v3(0.22, 0.18, 0.03) });
    rect.push({ kind: "rev", pos: v3(s * 0.72, 0.95, rz), size: v3(0.13, 0.13, 0.03) });
    rect.push({ kind: ind, pos: v3(s * (HALF_W + 0.012), 1.25, 3.95), size: v3(0.02, 0.06, 0.15) });
  }
  return { round, rect };
}

function destinationTexture(): THREE.CanvasTexture {
  const MW = 256;
  const MH = 32;
  const mask = makeCanvas(MW, MH);
  const m = mask.ctx;
  m.fillStyle = "#000";
  m.fillRect(0, 0, MW, MH);
  m.fillStyle = "#fff";
  m.fillRect(2, 3, 34, 26);
  m.fillStyle = "#000";
  m.fillRect(4, 5, 30, 22);
  m.fillStyle = "#fff";
  m.textBaseline = "middle";
  m.textAlign = "center";
  m.font = `900 19px ${LATIN_FONT}`;
  m.fillText("42", 19, 17);
  m.font = `900 21px ${LATIN_FONT}`;
  m.fillText("MAHABALESHWAR", 146, 17, 206);
  const data = m.getImageData(0, 0, MW, MH).data;

  const { canvas, ctx } = makeCanvas(MW * 4, MH * 4);
  ctx.fillStyle = "#050505";
  ctx.fillRect(0, 0, MW * 4, MH * 4);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const on = data[(y * MW + x) * 4] > 110;
      ctx.fillStyle = on ? "#ffa31a" : "#22160a";
      ctx.beginPath();
      ctx.arc(x * 4 + 2, y * 4 + 2, on ? 1.7 : 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvasTexture(canvas);
}

function luggageTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  ctx.fillStyle = "#dcdcdc";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  for (let x = 0; x < 128; x += 16) ctx.fillRect(x, 0, 6, 128);
  ctx.fillStyle = "#4a3520";
  ctx.fillRect(0, 60, 128, 7);
  ctx.fillRect(60, 0, 7, 128);
  return canvasTexture(canvas);
}

function rackGeometry(): THREE.BufferGeometry {
  const y = 3.22;
  const z0 = -4.9;
  const z1 = 3.7;
  const x = 1.08;
  const parts: THREE.BufferGeometry[] = [
    rod(v3(x, y, z0), v3(x, y, z1), 0.022),
    rod(v3(-x, y, z0), v3(-x, y, z1), 0.022),
    rod(v3(-x, y, z0), v3(x, y, z0), 0.02),
    rod(v3(-x, y, z1), v3(x, y, z1), 0.02),
  ];
  for (let i = 0; i <= 8; i++) {
    const z = z0 + ((z1 - z0) * i) / 8;
    parts.push(rod(v3(x, 3.03, z), v3(x, y, z), 0.016), rod(v3(-x, 3.03, z), v3(-x, y, z), 0.016));
  }
  for (let z = z0 + 0.2; z < z1; z += 0.5) parts.push(box(2.16, 0.02, 0.06, 0, 3.09, z));
  // Rear ladder up to the carrier (right side, -x).
  const lz = REAR_Z - 0.07;
  for (const lx of [-0.82, -1.14]) {
    parts.push(rod(v3(lx, 1.42, lz), v3(lx, 3.0, lz), 0.016));
    parts.push(rod(v3(lx, 3.0, lz), v3(lx, 3.2, REAR_Z + 0.35), 0.016));
    parts.push(rod(v3(lx, 3.2, REAR_Z + 0.35), v3(lx, y, z0), 0.016));
  }
  for (let ly = 1.5; ly < 3.0; ly += 0.3) parts.push(rod(v3(-1.14, ly, lz), v3(-0.82, ly, lz), 0.012));
  return mergeAll(parts);
}

export class BusModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();

  private readonly mats: SharedMaterials;
  private readonly shell: BodyShell;
  private readonly wheels: Wheels;
  private readonly interior: Interior;
  private readonly windscreen: Windscreen;
  private readonly lampRound: THREE.InstancedMesh;
  private readonly lampRect: THREE.InstancedMesh;
  private readonly lamps: { round: Lamp[]; rect: Lamp[] };
  private readonly spots: THREE.SpotLight[] = [];
  private readonly destMat: THREE.MeshBasicMaterial;
  private readonly mirrorMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial];
  private readonly bumper: THREE.Mesh;
  private readonly bumperBase: Float32Array;
  private view: "exterior" | "cockpit" = "exterior";
  private lampKey = "";
  private bumperDamage = 0;

  constructor(opts: { shadows: boolean }) {
    this.root.name = "bus";
    this.body.name = "bus-body-sprung";
    this.root.add(this.body);

    this.mats = {
      black: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.6, metalness: 0.2 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xdedede, roughness: 0.22, metalness: 0.85 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xb4b4b0, roughness: 0.45, metalness: 0.6 }),
      vcol: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x1b2a30,
        roughness: 0.05,
        metalness: 0,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    };
    const m = this.mats;

    this.shell = new BodyShell();
    this.body.add(this.shell.mesh);

    // Side and rear glazing behind the alpha-cut openings.
    const glassY = (WINDOW_BAND.bottom + WINDOW_BAND.top) / 2;
    const sideLen = FRONT_Z - 0.17 - (REAR_Z + 0.3);
    const sideZ = (FRONT_Z - 0.17 + REAR_Z + 0.3) / 2;
    const glassH = WINDOW_BAND.top - WINDOW_BAND.bottom + 0.1;
    const sideGlass = mergeAll([
      new THREE.PlaneGeometry(sideLen, glassH).rotateY(Math.PI / 2).translate(HALF_W - 0.03, glassY, sideZ),
      new THREE.PlaneGeometry(sideLen, glassH).rotateY(-Math.PI / 2).translate(-HALF_W + 0.03, glassY, sideZ),
      new THREE.PlaneGeometry(REAR_WINDOW.halfW * 2 + 0.08, REAR_WINDOW.top - REAR_WINDOW.bottom + 0.08)
        .rotateY(Math.PI)
        .translate(0, (REAR_WINDOW.top + REAR_WINDOW.bottom) / 2, REAR_Z + 0.03),
    ]);
    const glassMesh = new THREE.Mesh(sideGlass, m.glass);
    glassMesh.renderOrder = 1;
    this.body.add(glassMesh);

    this.windscreen = new Windscreen(m);
    this.body.add(this.windscreen.frame);

    // Front bumper is separate so damage can dent it.
    const bumperGeo = new THREE.BoxGeometry(BUS_DIMS.width + 0.04, 0.26, 0.16, 24, 2, 2);
    bumperGeo.translate(0, 0.65, FRONT_Z + 0.08);
    this.bumperBase = Float32Array.from(bumperGeo.getAttribute("position").array);
    this.bumper = new THREE.Mesh(bumperGeo, m.black);
    this.body.add(this.bumper);

    this.body.add(new THREE.Mesh(this.blackTrimGeometry(), m.black));
    this.body.add(new THREE.Mesh(this.chromeGeometry(), m.chrome));

    // Lamps: two instanced meshes, colour per instance encodes on/off.
    this.lamps = lampList();
    const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    const lens = new THREE.CylinderGeometry(1, 1, 1, 18);
    lens.rotateX(Math.PI / 2);
    this.lampRound = this.lampMesh(lens, lampMat, this.lamps.round);
    this.lampRect = this.lampMesh(new THREE.BoxGeometry(1, 1, 1), lampMat, this.lamps.rect);

    for (const s of [1, -1]) {
      const spot = new THREE.SpotLight(0xfff1d8, 0, 90, 0.42, 0.55, 1);
      spot.castShadow = false;
      spot.position.set(s * 0.76, 1.02, FRONT_Z + 0.05);
      spot.target.position.set(s * 1.1, 0, FRONT_Z + 25);
      this.body.add(spot, spot.target);
      this.spots.push(spot);
    }

    // Destination board, following the curve of the front cap.
    const zb = frontSurfaceZ(DESTINATION_BOARD.bottom);
    const zt = frontSurfaceZ(DESTINATION_BOARD.top);
    const bh = DESTINATION_BOARD.top - DESTINATION_BOARD.bottom;
    const tilt = Math.atan2(zb - zt, bh);
    this.destMat = new THREE.MeshBasicMaterial({ map: destinationTexture(), toneMapped: false });
    const dest = new THREE.Mesh(new THREE.PlaneGeometry(DESTINATION_BOARD.halfW * 2, bh / Math.cos(tilt)), this.destMat);
    dest.position.set(0, (DESTINATION_BOARD.bottom + DESTINATION_BOARD.top) / 2, (zb + zt) / 2 + 0.012);
    dest.rotation.x = -tilt;
    this.body.add(dest);

    // Mirror glass faces backwards (-z).
    this.mirrorMats = [new THREE.MeshBasicMaterial({ color: MIRROR_DARK }), new THREE.MeshBasicMaterial({ color: MIRROR_DARK })];
    [MIRROR_ANCHORS.left, MIRROR_ANCHORS.right].forEach((p, i) => {
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.4).rotateY(Math.PI), this.mirrorMats[i]);
      glass.position.copy(p);
      this.body.add(glass);
    });

    // Roof: carrier, ladder and luggage.
    this.body.add(new THREE.Mesh(rackGeometry(), m.steel));
    this.body.add(this.luggage());

    this.interior = new Interior(m, DRIVER_EYE);
    this.body.add(this.interior.group);

    this.wheels = new Wheels(m.chrome);
    this.root.add(this.wheels.tyres, this.wheels.nuts);

    this.setView("exterior");
    this.setShadows(opts.shadows);
  }

  setView(view: "exterior" | "cockpit"): void {
    this.view = view;
    const cockpit = view === "cockpit";
    this.interior.cockpitOnly.forEach((o) => (o.visible = cockpit));
    this.mats.glass.opacity = cockpit ? 0.12 : 0.35;
    this.windscreen.setCockpit(cockpit);
  }

  setShadows(on: boolean): void {
    this.shell.mesh.castShadow = on;
    this.wheels.setShadows(on);
  }

  setMirrorTextures(left: THREE.Texture | null, right: THREE.Texture | null): void {
    [left, right].forEach((tex, i) => {
      const mat = this.mirrorMats[i];
      const hadMap = mat.map !== null;
      if (tex) {
        tex.repeat.x = -1;
        tex.offset.x = 1;
        mat.map = tex;
        mat.color.set(0xffffff);
      } else {
        mat.map = null;
        mat.color.set(MIRROR_DARK);
      }
      if (hadMap !== (tex !== null)) mat.needsUpdate = true;
    });
  }

  update(s: BusVisualState): void {
    const idle = THREE.MathUtils.clamp(1 - Math.abs(s.speedKmh) / 15, 0, 1);
    this.body.position.y = s.rpm > 50 ? Math.sin(s.time * (s.rpm / 60) * Math.PI * 3) * 0.001 * (0.3 + 0.7 * idle) : 0;

    this.wheels.update(s.wheelY, s.wheelSpin, s.steerAngle);
    this.interior.setSteering(s.steeringWheel);
    this.interior.setNight(s.night);

    const phase = s.time * 2.6;
    const blink = phase - Math.floor(phase) < 0.5;
    const leftOn = (s.indicator === 1 || s.indicator === 2) && blink;
    const rightOn = (s.indicator === -1 || s.indicator === 2) && blink;
    this.updateLamps(s.lights, s.braking, s.reversing, leftOn, rightOn);
    for (const spot of this.spots) spot.intensity = s.lights ? SPOT_INTENSITY : 0;
    this.destMat.color.setScalar(1.1 + s.night * 1.4);

    this.windscreen.update(s.dt, s.rain, s.damage, s.speedKmh);
    this.shell.setDamage(s.damage);
    if (Math.abs(s.damage - this.bumperDamage) > 0.02) this.deformBumper(s.damage);

    if (this.view === "cockpit") {
      this.interior.updateGauges(
        {
          speedKmh: s.speedKmh,
          rpm: s.rpm,
          fuel: s.fuel,
          gear: s.gear,
          lights: s.lights,
          leftArrow: leftOn,
          rightArrow: rightOn,
          night: s.night,
        },
        s.time,
      );
    }
  }

  dispose(): void {
    // Mirror textures belong to the caller.
    this.mirrorMats.forEach((mat) => (mat.map = null));
    this.root.removeFromParent();
    disposeObject(this.root);
  }

  private lampMesh(geo: THREE.BufferGeometry, mat: THREE.Material, list: Lamp[]): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    list.forEach((l, i) => {
      mesh.setMatrixAt(i, mtx.compose(l.pos, q, l.size));
      mesh.setColorAt(i, LAMP_OFF[l.kind]);
    });
    mesh.frustumCulled = false;
    this.body.add(mesh);
    return mesh;
  }

  private updateLamps(lights: boolean, braking: boolean, reversing: boolean, leftOn: boolean, rightOn: boolean): void {
    const key = `${lights}${braking}${reversing}${leftOn}${rightOn}`;
    if (key === this.lampKey) return;
    this.lampKey = key;
    const colorFor = (kind: LampKind): THREE.Color => {
      switch (kind) {
        case "head":
          return lights ? HEAD_ON : LAMP_OFF.head;
        case "indL":
          return leftOn ? IND_ON : LAMP_OFF.indL;
        case "indR":
          return rightOn ? IND_ON : LAMP_OFF.indR;
        case "tail":
          return braking ? BRAKE_ON : lights ? TAIL_ON : LAMP_OFF.tail;
        case "rev":
          return reversing ? REV_ON : LAMP_OFF.rev;
      }
    };
    for (const [mesh, list] of [
      [this.lampRound, this.lamps.round],
      [this.lampRect, this.lamps.rect],
    ] as const) {
      list.forEach((l, i) => mesh.setColorAt(i, colorFor(l.kind)));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private deformBumper(damage: number): void {
    this.bumperDamage = damage;
    const geo = this.bumper.geometry;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const base = this.bumperBase;
    const centreZ = FRONT_Z + 0.08;
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3];
      const y = base[i * 3 + 1];
      const z = base[i * 3 + 2];
      const dent = z > centreZ ? damage * (0.055 + 0.045 * Math.sin(x * 2.7 + 1.3)) : 0;
      pos.setXYZ(i, x, y - (z > centreZ ? damage * 0.025 * Math.max(0, x) : 0), z - dent);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  private blackTrimGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [
      box(BUS_DIMS.width, 0.24, 0.14, 0, 0.65, REAR_Z - 0.06),
      box(0.7, 0.07, 0.6, 0, 3.07, 4.3),
    ];
    const fa = BUS_DIMS.frontAxleZ;
    const ra = BUS_DIMS.rearAxleZ;
    for (const s of [1, -1]) {
      parts.push(box(0.3, 0.48, 0.02, s * (BUS_DIMS.trackFront / 2), 0.46, fa - 0.64));
      parts.push(box(0.6, 0.5, 0.02, s * (BUS_DIMS.trackRear / 2), 0.45, ra - 0.68));
      const hub = v3(s * 1.5, 2.66, FRONT_Z + 0.02);
      parts.push(rod(v3(s * 1.2, 2.72, FRONT_Z - 0.2), hub, 0.018));
      parts.push(rod(hub, v3(s * MIRROR_X, MIRROR_Y + 0.24, MIRROR_Z + 0.03), 0.016));
      parts.push(rod(v3(s * 1.22, 1.95, FRONT_Z - 0.25), v3(s * MIRROR_X, MIRROR_Y - 0.24, MIRROR_Z + 0.03), 0.014));
      parts.push(box(0.3, 0.46, 0.06, s * MIRROR_X, MIRROR_Y, MIRROR_Z + 0.033));
    }
    return mergeAll(parts);
  }

  private chromeGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (const s of [1, -1]) {
      for (const x of [0.62, 0.9]) parts.push(new THREE.TorusGeometry(0.093, 0.013, 8, 24).translate(s * x, 1.02, FRONT_Z + 0.012));
      parts.push(rod(v3(s * (HALF_W + 0.005), 2.93, REAR_Z + 0.5), v3(s * (HALF_W + 0.005), 2.93, FRONT_Z - 0.6), 0.012));
    }
    parts.push(rod(v3(HALF_W + 0.02, 1.0, 4.16), v3(HALF_W + 0.02, 1.9, 4.16), 0.012));
    return mergeAll(parts);
  }

  private luggage(): THREE.InstancedMesh {
    const items: [number, number, number, number, number, string][] = [
      // x, z, width, height, depth, colour
      [0.4, 2.6, 0.9, 0.35, 0.7, "#2f6fd6"],
      [-0.5, 2.4, 0.7, 0.3, 0.9, "#e0892b"],
      [0.1, 0.9, 1.4, 0.42, 0.9, "#3f8f4a"],
      [-0.6, -0.6, 0.6, 0.26, 0.5, "#7a4a24"],
      [0.5, -1.2, 0.5, 0.25, 0.7, "#b8322a"],
      [-0.2, -2.9, 1.2, 0.38, 1.1, "#2f6fd6"],
      [0.6, -4.3, 0.5, 0.22, 0.4, "#8d9396"],
    ];
    const mesh = new THREE.InstancedMesh(
      new RoundedBoxGeometry(1, 1, 1, 2, 0.12),
      new THREE.MeshStandardMaterial({ map: luggageTexture(), roughness: 0.9 }),
      items.length,
    );
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    items.forEach(([x, z, w, h, d, col], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i % 3) * 0.12 - 0.12);
      mesh.setMatrixAt(i, mtx.compose(v3(x, 3.1 + h / 2, z), q, v3(w, h, d)));
      mesh.setColorAt(i, c.set(col));
    });
    return mesh;
  }
}
