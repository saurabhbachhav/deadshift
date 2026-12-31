import * as THREE from "three";
import { type Road, type RoadKind, type RoadNet, STRUCT_TUNNEL } from "./network";
import { curveRows } from "./smooth";

/** Daylight reaching sample i: 1 in the open, fading to a dim floor a few metres into a tunnel. */
export function tunnelShade(r: Road, i: number): number {
  if (r.struct[i] !== STRUCT_TUNNEL) return 1;
  let d = 0;
  while (d < 12 && r.struct[i - d - 1] === STRUCT_TUNNEL && r.struct[i + d + 1] === STRUCT_TUNNEL) d++;
  return 1 - 0.8 * Math.min(1, d / 6);
}

const PIECE = 48;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, cols: string[], size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = cols[i % cols.length];
    g.fillRect(Math.random() * w, Math.random() * h, size * Math.random() + 0.5, size * Math.random() + 0.5);
  }
}

/** One texture per road kind. u runs across the full formation (shoulder to shoulder), v along 16 m. */
function roadTexture(kind: RoadKind, hwFrac: number): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  return canvasTex(W, H, (g) => {
    const a0 = W * (0.5 - hwFrac / 2);
    const a1 = W * (0.5 + hwFrac / 2);
    if (kind === "dirt") {
      g.fillStyle = "#7a5233";
      g.fillRect(0, 0, W, H);
      speckle(g, W, H, 9000, ["#8d6440", "#6a4529", "#9b7552", "#5c3b22"], 3);
      g.fillStyle = "rgba(60,38,20,0.35)";
      g.fillRect(W * 0.26, 0, W * 0.1, H);
      g.fillRect(W * 0.64, 0, W * 0.1, H);
      g.fillStyle = "rgba(90,130,40,0.35)";
      g.fillRect(W * 0.46, 0, W * 0.08, H);
      speckle(g, W, H, 900, ["#4e7a2a", "#3d6a1f"], 3);
      return;
    }
    // Laterite gravel shoulders.
    g.fillStyle = "#7d5a40";
    g.fillRect(0, 0, W, H);
    speckle(g, W, H, 5000, ["#8e6a4c", "#6b4a33", "#9a8070", "#5a4030"], 3);
    // Asphalt with aggregate, tar patches and tyre polish in the wheel paths.
    g.fillStyle = "#3a3b3d";
    g.fillRect(a0, 0, a1 - a0, H);
    speckle(g, a1 - a0, H, 12000, ["#46474a", "#2f3032", "#525356", "#28292b"], 2);
    g.save();
    g.translate(a0, 0);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(20,20,22,${0.15 + Math.random() * 0.2})`;
      g.beginPath();
      g.ellipse(Math.random() * (a1 - a0), Math.random() * H, 8 + Math.random() * 20, 12 + Math.random() * 40, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    const lane = (a1 - a0) / 2;
    g.fillStyle = "rgba(25,25,27,0.35)";
    for (const f of [0.28, 0.72]) {
      g.fillRect(a0 + lane * f - 6, 0, 12, H);
      g.fillRect(a0 + lane + lane * f - 6, 0, 12, H);
    }
    if (kind !== "village") {
      g.fillStyle = "#e9e6dc";
      g.fillRect(a0 + 4, 0, 5, H);
      g.fillRect(a1 - 9, 0, 5, H);
      g.fillStyle = "#f2efe6";
      for (let y = 0; y < H; y += 128) g.fillRect(W / 2 - 3, y + 20, 6, 70);
    }
    // Crumbling edge where asphalt meets gravel.
    speckle(g, 8, H, 400, ["#3a3b3d", "#7d5a40"], 3);
  });
}

/** Standing water in dips of the road surface: dark, mirror-smooth patches that fill as the road gets wet. */
function addPuddles(mat: THREE.MeshStandardMaterial, wet: { value: number }, threshold: number) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uWet = wet;
    s.vertexShader = "varying vec2 vPuddleXZ;\n" + s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nvPuddleXZ = (modelMatrix * vec4(transformed, 1.0)).xz;");
    s.fragmentShader =
      `uniform float uWet;
varying vec2 vPuddleXZ;
float puddleHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float puddleNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(puddleHash(i), puddleHash(i + vec2(1, 0)), f.x), mix(puddleHash(i + vec2(0, 1)), puddleHash(i + vec2(1, 1)), f.x), f.y);
}
` +
      s.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
float puddleN = puddleNoise(vPuddleXZ * 0.11) * 0.7 + puddleNoise(vPuddleXZ * 0.43) * 0.3;
float puddle = smoothstep(${threshold.toFixed(2)}, ${(threshold + 0.06).toFixed(2)}, puddleN) * smoothstep(0.35, 0.9, uWet);
roughnessFactor = mix(roughnessFactor, 0.03, puddle);
diffuseColor.rgb *= 1.0 - 0.55 * puddle;`,
      );
  };
}

