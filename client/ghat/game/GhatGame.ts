import * as THREE from "three";
import type { AmbientState } from "../audio/ambient";
import { BusAudio } from "../audio/busAudio";
import { clamp, smoothstep } from "../core/noise";
import { PRESETS, type CameraMode, type Settings } from "../core/settings";
import { Atmosphere } from "../env/atmosphere";
import { BusPost } from "../env/post";
import { Clouds } from "../env/sky/clouds";
import { type FallSpot, WaterView } from "../env/water";
import { Colliders, parapetWalls, siteWalls, structureWalls } from "../physics/colliders";
import { newHit, RoadNet, type Road } from "../roads/network";
import { RoadView } from "../roads/RoadView";
import { buildRouteDefs } from "../roads/routes";
import { StructureView } from "../roads/structures";
import { Terrain } from "../terrain/terrain";
import { TerrainView } from "../terrain/TerrainView";
import { MAP_PX, renderMap, worldToMap, drawPlaces } from "../ui/mapImage";
import { BusPhysics, SPEC } from "../vehicle/busPhysics";
import { BUMPER_CAM, BusModel, DRIVER_EYE } from "../vehicle/model/BusModel";
import { Grass } from "../world/grass";
import { buildKitBatch, type KitBatch } from "../world/kit";
import { PLACES, WORLD_HALF } from "../world/layout";
import { allPlaces } from "../world/places";
import { riverAt } from "../world/rivers";
import type { Site } from "../world/settlements";
import { grassGround } from "./grassGround";
import { CameraRig } from "./cameras";
import { Input, type Action } from "./input";

const STEP = 1 / 120;
const MAX_STEPS = 10;

export interface HudState {
  kmh: number;
  rpm: number;
  gear: string;
  transmission: "auto" | "manual";
  fuel: number;
  damage: number;
  /** Bus heading, radians; 0 faces south (+z), increasing turns left. */
  heading: number;
  x: number;
  z: number;
  altitude: number;
  road: string | null;
  place: string | null;
  camera: CameraMode;
  lights: boolean;
  indicator: number;
  fps: number;
}

export interface GameCallbacks {
  onProgress(p: number, label: string): void;
  onReady(): void;
  onHud(h: HudState): void;
  onToast(text: string): void;
  onPauseRequest(): void;
  onMapRequest(): void;
  onFatal(message: string): void;
}

const CAMERA_NAMES: Record<CameraMode, string> = {
  chase: "Chase camera",
  driver: "Driver's seat",
  bumper: "Bumper camera",
  orbit: "Free orbit — drag to look",
};

function frame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

