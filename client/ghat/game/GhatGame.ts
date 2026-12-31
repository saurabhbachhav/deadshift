import * as THREE from "three";
import type { AmbientState } from "../audio/ambient";
import { BusAudio } from "../audio/busAudio";
import { clamp, smoothstep } from "../core/noise";
import { applyPreset, PRESETS, TRAFFIC_COUNT, type CameraMode, type Quality, type Settings } from "../core/settings";
import { Career, rupees } from "../systems/career";
import { burnRate, engineHealth, impactDamage, refuelStep, repairStep, TANK_L, TOW_FEE, TOW_LITRES } from "../systems/care";
import { buildDepots, type Depot, nearestDepot } from "../systems/depots";
import { PassengerView } from "../systems/passengers";
import { Police, PoliceView } from "../systems/police";
import { buildServices, CAPACITY, type Service, Trip } from "../systems/services";
import { type Contact, TrafficSim, TrafficView } from "../systems/traffic";
import { drawPoi, drawTarget, type Poi } from "../ui/poi";
import { LeftMirrorInset, MAIN_ONLY_LAYER, Mirrors } from "./mirrors";
import { download, type PhotoFilter, snapshot } from "./photo";
import { Atmosphere } from "../env/atmosphere";
import { BusPost } from "../env/post";
import { Clouds } from "../env/sky/clouds";
import { type FallSpot, WaterView } from "../env/water";
import { Colliders, parapetWalls, siteWalls, structureWalls } from "../physics/colliders";
import { newHit, RoadNet, type Road } from "../roads/network";
import { RoadView } from "../roads/RoadView";
import { culvertView, findCulverts } from "../regions/culverts";
import { REGIONS } from "../regions/registry";
import { setSeason } from "../regions/season";
import { guideSigns, regionKmStones, signView } from "../regions/signs";
import { Router } from "../roads/routing";
import { buildRouteDefs } from "../roads/routes";
import { StructureView } from "../roads/structures";
import { Terrain } from "../terrain/terrain";
import { TerrainView } from "../terrain/TerrainView";
import { MAP_PPM, renderMap, worldToMap, drawPlaces } from "../ui/mapImage";
import { BusPhysics, SPEC } from "../vehicle/busPhysics";
import { BUMPER_CAM, BusModel, DRIVER_EYE } from "../vehicle/model/BusModel";
import { Grass } from "../world/grass";
import { buildKitBatch, type KitBatch } from "../world/kit";
import { PLACES } from "../world/layout";
import { allPlaces } from "../world/places";
import { riverAt } from "../world/rivers";
import type { Site } from "../world/settlements";
import { grassGround } from "./grassGround";
import { CameraRig } from "./cameras";
import { Input, type Action } from "./input";
import { RenderPose } from "./renderPose";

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
  money: number;
  route: RouteHud | null;
  /** What to do here, e.g. refuelling progress or a tow offer. */
  prompt: string | null;
}

export interface RouteHud {
  name: string;
  next: string;
  /** Straight-line distance to the next stand, metres. */
  dist: number;
  stop: number;
  stops: number;
  aboard: number;
  capacity: number;
  waiting: number;
  comfort: number;
  boarding: boolean;
  earned: number;
}

export interface GameCallbacks {
  onProgress(p: number, label: string): void;
  onReady(): void;
  onHud(h: HudState): void;
  onToast(text: string): void;
  onPauseRequest(): void;
  onMapRequest(): void;
  onPhotoRequest(): void;
  onFatal(message: string): void;
  /** The game changed settings on its own (automatic quality step-down). */
  onSettingsChange(s: Settings): void;
}

