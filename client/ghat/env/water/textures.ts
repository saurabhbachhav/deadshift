import * as THREE from "three";
import { mulberry32 } from "../../core/noise";

/** Tileable ripple normal map from a handful of integer-frequency waves. */
export function rippleNormals(size = 128): THREE.DataTexture {
  const rng = mulberry32(71);
  const waves = Array.from({ length: 7 }, () => ({
    kx: Math.round((rng() - 0.5) * 10),
    kz: Math.round(2 + rng() * 9),
    a: 0.4 + rng(),
    p: rng() * Math.PI * 2,
  }));
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let dx = 0;
      let dz = 0;
      for (const w of waves) {
        const c = Math.cos(((w.kx * i + w.kz * j) / size) * Math.PI * 2 + w.p) * w.a;
        dx += c * w.kx;
        dz += c * w.kz;
      }
      const s = 0.035;
      const nx = -dx * s;
      const ny = -dz * s;
      const l = Math.hypot(nx, ny, 1);
      const o = (j * size + i) * 4;
      data[o] = ((nx / l) * 0.5 + 0.5) * 255;
      data[o + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      data[o + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      data[o + 3] = 255;
    }
  }
  return repeatTexture(new THREE.DataTexture(data, size, size));
}

/** Vertical white-water streaks with gaps, tileable along both axes (alpha in green for alphaMap). */
export function streaks(w = 64, h = 256): THREE.DataTexture {
  const rng = mulberry32(5);
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w; i++) {
    const base = 0.45 + rng() * 0.5;
    const k1 = 1 + Math.floor(rng() * 4);
    const k2 = 3 + Math.floor(rng() * 6);
    const p1 = rng() * 6.28;
    const p2 = rng() * 6.28;
    for (let j = 0; j < h; j++) {
      const t = (j / h) * Math.PI * 2;
      const v = base * (0.6 + 0.25 * Math.sin(t * k1 + p1) + 0.25 * Math.sin(t * k2 + p2));
      const a = Math.max(0, Math.min(1, v)) * 255;
      const o = (j * w + i) * 4;
      data[o] = a;
      data[o + 1] = a;
      data[o + 2] = a;
      data[o + 3] = 255;
    }
  }
  return repeatTexture(new THREE.DataTexture(data, w, h));
}

/** Soft round puff for mist sprites. */
export function puff(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const d = Math.hypot(i - size / 2 + 0.5, j - size / 2 + 0.5) / (size / 2);
      const a = Math.max(0, 1 - d) ** 2;
      const o = (j * size + i) * 4;
      data[o] = 255;
      data[o + 1] = 255;
      data[o + 2] = 255;
      data[o + 3] = a * 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function repeatTexture(t: THREE.DataTexture): THREE.DataTexture {
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