export class GhatGame {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.2, 5000);
  net!: RoadNet;
  terrain!: Terrain;
  map: HTMLCanvasElement | null = null;
  private atmosphere: Atmosphere;
  private post: BusPost;
  private terrainView: TerrainView | null = null;
  private roadView: RoadView | null = null;
  private structures: StructureView | null = null;
  private kits: KitBatch[] = [];
  private water: WaterView | null = null;
  private fallsTmp: FallSpot[] = [];
  private grass: Grass | null = null;
  private clouds: Clouds | null = null;
  private tmpDir = new THREE.Vector3();
  private bus!: BusPhysics;
  private model!: BusModel;
  private rig!: CameraRig;
  private input = new Input();
  private audio: BusAudio | null = null;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private disposed = false;
  private started = false;
  paused = false;
  private lights = false;
  private indicator = 0;
  private hazards = false;
  private horn = false;
  private hudTimer = 0;
  private fps = 60;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private minimap: HTMLCanvasElement | null = null;
  private hit = newHit();
  private resizeObs: ResizeObserver;
  private impactCool = 0;
  private velocity = new THREE.Vector3();

  constructor(
    private canvas: HTMLCanvasElement,
    private settings: Settings,
    private cb: GameCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.atmosphere = new Atmosphere(this.scene, this.renderer);
    this.atmosphere.time = 15.6;
    this.post = new BusPost(this.renderer, this.scene, this.camera);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
    void this.load().catch((err: unknown) => {
      console.error("GhatGame: failed to load the world", err);
      this.cb.onFatal("The ghats could not be loaded on this device. Please reload the page and try again.");
    });
  }

  private async load() {
    this.cb.onProgress(0.03, "Surveying the ghats");
    await frame();
    this.net = new RoadNet();
    this.net.build(buildRouteDefs());
    this.terrain = new Terrain(this.net);
    const colliders = new Colliders(this.terrain, [
      ...parapetWalls(this.net),
      ...structureWalls(this.net),
      ...siteWalls(this.terrain.settlements),
    ]);
    if (this.disposed) return;

    this.cb.onProgress(0.2, "Drawing the map");
    await frame();
    this.map = renderMap(this.net);

    this.cb.onProgress(0.3, "Laying the roads");
    await frame();
    this.roadView = new RoadView(this.net, this.settings.shadows);
    this.scene.add(this.roadView.group);
    this.structures = new StructureView(this.net, this.terrain, this.settings.shadows);
    this.scene.add(this.structures.group);
    this.water = new WaterView(this.terrain, this.net);
    this.scene.add(this.water.group);
    this.grass = new Grass(grassGround(this.terrain), this.grassOptions());
    this.scene.add(this.grass.object);
    this.clouds = new Clouds((x, z) => this.terrain.height(x, z));
    this.scene.add(this.clouds.group);
    // One batch per place so frustum culling drops the towns out of view.
    const byPlace = new Map<string, Site[]>();
    for (const s of this.terrain.settlements.sites) {
      const list = byPlace.get(s.place) ?? [];
      list.push(s);
      byPlace.set(s.place, list);
    }
    for (const sites of byPlace.values()) {
      const batch = buildKitBatch(sites, { shadows: this.settings.shadows });
      this.kits.push(batch);
      this.scene.add(batch.group);
    }

    this.bus = new BusPhysics(this.terrain, colliders);
    this.bus.mode = this.settings.transmission;
    this.model = new BusModel({ shadows: this.settings.shadows });
    this.scene.add(this.model.root);
    this.spawn();

    this.rig = new CameraRig(this.camera, this.canvas, this.terrain, DRIVER_EYE, BUMPER_CAM);
    this.syncModel(0);
    this.rig.update(0, this.cameraTarget());

    this.terrainView = new TerrainView(this.terrainSettings());
    this.scene.add(this.terrainView.group);
    this.applySettings(this.settings);

    // Stream the land around the spawn point before handing over.
    const t0 = performance.now();
    while (!this.disposed) {
      this.terrainView.update(this.camera.position.x, this.camera.position.z, 0.016);
      const p = this.terrainView.isReady ? this.terrainView.progress : 0;
      this.cb.onProgress(0.35 + 0.6 * p, this.terrainView.isReady ? "Growing the forests" : "Raising the Sahyadri");
      if ((this.terrainView.isReady && p > 0.97) || performance.now() - t0 > 25000) break;
      this.post.render(0);
      await frame();
    }
    if (this.disposed) return;
    this.cb.onProgress(1, "Ready");
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.cb.onReady();
  }

  /** Mid-climb on the main ghat, a few hairpins below Sunset Point, nose uphill. */
  private spawn() {
    const road = this.net.roads[0];
    let i = 0;
    while (i < road.n - 1 && road.y[i] < 300) i++;
    const p = road.point(i, 1.75);
    this.bus.place(p.x, p.z, road.h[i], p.y + 1);
  }

  /** Begin driving: first user gesture, so audio may start. */
  start() {
    if (this.started) return;
    this.started = true;
    try {
      this.audio = new BusAudio({ master: this.settings.master, engine: this.settings.engine, music: this.settings.music }, this.settings.musicOn);
      this.audio.setAmbience(this.settings.ambience);
      this.audio.resume();
    } catch (err) {
      console.warn("GhatGame: audio unavailable", err);
    }
    this.cb.onToast("Drive safe — W/S to drive, A/D to steer");
  }

  attachMinimap(c: HTMLCanvasElement | null) {
    this.minimap = c;
  }

  setPaused(p: boolean) {
    this.paused = p;
    this.input.enabled = !p;
    if (p) this.audio?.hornOff();
  }

  setCamera(m: CameraMode) {
    this.rig.setMode(m);
    this.model.setView(m === "driver" ? "cockpit" : "exterior");
  }

  private terrainSettings() {
    const p = PRESETS[this.settings.quality];
    return { drawDistance: this.settings.drawDistance, detail: p.detail, floraDistance: p.floraDistance, shadows: this.settings.shadows };
  }

  private grassOptions() {
    const g = PRESETS[this.settings.quality].grass;
    return { radius: g.radius, density: g.density, shadows: this.settings.shadows };
  }

  applySettings(s: Settings) {
    this.settings = s;
    const p = PRESETS[s.quality];
    this.renderer.shadowMap.enabled = s.shadows;
    const sun = this.atmosphere.sun;
    sun.castShadow = s.shadows;
    if (sun.shadow.mapSize.x !== p.shadowMap) {
      sun.shadow.mapSize.set(p.shadowMap, p.shadowMap);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.post.setQuality(p.post);
    this.atmosphere.setFogFar(s.drawDistance * 0.92);
    this.camera.far = s.drawDistance * 1.25 + 400;
    this.camera.updateProjectionMatrix();
    this.terrainView?.setSettings(this.terrainSettings());
    this.model?.setShadows(s.shadows);
    this.grass?.setOptions(this.grassOptions());
    this.audio?.setAmbience(s.ambience);
    if (this.bus) this.bus.mode = s.transmission;
    this.audio?.setVolumes({ master: s.master, engine: s.engine, music: s.music });
    this.audio?.setMusic(s.musicOn);
    this.resize();
  }

  private resize() {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1) * this.settings.renderScale;
    this.post.resize(w, h, dpr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private cameraTarget() {
    this.velocity.set(this.bus.v[0], this.bus.v[1], this.bus.v[2]);
    return { object: this.model.root, velocity: this.velocity, speed: Math.abs(this.bus.speed), reversing: this.bus.reversing };
  }

  private handle(a: Action) {
    switch (a) {
      case "lights":
        this.lights = !this.lights;
        this.cb.onToast(this.lights ? "Headlights on" : "Headlights off");
        break;
      case "indicatorLeft":
        this.hazards = false;
        this.indicator = this.indicator === 1 ? 0 : 1;
        break;
      case "indicatorRight":
        this.hazards = false;
        this.indicator = this.indicator === -1 ? 0 : -1;
        break;
      case "hazards":
        this.hazards = !this.hazards;
        break;
      case "transmission": {
        const next = this.bus.mode === "auto" ? "manual" : "auto";
        this.bus.mode = next;
        this.settings = { ...this.settings, transmission: next };
        this.cb.onToast(next === "manual" ? "Manual gearbox — Shift up, Ctrl down" : "Automatic gearbox");
        break;
      }
      case "camera": {
        const m = this.rig.next();
        this.model.setView(m === "driver" ? "cockpit" : "exterior");
        this.cb.onToast(CAMERA_NAMES[m]);
        break;
      }
      case "reset":
        this.bus.resetToRoad(this.net);
        this.rig.snap();
        this.cb.onToast("Back on the road");
        break;
      case "weather": {
        const order = ["clear", "rain", "fog"] as const;
        const next = order[(order.indexOf(this.atmosphere.weather) + 1) % order.length];
        this.atmosphere.weather = next;
        this.cb.onToast(next === "clear" ? "Monsoon break — clear skies" : next === "rain" ? "Monsoon rain" : "Ghat mist");
        break;
      }
      case "time": {
        const order = ["day", "night", "cycle"] as const;
        const next = order[(order.indexOf(this.atmosphere.mode) + 1) % order.length];
        this.atmosphere.setMode(next);
        if (next === "day") this.atmosphere.time = 15.6;
        this.cb.onToast(next === "day" ? "Daytime" : next === "night" ? "Night" : "Day–night cycle");
        break;
      }
      case "pause":
        this.cb.onPauseRequest();
        break;
      case "map":
        this.cb.onMapRequest();
        break;
      default:
        break;
    }
  }

  resetBus() {
    this.handle("reset");
  }

  get transmission() {
    return this.bus?.mode ?? this.settings.transmission;
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }

    for (const a of this.input.drain()) {
      if (a === "pause" || a === "map" || !this.paused) this.handle(a);
    }

    const bus = this.bus;
    const ctl = this.input.read(dt, bus.kmh);
    if (!this.paused && this.started) {
      this.time += dt;
      this.acc += dt;
      let n = 0;
      bus.wet = this.atmosphere.wet;
      while (this.acc >= STEP && n < MAX_STEPS) {
        const ev = bus.step(ctl, STEP);
        this.acc -= STEP;
        n++;
        if (ev.shift !== 0) this.audio?.shift(ev.shift > 0);
        if (ev.impact > 0.4 && this.impactCool <= 0) {
          this.audio?.bump(Math.min(1, ev.impact / 3));
          this.impactCool = 0.25;
        }
      }
      if (n === MAX_STEPS) this.acc = 0;
      this.impactCool -= dt;
      if (ctl.horn !== this.horn) {
        this.horn = ctl.horn;
        if (ctl.horn) this.audio?.hornOn();
        else this.audio?.hornOff();
      }
    }

    this.syncModel(dt);
    this.rig.update(dt, this.cameraTarget());
    const cam = this.camera.position;
    this.terrainView!.update(cam.x, cam.z, dt);
    this.atmosphere.sheltered = this.terrain.ceiling(cam.x, cam.z, cam.y) < Infinity;
    this.atmosphere.update(dt, cam, this.model.root.position, this.settings.quality === "ultra" ? 110 : 80);
    for (const d of this.atmosphere.strikes) this.audio?.thunder(d);
    this.atmosphere.strikes.length = 0;
    const atm = this.atmosphere;
    const overcast = Math.max(atm.rain, atm.mist * 0.8);
    this.clouds?.update(dt, cam, this.camera.far, 1 - atm.night + atm.flash * 0.6, overcast, atm.mist, atm.sun.color);
    this.roadView!.setWet(this.atmosphere.wet);
    this.post.setNight(this.atmosphere.night);
    for (const k of this.kits) k.setNight(this.atmosphere.night);
    this.water?.update(dt, cam, this.atmosphere.night);
    this.grass?.update(this.camera, dt, 0.25 + this.atmosphere.rain * 0.6, this.atmosphere.wet);
    this.post.render(0);

    this.audio?.update({
      dt,
      rpm: bus.rpm,
      load: bus.load,
      speed: bus.speed,
      slip: bus.slip,
      scrape: bus.scrape,
      brake: bus.braking,
      rain: this.atmosphere.rain,
      day: 1 - this.atmosphere.night,
      paused: this.paused || !this.started,
    });
    if (this.audio) this.audio.updateWorld(this.ambientState(dt));

    this.drawMinimap();
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 15;
      this.cb.onHud(this.hud());
    }
  };

  private ambientState(dt: number): AmbientState {
    const cam = this.camera.position;
    let village = 0;
    let town = 0;
    for (const p of PLACES) {
      const k = 1 - smoothstep(p.r * 0.5, p.r * 1.6, Math.hypot(cam.x - p.x, cam.z - p.z));
      if (p.kind === "town") town = Math.max(town, k);
      else if (p.kind === "village") village = Math.max(village, k);
    }
    const river = riverAt(cam.x, cam.z);
    const dir = this.camera.getWorldDirection(this.tmpDir);
    return {
      dt,
      day: 1 - this.atmosphere.night,
      rain: this.atmosphere.rain,
      wind: 0.15 + this.atmosphere.rain * 0.6,
      speed: Math.abs(this.bus.speed),
      listener: { x: cam.x, y: cam.y, z: cam.z, yaw: Math.atan2(dir.x, dir.z) },
      village,
      town,
      forest: this.terrain.forest(cam.x, cam.z),
      river: river ? 1 - smoothstep(river.halfW, river.halfW + 120, river.d) : 0,
      waterfalls: (this.water?.nearestFalls(cam.x, cam.z, 3, this.fallsTmp) ?? []).map((f) => ({ x: f.x, y: f.y, z: f.z, size: f.size })),
      altitude: cam.y,
      interior: this.rig.mode === "driver",
      paused: this.paused || !this.started,
    };
  }

  private syncModel(dt: number) {
    const bus = this.bus;
    const root = this.model.root;
    const [qx, qy, qz, qw] = bus.q;
    root.quaternion.set(qx, qy, qz, qw);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion);
    root.position.set(bus.p[0], bus.p[1], bus.p[2]).addScaledVector(up, -SPEC.comHeight);
    const wheelY = bus.wheels.map((w) => w.my - w.d + SPEC.comHeight);
    const gear = bus.gear === -1 ? "R" : bus.gear === 0 ? "N" : String(bus.gear);
    this.model.update({
      dt,
      time: this.time,
      steerAngle: bus.steerAngle,
      steeringWheel: bus.steerAngle * 11,
      wheelSpin: bus.wheels.map((w) => w.spin),
      wheelY,
      speedKmh: bus.kmh,
      rpm: bus.rpm,
      fuel: 1,
      gear,
      lights: this.lights || this.atmosphere.night > 0.85,
      braking: bus.braking,
      reversing: bus.reversing,
      indicator: this.hazards ? 2 : this.indicator,
      rain: this.atmosphere.rain,
      night: this.atmosphere.night,
      damage: 0,
    });
  }

  private nearestRoad(): Road | null {
    const h = this.net.nearest(this.bus.p[0], this.bus.p[2], 14, this.hit);
    return h ? h.road : null;
  }

  private hud(): HudState {
    const bus = this.bus;
    const x = bus.p[0];
    const z = bus.p[2];
    let place: string | null = null;
    for (const p of allPlaces()) if (Math.hypot(p.x - x, p.z - z) < p.r) place = p.name;
    return {
      kmh: bus.kmh,
      rpm: bus.rpm,
      gear: bus.gear === -1 ? "R" : bus.gear === 0 ? "N" : String(bus.gear),
      transmission: bus.mode,
      fuel: 1,
      damage: 0,
      heading: bus.yaw,
      x,
      z,
      altitude: bus.p[1] - SPEC.comHeight,
      road: this.nearestRoad()?.name ?? null,
      place,
      camera: this.rig.mode,
      lights: this.lights,
      indicator: this.hazards ? 2 : this.indicator,
      fps: this.fps,
    };
  }

  /** Rotating, heading-up minimap around the bus. */
  private drawMinimap() {
    const c = this.minimap;
    if (!c || !this.map) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const size = c.width;
    const zoom = clamp(1.8 - this.bus.kmh / 90, 1.1, 1.8);
    const [mx, my] = worldToMap(this.bus.p[0], this.bus.p[2]);
    const rot = this.bus.yaw - Math.PI;
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#24443a";
    ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2 + size * 0.12);
    ctx.rotate(rot);
    ctx.scale(zoom, zoom);
    ctx.drawImage(this.map, -mx, -my);
    ctx.restore();
    // Labels upright, in screen space.
    const ppm = (MAP_PX / (WORLD_HALF * 2)) * zoom;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const cx = size / 2;
    const cy = size / 2 + size * 0.12;
    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    drawPlaces(
      ctx,
      (x, z) => {
        const dx = (x - this.bus.p[0]) * ppm;
        const dz = (z - this.bus.p[2]) * ppm;
        return [cx + dx * cos - dz * sin, cy + dx * sin + dz * cos];
      },
      1,
      true,
    );
    ctx.restore();
    // The bus arrow.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#ffcf3a";
    ctx.strokeStyle = "#5a1d12";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.input.dispose();
    this.rig?.dispose();
    this.audio?.dispose();
    this.terrainView?.dispose();
    this.roadView?.dispose();
    this.structures?.dispose();
    for (const k of this.kits) k.dispose();
    this.kits = [];
    this.water?.dispose();
    this.grass?.dispose();
    this.clouds?.dispose();
    this.model?.dispose();
    this.atmosphere.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }
}
