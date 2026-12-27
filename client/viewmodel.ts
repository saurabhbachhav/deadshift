import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { WeaponId } from "../shared/game";
import { attachBodyRifle, buildRifle, disposeGunParts, RIFLE_SIGHT, RifleLook, rifleLookFor, RifleParts } from "./gunMesh";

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
  weapon: WeaponId;
  night: boolean;
}

const HIP_POS = new THREE.Vector3(0.2, -0.145, -0.44);
const HIP_ROT = new THREE.Euler(0.08, 0.2, -0.04, "YXZ");
/** Red dot sits on the camera axis about 22 cm from the eye. */
const ADS_POS = new THREE.Vector3(-RIFLE_SIGHT.x, -RIFLE_SIGHT.y, -0.22 - RIFLE_SIGHT.z);
const ADS_ROT = new THREE.Euler(0, 0, 0, "YXZ");
const VM_FOV = 64;
const VM_ADS_FOV = 50;
const THROW_MS = 650;
/** World-space flash sits roughly where the barrel tip is on screen. */
const WORLD_FLASH = new THREE.Vector3(0.12, -0.12, -0.8);

const muzzleWorld = new THREE.Vector3();

/**
 * First-person rifle. Lives in its own scene and camera (drawn after the world on a cleared
 * depth buffer) so the camera torch cannot blow it out and walls never clip through it.
 */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(VM_FOV, 1, 0.01, 10);
  readonly root = new THREE.Group();
  private vmFlash = new THREE.PointLight(0xffc266, 0, 1.6, 2);
  private worldFlash = new THREE.PointLight(0xffc266, 0, 8, 2);
  private flare: THREE.Mesh;
  private streak: THREE.Mesh;
  private parts: RifleParts;
  private look: RifleLook = "ak";
  private body: { group: THREE.Group; parts: RifleParts } | null = null;
  private sway = new THREE.Vector2();
  private kick = 0;
  private kickRot = 0;
  private adsBlend = 0;
  private reloadAnim = 0;
  private hemi = new THREE.HemisphereLight(0xd7e0e8, 0x26221e, 1);
  private key = new THREE.DirectionalLight(0xfff0dc, 2.4);
  private rim = new THREE.DirectionalLight(0xcfd8ff, 0.5);
  private envTex: THREE.Texture;
  private lastShotHide = 0;
  private throwFrom = -Infinity;
  private hand = new THREE.Group();

  constructor(
    private world: THREE.PerspectiveCamera,
    flareTex: THREE.Texture,
    renderer: THREE.WebGLRenderer,
  ) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;

    this.key.position.set(1.2, 1.6, 0.8);
    this.rim.position.set(-1.4, 0.6, -1.2);
    this.scene.add(this.hemi, this.key, this.rim, this.camera);
    this.camera.add(this.root);

    this.parts = buildRifle(this.look);
    this.root.add(this.parts.root);

    const flashMat = new THREE.MeshBasicMaterial({
      map: flareTex,
      color: 0xffd9a0,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.flare = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), flashMat);
    this.streak = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.26), flashMat);
    this.flare.visible = this.streak.visible = false;
    this.mountFlash();

    const glove = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.1), new THREE.MeshStandardMaterial({ color: 0x23211e, roughness: 0.9 }));
    const nade = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.6 }));
    nade.scale.set(1, 1.25, 1);
    nade.position.set(0, 0.04, -0.03);
    this.hand.add(glove, nade);
    this.hand.visible = false;
    this.camera.add(this.hand);
  }

  private mountFlash() {
    const fp = this.root.visible || !this.body;
    const muzzle = fp ? this.parts.muzzle : this.body!.parts.muzzle;
    muzzle.add(this.flare, this.streak, this.vmFlash);
    this.flare.position.set(0, 0, -0.03);
    this.streak.position.set(0, 0, -0.12);
    this.streak.rotation.set(Math.PI / 2, 0, 0);
    if (fp) {
      this.world.add(this.worldFlash);
      this.worldFlash.position.copy(WORLD_FLASH);
    } else {
      muzzle.add(this.worldFlash);
      this.worldFlash.position.set(0, 0, -0.1);
    }
  }

  private setLook(look: RifleLook) {
    if (look === this.look) return;
    this.look = look;
    this.root.remove(this.parts.root);
    disposeGunParts(this.parts.meshes);
    this.parts = buildRifle(look);
    this.root.add(this.parts.root);
    if (this.body) this.attachBody(this.body.group);
    this.mountFlash();
  }

  /** Puts a matching rifle on the third-person body; tracers come from it when the viewmodel is hidden. */
  attachBody(group: THREE.Group) {
    this.detachBody();
    this.body = { group, parts: attachBodyRifle(group, this.look) };
    this.mountFlash();
  }

  private detachBody() {
    if (!this.body) return;
    this.body.group.remove(this.body.parts.root);
    disposeGunParts(this.body.parts.meshes);
    this.body = null;
  }

  dispose() {
    this.flare.removeFromParent();
    this.streak.removeFromParent();
    this.worldFlash.removeFromParent();
    this.flare.geometry.dispose();
    this.streak.geometry.dispose();
    this.hand.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    (this.flare.material as THREE.Material).dispose();
    disposeGunParts(this.parts.meshes);
    this.detachBody();
    this.vmFlash.dispose();
    this.worldFlash.dispose();
    this.envTex.dispose();
  }

  muzzleWorldPosition(out = muzzleWorld) {
    if (!this.root.visible && this.body) {
      this.body.parts.muzzle.updateMatrixWorld(true);
      return this.body.parts.muzzle.getWorldPosition(out);
    }
    // The viewmodel camera sits at the origin of its scene, so its world space is the eye's view space.
    this.parts.muzzle.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(this.parts.muzzle.matrixWorld);
    this.world.updateMatrixWorld();
    return out.applyMatrix4(this.world.matrixWorld);
  }

  onShot(now: number, strength = 1) {
    this.kick = Math.min(0.06, this.kick + 0.022 * strength);
    this.kickRot = Math.min(0.16, this.kickRot + 0.06 * strength);
    this.vmFlash.intensity = 6;
    this.worldFlash.intensity = 28;
    this.flare.rotation.z = Math.random() * Math.PI;
    this.streak.rotation.y = Math.random() * Math.PI;
    const s = 0.8 + Math.random() * 0.5;
    this.flare.scale.setScalar(s);
    this.streak.scale.set(s, 0.8 + Math.random() * 0.6, 1);
    this.flare.visible = this.streak.visible = true;
    this.lastShotHide = now;
  }

  onReloadStart() {
    this.reloadAnim = 0;
  }

  onThrow(now: number) {
    this.throwFrom = now;
  }

  update(m: ViewModelMotion) {
    const { dt, now, stride, moving, sprinting, mouseX, mouseY, recoil, ads, reloading, reloadT, reloadMs, visible } = m;
    this.setLook(rifleLookFor(m.weapon));
    if (this.root.visible !== visible) {
      this.root.visible = visible;
      this.mountFlash();
    }
    if (this.body) this.body.parts.root.visible = !visible;

    // Day: bright office key light. Night: the torch is the key light, so stay moody but readable.
    this.hemi.intensity = m.night ? 0.18 : 0.4;
    this.key.intensity = m.night ? 0.9 : 1.5;
    this.scene.environmentIntensity = m.night ? 0.15 : 0.3;

    this.adsBlend += ((ads && !reloading ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 14);
    const hipWeight = 1 - this.adsBlend;
    // Aiming steadies the gun so the dot stays on the crosshair.
    const steady = 1 - this.adsBlend * 0.85;

    const swayTargetX = THREE.MathUtils.clamp(-mouseX * 0.00035, -0.06, 0.06);
    const swayTargetY = THREE.MathUtils.clamp(-mouseY * 0.00028, -0.05, 0.05);
    this.sway.x += (swayTargetX - this.sway.x) * Math.min(1, dt * 12);
    this.sway.y += (swayTargetY - this.sway.y) * Math.min(1, dt * 12);

    const bob = moving ? Math.sin(stride * 2) : 0;
    const bobY = bob * (sprinting ? 0.018 : 0.012) * steady;
    const bobX = (moving ? Math.cos(stride) : 0) * (sprinting ? 0.014 : 0.009) * steady;
    const sprintRoll = sprinting && moving ? 0.12 : 0;

    const breath = now * 0.0018;
    const idleY = Math.sin(breath) * 0.0035 * steady;
    const idleX = Math.cos(breath * 0.7) * 0.002 * steady;

    this.kick = Math.max(0, this.kick - dt * 0.9);
    this.kickRot = Math.max(0, this.kickRot - dt * 1.6);

    if (reloading && reloadMs > 0) this.reloadAnim = Math.min(1, reloadT / reloadMs);
    else this.reloadAnim = Math.max(0, this.reloadAnim - dt * 4);

    // Reload: tilt the gun, drop the mag, seat a new one, rack the charging handle.
    const r = this.reloadAnim;
    const magDrop = r < 0.3 ? (r / 0.3) ** 2 * 0.22 : r < 0.5 ? 0.22 : r < 0.7 ? (1 - (r - 0.5) / 0.2) ** 2 * 0.22 : 0;
    const rack = r > 0.72 && r < 0.92 ? Math.sin(((r - 0.72) / 0.2) * Math.PI) * 0.07 : 0;
    const tilt = Math.sin(Math.min(1, r) * Math.PI);
    this.parts.mag.position.set(0, -0.035 - magDrop, -0.135 - magDrop * 0.25);
    this.parts.mag.rotation.x = magDrop * 0.8;
    this.parts.bolt.position.z = 0.02 + rack;

    // Throw: the rifle dips out of the way while the free hand lobs the grenade up and forward.
    const tt = (now - this.throwFrom) / THROW_MS;
    const throwing = visible && tt >= 0 && tt < 1;
    const dip = throwing ? Math.sin(tt * Math.PI) : 0;
    this.hand.visible = throwing && tt < 0.62;
    if (this.hand.visible) {
      const a = tt / 0.62;
      this.hand.position.set(0.16 - a * 0.1, -0.2 + Math.sin(a * Math.PI) * 0.16, -0.32 - a * 0.22);
      this.hand.rotation.set(-0.6 + a * 1.4, 0.2, 0);
    }

    const sx = this.sway.x * steady;
    const sy = this.sway.y * steady;
    const pos = HIP_POS.clone().lerp(ADS_POS, this.adsBlend);
    pos.x += bobX + sx + idleX - tilt * 0.03 + dip * 0.04;
    pos.y += bobY + sy + idleY - this.kick * 0.25 - tilt * 0.04 - (sprinting && moving ? 0.03 * hipWeight : 0) - dip * 0.2;
    pos.z += this.kick + recoil * 0.3;

    const rot = new THREE.Euler(
      HIP_ROT.x + (ADS_ROT.x - HIP_ROT.x) * this.adsBlend + this.kickRot * 0.5 + recoil * 0.4 + bobY * 0.8 + tilt * 0.25 - dip * 0.7,
      HIP_ROT.y + (ADS_ROT.y - HIP_ROT.y) * this.adsBlend + sx * 0.4 + sprintRoll * 0.6 * hipWeight,
      HIP_ROT.z + sprintRoll * hipWeight + sy * 0.5 + tilt * 0.55,
      "YXZ",
    );
    this.root.position.copy(pos);
    this.root.rotation.copy(rot);

    this.camera.aspect = this.world.aspect;
    this.camera.fov = VM_FOV + (VM_ADS_FOV - VM_FOV) * this.adsBlend;
    this.camera.updateProjectionMatrix();

    const fade = Math.exp(-dt * 30);
    this.vmFlash.intensity *= fade;
    this.worldFlash.intensity *= fade;
    if (now - this.lastShotHide > 50) this.flare.visible = this.streak.visible = this.worldFlash.intensity > 2;
    this.parts.dot.color.setRGB(1.6, 0.06, 0.04).multiplyScalar(0.5 + this.adsBlend);
  }

  /** 0 = wide hip fire, 1 = tight ADS — for spread multiplier. */
  adsAmount() {
    return this.adsBlend;
  }
}
