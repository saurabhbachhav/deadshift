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
