import * as THREE from "three";
import { MIRROR_ANCHORS } from "../vehicle/model/BusModel";

/** Layer for objects mirrors skip (grass): the main camera enables it. */
export const MAIN_ONLY_LAYER = 1;

const W = 160;
const H = 256;

/** Side mirrors as live render targets, refreshed one side per frame. */
export class Mirrors {
  readonly textures: [THREE.Texture, THREE.Texture];
  private targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private cams: [THREE.PerspectiveCamera, THREE.PerspectiveCamera];
  private flip = 0;
  private tmp = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    const mk = () => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: true });
    this.targets = [mk(), mk()];
    this.textures = [this.targets[0].texture, this.targets[1].texture];
    const cam = () => {
      const c = new THREE.PerspectiveCamera(34, W / H, 0.6, 600);
      c.layers.set(0);
      return c;
    };
    this.cams = [cam(), cam()];
  }

  /** Render one mirror from the bus root's current pose. */
  update(root: THREE.Object3D) {
    const i = this.flip;
    this.flip = 1 - this.flip;
    const anchor = i === 0 ? MIRROR_ANCHORS.left : MIRROR_ANCHORS.right;
    const cam = this.cams[i];
    root.updateWorldMatrix(true, false);
    cam.position.copy(anchor).applyMatrix4(root.matrixWorld);
    // Look back along the flank and a touch outward and down.
    const out = i === 0 ? 1 : -1;
    const target = this.tmp.set(anchor.x + out * 1.6, anchor.y - 0.7, anchor.z - 12).applyMatrix4(root.matrixWorld);
    cam.up.set(0, 1, 0);
    cam.lookAt(target);
    cam.updateMatrixWorld();

    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    const prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.targets[i]);
    r.render(this.scene, cam);
    r.setRenderTarget(prevTarget);
    r.shadowMap.autoUpdate = prevShadow;
  }

  dispose() {
    this.targets.forEach((t) => t.dispose());
  }
}

/**
 * The near-side (left) mirror sits outside the driver's field of view on a right-hand-drive bus,
 * so the cab view shows its live image as a framed inset at the left edge of the screen.
 */
export class LeftMirrorInset {
  readonly group = new THREE.Group();
  private glass: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private frame: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(texture: THREE.Texture) {
    const mat = (m: THREE.MeshBasicMaterial) => {
      m.depthTest = false;
      m.depthWrite = false;
      m.fog = false;
      return m;
    };
    this.glass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(new THREE.MeshBasicMaterial({ map: texture })));
    this.frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat(new THREE.MeshBasicMaterial({ color: 0x111111 })));
    this.frame.renderOrder = 998;
    this.glass.renderOrder = 999;
    this.glass.position.z = 0.001;
    this.group.add(this.frame, this.glass);
    this.group.traverse((o) => o.layers.set(MAIN_ONLY_LAYER));
    this.group.visible = false;
  }

  /** Pin to the left edge of `camera` (the group must be a child of it). */
  update(camera: THREE.PerspectiveCamera, visible: boolean) {
    this.group.visible = visible;
    if (!visible) return;
    const d = 0.5;
    const hh = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d;
    const hw = hh * camera.aspect;
    const h = hh * 0.62;
    const w = h * (W / H);
    this.glass.scale.set(w, h, 1);
    this.frame.scale.set(w + hh * 0.03, h + hh * 0.03, 1);
    this.group.position.set(-hw + w / 2 + hh * 0.06, -hh * 0.12, -d);
  }

  dispose() {
    this.glass.geometry.dispose();
    this.glass.material.dispose();
    this.frame.geometry.dispose();
    this.frame.material.dispose();
  }
}
