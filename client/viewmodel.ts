import * as THREE from "three";
import { buildStaplerPistol, disposeGunParts, StaplerGunParts } from "./gunMesh";

export interface ViewModelMotion {
  dt: number;
  now: number;
  stride: number;
  moving: boolean;
  sprinting: boolean;
  mouseX: number;
  mouseY: number;
  recoil: number;
  ads: boolean;
  reloading: boolean;
  reloadT: number;
  reloadMs: number;
  visible: boolean;
}

const HIP_POS = new THREE.Vector3(0.28, -0.26, -0.48);
const HIP_ROT = new THREE.Euler(0.02, 0.06, 0.04, "YXZ");
const ADS_POS = new THREE.Vector3(0, -0.088, -0.28);
const ADS_ROT = new THREE.Euler(-0.008, 0, 0, "YXZ");
const BASE_FOV = 78;
const ADS_FOV = 62;

const muzzleWorld = new THREE.Vector3();

export class ViewModel {
  readonly root = new THREE.Group();
  readonly flash: THREE.PointLight;
  readonly flare: THREE.Mesh;
  private parts: StaplerGunParts;
  private sway = new THREE.Vector2();
  private kick = 0;
  private kickRot = 0;
  private breath = 0;
  private adsBlend = 0;
  private reloadAnim = 0;
  private rim: THREE.PointLight;

  constructor(
    private camera: THREE.PerspectiveCamera,
    flareTex: THREE.Texture,
  ) {
    this.parts = buildStaplerPistol(true);
    this.root.add(this.parts.root);

    this.flash = new THREE.PointLight(0xffc266, 0, 8, 2);
    this.parts.muzzle.add(this.flash);

    this.flare = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.14),
      new THREE.MeshBasicMaterial({
        map: flareTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.flare.position.set(0, 0, -0.02);
    this.parts.muzzle.add(this.flare);
    this.flare.visible = false;

    this.rim = new THREE.PointLight(0xffe8c8, 0.55, 1.2, 2);
    this.rim.position.set(0.08, 0.05, -0.15);
    this.root.add(this.rim);

    this.camera.add(this.root);
  }

  dispose() {
    this.camera.remove(this.root);
    this.flare.geometry.dispose();
    (this.flare.material as THREE.Material).dispose();
    disposeGunParts(this.parts.meshes);
    this.flash.dispose();
    this.rim.dispose();
  }

  muzzleWorldPosition(out = muzzleWorld) {
    this.parts.muzzle.updateMatrixWorld(true);
    return this.parts.muzzle.getWorldPosition(out);
  }

  onShot(now: number, strength = 1) {
    this.kick = Math.min(0.14, this.kick + 0.042 * strength);
    this.kickRot = Math.min(0.22, this.kickRot + 0.11 * strength);
    this.flash.intensity = 28;
    this.flare.rotation.z = Math.random() * Math.PI;
    this.flare.visible = true;
    this.lastShotHide = now;
  }

  onReloadStart() {
    this.reloadAnim = 0;
  }

  update(m: ViewModelMotion) {
    const { dt, now, stride, moving, sprinting, mouseX, mouseY, recoil, ads, reloading, reloadT, reloadMs, visible } = m;
    this.root.visible = visible;

    this.adsBlend += ((ads ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 14);
    const hipWeight = 1 - this.adsBlend;

    // Mouse sway (inverse, clamped)
    const swayTargetX = THREE.MathUtils.clamp(-mouseX * 0.00035, -0.06, 0.06);
    const swayTargetY = THREE.MathUtils.clamp(-mouseY * 0.00028, -0.05, 0.05);
    this.sway.x += (swayTargetX - this.sway.x) * Math.min(1, dt * 12);
    this.sway.y += (swayTargetY - this.sway.y) * Math.min(1, dt * 12);

    const bob = moving ? Math.sin(stride * 2) : 0;
    const bobY = bob * (sprinting ? 0.018 : 0.012);
    const bobX = Math.cos(stride) * (sprinting ? 0.014 : 0.009);
    const sprintRoll = sprinting && moving ? 0.06 : 0;

    this.breath = now * 0.0018;
    const idleY = Math.sin(this.breath) * 0.0035;
    const idleX = Math.cos(this.breath * 0.7) * 0.002;

    this.kick = Math.max(0, this.kick - dt * 1.8);
    this.kickRot = Math.max(0, this.kickRot - dt * 2.4);

    if (reloading && reloadMs > 0) this.reloadAnim = Math.min(1, reloadT / reloadMs);
    else this.reloadAnim = Math.max(0, this.reloadAnim - dt * 4);

    const r = this.reloadAnim;
    const magDrop = r < 0.35 ? (r / 0.35) ** 2 * 0.14 : r < 0.55 ? 0.14 : ((0.55 - r) / 0.45) ** 2 * 0.14;
    const slideBack = r > 0.45 && r < 0.72 ? ((r - 0.45) / 0.27) * 0.055 : 0;
    this.parts.mag.position.y = -0.055 - magDrop;
    this.parts.mag.position.z = -0.06 - magDrop * 0.4;
    this.parts.slide.position.z = -0.1 - slideBack;

    const pos = HIP_POS.clone().lerp(ADS_POS, this.adsBlend);
    pos.x += bobX + this.sway.x + idleX;
    pos.y += bobY + this.sway.y + idleY - this.kick * 0.35;
    pos.z += this.kick + recoil * 0.55;

    const rot = new THREE.Euler(
      HIP_ROT.x + (ADS_ROT.x - HIP_ROT.x) * this.adsBlend - this.kickRot * 1.2 - recoil * 0.9 + bobY * 0.8,
      HIP_ROT.y + (ADS_ROT.y - HIP_ROT.y) * this.adsBlend + this.sway.x * 0.4,
      HIP_ROT.z + sprintRoll * hipWeight + this.sway.y * 0.5,
      "YXZ",
    );

    this.root.position.copy(pos);
    this.root.rotation.copy(rot);

    const targetFov = BASE_FOV + (ADS_FOV - BASE_FOV) * this.adsBlend;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 10);
    this.camera.updateProjectionMatrix();

    this.flash.intensity = Math.max(0, this.flash.intensity - dt * 420);
    if (now - this.lastShotHide > 50) this.flare.visible = this.flash.intensity > 2;
    this.rim.intensity = 0.45 + this.adsBlend * 0.35;
  }

  private lastShotHide = 0;

  /** 0 = wide hip fire, 1 = tight ADS — for spread multiplier. */
  adsAmount() {
    return this.adsBlend;
  }
}