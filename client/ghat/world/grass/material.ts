import * as THREE from "three";

export interface GrassUniforms {
  uTime: { value: number };
  uWind: { value: number };
  uWet: { value: number };
  uCam: { value: THREE.Vector3 };
  uWindDir: { value: THREE.Vector2 };
  uBase: { value: THREE.Color };
  uOlive: { value: THREE.Color };
  uVivid: { value: THREE.Color };
  uStraw: { value: THREE.Color };
  uStrawBase: { value: THREE.Color };
}

/** Grass `lush` at which blades are plain olive: below it they dry toward straw, above it green up. */
export const LUSH_OLIVE = 0.3;

export interface LayerUniforms {
  uFade: { value: THREE.Vector2 };
  uWidth: { value: number };
}

export function grassUniforms(): GrassUniforms {
  return {
    uTime: { value: 0 },
    uWind: { value: 0 },
    uWet: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    // South-west monsoon: blowing towards east-north-east (+x, -z).
    uWindDir: { value: new THREE.Vector2(0.92, -0.39).normalize() },
    uBase: { value: new THREE.Color(0x1d3a0b) },
    uOlive: { value: new THREE.Color(0x7f8c2c) },
    uVivid: { value: new THREE.Color(0x58b21c) },
    uStraw: { value: new THREE.Color(0xb59a5a) },
    uStrawBase: { value: new THREE.Color(0x6b5a32) },
  };
}

// The mesh sits at the world origin with an identity matrix, so `transformed` is world space.
const VERT_COMMON = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec3 uCam;
uniform vec2 uWindDir;
uniform vec2 uFade;
uniform float uWidth;
attribute vec4 aOff;
attribute vec4 aProp;
attribute float aT;

float grassScale() {
  float f = 1.0 - smoothstep(uFade.x, uFade.y, distance(aOff.xz, uCam.xz));
  return aProp.x * smoothstep(0.0, 0.25, f - aProp.z * 0.75);
}

vec3 grassRotate(vec3 v) {
  float c = cos(aOff.w);
  float s = sin(aOff.w);
  return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

vec3 grassWorld(vec3 p) {
  float s = grassScale();
  float t = aT;
  p.xz *= uWidth * sqrt(s);
  p.y *= s;
  p.x += aProp.w * t * t * s;
  p = grassRotate(p);
  float ph = dot(aOff.xz, uWindDir) * 0.12 - uTime * (0.8 + 1.6 * uWind);
  float gust = 0.5 + 0.5 * sin(ph) * (0.6 + 0.4 * sin(ph * 0.43 + aOff.x * 0.05));
  float bend = t * t * s * (0.06 + uWind * (0.15 + 0.45 * gust));
  float flutter = sin(uTime * (2.5 + 3.0 * aProp.z) + aProp.z * 40.0) * t * s * 0.04 * (0.3 + uWind);
  p.xz += uWindDir * bend + vec2(-uWindDir.y, uWindDir.x) * flutter;
  p.y -= bend * bend / max(s, 0.05) * 0.5;
  return aOff.xyz + p;
}
`;

function injectVertex(shader: THREE.WebGLProgramParametersWithUniforms, u: object, color: boolean): void {
  Object.assign(shader.uniforms, u);
  let vs = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${VERT_COMMON}${color ? "uniform vec3 uBase;\nuniform vec3 uOlive;\nuniform vec3 uVivid;\nuniform vec3 uStraw;\nuniform vec3 uStrawBase;\nvarying vec3 vGrassCol;" : ""}`)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = grassWorld(position);");
  if (color) {
    vs = vs
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal = grassRotate(objectNormal);")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        // Lush 0..${LUSH_OLIVE} is dry straw to olive, ${LUSH_OLIVE}..1 olive to monsoon green.
        float green = clamp((aProp.y - ${LUSH_OLIVE}) / ${(1 - LUSH_OLIVE).toFixed(2)}, 0.0, 1.0);
        float alive = clamp(aProp.y / ${LUSH_OLIVE}, 0.0, 1.0);
        vec3 tipCol = (aProp.y < ${LUSH_OLIVE} ? mix(uStraw, uOlive, alive) : mix(uOlive, uVivid, green)) * (0.85 + 0.3 * fract(aProp.z * 7.31));
        vGrassCol = mix(mix(uStrawBase, uBase, alive) * (0.8 + 0.4 * green), tipCol, smoothstep(0.0, 0.9, aT)) * mix(0.55, 1.0, aT);`,
      );
  }
  shader.vertexShader = vs;
}

export function grassMaterial(g: GrassUniforms, l: LayerUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    injectVertex(shader, { ...g, ...l }, true);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uWet;\nvarying vec3 vGrassCol;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vGrassCol * (1.0 - 0.4 * uWet);")
      // Undo the back-face flip: blade normals are bent up, so both sides should light alike.
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif");
  };
  return m;
}

export function grassDepthMaterial(g: GrassUniforms, l: LayerUniforms): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => injectVertex(shader, { ...g, ...l }, false);
  return m;
}

/** One clump: 3 crossed, curved, tapered blades (9 triangles), height 1. */
export function clumpGeometry(): THREE.BufferGeometry {
  const blades = 3;
  const pos: number[] = [];
  const nrm: number[] = [];
  const ts: number[] = [];
  const idx: number[] = [];
  const rows: [number, number][] = [[0, 0.05], [0.55, 0.035], [1, 0]];
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI + b * 0.4;
    const ax = Math.cos(a);
    const az = Math.sin(a);
    const fx = -az;
    const fz = ax;
    const ox = fx * 0.05 * (b - 1);
    const oz = fz * 0.05 * (b - 1);
    const n = new THREE.Vector3(fx * 0.4, 1, fz * 0.4).normalize();
    const base = pos.length / 3;
    for (const [t, w] of rows) {
      const lean = 0.22 * t * t;
      const sides = w > 0 ? [-w, w] : [0];
      for (const s of sides) {
        pos.push(ox + ax * s + fx * lean, t, oz + az * s + fz * lean);
        nrm.push(n.x, n.y, n.z);
        ts.push(t);
      }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("aT", new THREE.Float32BufferAttribute(ts, 1));
  g.setIndex(idx);
  return g;
}
