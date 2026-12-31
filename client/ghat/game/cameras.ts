import * as THREE from "three";
import { clamp, wrapPi } from "../core/noise";
import type { CameraMode } from "../core/settings";

export const CAMERA_ORDER: CameraMode[] = ["chase", "driver", "bumper", "orbit"];

export interface CameraTarget {
  /** Bus root: ground level between the axles. */
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  speed: number;
  reversing: boolean;
}

/** Solid ground below, and any tunnel crown above, a point at height y. */
export interface CameraSpace {
  floor(x: number, z: number, y: number): number;
  ceiling(x: number, z: number, y: number): number;
}

const UP = new THREE.Vector3(0, 1, 0);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const e1 = new THREE.Euler(0, 0, 0, "YXZ");

/** Chase, cab, bumper and orbit views with mouse look; the chase camera never clips into hills. */
export class CameraRig {
  mode: CameraMode = "chase";
  /** Chase field of view at rest; the cab views sit a little wider. */
  baseFov = 58;
  /** Mouse look offsets, in radians. */
  private lookYaw = 0;
  private lookPitch = 0;
  private lookIdle = 99;
  private orbitYaw = 0;
  private orbitPitch = 0.35;
  private orbitDist = 22;
  private chaseYaw = 0;
  private chaseDist = 14;
  private pos = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private initialised = false;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private el: HTMLElement,
    private space: CameraSpace,
    private driverEye: THREE.Vector3,
    private bumperEye: THREE.Vector3,
  ) {
    el.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (this.mode === "orbit") {
      this.orbitYaw -= dx * 0.006;
      this.orbitPitch = clamp(this.orbitPitch + dy * 0.005, -0.15, 1.4);
    } else {
      this.lookYaw = wrapPi(this.lookYaw - dx * 0.005);
      this.lookPitch = clamp(this.lookPitch - dy * 0.004, -0.7, 0.6);
      this.lookIdle = 0;
    }
  };

  private onPointerUp = () => {
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const f = Math.exp(e.deltaY * 0.001);
    if (this.mode === "orbit") this.orbitDist = clamp(this.orbitDist * f, 9, 90);
    else if (this.mode === "chase") this.chaseDist = clamp(this.chaseDist * f, 9, 30);
  };

  setMode(m: CameraMode) {
    this.mode = m;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.initialised = false;
  }

  next(): CameraMode {
    this.setMode(CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length]);
    return this.mode;
  }

  /** Snap instead of easing, e.g. after a reset. */
  snap() {
    this.initialised = false;
  }

  get interior() {
    return this.mode === "driver";
  }

  update(dt: number, t: CameraTarget) {
    const cam = this.camera;
    const root = t.object;
    root.updateWorldMatrix(true, false);
    this.lookIdle += dt;
    if (!this.dragging && this.lookIdle > 1.6 && this.mode !== "orbit") {
      const k = Math.min(1, dt * 2.2);
      this.lookYaw += (0 - this.lookYaw) * k;
      this.lookPitch += (0 - this.lookPitch) * k;
    }
    const busYaw = Math.atan2(v1.set(0, 0, 1).applyQuaternion(root.quaternion).x, v1.z);

    if (this.mode === "driver" || this.mode === "bumper") {
      const eye = this.mode === "driver" ? this.driverEye : this.bumperEye;
      cam.position.copy(eye).applyMatrix4(root.matrixWorld);
      // Cameras look down −z; the bus faces +z. The cab view rests a little nose-down so the road, not the visor, fills it.
      e1.set(this.lookPitch - (this.mode === "driver" ? 0.07 : 0), Math.PI + this.lookYaw, 0);
      cam.quaternion.copy(root.quaternion).multiply(q1.setFromEuler(e1));
      const fov = this.baseFov + (this.mode === "driver" ? 10 : 4);
      if (cam.fov !== fov) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      this.initialised = false;
      return;
    }

    const focus = v2.copy(root.position).addScaledVector(UP, 2.4);
    let yaw: number;
    let pitch: number;
    let dist: number;
    if (this.mode === "orbit") {
      yaw = this.orbitYaw + busYaw;
      pitch = this.orbitPitch;
      dist = this.orbitDist;
    } else {
      // Trail the direction of travel when moving, the nose when crawling; face backwards in reverse.
      let want = busYaw;
      const flat = Math.hypot(t.velocity.x, t.velocity.z);
      if (flat > 3 && !t.reversing) {
        const velYaw = Math.atan2(t.velocity.x, t.velocity.z);
        want = busYaw + clamp(wrapPi(velYaw - busYaw), -0.6, 0.6) * 0.6;
      }
      if (!this.initialised) this.chaseYaw = want;
      this.chaseYaw += wrapPi(want - this.chaseYaw) * Math.min(1, dt * 3);
      yaw = this.chaseYaw + this.lookYaw;
      pitch = 0.2 + this.lookPitch * 0.8 + Math.min(0.08, t.speed * 0.002);
      dist = this.chaseDist + Math.min(4, t.speed * 0.12);
    }

    // Behind = −forward; then pull in wherever the hillside is in the way.
    const dir = v3.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    let free = dist;
    for (let i = 1; i <= 14; i++) {
      const d = (dist * i) / 14;
      const x = focus.x + dir.x * d;
      const y = focus.y + dir.y * d;
      const z = focus.z + dir.z * d;
      if (y < this.space.floor(x, z, y) + 1.1 || y > this.space.ceiling(x, z, y) - 0.6) {
        free = Math.max(3.5, (dist * (i - 1)) / 14);
        break;
      }
    }
    const want = v1.copy(focus).addScaledVector(dir, free);
    want.y = Math.max(want.y, this.space.floor(want.x, want.z, want.y) + 1.4);
    want.y = Math.min(want.y, this.space.ceiling(want.x, want.z, focus.y) - 0.8);

    // The chase view aims a little ahead along the direction of travel so bends open up sooner.
    const aimAt = focus;
    const flat = Math.hypot(t.velocity.x, t.velocity.z);
    if (this.mode === "chase" && !t.reversing && flat > 0.5) {
      const lead = Math.min(1, t.speed / 15) * 5;
      aimAt.x += (t.velocity.x / flat) * lead;
      aimAt.z += (t.velocity.z / flat) * lead;
    }
    if (!this.initialised) {
      this.pos.copy(want);
      this.aim.copy(aimAt);
      this.initialised = true;
    } else {
      // Snap inward (to avoid seeing through hills) but ease outward.
      const k = Math.min(1, dt * (free < dist - 0.5 ? 12 : 6));
      this.pos.lerp(want, k);
      this.aim.lerp(aimAt, Math.min(1, dt * 6));
    }
    this.pos.y = Math.max(this.pos.y, this.space.floor(this.pos.x, this.pos.z, this.pos.y) + 1.0);
    this.pos.y = Math.min(this.pos.y, this.space.ceiling(this.pos.x, this.pos.z, focus.y) - 0.6);
    cam.position.copy(this.pos);
    cam.lookAt(this.aim);
    const fov = this.baseFov + (this.mode === "orbit" ? 0 : Math.min(10, t.speed * 0.25));
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
  }

  dispose() {
    this.el.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.el.removeEventListener("wheel", this.onWheel);
  }
}
