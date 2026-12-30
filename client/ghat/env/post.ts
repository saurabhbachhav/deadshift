import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { QualityPreset } from "../core/settings";

type Quality = QualityPreset["post"];

const Vignette = {
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 0.25 }, uFade: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uStrength; uniform float uFade;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 p = vUv * 2.0 - 1.0;
      c.rgb *= mix(1.0, 1.0 - uStrength, smoothstep(0.3, 1.25, dot(p, p)));
      c.rgb *= 1.0 - uFade;
      gl_FragColor = c;
    }`,
};

/** Bloom for lamps and sun, a soft vignette and FXAA; plain rendering on low. */
export class BusPost {
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private vignette: ShaderPass;
  private fxaa: FXAAPass;
  private passes: { dispose(): void }[];
  private quality: Quality = "high";

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.Camera) {
    this.composer = new EffectComposer(renderer);
    const render = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.5, 0.86);
    this.vignette = new ShaderPass(Vignette);
    this.fxaa = new FXAAPass();
    const out = new OutputPass();
    for (const p of [render, this.bloom, this.vignette, out, this.fxaa]) this.composer.addPass(p);
    this.passes = [render, this.bloom, this.vignette, this.fxaa, out];
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.bloom.enabled = q === "high";
    this.fxaa.enabled = q !== "low";
  }

  setNight(night: number) {
    // Bloom sees linear HDR: by day only sun glints and lamps should exceed the threshold.
    this.bloom.strength = 0.1 + night * 0.4;
    this.bloom.threshold = 2.4 - night * 1.6;
    this.bloom.radius = 0.35;
    this.vignette.uniforms.uStrength.value = 0.18 + night * 0.12;
  }

  resize(w: number, h: number, dpr: number) {
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
  }

  render(fade: number) {
    if (this.quality === "low" && fade <= 0) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.vignette.uniforms.uFade.value = fade;
    this.composer.render();
  }

  dispose() {
    for (const p of this.passes) p.dispose();
    this.composer.dispose();
  }
}
