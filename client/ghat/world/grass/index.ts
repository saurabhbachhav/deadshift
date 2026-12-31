import * as THREE from "three";
import { GrassLayer, type LayerConfig } from "./layer";
import { clumpGeometry, grassDepthMaterial, grassMaterial, grassUniforms, type GrassUniforms, type LayerUniforms } from "./material";

export interface GrassSample {
  y: number;
  /** 0 = no grass (road, rock, water, buildings) .. 1 = dense meadow. */
  density: number;
  /** 0 = dry straw, LUSH_OLIVE = olive, 1 = vivid monsoon green. */
  lush: number;
}

export interface GrassGround {
  /** Costs ~2 µs per call on the main thread — sample on a coarse grid (≈1.5–2 m) and interpolate/jitter, never per blade per frame. Return null outside the world. */
  sample(x: number, z: number): GrassSample | null;
}

export interface GrassOptions {
  /** Radius around the camera with grass, metres (e.g. 45 low .. 110 ultra). */
  radius: number;
  /** Multiplier on blade count (0.3 low .. 1.5 ultra). */
  density: number;
  shadows: boolean;
}

const BUILD_BUDGET_MS = 1.8;

interface LayerSlot {
  uniforms: LayerUniforms;
  material: THREE.MeshStandardMaterial;
  depth: THREE.MeshDepthMaterial;
  layer: GrassLayer | null;
}

function layerConfigs(opts: GrassOptions): [LayerConfig, LayerConfig] {
  const r = Math.max(10, opts.radius);
  const d = Math.max(0.05, opts.density);
  const nearR = Math.min(30, Math.max(12, r * 0.3));
  return [
    { tile: 8, radius: nearR, fadeStart: nearR * 0.55, perM2: 3.5 * d, height: 0.62, width: 1, seed: 1 },
    { tile: 16, radius: r, fadeStart: r * 0.65, perM2: 1.0 * d, height: 0.7, width: 1.3, seed: 2 },
  ];
}

export class Grass {
  readonly object: THREE.Object3D = new THREE.Group();
  private readonly uniforms: GrassUniforms = grassUniforms();
  private readonly clump = clumpGeometry();
  private readonly slots: LayerSlot[];
  private readonly camPos = new THREE.Vector3();
  private opts: GrassOptions;

  constructor(
    private readonly ground: GrassGround,
    opts: GrassOptions,
  ) {
    this.object.name = "grass";
    this.object.matrixAutoUpdate = false;
    this.slots = [0, 1].map(() => {
      const uniforms: LayerUniforms = { uFade: { value: new THREE.Vector2() }, uWidth: { value: 1 } };
      return {
        uniforms,
        material: grassMaterial(this.uniforms, uniforms),
        depth: grassDepthMaterial(this.uniforms, uniforms),
        layer: null,
      };
    });
    this.opts = { ...opts };
    this.rebuild();
  }

  /** wind 0..1; wet 0..1 darkens and adds sheen. Rebuild work is spread over frames (≤ ~2 ms per frame). */
  update(camera: THREE.Camera, dt: number, wind: number, wet: number): void {
    const u = this.uniforms;
    u.uTime.value += dt;
    u.uWind.value = THREE.MathUtils.clamp(wind, 0, 1);
    u.uWet.value = THREE.MathUtils.clamp(wet, 0, 1);
    camera.getWorldPosition(this.camPos);
    u.uCam.value.copy(this.camPos);
    const deadline = performance.now() + BUILD_BUDGET_MS;
    for (const s of this.slots) {
      s.material.roughness = 0.85 - 0.4 * u.uWet.value;
      s.layer?.update(this.camPos.x, this.camPos.z, deadline);
    }
  }

  /** Re-sample the ground, e.g. after the season changes. */
  refresh(): void {
    this.rebuild();
  }

  setOptions(opts: GrassOptions): void {
    const prev = this.opts;
    this.opts = { ...opts };
    if (prev.radius !== opts.radius || prev.density !== opts.density) this.rebuild();
    else if (prev.shadows !== opts.shadows) this.applyShadows();
  }

  private rebuild(): void {
    const cfgs = layerConfigs(this.opts);
    this.slots.forEach((s, i) => {
      if (s.layer) {
        this.object.remove(s.layer.mesh);
        s.layer.dispose();
      }
      s.layer = new GrassLayer(this.ground, cfgs[i], this.clump, s.uniforms, s.material, s.depth);
      this.object.add(s.layer.mesh);
    });
    this.applyShadows();
  }

  private applyShadows(): void {
    // Only the near layer casts: far blades are sub-texel in the shadow map anyway.
    this.slots.forEach((s, i) => {
      if (s.layer) s.layer.mesh.castShadow = this.opts.shadows && i === 0;
    });
  }

  dispose(): void {
    for (const s of this.slots) {
      if (s.layer) {
        this.object.remove(s.layer.mesh);
        s.layer.dispose();
        s.layer = null;
      }
      s.material.dispose();
      s.depth.dispose();
    }
    this.clump.dispose();
  }
}
