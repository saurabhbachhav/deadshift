import * as THREE from "three";
import { mulberry32 } from "../../core/noise";
import { escarpmentT, GHATS_HALF } from "../../world/layout";
import { puff } from "../water/textures";

const VERT = /* glsl */ `
attribute vec3 center;
attribute vec2 corner;
attribute float size;
attribute float shade;
uniform float uTime;
uniform vec2 uDrift;
uniform vec3 uCam;
uniform float uRange;
uniform float uBob;
varying vec2 vUv;
varying float vShade;
varying float vFade;
#include <fog_pars_vertex>
void main() {
  vec3 c = center;
  if (uRange > 0.0) {
    // High clouds drift with the wind and wrap around the camera.
    vec2 p = c.xz + uDrift * uTime - uCam.xz;
    p = mod(p + uRange, 2.0 * uRange) - uRange;
    c.xz = uCam.xz + p;
    vFade = 1.0 - smoothstep(uRange * 0.55, uRange, length(p));
  } else {
    c.y += sin(uTime * 0.05 + c.x * 0.013 + c.z * 0.009) * uBob;
    // Thin out as the camera drives into a bank rather than whiting out the screen.
    vFade = smoothstep(40.0, 160.0, distance(c, uCam));
  }
  vec4 mvPosition = modelViewMatrix * vec4(c, 1.0);
  mvPosition.xy += corner * size;
  gl_Position = projectionMatrix * mvPosition;
  vUv = corner * 0.5 + 0.5;
  vShade = shade;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uLit;
uniform vec3 uDark;
uniform float uOpacity;
varying vec2 vUv;
varying float vShade;
varying float vFade;
#include <fog_pars_fragment>
void main() {
  float a = texture2D(uMap, vUv).a * uOpacity * vFade;
  if (a < 0.004) discard;
  vec3 col = mix(uDark, uLit, clamp(vUv.y * 0.75 + vShade * 0.45 - 0.1, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

interface Puff {
  x: number;
  y: number;
  z: number;
  size: number;
  shade: number;
}

function puffMesh(puffs: Puff[], map: THREE.Texture, high: boolean): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("corner", new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Array(12).fill(0), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute("center", new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap((p) => [p.x, p.y, p.z])), 3));
  g.setAttribute("size", new THREE.InstancedBufferAttribute(new Float32Array(puffs.map((p) => p.size)), 1));
  g.setAttribute("shade", new THREE.InstancedBufferAttribute(new Float32Array(puffs.map((p) => p.shade)), 1));
  g.instanceCount = puffs.length;
  const m = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uDrift: { value: new THREE.Vector2(4, 1.5) },
        uCam: { value: new THREE.Vector3() },
        uRange: { value: high ? 3000 : 0 },
        uBob: { value: high ? 0 : 6 },
        uMap: { value: map },
        uLit: { value: new THREE.Color(1, 1, 1) },
        uDark: { value: new THREE.Color(0.6, 0.62, 0.66) },
        uOpacity: { value: 0.6 },
      },
    ]),
    transparent: true,
    depthWrite: false,
    // High clouds sit far beyond the fog; they fade by distance instead.
    fog: !high,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = high ? -1 : 2;
  return mesh;
}

/** Monsoon cloud deck overhead and mist banks clinging to the escarpment below the plateau. */
export class Clouds {
  readonly group = new THREE.Group();
  private high: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private banks: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private map = puff(64);
  private time = 0;

  constructor(height: (x: number, z: number) => number) {
    const rng = mulberry32(1906);
    const high: Puff[] = [];
    for (let k = 0; k < 110; k++) {
      const cx = (rng() - 0.5) * 6000;
      const cz = (rng() - 0.5) * 6000;
      const cy = 1250 + (rng() - 0.5) * 260;
      const n = 5 + Math.floor(rng() * 6);
      for (let j = 0; j < n; j++) {
        const s = 140 + rng() * 220;
        high.push({ x: cx + (rng() - 0.5) * 520, y: cy + (rng() - 0.3) * 90, z: cz + (rng() - 0.5) * 520, size: s, shade: rng() });
      }
    }
    const banks: Puff[] = [];
    let tries = 0;
    while (banks.length < 420 && tries++ < 6000) {
      const x = (rng() - 0.5) * 2 * (GHATS_HALF - 300);
      const z = (rng() - 0.5) * 2 * (GHATS_HALF - 300);
      const t = escarpmentT(x, z);
      if (t < 0.3 || t > 0.7) continue;
      const y = height(x, z);
      if (y < 200 || y > 540) continue;
      const n = 6 + Math.floor(rng() * 6);
      // A bank strings along the cliff, low and wide.
      const a = rng() * Math.PI * 2;
      for (let j = 0; j < n; j++) {
        const d = (j - n / 2) * (40 + rng() * 30);
        banks.push({ x: x + Math.cos(a) * d + (rng() - 0.5) * 50, y: y + 25 + rng() * 45, z: z + Math.sin(a) * d + (rng() - 0.5) * 50, size: 70 + rng() * 80, shade: 0.4 + rng() * 0.6 });
      }
    }
    this.high = puffMesh(high, this.map, true);
    this.banks = puffMesh(banks, this.map, false);
    this.group.add(this.high, this.banks);
  }

  /** light: lit-side colour of the sky (linear); overcast and mist 0..1. */
  update(dt: number, cam: THREE.Vector3, range: number, day: number, overcast: number, mist: number, sunCol: THREE.Color) {
    this.time += dt;
    for (const m of [this.high, this.banks]) {
      const u = m.material.uniforms;
      u.uTime.value = this.time;
      (u.uCam.value as THREE.Vector3).copy(cam);
      const lit = u.uLit.value as THREE.Color;
      lit.setRGB(1, 1, 1).lerp(sunCol, 0.35 * (1 - overcast)).multiplyScalar((0.08 + 0.95 * day) * (1 - 0.72 * overcast));
      (u.uDark.value as THREE.Color).copy(lit).multiplyScalar(0.5 + 0.1 * (1 - overcast));
    }
    const hu = this.high.material.uniforms;
    hu.uRange.value = Math.min(3200, range * 0.85);
    hu.uOpacity.value = 0.32 + 0.55 * overcast;
    const bu = this.banks.material.uniforms;
    bu.uOpacity.value = (0.32 + 0.3 * Math.max(overcast, mist)) * (0.5 + 0.5 * day);
  }

  dispose() {
    for (const m of [this.high, this.banks]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.map.dispose();
  }
}
