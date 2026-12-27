import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

export type GfxQuality = "high" | "medium" | "low";

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec2 p = vUv * 2.0 - 1.0;
      float vig = dot(p, p);
      float edge = smoothstep(0.25, 1.05, vig);
      color.rgb *= mix(1.0, 1.0 - uStrength, edge);
      gl_FragColor = color;
    }`,
};

/**
 * FXAA, restrained bloom (torch / muzzle), optional vignette for night haunt.
 * Falls back to direct rendering when quality is low.
 */
export class GfxPost {
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private vignette: ShaderPass;
  private fxaa: FXAAPass;
  private output: OutputPass;
  private quality: GfxQuality = "high";
  private night = true;
  private bloomBoost = 0;
  private bloomBoostUntil = 0;
  private torchNorm = 0;
  private size = new THREE.Vector2();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.Camera,
  ) {
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.35, 0.92);
    this.composer.addPass(this.bloom);

    this.vignette = new ShaderPass(VignetteShader);
    this.composer.addPass(this.vignette);

    this.fxaa = new FXAAPass();
    this.composer.addPass(this.fxaa);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.applyQuality();
    this.setNight(true);
  }

  private overlay: { scene: THREE.Scene; camera: THREE.Camera; pass: RenderPass } | null = null;

  /** First-person weapon: drawn after the world on a cleared depth buffer, with its own lights. */
  setOverlay(scene: THREE.Scene, camera: THREE.Camera) {
    const pass = new RenderPass(scene, camera);
    pass.clear = false;
    pass.clearDepth = true;
    this.composer.insertPass(pass, 1);
    this.overlay = { scene, camera, pass };
  }

  setNight(night: boolean) {
    this.night = night;
    // Complements CSS `.haunt-vignette` — subtle in-shader edge darkening at night only.
    this.vignette.uniforms.uStrength.value = night ? 0.28 : 0.06;
    this.applyQuality();
  }

  /** Short boost when the stapler muzzle flashes. */
  pulseMuzzle(now = performance.now()) {
    this.bloomBoost = 1;
    this.bloomBoostUntil = now + 95;
  }

  /** Torch intensity drives a tiny bloom lift so the beam reads warmer, not a full-screen wash. */
  setTorchBloom(intensity: number, maxIntensity = 75) {
    this.torchNorm = Math.min(1, intensity / Math.max(1, maxIntensity));
  }

  setQuality(q: GfxQuality) {
    if (q === this.quality) return;
    this.quality = q;
    this.applyQuality();
    this.setNight(this.night);
  }

  resize(width: number, height: number, pixelRatio: number) {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.bloom.setSize(width, height);
    this.size.set(width, height);
    this.fxaa.setSize(width, height);
  }

  render(now = performance.now()) {
    if (this.quality === "low") {
      this.renderer.render(this.scene, this.camera);
      if (this.overlay) {
        this.renderer.autoClear = false;
        this.renderer.clearDepth();
        this.renderer.render(this.overlay.scene, this.overlay.camera);
        this.renderer.autoClear = true;
      }
      return;
    }

    if (now < this.bloomBoostUntil) {
      const t = 1 - (now - (this.bloomBoostUntil - 95)) / 95;
      this.bloom.strength = 0.32 + this.bloomBoost * 0.55 * Math.max(0, t);
      this.bloom.threshold = 0.88;
    } else {
      this.bloom.strength = 0.28 + this.torchNorm * 0.14;
      this.bloom.threshold = 0.9 - this.torchNorm * 0.04;
    }

    this.composer.render();
  }

  dispose() {
    this.composer.dispose();
    this.bloom.dispose();
    this.vignette.dispose();
    this.fxaa.dispose();
    this.output.dispose();
    this.renderPass.dispose();
    this.overlay?.pass.dispose();
  }

  private applyQuality() {
    const high = this.quality === "high";
    const medium = this.quality === "medium";
    this.bloom.enabled = high;
    this.fxaa.enabled = high || medium;
    this.vignette.enabled = this.night && (high || medium);
  }
}