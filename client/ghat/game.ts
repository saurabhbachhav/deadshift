import * as THREE from "three";
import { Atmosphere, type TimeMode, type Weather } from "./atmosphere";
import { BusAudio } from "./audio";
import { BusModel, DRIVER_EYE } from "./busModel";
import { clamp, lerp } from "./noise";
import { respawn, spawnState, stepBus, type BusInput, type BusState } from "./physics";
import { BusPost } from "./post";
import { ALTITUDE_BASE, Road } from "./road";
import { World, type Quality } from "./world";

export type CameraMode = "chase" | "cockpit" | "drone";

export interface BusSettings {
  quality: Quality;
  sensitivity: number;
  master: number;
  engine: number;
  music: number;
  musicOn: boolean;
}

export interface BusHud {
  kmh: number;
  gear: string;
  rpm: number;
  altitude: number;
  km: number;
  heading: string;
  town: string;
  townKm: number;
  clock: string;
  lights: boolean;
  /** 0 off, 1 left, -1 right, 2 hazards. */
  indicator: number;
  handbrake: boolean;
  camera: CameraMode;
  weather: Weather;
  timeMode: TimeMode;
  musicOn: boolean;
}

export interface BusCallbacks {
  onHud(h: BusHud): void;
  onToast(text: string): void;
  onEscape(): void;
  onReady(): void;
}

export interface TouchInput {
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
}

