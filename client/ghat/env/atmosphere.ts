import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { clamp, lerp, smoothstep } from "../core/noise";

export type Weather = "clear" | "rain" | "fog";
export type TimeMode = "day" | "night" | "cycle";

const RAIN_DROPS = 2400;
const RAIN_BOX = { w: 70, h: 36 };

const DAY_FOG = new THREE.Color(0xa9c2da);
const DUSK_FOG = new THREE.Color(0xd89a70);
const NIGHT_FOG = new THREE.Color(0x0b1120);
const OVERCAST_FOG = new THREE.Color(0x8b949c);
const MIST_FOG = new THREE.Color(0xb9c0c5);
const MIST_NIGHT = new THREE.Color(0x1b2027);
const MOON_DIR = new THREE.Vector3(-0.35, 0.75, 0.55).normalize();

export class Atmosphere {
  sky = new Sky();
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a4030, 0.8);
  fog: THREE.Fog;
  time = 10.5;
  mode: TimeMode = "day";
  weather: Weather = "clear";
  /** Smoothed 0..1 amounts so toggles fade instead of snapping. */
  rain = 0;
  mist = 0;
  wet = 0;
  night = 0;
  /** Under cover (in a tunnel): no rain falls around the camera. */
  sheltered = false;
  /** Current lightning brightness 0..~1.4. */
  flash = 0;
  /** Distances (m) of strikes since last drained, for thunder. */
  strikes: number[] = [];
  /** Horizontal look direction, so most bolts land where the player can see them. */
  viewDir = new THREE.Vector3(0, 0, 1);
  private bolt: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private boltTimer = 10;
  private flashT = 10;
  private flashPeak = 0;
  sunDir = new THREE.Vector3();
  sunCol = new THREE.Color();
  amb = new THREE.Color();
  fogCol = new THREE.Color();
  private stars: THREE.Points;
  private rainLines: THREE.LineSegments;
  private rainPos: Float32Array;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene = new THREE.Scene();
  private envSky = new Sky();
  private envKey = "";
  private envTimer = 0;
  private fogFar = 900;
  private tmpCol = new THREE.Color();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.sky.scale.setScalar(8000);
    // The physical sky is far brighter than the exposure the terrain needs; scale it down or it burns to white.
    const skyMat = this.sky.material;
    skyMat.uniforms.uGain = { value: 0.25 };
    skyMat.onBeforeCompile = (s) => {
      s.uniforms.uGain = skyMat.uniforms.uGain;
      s.fragmentShader = "uniform float uGain;\n" + s.fragmentShader.replace("#include <tonemapping_fragment>", "gl_FragColor.rgb *= uGain;\n#include <tonemapping_fragment>");
    };
    scene.add(this.sky);
    this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    this.fog = new THREE.Fog(DAY_FOG.getHex(), 80, this.fogFar);
    scene.fog = this.fog;
    scene.add(this.sun, this.sun.target, this.hemi);
    this.pmrem = new THREE.PMREMGenerator(renderer);

    const starPos = new Float32Array(1600 * 3);
    for (let i = 0; i < 1600; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const y = Math.abs(u) * 0.95 + 0.05;
      starPos.set([Math.cos(a) * r * 6000, y * 6000, Math.sin(a) * r * 6000], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    this.rainPos = new Float32Array(RAIN_DROPS * 6);
    const origin = new THREE.Vector3();
    for (let i = 0; i < RAIN_DROPS; i++) this.resetDrop(i, Math.random() * RAIN_BOX.h, origin);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute("position", new THREE.BufferAttribute(this.rainPos, 3));
    this.rainLines = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xa8b8c8, transparent: true, opacity: 0, depthWrite: false }));
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);

    const boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3.3, 4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), boltMat);
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    scene.add(this.bolt);
  }

  /** A jagged channel with a couple of forks, as a flat ribbon facing the camera. */
  private buildBolt(cam: THREE.Vector3, distance: number) {
    const a = Math.random() < 0.75 ? Math.atan2(this.viewDir.x, this.viewDir.z) + (Math.random() - 0.5) * 1.1 : Math.random() * Math.PI * 2;
    const h = clamp(distance * 0.55, 450, 2200);
    const bx = cam.x + Math.sin(a) * h;
    const bz = cam.z + Math.cos(a) * h;
    const px = Math.cos(a);
    const pz = -Math.sin(a);
    const top = cam.y + 700 + Math.random() * 300;
    const bottom = cam.y - 150;
    const pos: number[] = [];
    const channel = (x0: number, y0: number, z0: number, y1: number, width: number, segs: number, drift: number) => {
      let x = x0;
      let z = z0;
      let y = y0;
      const step = (y0 - y1) / segs;
      for (let i = 0; i < segs; i++) {
        const nx = x + px * (Math.random() - 0.5 + drift) * step * 0.9;
        const nz = z + pz * (Math.random() - 0.5 + drift) * step * 0.9;
        const ny = y - step * (0.7 + Math.random() * 0.6);
        const w = width * (1 - (i / segs) * 0.5);
        pos.push(x - px * w, y, z - pz * w, x + px * w, y, z + pz * w, nx + px * w, ny, nz + pz * w);
        pos.push(x - px * w, y, z - pz * w, nx + px * w, ny, nz + pz * w, nx - px * w, ny, nz - pz * w);
        if (i > 2 && i < segs - 4 && Math.random() < 0.12) channel(nx, ny, nz, ny - (y0 - y1) * 0.25, width * 0.45, 6, Math.random() < 0.5 ? -0.6 : 0.6);
        x = nx;
        y = ny;
        z = nz;
      }
    };
    channel(bx, top, bz, bottom, h * 0.0022 + 1.2, 22, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    this.bolt.geometry.dispose();
    this.bolt.geometry = g;
  }

  private resetDrop(i: number, y: number, c: THREE.Vector3) {
    const x = c.x + (Math.random() - 0.5) * RAIN_BOX.w;
    const z = c.z + (Math.random() - 0.5) * RAIN_BOX.w;
    const yy = c.y + y - RAIN_BOX.h * 0.4;
    this.rainPos.set([x, yy, z, x + 0.05, yy - 0.7, z + 0.05], i * 6);
  }

  setMode(m: TimeMode) {
    this.mode = m;
    if (m === "day") this.time = 10.5;
    if (m === "night") this.time = 22;
  }

  setFogFar(far: number) {
    this.fogFar = far;
  }

  update(dt: number, cam: THREE.Vector3, focus: THREE.Vector3, shadowSize: number) {
    if (this.mode === "cycle") this.time = (this.time + dt / 30) % 24;
    const rainT = this.weather === "rain" ? 1 : 0;
    const mistT = this.weather === "fog" ? 1 : 0;
    this.rain += (rainT - this.rain) * Math.min(1, dt * 0.6);
    this.mist += (mistT - this.mist) * Math.min(1, dt * 0.5);
    this.wet += (rainT - this.wet) * Math.min(1, dt * (rainT ? 0.25 : 0.05));
    const overcast = Math.max(this.rain, this.mist * 0.8);

    const elev = Math.sin(((this.time - 6) / 24) * Math.PI * 2) * 1.2;
    const az = -((this.time - 12) / 12) * Math.PI;
    this.sunDir.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).normalize();
    const day = smoothstep(-0.12, 0.18, elev);
    const dusk = smoothstep(0.45, 0.05, Math.abs(elev)) * day + smoothstep(-0.2, 0.0, elev) * (1 - day) * 0.6;
    this.night = 1 - day;

    const u = this.sky.material.uniforms;
    u.turbidity.value = lerp(2.2, 12, overcast);
    u.rayleigh.value = lerp(lerp(1.4, 2.6, dusk), 0.35, overcast);
    u.mieCoefficient.value = lerp(0.004, 0.02, overcast);
    u.mieDirectionalG.value = 0.82;
    (u.sunPosition.value as THREE.Vector3).copy(this.sunDir);
    u.uGain.value = lerp(0.6, 0.24, day) * lerp(1, 0.6, this.rain);
    u.cloudCoverage.value = lerp(0.4, 0.92, overcast);
    u.cloudDensity.value = lerp(0.4, 0.85, overcast);
    u.time.value += dt;
    this.sky.position.copy(cam);

    // Sun by day, a cold moon by night, through one shadowed light.
    const lightDir = day > 0.02 ? this.sunDir : MOON_DIR;
    this.sunCol.setRGB(1, lerp(0.62, 0.96, smoothstep(0, 0.5, elev)), lerp(0.4, 0.9, smoothstep(0, 0.5, elev)));
    if (day > 0.02) {
      this.sun.color.copy(this.sunCol);
      this.sun.intensity = day * lerp(3.2, 0.9, overcast);
    } else {
      this.sun.color.setRGB(0.55, 0.65, 1);
      this.sun.intensity = lerp(0.55, 0.22, overcast);
    }
    this.sun.position.copy(focus).addScaledVector(lightDir, 160);
    this.sun.target.position.copy(focus);
    const sc = this.sun.shadow.camera;
    if (sc.right !== shadowSize) {
      sc.left = -shadowSize;
      sc.right = shadowSize;
      sc.top = shadowSize;
      sc.bottom = -shadowSize;
      sc.near = 1;
      sc.far = 400;
      sc.updateProjectionMatrix();
    }

    this.hemi.intensity = lerp(0.3, lerp(0.95, 1.2, overcast), day);
    this.hemi.color.setRGB(lerp(0.35, 0.75, day), lerp(0.4, 0.83, day), lerp(0.6, 1, day));
    this.hemi.groundColor.setRGB(lerp(0.05, 0.32, day), lerp(0.05, 0.28, day), lerp(0.08, 0.2, day));
    this.amb.copy(this.hemi.color).multiplyScalar(this.hemi.intensity * 0.6);
    this.sunCol.multiplyScalar(day * lerp(1.1, 0.35, overcast));

    // Fog colour follows the horizon; the fog toggle pulls it close and grey.
    this.fogCol.copy(NIGHT_FOG).lerp(DAY_FOG, day).lerp(DUSK_FOG, dusk * 0.6 * (1 - overcast));
    this.fogCol.lerp(this.tmpCol.copy(OVERCAST_FOG).multiplyScalar(lerp(0.15, 1, day)), this.rain * 0.85);
    this.fogCol.lerp(day > 0.3 ? MIST_FOG : MIST_NIGHT, this.mist * 0.9);
    this.fog.color.copy(this.fogCol);
    this.fog.near = lerp(lerp(80, 30, this.rain), 4, this.mist);
    this.fog.far = lerp(lerp(this.fogFar, this.fogFar * 0.55, this.rain), 150, this.mist);

    this.renderer.toneMappingExposure = lerp(0.85, 0.5, day) * lerp(1, 1.25, overcast * day);

    // Monsoon storms: lightning every few seconds to half a minute, its thunder queued by distance.
    this.boltTimer -= dt;
    if (this.rain > 0.6 && this.boltTimer <= 0) {
      this.boltTimer = 5 + Math.random() * 20;
      const d = 300 + Math.random() * 6000;
      this.strikes.push(d);
      this.flashPeak = clamp(1.6 - d / 4000, 0.25, 1.4);
      this.flashT = 0;
      if (d < 4500) this.buildBolt(cam, d);
      else this.bolt.geometry.deleteAttribute("position");
    }
    this.flashT += dt;
    const ft = this.flashT;
    const flicker = ft < 0.07 ? 1 : ft < 0.13 ? 0.15 : ft < 0.2 ? 0.75 : Math.exp(-(ft - 0.2) * 10);
    this.flash = this.rain > 0.1 ? this.flashPeak * flicker : 0;
    this.bolt.visible = this.rain > 0.1 && ft < 0.45 && !!this.bolt.geometry.getAttribute("position");
    this.bolt.material.opacity = flicker;
    if (this.flash > 0.01) {
      this.hemi.intensity += this.flash * 2.5;
      this.renderer.toneMappingExposure *= 1 + this.flash * 0.5;
    }
    (this.stars.material as THREE.PointsMaterial).opacity = clamp(this.night * 1.2 - 0.2, 0, 1) * (1 - overcast);
    this.stars.position.copy(cam);

    const rm = this.rainLines.material as THREE.LineBasicMaterial;
    rm.opacity = this.rain * lerp(0.18, 0.45, day);
    this.rainLines.visible = this.rain > 0.02 && !this.sheltered;
    if (this.rainLines.visible) {
      const fall = 24 * dt;
      const drift = 2.2 * dt;
      for (let i = 0; i < RAIN_DROPS; i++) {
        const o = i * 6;
        this.rainPos[o + 1] -= fall;
        this.rainPos[o + 4] -= fall;
        this.rainPos[o] += drift;
        this.rainPos[o + 3] += drift;
        const dx = this.rainPos[o] - cam.x;
        const dz = this.rainPos[o + 2] - cam.z;
        if (this.rainPos[o + 1] < cam.y - RAIN_BOX.h * 0.4 || Math.abs(dx) > RAIN_BOX.w / 2 || Math.abs(dz) > RAIN_BOX.w / 2) {
          this.resetDrop(i, RAIN_BOX.h * (0.6 + Math.random() * 0.4), cam);
        }
      }
      this.rainLines.geometry.attributes.position.needsUpdate = true;
    }

    // Image-based lighting from the current sky, refreshed when it changes enough.
    this.envTimer -= dt;
    const key = `${Math.round(this.time * 4)}:${Math.round(overcast * 4)}`;
    if (key !== this.envKey && this.envTimer <= 0) {
      this.envKey = key;
      this.envTimer = 2;
      const eu = this.envSky.material.uniforms;
      for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG", "cloudCoverage", "cloudDensity"]) eu[k].value = u[k].value;
      (eu.sunPosition.value as THREE.Vector3).copy(this.sunDir);
      const rt = this.pmrem.fromScene(this.envScene, 0, 1, 2000);
      this.scene.environment = rt.texture;
      this.envRT?.dispose();
      this.envRT = rt;
    }
    this.scene.environmentIntensity = lerp(0.08, 0.55, day) * lerp(1, 0.6, overcast);
  }

  dispose() {
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.envSky.geometry.dispose();
    this.envSky.material.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    this.bolt.geometry.dispose();
    this.bolt.material.dispose();
  }
}