export interface ParapetSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Unit normal pointing back toward the road centre. */
  nx: number;
  nz: number;
  y: number;
  road: number;
}

/** Road ribbons, parapets and milestones for the whole network (built once; culled per piece). */
export class RoadView {
  readonly group = new THREE.Group();
  readonly parapets: ParapetSegment[] = [];
  private materials = new Map<RoadKind, THREE.MeshStandardMaterial>();
  private disposables: { dispose(): void }[] = [];
  private wet = { value: 0 };

  constructor(net: RoadNet, shadows: boolean) {
    for (const kind of ["highway", "ghat", "village", "dirt"] as RoadKind[]) {
      const r = net.roads.find((x) => x.kind === kind);
      const frac = r ? r.spec.hw / r.flat : 0.75;
      const mat = new THREE.MeshStandardMaterial({
        map: roadTexture(kind, frac),
        vertexColors: true,
        roughness: kind === "dirt" ? 0.98 : 0.86,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      addPuddles(mat, this.wet, kind === "dirt" ? 0.5 : 0.62);
      this.materials.set(kind, mat);
      this.disposables.push(mat, mat.map!);
    }
    for (const r of net.roads) this.buildRibbon(r);
    this.buildParapets(net, shadows);
    this.buildMilestones(net);
  }

  /** Wet roads darken and turn glossy. */
  setWet(w: number) {
    this.wet.value = w;
    for (const [kind, m] of this.materials) {
      const dry = kind === "dirt" ? 0.98 : 0.86;
      m.roughness = dry - w * (kind === "dirt" ? 0.3 : 0.4);
      m.color.setScalar(1 - w * 0.38);
    }
  }

  private buildRibbon(r: Road) {
    const hw = r.spec.hw;
    const flat = r.flat;
    const lats = [-flat, -hw, -hw * 0.5, 0, hw * 0.5, hw, flat];
    const mat = this.materials.get(r.kind)!;
    for (let start = 0; start < r.n - 1; start += PIECE) {
      const end = Math.min(r.n - 1, start + PIECE);
      const line: { x: number; y: number; z: number; h: number; s: number; shade: number }[] = [];
      for (let i = start; i < end; i++) {
        const a = tunnelShade(r, i);
        const b = tunnelShade(r, i + 1);
        curveRows(r, i).forEach((p, n, all) => line.push({ ...p, shade: a + ((b - a) * n) / all.length }));
      }
      line.push({ x: r.x[end], y: r.y[end], z: r.z[end], h: r.h[end], s: r.s[end], shade: tunnelShade(r, end) });
      const rows = line.length;
      const pos = new Float32Array(rows * lats.length * 3);
      const uv = new Float32Array(rows * lats.length * 2);
      const col = new Float32Array(rows * lats.length * 3);
      const idx: number[] = [];
      for (let k = 0; k < rows; k++) {
        const p = line[k];
        const c = Math.cos(p.h);
        const s = Math.sin(p.h);
        lats.forEach((l, j) => {
          const o = k * lats.length + j;
          col[o * 3] = col[o * 3 + 1] = col[o * 3 + 2] = p.shade;
          const drop = Math.abs(l) > hw ? 0.06 * (Math.abs(l) - hw) : 0;
          pos[o * 3] = p.x + c * l;
          pos[o * 3 + 1] = p.y - drop + 0.04;
          pos[o * 3 + 2] = p.z - s * l;
          uv[o * 2] = (l + flat) / (2 * flat);
          uv[o * 2 + 1] = (p.s / 16) % 4096;
        });
        if (k < rows - 1) {
          for (let j = 0; j < lats.length - 1; j++) {
            const a = k * lats.length + j;
            const b = a + 1;
            const cc = a + lats.length;
            const d = cc + 1;
            // Counter-clockwise seen from above (b is to the left of a, cc ahead of it).
            idx.push(a, cc, b, b, cc, d);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.disposables.push(g);
    }
  }

  private buildParapets(net: RoadNet, shadows: boolean) {
    type Run = { r: Road; side: number; i: number };
    const runs: Run[] = [];
    for (const r of net.roads) {
      for (const [side, arr] of [[1, r.parL], [-1, r.parR]] as const) {
        for (let i = 0; i < r.n - 1; i++) if (arr[i] && arr[i + 1]) runs.push({ r, side, i });
      }
    }
    const wallGeo = new THREE.BoxGeometry(1, 0.5, 0.34);
    wallGeo.translate(0, 0.25, 0);
    const postGeo = new THREE.BoxGeometry(0.26, 0.95, 0.26);
    postGeo.translate(0, 0.475, 0);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.9 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const walls = new THREE.InstancedMesh(wallGeo, wallMat, runs.length);
    const posts = new THREE.InstancedMesh(postGeo, postMat, runs.length * 2);
    walls.castShadow = posts.castShadow = shadows;
    walls.receiveShadow = posts.receiveShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const yellow = new THREE.Color(0xf2c21b);
    const black = new THREE.Color(0x141414);
    let p = 0;
    runs.forEach(({ r, side, i }, n) => {
      const lat = side * (r.flat - 0.15);
      const a = r.point(i, lat);
      const b = r.point(i + 1, lat);
      const drop = 0.06 * r.spec.shoulder;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz) - Math.PI / 2;
      q.setFromAxisAngle(up, yaw);
      m.compose(new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2 - drop, (a.z + b.z) / 2), q, new THREE.Vector3(len + 0.05, 1, 1));
      walls.setMatrixAt(n, m);
      for (let k = 0; k < 2; k++) {
        const t = k / 2;
        m.compose(new THREE.Vector3(a.x + dx * t, a.y + (b.y - a.y) * t - drop, a.z + dz * t), q, new THREE.Vector3(1, 1, 1));
        posts.setMatrixAt(p, m);
        posts.setColorAt(p, (i * 2 + k) % 2 === 0 ? yellow : black);
        p++;
      }
      // Normal toward the road: the left normal of travel is (cos h, -sin h); flip for the right side.
      const h = r.h[i];
      this.parapets.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, nx: -side * Math.cos(h), nz: side * Math.sin(h), y: a.y - drop, road: r.id });
    });
    walls.instanceMatrix.needsUpdate = true;
    posts.instanceMatrix.needsUpdate = true;
    if (posts.instanceColor) posts.instanceColor.needsUpdate = true;
    walls.computeBoundingSphere();
    posts.computeBoundingSphere();
    this.group.add(walls, posts);
    this.disposables.push(wallGeo, postGeo, wallMat, postMat, walls, posts);
  }

  private buildMilestones(net: RoadNet) {
    const bodyGeo = new THREE.BoxGeometry(0.5, 0.62, 0.22);
    bodyGeo.translate(0, 0.31, 0);
    const capGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.22, 16, 1, false, 0, Math.PI);
    capGeo.rotateZ(Math.PI / 2);
    capGeo.rotateY(Math.PI / 2);
    capGeo.translate(0, 0.62, 0);
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.8 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.7 });
    this.disposables.push(bodyGeo, capGeo, white, yellow);
    const faceGeo = new THREE.PlaneGeometry(0.46, 0.5);
    this.disposables.push(faceGeo);
    for (const ks of net.kmStones) {
      const r = net.roads[ks.road];
      const p = r.point(ks.i, ks.side * (r.flat + 0.5));
      const grp = new THREE.Group();
      grp.position.set(p.x, p.y - 0.1, p.z);
      // Face oncoming traffic.
      grp.rotation.y = r.h[Math.min(ks.i, r.n - 1)] + Math.PI;
      grp.add(new THREE.Mesh(bodyGeo, white), new THREE.Mesh(capGeo, yellow));
      const tex = canvasTex(128, 140, (g) => {
        g.fillStyle = "#f4f1e8";
        g.fillRect(0, 0, 128, 140);
        g.fillStyle = "#1b1b1b";
        g.textAlign = "center";
        let size = 26;
        g.font = `700 ${size}px 'Rajdhani', 'Arial Narrow', sans-serif`;
        while (g.measureText(ks.text.toUpperCase()).width > 118 && size > 12) g.font = `700 ${--size}px 'Rajdhani', 'Arial Narrow', sans-serif`;
        g.fillText(ks.text.toUpperCase(), 64, 44);
        g.font = "800 54px 'Rajdhani', 'Arial Black', sans-serif";
        g.fillText(String(ks.km), 64, 112);
      });
      tex.wrapT = THREE.ClampToEdgeWrapping;
      const face = new THREE.Mesh(faceGeo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
      face.position.set(0, 0.3, 0.115);
      grp.add(face);
      this.disposables.push(tex, face.material as THREE.Material);
      this.group.add(grp);
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