const STEP = 1 / 120;
const CAMERAS: CameraMode[] = ["chase", "cockpit", "drone"];
const TIMES: TimeMode[] = ["day", "night", "cycle"];
const WEATHERS: Weather[] = ["clear", "rain", "fog"];
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export class BusGame {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.1, 12000);
  private road = new Road(1947);
  private world: World;
  private atmo: Atmosphere;
  private post: BusPost;
  private model: BusModel;
  private st: BusState;
  private audio: BusAudio | null = null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private started = false;
  private paused = false;
  private ready = false;
  private camMode: CameraMode = "chase";
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInit = false;
  private droneA = 0;
  private keys = new Set<string>();
  private touch: TouchInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  private steerIn = 0;
  private lightsAuto = true;
  private lights = false;
  private indicator = 0;
  private fade = 0;
  private fadingOut = false;
  private hudT = 0;
  private mapT = 0;
  private minimap: HTMLCanvasElement | null = null;
  private lastKmId: number;
  private ro: ResizeObserver;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();

  constructor(private canvas: HTMLCanvasElement, private settings: BusSettings, private cb: BusCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.world = new World(this.road, settings.quality);
    this.scene.add(this.world.group);
    this.atmo = new Atmosphere(this.scene, this.renderer);
    this.atmo.sun.shadow.mapSize.set(2048, 2048);
    this.atmo.sun.shadow.bias = -0.0004;
    this.atmo.sun.shadow.normalBias = 0.04;
    this.post = new BusPost(this.renderer, this.scene, this.camera);
    this.model = new BusModel(settings.quality === "high");
    this.scene.add(this.model.root);
    this.st = spawnState(this.road, this.road.first.id + 30);
    this.lastKmId = this.st.roadId;
    this.applyQuality();

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Must be called from a user gesture so audio can start. */
  start() {
    if (!this.audio) {
      const s = this.settings;
      this.audio = new BusAudio({ master: s.master, engine: s.engine, music: s.music }, s.musicOn);
    }
    this.audio.resume();
    this.started = true;
    this.camInit = false;
  }

  setPaused(p: boolean) {
    this.paused = p;
    if (p) {
      this.keys.clear();
      this.audio?.hornOff();
    } else this.audio?.resume();
  }

  setTouch(t: Partial<TouchInput>) {
    Object.assign(this.touch, t);
  }

  setMinimap(c: HTMLCanvasElement | null) {
    this.minimap = c;
  }

  setSettings(s: BusSettings) {
    const q = s.quality !== this.settings.quality;
    this.settings = s;
    if (q) this.applyQuality();
    this.audio?.setVolumes({ master: s.master, engine: s.engine, music: s.music });
    this.audio?.setMusic(s.musicOn);
  }

  cycleCamera() {
    this.setCamera(CAMERAS[(CAMERAS.indexOf(this.camMode) + 1) % CAMERAS.length]);
  }

  setCamera(m: CameraMode) {
    this.camMode = m;
    this.camInit = false;
    this.model.setCockpit(m === "cockpit");
    this.cb.onToast(m === "chase" ? "Chase camera" : m === "cockpit" ? "Driver's seat" : "Drone camera");
  }

  setTimeMode(m: TimeMode) {
    this.atmo.setMode(m);
    this.cb.onToast(m === "day" ? "Daytime" : m === "night" ? "Night drive" : "Day–night cycle");
  }

  cycleTime() {
    this.setTimeMode(TIMES[(TIMES.indexOf(this.atmo.mode) + 1) % TIMES.length]);
  }

  setWeather(w: Weather) {
    this.atmo.weather = w;
    this.cb.onToast(w === "clear" ? "Clear skies" : w === "rain" ? "Monsoon rain" : "Valley fog");
  }

  cycleWeather() {
    this.setWeather(WEATHERS[(WEATHERS.indexOf(this.atmo.weather) + 1) % WEATHERS.length]);
  }

  toggleLights() {
    this.lightsAuto = false;
    this.lights = !this.lights;
    this.cb.onToast(this.lights ? "Headlights on" : "Headlights off");
  }

  toggleMusic(): boolean {
    const on = !this.settings.musicOn;
    this.settings = { ...this.settings, musicOn: on };
    this.audio?.setMusic(on);
    this.cb.onToast(on ? "Music on" : "Music off");
    return on;
  }

  resetToRoad() {
    respawn(this.st, this.road);
    this.camInit = false;
    this.cb.onToast("Back on the road");
  }

  hornDown() {
    this.audio?.hornOn();
  }

  hornUp() {
    this.audio?.hornOff();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.ro.disconnect();
    this.audio?.dispose();
    this.world.dispose();
    this.atmo.dispose();
    this.model.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }

  private applyQuality() {
    const q = this.settings.quality;
    const shadows = q === "high";
    this.renderer.shadowMap.enabled = shadows;
    this.atmo.sun.castShadow = shadows;
    this.world.setQuality(q);
    this.world.rebuild();
    this.atmo.setFogFar(this.world.fogFar);
    this.post.setQuality(q);
    this.model.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = shadows;
    });
    this.resize();
  }

  private resize() {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const q = this.settings.quality;
    const dpr = q === "low" ? 1 : Math.min(window.devicePixelRatio || 1, q === "medium" ? 1.5 : 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.resize(w, h, dpr);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Escape") {
      this.cb.onEscape();
      return;
    }
    if (!this.started || this.paused) return;
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    switch (e.code) {
      case "KeyH": this.hornDown(); break;
      case "KeyL": this.toggleLights(); break;
      case "KeyC": this.cycleCamera(); break;
      case "KeyM": this.toggleMusic(); break;
      case "KeyT": this.cycleTime(); break;
      case "KeyF": this.cycleWeather(); break;
      case "KeyR": this.resetToRoad(); break;
      case "KeyQ": this.indicator = this.indicator === 1 ? 0 : 1; break;
      case "KeyE": this.indicator = this.indicator === -1 ? 0 : -1; break;
      case "KeyX": this.indicator = this.indicator === 2 ? 0 : 2; break;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === "KeyH") this.hornUp();
  };

  private onBlur = () => {
    this.keys.clear();
    this.hornUp();
  };

  private input(dt: number): BusInput {
    const k = this.keys;
    const kb = (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0) - (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0);
    const rate = 2.6 * this.settings.sensitivity;
    if (kb !== 0) this.steerIn = clamp(this.steerIn + kb * rate * dt, -1, 1);
    else this.steerIn += (0 - this.steerIn) * Math.min(1, dt * 6);
    const steer = Math.abs(this.touch.steer) > 0.01 ? clamp(this.touch.steer * this.settings.sensitivity, -1, 1) : this.steerIn;
    return {
      throttle: Math.max(k.has("KeyW") || k.has("ArrowUp") ? 1 : 0, this.touch.throttle),
      brake: Math.max(k.has("KeyS") || k.has("ArrowDown") ? 1 : 0, this.touch.brake),
      steer,
      handbrake: k.has("Space") || this.touch.handbrake,
    };
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.time += dt;
    const st = this.st;
    const live = this.started && !this.paused;
    let inp: BusInput = { throttle: 0, brake: 0, steer: 0, handbrake: true };

    if (live) {
      inp = this.input(dt);
      this.acc += dt;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        const ev = stepBus(st, inp, this.road, STEP);
        if (ev.bump > 0.05) this.audio?.bump(ev.bump);
        if (ev.shift) this.audio?.shift(ev.shift > 0);
        if (ev.fell && !this.fadingOut && this.fade === 0) this.fadingOut = true;
      }
      this.checkKmStones();
    }
    if (this.fadingOut) {
      this.fade = Math.min(1, this.fade + dt * 1.8);
      if (this.fade >= 1) {
        this.fadingOut = false;
        this.resetToRoad();
      }
    } else if (this.fade > 0) this.fade = Math.max(0, this.fade - dt * 1.8);

    this.road.update(st.proj.s);
    this.world.update(st.x, st.z, st.roadId, this.ready ? 5 : 2500);

    this.model.root.position.set(st.x, st.y, st.z);
    this.model.root.rotation.set(st.pitch, st.yaw, st.roll, "YXZ");
    this.updateCamera(dt);

    const focus = this.v1.set(st.x, st.y, st.z);
    this.atmo.update(live || !this.started ? dt : 0, this.camera.position, focus, 70);
    if (this.lightsAuto) this.lights = this.atmo.night > 0.45 || this.atmo.mist > 0.5 || this.atmo.rain > 0.6;
    this.model.update({
      dt: live ? dt : 0, steer: st.steer, speed: st.speed, lights: this.lights, braking: st.braking,
      reversing: st.reversing, indicator: this.indicator, time: this.time, rain: this.atmo.rain, night: this.atmo.night,
    });
    const overcast = Math.max(this.atmo.rain, this.atmo.mist * 0.8);
    this.world.frame({
      cam: this.camera.position, dt, sunDir: this.atmo.sunDir, sunCol: this.atmo.sunCol, amb: this.atmo.amb,
      fog: this.atmo.fogCol, night: this.atmo.night, overcast, mist: this.atmo.mist, wind: 1 + this.atmo.rain * 2,
    });
    this.world.setWet(this.atmo.wet);
    this.post.setNight(this.atmo.night);

    this.audio?.update({
      dt, rpm: st.rpm, load: inp.throttle, speed: st.speed, slip: st.slip, scrape: st.scrape,
      brake: inp.brake > 0 && st.speed > 0.3, rain: this.atmo.rain, day: 1 - this.atmo.night, paused: !live,
    });

    this.post.render(this.fade);

    if (!this.ready) {
      this.ready = true;
      this.cb.onReady();
    }
    this.hudT -= dt;
    if (this.hudT <= 0 && this.started) {
      this.hudT = 0.1;
      this.cb.onHud(this.hud(inp));
    }
    this.mapT -= dt;
    if (this.mapT <= 0 && this.minimap && this.started) {
      this.mapT = 0.05;
      this.drawMinimap(this.minimap);
    }
  };

  private checkKmStones() {
    const id = this.st.roadId;
    if (id <= this.lastKmId) return;
    for (const f of this.road.features) {
      if (f.kind === "km" && f.id > this.lastKmId && f.id <= id) this.cb.onToast(`${f.text} ${f.sub} km`);
    }
    this.lastKmId = id;
  }

  private updateCamera(dt: number) {
    const st = this.st;
    const cam = this.camera;
    const fx = Math.sin(st.yaw);
    const fz = Math.cos(st.yaw);
    let fov = 62;

    if (!this.started) {
      this.droneA += dt * 0.12;
      cam.position.set(st.x + Math.cos(this.droneA) * 15, st.y + 4.5, st.z + Math.sin(this.droneA) * 15);
      cam.lookAt(st.x, st.y + 1.8, st.z);
    } else if (this.camMode === "cockpit") {
      this.model.body.updateWorldMatrix(true, false);
      cam.position.copy(DRIVER_EYE).applyMatrix4(this.model.body.matrixWorld);
      this.model.body.getWorldQuaternion(this.q);
      cam.quaternion.copy(this.q);
      cam.rotateY(Math.PI + st.steer * 0.35);
      cam.rotateX(-0.06);
      fov = 68;
    } else if (this.camMode === "drone") {
      this.droneA += dt * 0.08;
      const target = this.v2.set(st.x + Math.cos(this.droneA) * 34, st.y + 16, st.z + Math.sin(this.droneA) * 34);
      if (!this.camInit) this.camPos.copy(target);
      this.camPos.lerp(target, Math.min(1, dt * 2));
      cam.position.copy(this.camPos);
      cam.lookAt(st.x, st.y + 1.5, st.z);
      fov = 55;
    } else {
      const back = st.speed < -0.5 ? -1 : 1;
      const target = this.v2.set(st.x - fx * 14 * back, st.y + 5.2, st.z - fz * 14 * back);
      const look = this.v1.set(st.x + fx * 6 * back, st.y + 2, st.z + fz * 6 * back);
      if (!this.camInit) {
        this.camPos.copy(target);
        this.camLook.copy(look);
      }
      this.camPos.lerp(target, Math.min(1, dt * 3.2));
      this.camLook.lerp(look, Math.min(1, dt * 6));
      const ground = this.road.terrainHeight(this.camPos.x, this.camPos.z) + 1.5;
      if (this.camPos.y < ground) this.camPos.y = ground;
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      fov = lerp(60, 68, clamp(Math.abs(st.speed) / 25, 0, 1));
    }
    this.camInit = true;
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
  }

  private hud(inp: BusInput): BusHud {
    const st = this.st;
    const town = this.road.nextTown(st.proj.s);
    const bearing = ((Math.atan2(Math.sin(st.yaw), -Math.cos(st.yaw)) * 180) / Math.PI + 360) % 360;
    const t = this.atmo.time;
    const hh = Math.floor(t);
    const mm = Math.floor((t - hh) * 60);
    const idle = Math.abs(st.speed) < 0.3 && inp.throttle === 0 && inp.brake === 0;
    return {
      kmh: Math.abs(st.speed) * 3.6,
      gear: st.gear === -1 ? "R" : idle ? "N" : String(st.gear),
      rpm: st.rpm,
      altitude: Math.round(ALTITUDE_BASE + st.y),
      km: st.odometer / 1000,
      heading: `${COMPASS[Math.round(bearing / 45) % 8]} ${String(Math.round(bearing) % 360).padStart(3, "0")}°`,
      town: town.name,
      townKm: town.km,
      clock: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
      lights: this.lights,
      indicator: this.indicator,
      handbrake: inp.handbrake,
      camera: this.camMode,
      weather: this.atmo.weather,
      timeMode: this.atmo.mode,
      musicOn: this.settings.musicOn,
    };
  }

  /** Heading-up map of the road around the bus. */
  private drawMinimap(c: HTMLCanvasElement) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const st = this.st;
    const sh = Math.sin(st.yaw);
    const ch = Math.cos(st.yaw);
    const cx = w / 2;
    const cy = h * 0.62;
    const scale = Math.min(w, h) / 700;
    const toScreen = (x: number, z: number): [number, number] => {
      const dx = x - st.x;
      const dz = z - st.z;
      const f = dx * sh + dz * ch;
      const l = dx * ch - dz * sh;
      return [cx - l * scale, cy - f * scale];
    };
    const night = this.atmo.night;
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const [width, color] of [[7, "rgba(0,0,0,0.35)"], [4, night > 0.5 ? "#c9d2e0" : "#f4efe4"]] as const) {
      g.beginPath();
      let started = false;
      const from = st.roadId - 160;
      const to = st.roadId + 220;
      for (let id = from; id <= to; id += 2) {
        const p = this.road.get(id);
        if (!p) continue;
        const [sx, sy] = toScreen(p.x, p.z);
        if (!started) g.moveTo(sx, sy);
        else g.lineTo(sx, sy);
        started = true;
      }
      g.lineWidth = width;
      g.strokeStyle = color;
      g.stroke();
    }
    for (const f of this.road.features) {
      if (f.kind !== "tapri" || Math.abs(f.id - st.roadId) > 220) continue;
      const p = this.road.get(f.id);
      if (!p) continue;
      const [sx, sy] = toScreen(p.x, p.z);
      g.fillStyle = "#ffb347";
      g.beginPath();
      g.arc(sx, sy, 3.5, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = "#ff5a36";
    g.strokeStyle = "#fff";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(cx, cy - 9);
    g.lineTo(cx + 6, cy + 6);
    g.lineTo(cx, cy + 3);
    g.lineTo(cx - 6, cy + 6);
    g.closePath();
    g.fill();
    g.stroke();
  }
}