const QUALITY_STEP_DOWN: Partial<Record<Quality, Quality>> = { ultra: "high", high: "medium", medium: "low" };
/** Seconds of driving before frame rate is judged, and the window it is averaged over. */
const AUTO_WARMUP_S = 6;
const AUTO_WINDOW_S = 8;
const AUTO_MIN_FPS = 32;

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
  private culverts: ReturnType<typeof culvertView> | null = null;
  private signs: ReturnType<typeof signView> | null = null;
  private router!: Router;
  /** Place the GPS leads to when no service stop is pending. */
  private waypoint: { id: string; name: string; x: number; z: number } | null = null;
  /** GPS line from the bus to the waypoint or next stop, along the roads. */
  gps: { name: string; km: number; pts: { x: number; z: number }[] } | null = null;
  private gpsTimer = 0;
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
  private pose = new RenderPose();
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
  private autoClock = 0;
  private autoFrames = 0;
  private minimap: HTMLCanvasElement | null = null;
  private hit = newHit();
  private resizeObs: ResizeObserver;
  private impactCool = 0;
  private velocity = new THREE.Vector3();
  readonly career = new Career();
  depots: Depot[] = [];
  services: Service[] = [];
  pois: Poi[] = [];
  trip: Trip | null = null;
  private police: Police | null = null;
  private policeView: PoliceView | null = null;
  private traffic: TrafficSim | null = null;
  private trafficView: TrafficView | null = null;
  private passengerView: PassengerView | null = null;
  private contacts: Contact[] = [];
  private mirrors: Mirrors | null = null;
  private mirrorsLive = false;
  private mirrorInset: LeftMirrorInset | null = null;
  private photo = false;
  private photoPrevMode: CameraMode = "chase";
  private capture: { filter: PhotoFilter; resolve: (ok: boolean) => void } | null = null;
  private servicing: { depot: Depot; wait: number; litres: number; repaired: number; cost: number } | null = null;
  private prompt: string | null = null;
  private discoverTimer = 0;
  private prevV = [0, 0, 0];
  private lugTime = 0;
  private stopTime = 0;
  private accLong = 0;
  private accLat = 0;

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
    this.router = new Router(this.net);
    regionKmStones(this.net, this.router);
    this.terrain = new Terrain(this.net);
    const colliders = new Colliders(this.terrain, [
      ...parapetWalls(this.net),
      ...structureWalls(this.net),
      ...siteWalls(this.terrain.settlements),
    ]);
    if (this.disposed) return;

    this.cb.onProgress(0.2, "Drawing the map");
    await frame();
    setSeason(this.settings.season);
    this.map = renderMap(this.net);

    this.cb.onProgress(0.3, "Laying the roads");
    await frame();
    this.roadView = new RoadView(this.net, this.settings.shadows);
    this.scene.add(this.roadView.group);
    this.culverts = culvertView(this.net, findCulverts(this.net));
    this.scene.add(this.culverts.group);
    this.signs = signView(guideSigns(this.net, this.router, { road: 0, i: this.spawnIndex() }));
    this.scene.add(this.signs.group);
    this.structures = new StructureView(this.net, this.terrain, this.settings.shadows);
    this.scene.add(this.structures.group);
    this.water = new WaterView(this.terrain, this.net);
    this.scene.add(this.water.group);
    this.grass = new Grass(grassGround(this.terrain), this.grassOptions());
    this.grass.object.traverse((o) => o.layers.set(MAIN_ONLY_LAYER));
    this.camera.layers.enable(MAIN_ONLY_LAYER);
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

    this.depots = buildDepots(this.terrain.settlements.sites, this.net);
    this.services = buildServices(this.depots);
    this.pois = this.depots.map((d) => ({ kind: d.kind, name: d.name, x: d.x, z: d.z }));
    this.police = new Police(this.depots);
    this.policeView = new PoliceView(this.police, this.net, this.settings.shadows);
    this.scene.add(this.policeView.group);
    this.traffic = new TrafficSim(this.net);
    this.traffic.zones = this.police.zones();
    this.trafficView = new TrafficView(this.settings.shadows);
    this.scene.add(this.trafficView.group);
    this.passengerView = new PassengerView(this.net, this.depots, this.settings.shadows);
    this.scene.add(this.passengerView.group);
    this.mirrors = new Mirrors(this.renderer, this.scene);
    this.mirrorInset = new LeftMirrorInset(this.mirrors.textures[0]);
    this.camera.add(this.mirrorInset.group);
    this.scene.add(this.camera);

    this.bus = new BusPhysics(this.terrain, colliders);
    this.bus.mode = this.settings.transmission;
    this.model = new BusModel({ shadows: this.settings.shadows });
    this.scene.add(this.model.root);
    this.spawn();
    this.traffic.setCount(TRAFFIC_COUNT[this.settings.traffic], this.bus.p[0], this.bus.p[2]);

    this.rig = new CameraRig(this.camera, this.canvas, this.terrain, DRIVER_EYE, BUMPER_CAM);
    this.rig.baseFov = this.settings.fov;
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
    const i = this.spawnIndex();
    const p = road.point(i, 1.75);
    this.bus.place(p.x, p.z, road.h[i], p.y + 1);
  }

  private spawnIndex(): number {
    const road = this.net.roads[0];
    let i = 0;
    while (i < road.n - 1 && road.y[i] < 300) i++;
    return i;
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
    return { drawDistance: this.settings.drawDistance, detail: p.detail, floraDistance: p.floraDistance, shadows: this.settings.shadows, season: this.settings.season };
  }

  private grassOptions() {
    const g = PRESETS[this.settings.quality].grass;
    return { radius: g.radius, density: g.density, shadows: this.settings.shadows };
  }

  applySettings(s: Settings) {
    const seasonChanged = s.season !== this.settings.season;
    this.settings = s;
    setSeason(s.season);
    if (seasonChanged && this.map) {
      this.map = renderMap(this.net);
      this.grass?.refresh();
    }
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
    if (this.traffic && this.bus) this.traffic.setCount(TRAFFIC_COUNT[s.traffic], this.bus.p[0], this.bus.p[2]);
    this.trafficView?.setShadows(s.shadows);
    this.passengerView?.setShadows(s.shadows);
    if (this.rig) this.rig.baseFov = s.fov;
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
        this.cb.onToast(next === "manual" ? "Manual 3-speed gearbox — Shift up, Ctrl down" : "Automatic gearbox");
        break;
      }
      case "camera": {
        const m = this.rig.next();
        this.model.setView(m === "driver" ? "cockpit" : "exterior");
        this.cb.onToast(CAMERA_NAMES[m]);
        break;
      }
      case "reset":
        if (this.settings.wear && this.career.data.bus.fuel < 0.5) this.tow();
        else {
          this.bus.resetToRoad(this.net);
          this.cb.onToast("Back on the road");
        }
        this.rig.snap();
        break;
      case "photo":
        this.cb.onPhotoRequest();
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

  /** Bus stands to travel to: discovered places, plus each real region's home village. */
  travelStops(): { id: string; name: string; open: boolean }[] {
    const seen = new Set<string>();
    const homes = new Set(REGIONS.map((r) => r.guide.home));
    const out: { id: string; name: string; open: boolean }[] = [];
    for (const d of this.depots) {
      if (d.kind !== "stand" || seen.has(d.place)) continue;
      seen.add(d.place);
      out.push({ id: d.id, name: d.name, open: homes.has(d.place) || this.career.data.discovered.includes(d.place) });
    }
    return out.sort((a, b) => Number(b.open) - Number(a.open) || a.name.localeCompare(b.name));
  }

  /** Put the bus at a bus stand, stopped and facing along the road. */
  travelTo(depotId: string) {
    const d = this.depots.find((q) => q.id === depotId && q.kind === "stand");
    if (!d) return;
    this.bus.place(d.x, d.z, d.h, d.y + 1);
    this.rig.snap();
    this.gpsTimer = 0;
    this.cb.onToast(`Arrived at ${d.name}`);
  }

  /** Bus stand id for a place, if it has one. */
  standOf(placeId: string): string | null {
    return this.depots.find((d) => d.kind === "stand" && d.place === placeId)?.id ?? null;
  }

  /** Lead the GPS to a place; null clears it. */
  setWaypoint(placeId: string | null) {
    const p = placeId ? allPlaces().find((q) => q.id === placeId) : undefined;
    this.waypoint = p ? { id: p.id, name: p.name, x: p.x, z: p.z } : null;
    this.gpsTimer = 0;
    this.updateGps();
    this.cb.onToast(p ? `GPS set to ${p.name}` : "GPS cleared");
  }

  get waypointId(): string | null {
    return this.waypoint?.id ?? null;
  }

  private updateGps() {
    const stop = this.trip?.stop;
    const target = this.waypoint ?? (stop ? { name: stop.name, x: stop.x, z: stop.z } : null);
    const from = this.router.snap(this.bus.p[0], this.bus.p[2], 60);
    const to = target && this.router.snap(target.x, target.z, 1200);
    const route = from && to ? this.router.route(from, to) : null;
    if (!target || !route) {
      this.gps = null;
      return;
    }
    this.gps = { name: target.name, km: route.length / 1000, pts: [{ x: this.bus.p[0], z: this.bus.p[2] }, ...this.router.polyline(route)] };
    if (this.waypoint && Math.hypot(this.bus.p[0] - target.x, this.bus.p[2] - target.z) < 60) {
      this.cb.onToast(`You have reached ${target.name}`);
      this.waypoint = null;
      this.gps = null;
    }
  }

  startService(id: string) {
    const s = this.services.find((q) => q.id === id);
    if (!s) return;
    this.trip = new Trip(s);
    const first = s.stops[0];
    this.cb.onToast(`${s.name} — head to ${first.name}`);
  }

  abandonService() {
    if (!this.trip) return;
    const left = this.trip.aboard.length;
    this.trip = null;
    this.cb.onToast(left ? `Service cancelled — ${left} passengers got off without paying` : "Service cancelled");
  }

  /** Photo mode: the world freezes and the camera orbits freely. */
  setPhoto(on: boolean) {
    if (on === this.photo || !this.rig) return;
    this.photo = on;
    if (on) {
      this.photoPrevMode = this.rig.mode;
      this.rig.setMode("orbit");
      this.model.setView("exterior");
    } else {
      this.setCamera(this.photoPrevMode);
    }
  }

  /** Save the next rendered frame as a PNG. */
  takePhoto(filter: PhotoFilter): Promise<boolean> {
    return new Promise((resolve) => {
      this.capture = { filter, resolve };
    });
  }

  setTimeOfDay(hours: number) {
    this.atmosphere.setMode("day");
    this.atmosphere.time = hours;
  }

  get timeOfDay() {
    return this.atmosphere.time;
  }

  get transmission() {
    return this.bus?.mode ?? this.settings.transmission;
  }

  /** Step graphics down a tier while the automatic pick can't hold a playable frame rate. */
  private autoQuality(dt: number) {
    const lower = QUALITY_STEP_DOWN[this.settings.quality];
    if (!this.settings.autoQuality || !lower) return;
    this.autoClock += dt;
    if (this.autoClock < AUTO_WARMUP_S) return;
    this.autoFrames++;
    if (this.autoClock < AUTO_WARMUP_S + AUTO_WINDOW_S) return;
    const fps = this.autoFrames / (this.autoClock - AUTO_WARMUP_S);
    this.autoClock = 0;
    this.autoFrames = 0;
    if (fps >= AUTO_MIN_FPS) return;
    const s = { ...applyPreset(this.settings, lower), autoQuality: true };
    this.applySettings(s);
    this.cb.onSettingsChange(s);
    this.cb.onToast(`Graphics lowered to ${lower} to keep the drive smooth — change it in Pause › Graphics`);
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
    if (!this.paused && this.started) this.autoQuality(dt);

    for (const a of this.input.drain()) {
      if (a === "pause" || a === "map" || a === "photo" || !this.paused) this.handle(a);
    }

    const bus = this.bus;
    const ctl = this.input.read(dt, bus.kmh);
    // Hill hold: stopped with no pedals pressed, the bus stays put (stands and pumps sit on gradients).
    if (ctl.throttle === 0 && ctl.brake === 0 && Math.abs(bus.speed) < 0.4) ctl.handbrake = true;
    const care = this.career.data.bus;
    const wear = this.settings.wear;
    if (!this.paused && this.started) {
      this.time += dt;
      this.acc += dt;
      let n = 0;
      bus.wet = this.atmosphere.wet;
      if (wear && care.fuel <= 0) ctl.throttle = 0;
      bus.engineHealth = wear ? engineHealth(care.damage) : 1;
      while (this.acc >= STEP && n < MAX_STEPS) {
        this.pose.capture(bus);
        const ev = bus.step(ctl, STEP);
        this.acc -= STEP;
        n++;
        if (ev.shift !== 0) this.audio?.shift(ev.shift > 0);
        if (ev.impact > 0.4 && this.impactCool <= 0) {
          this.audio?.bump(Math.min(1, ev.impact / 3));
          if (ev.impact > 2.5) this.career.stats.crashes++;
          this.impactCool = 0.25;
        }
        if (wear) care.damage = Math.min(1, care.damage + impactDamage(ev.impact));
        if (ev.impact > 0.8) this.trip?.jolt(ev.impact * 4);
      }
      if (n === MAX_STEPS) this.acc = 0;
      this.impactCool -= dt;
      if (ctl.horn !== this.horn) {
        this.horn = ctl.horn;
        if (ctl.horn) this.audio?.hornOn();
        else this.audio?.hornOff();
      }
      this.gameplay(dt);
    }
    this.trafficView?.update(this.traffic!, this.atmosphere.night);
    this.policeView?.update(dt);
    this.passengerView?.update(dt, this.camera.position, this.trip?.stop ?? null, this.trip?.crowd ?? 0);

    this.syncModel(dt);
    this.rig.update(dt, this.cameraTarget());
    const cam = this.camera.position;
    this.terrainView!.update(cam.x, cam.z, dt);
    this.atmosphere.sheltered = this.terrain.ceiling(cam.x, cam.z, cam.y) < Infinity;
    this.camera.getWorldDirection(this.atmosphere.viewDir).setY(0).normalize();
    this.atmosphere.update(dt, cam, this.model.root.position, this.settings.quality === "ultra" ? 110 : 80);
    for (const d of this.atmosphere.strikes) this.audio?.thunder(d);
    this.atmosphere.strikes.length = 0;
    const atm = this.atmosphere;
    const overcast = Math.max(atm.rain, atm.mist * 0.8);
    this.clouds?.update(dt, cam, this.camera.far, 1 - atm.night + atm.flash * 0.6, overcast, atm.mist, atm.sun.color);
    this.roadView!.setWet(this.atmosphere.wet);
    this.post.setNight(this.atmosphere.night);
    for (const k of this.kits) {
      k.setNight(this.atmosphere.night);
      k.cull(cam, this.atmosphere.fog.far);
    }
    this.water?.update(dt, cam, this.atmosphere.night);
    this.grass?.update(this.camera, dt, 0.25 + this.atmosphere.rain * 0.6, this.atmosphere.wet);
    const wantMirrors = this.settings.mirrors && this.rig.mode === "driver" && !this.photo;
    if (wantMirrors !== this.mirrorsLive && this.mirrors) {
      this.mirrorsLive = wantMirrors;
      this.model.setMirrorTextures(wantMirrors ? this.mirrors.textures[0] : null, wantMirrors ? this.mirrors.textures[1] : null);
    }
    if (wantMirrors) this.mirrors?.update(this.model.root);
    this.mirrorInset?.update(this.camera, wantMirrors);
    this.post.render(0);
    if (this.capture) {
      const c = this.capture;
      this.capture = null;
      const h = this.hud();
      const shot = snapshot(this.canvas, c.filter, `Ghat Express · ${h.place ?? h.road ?? "Sahyadri"}`);
      this.career.stats.photos++;
      this.career.touch();
      void download(shot, `ghat-express-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`).then(c.resolve);
    }

    let dirtWheels = 0;
    let roadSurface: "asphalt" | "dirt" | "grass" | "rock" = "asphalt";
    for (const w of bus.wheels) {
      if (!w.contact) continue;
      if (w.surface === "dirt" || w.surface === "grass") dirtWheels++;
      if (w.surface === "dirt" || w.surface === "grass" || w.surface === "rock") roadSurface = w.surface;
    }
    if (dirtWheels >= 2) roadSurface = "dirt";
    this.audio?.update({
      dt,
      rpm: bus.rpm,
      load: bus.load,
      throttle: bus.throttle,
      gear: bus.gear,
      speed: bus.speed,
      slip: bus.slip,
      scrape: bus.scrape,
      brake: bus.braking,
      reversing: bus.reversing,
      engineBrake: bus.engineBrake,
      rain: this.atmosphere.rain,
      wet: this.atmosphere.wet,
      day: 1 - this.atmosphere.night,
      paused: this.paused || !this.started,
      interior: this.rig.mode === "driver",
      surface: roadSurface,
    });
    if (this.audio) this.audio.updateWorld(this.ambientState(dt));

    this.career.tick(dt);
    this.drawMinimap();
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 1 / 15;
      this.cb.onHud(this.hud());
    }
  };

  /** Fuel, comfort, traffic, police, the running service, pumps and garages, discoveries. */
  private gameplay(dt: number) {
    const bus = this.bus;
    const care = this.career.data.bus;
    const stats = this.career.stats;
    const wear = this.settings.wear;
    const x = bus.p[0];
    const z = bus.p[2];
    const kmh = bus.kmh;
    stats.distanceKm += (Math.abs(bus.speed) * dt) / 1000;
    stats.driveSeconds += dt;
    stats.topKmh = Math.max(stats.topKmh, kmh);

    if (wear && care.fuel > 0) {
      const l = Math.min(care.fuel, burnRate(bus.load, bus.rpm) * dt);
      care.fuel -= l;
      stats.fuelLitres += l;
      if (care.fuel <= 0) this.cb.onToast("Out of diesel — coast to a stop and press R for a tow");
      else if (care.fuel < TANK_L * 0.1 && care.fuel + l >= TANK_L * 0.1) this.cb.onToast("Fuel low — find a petrol pump (P on the map)");
    }

    // Passengers feel hard braking, sharp swerves and knocks.
    const fx = Math.sin(bus.yaw);
    const fz = Math.cos(bus.yaw);
    const ax = (bus.v[0] - this.prevV[0]) / Math.max(dt, 1e-3);
    const az = (bus.v[2] - this.prevV[2]) / Math.max(dt, 1e-3);
    const k = Math.min(1, dt * 6);
    this.accLong += (ax * fx + az * fz - this.accLong) * k;
    this.accLat += (ax * fz - az * fx - this.accLat) * k;
    this.prevV = [bus.v[0], bus.v[1], bus.v[2]];
    const harsh = Math.max(0, Math.abs(this.accLong) - 4) + Math.max(0, Math.abs(this.accLat) - 3.5);
    this.trip?.jolt(harsh * dt * 5);

    if (this.traffic) {
      this.traffic.update(dt, { p: bus.p, v: bus.v, yaw: bus.yaw, mass: SPEC.mass }, x, z, this.contacts);
      for (const c of this.contacts) {
        this.audio?.bump(Math.min(1, c.speed / 8));
        if (wear) care.damage = Math.min(1, care.damage + impactDamage(c.speed * 0.5));
        stats.crashes++;
        this.trip?.jolt(12);
        const what = c.vehicle.kind === "auto" ? "an auto rickshaw" : c.vehicle.kind === "truck" ? "a truck" : c.vehicle.kind === "jeep" ? "a jeep" : "a car";
        this.cb.onToast(`You hit ${what} — drive carefully`);
      }
      this.contacts.length = 0;
    }

    for (const v of this.police?.update(dt, x, z, kmh, wear ? care.damage : 0) ?? []) {
      if (v.fine > 0) this.career.pay(-v.fine, "fine");
      this.cb.onToast(v.message);
    }

    if (this.trip) {
      const t = this.trip.update(dt, { x, z, kmh });
      if (t.messages.length) this.cb.onToast(t.messages[t.messages.length - 1]);
      if (t.fares > 0) this.career.pay(t.fares, "fare");
      stats.passengers += t.alighted;
      if (t.alighted > 0) this.passengerView?.alight(t.alighted, x, this.bus.p[1] - SPEC.comHeight, z, this.bus.yaw);
      if (t.finished) {
        if (t.finished.bonus > 0) this.career.pay(t.finished.bonus, "fare");
        stats.trips++;
        this.cb.onToast(`Trip complete — fares ${rupees(this.trip.earned)}, comfort bonus ${rupees(t.finished.bonus)} (${Math.round(t.finished.comfort)}% comfort)`);
        this.trip = null;
      }
    }

    this.serviceStations(dt, x, z, kmh);
    // Flat out in 2 or 3 but not getting going (or sliding back): too tall a gear for the slope.
    this.lugTime = bus.mode === "manual" && bus.gear >= 2 && bus.throttle > 0.5 && bus.speed < 1.1 ? this.lugTime + dt : 0;
    if (!this.prompt && this.lugTime > 1.5) this.prompt = "Shift down to 1 for hills (Ctrl)";
    this.stopTime = kmh < 0.5 && bus.throttle < 0.05 ? this.stopTime + dt : 0;
    if (!this.prompt && this.stopTime > 2) this.prompt = this.reverseHint();

    this.discoverTimer -= dt;
    if (this.discoverTimer <= 0) {
      this.discoverTimer = 0.5;
      const places = allPlaces();
      for (const p of places) {
        if (Math.hypot(p.x - x, p.z - z) < p.r && this.career.discover(p.id)) {
          this.cb.onToast(`Discovered ${p.name} · ${this.career.data.discovered.length}/${places.length} places`);
        }
      }
    }
    this.gpsTimer -= dt;
    if (this.gpsTimer <= 0) {
      this.gpsTimer = 1.5;
      this.updateGps();
    }
    this.career.touch();
  }

  private reverseHint(): string {
    const { gear, mode } = this.bus;
    if (mode === "auto") return gear === -1 ? "Reverse — hold S to back up, W to go forward" : "Hold S to reverse";
    if (gear === -1) return "Reverse — W to back up · Shift for neutral";
    return gear === 0 ? "Neutral — Ctrl again for reverse" : "Ctrl down to N, then R to reverse";
  }

  /** Stop at a pump or garage to refuel or repair; the bill comes out of the day's fares. */
  private serviceStations(dt: number, x: number, z: number, kmh: number) {
    this.prompt = null;
    const care = this.career.data.bus;
    if (!this.settings.wear) {
      this.servicing = null;
      return;
    }
    if (care.fuel < 0.5 && kmh < 1) this.prompt = `Out of diesel — press R for a tow to the nearest pump (${rupees(TOW_FEE)})`;
    let near: Depot | null = null;
    for (const d of this.depots) {
      if ((d.kind === "pump" || d.kind === "garage") && Math.hypot(d.x - x, d.z - z) < 16) near = d;
    }
    if (!near || kmh > 2) {
      this.servicing = null;
      if (near) this.prompt = near.kind === "pump" ? "Stop here to refuel" : "Stop here to repair the bus";
      return;
    }
    if (!this.servicing || this.servicing.depot !== near) this.servicing = { depot: near, wait: 1, litres: 0, repaired: 0, cost: 0 };
    const sv = this.servicing;
    sv.wait -= dt;
    if (sv.wait > 0) {
      this.prompt = near.kind === "pump" ? "The pump attendant is coming…" : "The mechanic is coming…";
      return;
    }
    const money = this.career.money;
    if (near.kind === "pump") {
      if (care.fuel >= TANK_L - 0.05 && sv.litres === 0) {
        this.prompt = "The tank is already full";
        return;
      }
      if (money <= 0 && sv.litres === 0) {
        this.prompt = "You can't afford diesel — earn fares on a bus service first";
        return;
      }
      const st = refuelStep(care, money, dt);
      if (st.cost > 0) this.career.pay(-st.cost, "fuel");
      sv.litres += st.litres;
      sv.cost += st.cost;
      this.prompt = !st.done
        ? `Refuelling… ${Math.round(sv.litres)} L · ${rupees(sv.cost)}`
        : care.fuel >= TANK_L - 0.05
          ? `Tank full — ${Math.round(sv.litres)} L for ${rupees(sv.cost)}`
          : `Out of money — ${Math.round(sv.litres)} L for ${rupees(sv.cost)}`;
      return;
    }
    if (care.damage < 0.002 && sv.repaired === 0) {
      this.prompt = "The bus is in good shape";
      return;
    }
    if (money <= 0 && sv.repaired === 0) {
      this.prompt = "You can't afford repairs — earn fares on a bus service first";
      return;
    }
    const st = repairStep(care, money, dt);
    if (st.cost > 0) this.career.pay(-st.cost, "repair");
    sv.repaired += st.repaired;
    sv.cost += st.cost;
    this.prompt = !st.done
      ? `Repairing… ${Math.round((1 - care.damage) * 100)}% · ${rupees(sv.cost)}`
      : care.damage < 0.002
        ? `Bus repaired for ${rupees(sv.cost)}`
        : `Out of money — repaired for ${rupees(sv.cost)}`;
  }

  /** Out of diesel: a tow truck drops the bus at the nearest pump with a little in the tank. */
  private tow() {
    const near = nearestDepot(this.depots, "pump", this.bus.p[0], this.bus.p[2]);
    if (!near) {
      this.bus.resetToRoad(this.net);
      return;
    }
    const d = near.d;
    this.bus.place(d.x, d.z, d.h, d.y + 1);
    const care = this.career.data.bus;
    care.fuel = Math.max(care.fuel, TOW_LITRES);
    this.career.pay(-TOW_FEE, "tow");
    this.cb.onToast(`Towed to ${d.name} for ${rupees(TOW_FEE)} — ${TOW_LITRES} L in the tank`);
  }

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
    const pose = this.pose;
    const root = this.model.root;
    pose.blend(bus, this.acc / STEP);
    const [qx, qy, qz, qw] = pose.q;
    root.quaternion.set(qx, qy, qz, qw);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(root.quaternion);
    root.position.set(pose.p[0], pose.p[1], pose.p[2]).addScaledVector(up, -SPEC.comHeight);
    const wheelY = bus.wheels.map((w, k) => w.my - pose.wheelD[k] + SPEC.comHeight);
    const gear = bus.gear === -1 ? "R" : bus.gear === 0 ? "N" : String(bus.gear);
    this.model.update({
      dt,
      time: this.time,
      steerAngle: pose.steerAngle,
      steeringWheel: pose.steerAngle * 11,
      wheelSpin: pose.wheelSpin,
      wheelY,
      speedKmh: bus.kmh,
      rpm: bus.rpm,
      fuel: this.settings.wear ? this.career.data.bus.fuel / TANK_L : 1,
      gear,
      lights: this.lights || this.atmosphere.night > 0.85,
      braking: bus.braking,
      reversing: bus.reversing,
      indicator: this.hazards ? 2 : this.indicator,
      rain: this.atmosphere.rain,
      night: this.atmosphere.night,
      damage: this.settings.wear ? this.career.data.bus.damage : 0,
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
      fuel: this.settings.wear ? this.career.data.bus.fuel / TANK_L : 1,
      damage: this.settings.wear ? this.career.data.bus.damage : 0,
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
      money: this.career.money,
      route: this.routeHud(),
      prompt: this.prompt,
    };
  }

  private routeHud(): RouteHud | null {
    const t = this.trip;
    const stop = t?.stop;
    if (!t || !stop) return null;
    return {
      name: t.service.name,
      next: stop.name,
      dist: Math.hypot(stop.x - this.bus.p[0], stop.z - this.bus.p[2]),
      stop: t.next + 1,
      stops: t.service.stops.length,
      aboard: t.aboard.length,
      capacity: CAPACITY,
      waiting: t.waiting,
      comfort: t.comfort,
      boarding: t.phase === "boarding",
      earned: t.earned,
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
    const ppm = MAP_PPM * zoom;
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
    const toMini = (x: number, z: number): [number, number] => {
      const dx = (x - this.bus.p[0]) * ppm;
      const dz = (z - this.bus.p[2]) * ppm;
      return [cx + dx * cos - dz * sin, cy + dx * sin + dz * cos];
    };
    const gps = this.gps;
    if (gps && gps.pts.length > 1) {
      ctx.lineJoin = ctx.lineCap = "round";
      for (const [w, col] of [[6, "rgba(10,30,60,0.8)"], [3.5, "#3cc8ff"]] as const) {
        ctx.beginPath();
        gps.pts.forEach((q, k) => {
          const [px, py] = toMini(q.x, q.z);
          if (k) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        });
        ctx.lineWidth = w;
        ctx.strokeStyle = col;
        ctx.stroke();
      }
    }
    for (const p of this.pois) {
      const [px, py] = toMini(p.x, p.z);
      if (Math.hypot(px - size / 2, py - size / 2) < size / 2 - 8) drawPoi(ctx, px, py, p.kind, 0.85);
    }
    const stop = this.trip?.stop;
    if (stop) {
      // Pin the next stop to the rim when it's off the map.
      let [px, py] = toMini(stop.x, stop.z);
      const ex = px - size / 2;
      const ey = py - size / 2;
      const d = Math.hypot(ex, ey);
      const rim = size / 2 - 14;
      if (d > rim) {
        px = size / 2 + (ex / d) * rim;
        py = size / 2 + (ey / d) * rim;
      }
      drawTarget(ctx, px, py, this.time, 0.9);
    }
    ctx.restore();
    if (gps) {
      const label = `${gps.name} · ${gps.km.toFixed(1)} km`;
      ctx.font = "700 13px 'Rajdhani', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const w = ctx.measureText(label).width + 16;
      ctx.fillStyle = "rgba(8,22,40,0.85)";
      ctx.fillRect(size / 2 - w / 2, size - 26, w, 20);
      ctx.fillStyle = "#9fe3ff";
      ctx.fillText(label, size / 2, size - 15.5);
    }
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
    this.culverts?.dispose();
    this.signs?.dispose();
    this.structures?.dispose();
    for (const k of this.kits) k.dispose();
    this.kits = [];
    this.water?.dispose();
    this.grass?.dispose();
    this.clouds?.dispose();
    this.trafficView?.dispose();
    this.policeView?.dispose();
    this.passengerView?.dispose();
    this.mirrors?.dispose();
    this.mirrorInset?.dispose();
    this.career.save();
    this.model?.dispose();
    this.atmosphere.dispose();
    this.post.dispose();
    this.renderer.dispose();
  }
}
