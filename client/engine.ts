import * as THREE from "three";
import {
  CARDS, COMPANIES, ClientMsg, EYE, GRENADE, GrenadeBody, Item, MAX_HP, PLAYER_RADIUS, PlayerSnap, STARTS, ServerMsg, Snapshot, STATIONS,
  STREET_F, Use, WEAPONS, WeaponId, ZOMBIES, ZombieKind, findUse, slide, stepGrenade, toWorld,
} from "../shared/game";
import { disposeAudio, duckAmbience, play, playScare, setAmbienceStress, startAmbience } from "./sound";
import { ZOMBIE_NAMES, pickLine, type TalkerId } from "../shared/zombieLines";
import { Effects } from "./effects";
import { DARK, FLOOR_TINTS, buildWorld, World } from "./world";
import { MONDAY_MORNING, TWISTS, TwistModifiers } from "../shared/daily";
import { ROLES, RoleId } from "../shared/roles";
import { Voice } from "./voice";
import { stopUiSpeech } from "./clickVoice";
import { ScareScheduler } from "./scares";
import { StoryBeats } from "./storyBeats";
import { attachBodyRifle, buildPickupStapler } from "./gunMesh";
import { ViewModel } from "./viewmodel";
import type { RoomSkin } from "../shared/themes";
import {
  animateMate,
  animateZombieCharacter,
  applyZombieVisualState,
  buildLocalBody,
  buildMate as buildMateModel,
  buildZombieCharacter,
  disposeCharacterActor,
  isGlbHeadHit,
  playZombieDeath,
  preloadCharacterModels,
  zombieReach,
  type MateActor,
  type ZombieActor,
} from "./characters";
import { HauntFx, addBloodDecal } from "./hauntFx";
import { SecurityGuide } from "./securityGuide";
import { GfxPost, type GfxQuality } from "./postprocess";
import { PLAYER_COLORS, type Hud } from "./hudTypes";

const WALK = 5;
const BASE_SPRINT = 7.5;
const BASE_TORCH = 75;
const BASE_TORCH_RANGE = 30;
const BASE_FOG = 0.05;
/** Fun mode: light haze only, warm sky, colourful floor tint in the fog. */
const FUN_FOG = 0.0075;
const FUN_SKY = 0xbfd8e8;
const FUN_FOG_TINT = 0.5;
export type { Hud } from "./hudTypes";
type Actor = MateActor;

const TPP_DISTANCE = 3.5;
const TPP_HEIGHT = 1.55;
const TPP_COLLISION = 0.45;
const BASE_FOV = 68;
const KEYCARD_CYAN = "#3ff3ff";
const KEYCARD_GOLD = "#ffd23f";

const box = new THREE.BoxGeometry(1, 1, 1);
function part(parent: THREE.Object3D, mat: THREE.Material, size: number[], pos: number[]) {
  const mesh = new THREE.Mesh(box, mat);
  mesh.scale.set(size[0], size[1], size[2]);
  mesh.position.set(pos[0], pos[1], pos[2]);
  parent.add(mesh);
  return mesh;
}

export class Game {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 600);
  private renderer: THREE.WebGLRenderer;
  private world: World;
  private fx: Effects;
  private materials = new Map<number, THREE.MeshLambertMaterial>();
  private haloGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private shadowGeo = new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2);
  private shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });
  private zombies = new Map<number, ZombieActor>();
  private bloodDecals: THREE.Mesh[] = [];
  private haunt!: HauntFx;
  private guide = new SecurityGuide();
  private torchMul = 1;
  private fun = false;
  private funLight = new THREE.HemisphereLight(0xfff0d8, 0xffc6e4, 0);
  private lastPopLine: string | undefined;
  private popClearAt = 0;
  private lastFloor = 0;
  private mates = new Map<string, Actor>();
  private localBody: Actor | null = null;
  private thirdPerson = false;
  private camFov = BASE_FOV;
  private outbreakNoise = 0;
  private tppRay = new THREE.Raycaster();
  private corpses: { actor: Actor | ZombieActor; since: number }[] = [];
  private vm!: ViewModel;
  private torch = new THREE.SpotLight(0xffeccb, 0, 32, 0.48, 0.68, 2);
  private mateLight = new THREE.PointLight(0xffe2b8, 0, 7);
  private dangerRim = new THREE.PointLight(0xff2200, 0, 2.8, 2);
  private items: Item[] = [];
  private pickups = new Map<number, THREE.Group>();
  private haloMat = new Map<string, THREE.MeshBasicMaterial>();
  private haloMap = flareTexture();
  private f = 0;
  private torchDipUntil = 0;
  private nextStep = 0;
  private nextCreak = 0;
  private useKey = "";
  private keys = new Set<string>();
  private aiming = false;
  private mouseX = 0;
  private mouseY = 0;
  private snap: Snapshot | null = null;
  private x = toWorld(STARTS[0][0]);
  private z = toWorld(STARTS[0][1]);
  private yaw = 0;
  private pitch = 0;
  private recoil = 0;
  private shake = 0;
  private stride = 0;
  private firing = false;
  private lastShot = 0;
  /** 0–1 heat from sustained fire: widens spread and steepens the kick, cools off once you let go. */
  private spray = 0;
  /** Pitch the recoil has added; eased back out when you stop firing. */
  private climb = 0;
  private lastThrow = 0;
  private nades = new Map<number, { mesh: THREE.Mesh; body: GrenadeBody; f: number; until: number }>();
  private nadeGeo = new THREE.SphereGeometry(0.07, 10, 8);
  private boomLight = new THREE.PointLight(0xffa040, 0, 18, 1.6);
  private lastSend = 0;
  private nextGrowl = 0;
  private nextBeat = 0;
  private mag = WEAPONS.pistol.mag;
  private weapon: WeaponId = "pistol";
  private reloadFrom = 0;
  private frame = 0;
  private last = performance.now();
  private frameMs = 16;
  private pixelRatio = Math.min(typeof window !== "undefined" ? window.devicePixelRatio : 1, 1.5);
  private nextQualityCheck = performance.now() + 4000;
  private cleanup = new AbortController();
  private stopAmbience: () => void;
  private hud: Hud;
  private voice = new Voice();
  private story = new StoryBeats();
  private scares!: ScareScheduler;
  private twist: TwistModifiers = TWISTS[0].modifiers;
  private lightsOff = false;
  private playingSince = 0;
  private roomSkins: RoomSkin[] = [];
  private gfx!: GfxPost;
  private spawnMarks = new Map<number, { light: THREE.PointLight; until: number; f: number }>();

  constructor(
    private canvas: HTMLCanvasElement,
    private myId: string,
    private send: (m: ClientMsg) => void,
    private onHud: (h: Hud) => void,
    private onSubtitle?: (line: { text: string; speaker?: string } | null) => void,
    private onGuide?: (line: { text: string; speaker?: string } | null) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.hud = {
      ammo: this.mag, reloading: false, locked: false, hurtAt: 0, hitAt: 0, headshot: false, aiming: false, use: null, doorAt: 0,
      outbreakLevel: 0, thirdPerson: false,
      beaconKind: null, beaconX: 0, beaconZ: 0, beaconDist: 0, beaconAngle: 0, cardToastAt: 0, cardToastN: 0,
    };
    this.camera.rotation.order = "YXZ";
    this.scene.fog = new THREE.FogExp2(DARK, 0.05);
    this.world = buildWorld(this.scene, (f) =>
      this.roomSkins[f] ?? { name: COMPANIES[f].name, tagline: COMPANIES[f].line, accent: COMPANIES[f].accent });
    this.world.show(0);
    this.fx = new Effects(this.scene);
    this.haunt = new HauntFx(this.scene, canvas);
    this.gfx = new GfxPost(this.renderer, this.scene, this.camera);
    this.vm = new ViewModel(this.camera, this.haloMap, this.renderer);
    this.gfx.setOverlay(this.vm.scene, this.vm.camera);
    // Held low and to the side, so everything it lights throws a shadow you can see.
    this.torch.position.set(0.28, -0.25, 0.1);
    this.torch.distance = BASE_TORCH_RANGE;
    this.torch.target.position.set(0, -0.1, -6);
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.camera.near = 0.3;
    this.torch.shadow.bias = -0.002;
    this.torch.shadow.normalBias = 0.03;
    this.scene.add(this.mateLight, this.boomLight);
    this.scene.add(this.funLight);
    this.camera.add(this.torch, this.torch.target, this.dangerRim);
    this.dangerRim.position.set(0.15, -0.05, -0.4);
    this.scene.add(this.camera);
    this.stopAmbience = startAmbience();
    this.scares = new ScareScheduler({
      scream: () => {
        if (this.fun) return this.sillyPop();
        this.voice.scream(0.85);
        playScare("scream");
        return true;
      },
      lightsCut: () => {
        if (this.fun) return this.sillyPop();
        this.world.blackout(performance.now() + 5000);
        this.torchDipUntil = performance.now() + 900;
        playScare("lightsCut");
        return true;
      },
      lunge: () => {
        const close = (this.snap?.zombies ?? []).some((z) => z.f === this.f && Math.hypot(z.x - this.x, z.z - this.z) < 8);
        if (!close) return false;
        if (this.fun) return this.sillyPop();
        playScare("lunge");
        play("burst", 0.7);
        return true;
      },
      whisper: () => {
        if (this.fun) return this.sillyPop();
        playScare("whisper");
        return true;
      },
    }, { canScare: () => this.playing && this.hud.locked && this.me?.status === "up" });
    void preloadCharacterModels();
    this.bindInput();
    this.resize();
    this.gfx.setQuality(this.gfxQuality());
    this.onHud(this.hud);
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.scares.stop();
    this.voice.dispose();
    stopUiSpeech();
    this.story.reset();
    this.guide.reset();
    this.haunt.dispose();
    this.gfx.dispose();
    this.cleanup.abort();
    this.stopAmbience();
    disposeAudio();
    this.vm.dispose();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh || o instanceof THREE.Light) o.dispose();
      const { geometry, material } = o as THREE.Mesh;
      geometry?.dispose();
      for (const m of [material ?? []].flat()) {
        for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose();
        m.dispose();
      }
    });
    this.renderer.dispose();
  }

  private setHud(patch: Partial<Hud>) {
    const changed = (Object.keys(patch) as (keyof Hud)[]).some((k) => this.hud[k] !== patch[k]);
    if (!changed) return;
    this.hud = { ...this.hud, ...patch };
    this.onHud(this.hud);
  }

  private get me(): PlayerSnap | undefined {
    return this.snap?.players.find((p) => p.id === this.myId);
  }

  private get playing() {
    return this.snap?.phase === "play";
  }

  // ---- Models ----

  /** Colours are shared between models, so spawning zombies allocates no materials. */
  private mat(color: number) {
    let m = this.materials.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      this.materials.set(color, m);
    }
    return m;
  }

  /** Things to pick up lie on the floor with a small glow, so a torch sweep finds them. */
  private buildPickup(item: Item) {
    const group = new THREE.Group();
    const color: Record<Item["kind"], string> = {
      gun: "#ffb04a", ammo: "#c9b458", medkit: "#ff6a5a", card: KEYCARD_CYAN, drive: "#5ec8ff", grenade: "#9bd34a",
    };
    if (item.kind === "grenade") {
      const nade = new THREE.Mesh(this.nadeGeo, this.mat(0x3d4a2a));
      nade.scale.set(1.3, 1.6, 1.3);
      nade.position.y = 0.12;
      group.add(nade);
      part(group, this.mat(0x8a8a80), [0.03, 0.05, 0.1], [0.05, 0.22, 0]);
    }
    if (item.kind === "gun") buildPickupStapler(group, item.id);
    if (item.kind === "ammo") {
      part(group, this.mat(0x5b6238), [0.36, 0.2, 0.22], [0, 0.1, 0]);
      part(group, this.mat(0xc9b458), [0.37, 0.05, 0.23], [0, 0.13, 0]);
    }
    if (item.kind === "medkit") {
      part(group, this.mat(0xe6e2d8), [0.44, 0.2, 0.32], [0, 0.1, 0]);
      part(group, this.mat(0xc22a1e), [0.24, 0.01, 0.08], [0, 0.206, 0]);
      part(group, this.mat(0xc22a1e), [0.08, 0.01, 0.24], [0, 0.206, 0]);
    }
    if (item.kind === "card") {
      // Floats upright at chest height, unlit so it reads the same by day, night and through the post stack.
      const card = new THREE.Group();
      card.position.y = 1.05;
      part(card, this.halo(KEYCARD_CYAN, false), [0.42, 0.27, 0.025], [0, 0, 0]);
      part(card, this.halo(KEYCARD_GOLD, false), [0.43, 0.06, 0.03], [0, 0.07, 0]);
      part(card, this.halo(KEYCARD_GOLD, false), [0.09, 0.07, 0.035], [-0.12, -0.05, 0]);
      group.add(card);
      group.userData.keycard = card;
      const beam = part(group, this.halo(KEYCARD_CYAN, true), [0.35, 3.4, 0.35], [0, 1.7, 0]);
      beam.raycast = () => {};
      const core = part(group, this.halo(KEYCARD_GOLD, true), [0.08, 3.4, 0.08], [0, 1.7, 0]);
      core.raycast = () => {};
      const light = new THREE.PointLight(KEYCARD_CYAN, 6, 7, 1.6);
      light.position.y = 1.2;
      group.add(light);
    }
    if (item.kind === "drive") {
      part(group, this.mat(0x1a1028), [0.22, 0.06, 0.34], [0, 0.08, 0]);
      part(group, this.halo("#a855f7", true), [0.05, 1.8, 0.05], [0, 0.95, 0]);
    }
    const glow = new THREE.Mesh(this.haloGeo, this.halo(color[item.kind], true));
    glow.position.y = 0.025;
    glow.scale.setScalar(item.kind === "card" ? 2.4 : 1);
    group.add(glow);
    group.position.set(item.x, 0, item.z);
    this.scene.add(group);
    return group;
  }

  private halo(color: string, soft: boolean) {
    const key = `${color}${soft}`;
    let m = this.haloMat.get(key);
    if (!m) {
      m = soft
        ? new THREE.MeshBasicMaterial({ color, map: this.haloMap, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false })
        : new THREE.MeshBasicMaterial({ color });
      this.haloMat.set(key, m);
    }
    return m;
  }

  private syncPickups() {
    const here = new Set(this.items.filter((i) => i.f === this.f).map((i) => i.id));
    for (const [id, g] of this.pickups) {
      if (here.has(id)) continue;
      this.scene.remove(g);
      this.pickups.delete(id);
    }
    for (const i of this.items) if (here.has(i.id) && !this.pickups.has(i.id)) this.pickups.set(i.id, this.buildPickup(i));
  }

  private buildZombie(kind: ZombieKind, id: number): ZombieActor {
    const actor = buildZombieCharacter(kind, id);
    this.addShadow(actor.group);
    this.scene.add(actor.group);
    return actor;
  }

  private buildMate(name: string, color: string): Actor {
    const actor = buildMateModel(name, color);
    attachBodyRifle(actor.group);
    this.addShadow(actor.group);
    actor.group.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
    this.scene.add(actor.group);
    return actor;
  }

  /** A soft dark patch that keeps feet on the ground. It never counts as a hit. */
  private addShadow(group: THREE.Group) {
    const mesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    mesh.position.y = 0.02;
    mesh.raycast = () => {};
    mesh.renderOrder = 1;
    group.add(mesh);
  }

  private removeActor(a: Actor | ZombieActor) {
    this.scene.remove(a.group);
    disposeCharacterActor(a as Actor);
  }

  // ---- Server messages ----

  receive(m: ServerMsg) {
    switch (m.t) {
      case "spawn":
        this.x = m.x;
        this.z = m.z;
        if (m.yaw !== undefined) {
          this.yaw = m.yaw;
          this.pitch = 0;
        }
        if (m.f !== this.f) {
          play("door");
          this.setHud({ doorAt: performance.now() });
          this.enterFloor(m.f);
        }
        break;
      case "items":
        this.items = m.items;
        this.syncPickups();
        break;
      case "took":
        if (m.kind === "card") {
          play("card");
          this.setHud({ cardToastAt: performance.now(), cardToastN: new Set([...(this.snap?.cards ?? []), m.f]).size });
        } else if (m.id === this.myId) {
          if (m.kind === "medkit") play("medkit");
          else if (m.kind === "ammo") play("ammo");
          else if (m.kind === "gun") play("gunPickup");
          else play("pickup");
        }
        break;
      case "power":
        play("power");
        break;
      case "scare":
        if (m.f === this.f) this.scare(m);
        break;
      case "zombieSpawning":
        this.zombieSpawning(m);
        break;
      case "hurt":
        this.setHud({ hurtAt: performance.now() });
        this.shake = Math.min(1, this.shake + 0.55);
        play("hurt");
        break;
      case "kill":
        play("kill");
        break;
      case "shot": {
        const mate = this.mates.get(m.id);
        if (!mate) return;
        const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(m.pitch, m.yaw, 0, "YXZ"));
        const from = mate.group.position.clone().setY(1.35).addScaledVector(dir, 0.8);
        const ray = new THREE.Raycaster(from, dir, 0, WEAPONS[m.weapon].range);
        const hit = ray.intersectObjects(this.world.solids, false)[0];
        this.fx.tracer(from, hit?.point ?? from.clone().addScaledVector(dir, WEAPONS[m.weapon].range));
        play(m.weapon, 0.3);
        break;
      }
      case "nade": {
        const mesh = new THREE.Mesh(this.nadeGeo, this.mat(0x3d4a2a));
        mesh.scale.set(1, 1.25, 1);
        mesh.position.set(m.x, m.y, m.z);
        this.scene.add(mesh);
        this.nades.set(m.id, {
          mesh, f: m.f, body: { x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz }, until: performance.now() + GRENADE.fuseMs + 1500,
        });
        break;
      }
      case "boom":
        this.removeNade(m.id);
        if (m.f === this.f) this.explosion(m.x, m.y, m.z);
        break;
      case "snap":
        this.applySnapshot(m);
        break;
    }
  }

  private removeNade(id: number) {
    const n = this.nades.get(id);
    if (!n) return;
    this.scene.remove(n.mesh);
    this.nades.delete(id);
  }

  private updateNades(dt: number, now: number) {
    for (const [id, n] of this.nades) {
      if (now > n.until) {
        this.removeNade(id);
        continue;
      }
      stepGrenade(n.f, n.body, dt);
      n.mesh.position.set(n.body.x, n.body.y, n.body.z);
      n.mesh.rotation.x += Math.hypot(n.body.vx, n.body.vz) * dt * 4;
      n.mesh.visible = n.f === this.f;
    }
    this.boomLight.intensity *= Math.exp(-dt * 7);
  }

  private explosion(x: number, y: number, z: number) {
    const at = new THREE.Vector3(x, Math.max(0.3, y), z);
    this.fx.burst(at, 0xfff0b0, 40, 7);
    this.fx.burst(at, 0xff7a1a, 60, 5);
    this.fx.burst(at, 0x3a3632, 60, 3);
    this.fx.burst(at, 0x1a1814, 30, 6);
    this.boomLight.position.copy(at).setY(at.y + 0.6);
    this.boomLight.intensity = 60;
    this.gfx.pulseMuzzle(performance.now());
    const d = Math.hypot(x - this.x, z - this.z);
    this.shake = Math.min(1.2, this.shake + Math.max(0, 1.2 - d / 16));
    play("explosion", Math.max(0.25, 1 - d / 40));
    duckAmbience(600);
  }

  private throwGrenade() {
    const me = this.me;
    const now = performance.now();
    if (!this.playing || me?.status !== "up" || me.grenades <= 0 || now - this.lastThrow < GRENADE.cooldownMs) return;
    this.lastThrow = now;
    this.send({ t: "grenade", yaw: this.yaw, pitch: this.pitch });
    this.vm.onThrow(now);
    play("throw");
  }

  /** Swaps in another floor and clears everything that belonged to the old one. */
  private enterFloor(f: number) {
    const prev = this.f;
    this.f = f;
    this.world.show(f);
    this.tintFog(f);
    if (this.snap) (this.scene.fog as THREE.FogExp2).density = this.fogDensity(f);
    if (this.playing && prev !== f) {
      const name = f === STREET_F ? "Connaught Courtyard" : (this.roomSkins[f]?.name ?? COMPANIES[f]?.name ?? "this zone");
      const locale = this.snap?.locale === "hi" ? "hi" : "en";
      this.guide.onFloorChange(f, name, locale, (l) => {
        this.onGuide?.(l);
      });
    }
    for (const mark of this.spawnMarks.values()) {
      this.scene.remove(mark.light);
      mark.light.dispose();
    }
    this.spawnMarks.clear();
    for (const a of [...this.zombies.values(), ...this.mates.values(), ...this.corpses.map((c) => c.actor)]) this.removeActor(a);
    this.zombies.clear();
    this.mates.clear();
    this.corpses = [];
    this.syncPickups();
  }

  private zombieSpawning(m: Extract<ServerMsg, { t: "zombieSpawning" }>) {
    const now = performance.now();
    if (m.waveLead) {
      if (this.fun) this.sillyPop(m.kind);
      else this.onSubtitle?.({ text: "Something's coming...", speaker: "SECURITY" });
    }
    const light = new THREE.PointLight(this.fun ? 0xffb020 : 0xff1a10, 0, 7, 2.4);
    light.position.set(m.x, 1.15, m.z);
    const here = m.f === this.f;
    light.intensity = here ? 2.4 : 0.45;
    this.scene.add(light);
    this.spawnMarks.set(m.id, { light, until: now + m.warnMs, f: m.f });
    if (here && this.fun) {
      play("door", 0.42);
    } else if (here) {
      play("scareSting", 0.6);
      play("door", 0.42);
      this.shake = Math.min(1, this.shake + 0.22);
      this.setHud({ doorAt: now });
    } else if (!this.fun) {
      play("scareSting", 0.22);
    }
  }

  private cleanupSpawnMarks(now: number) {
    const live = new Set(this.snap?.zombies.map((z) => z.id) ?? []);
    for (const [id, mark] of this.spawnMarks) {
      if (mark.f !== this.f || live.has(id) || now >= mark.until) {
        this.scene.remove(mark.light);
        mark.light.dispose();
        this.spawnMarks.delete(id);
        continue;
      }
      const left = Math.max(0, mark.until - now);
      const pulse = 0.55 + Math.sin(now * 0.018) * 0.25;
      mark.light.intensity = (mark.f === this.f ? 2.2 : 0.45) * pulse * Math.min(1, left / 600);
    }
  }

  private scare(m: Extract<ServerMsg, { t: "scare" }>) {
    if (this.fun) {
      if (m.kind === "door") play("door", 0.5);
      else this.sillyPop(m.kind === "stalker" ? "stalker" : undefined);
      this.scares.notify();
      return;
    }
    const now = performance.now();
    const volume = Math.max(0.25, 1 - Math.hypot(m.x - this.x, m.z - this.z) / 30);
    if (m.kind === "blackout") {
      this.world.blackout(now + 6500);
      this.torchDipUntil = now + 900;
      play("blackout");
    }
    if (m.kind === "burst") setTimeout(() => play("burst", volume), 900);
    if (m.kind === "door") play("door", volume);
    if (m.kind === "stalker") {
      this.world.blackout(now + 3500);
      play("stalker");
      this.scares.notify();
    }
  }

  storyScare(kind: "blackout" | "whisper" | "stalker" | "door") {
    if (this.fun) {
      if (kind === "door") play("door", 0.6);
      else this.sillyPop(kind === "stalker" ? "stalker" : undefined);
      this.scares.notify();
      return;
    }
    const now = performance.now();
    if (kind === "blackout") {
      this.world.blackout(now + 5000);
      this.torchDipUntil = now + 900;
      play("blackout");
    }
    if (kind === "whisper") playScare("whisper");
    if (kind === "stalker") play("stalker", 0.8);
    if (kind === "door") play("door", 0.6);
    this.scares.notify();
  }

  private roleMult(): RoleId {
    return this.me?.role ?? "runner";
  }

  private applyTwist(s: Snapshot) {
    const twist = s.isMonday ? MONDAY_MORNING : TWISTS.find((t) => t.id === s.twistId) ?? TWISTS[0];
    this.twist = twist.modifiers;
    this.lightsOff = twist.modifiers.lightsOff;
    this.applyTimeOfDay(s);
  }

  /** Fun mode is always lit, whatever the time of day: bright office, no vignette, light haze. */
  private applyTimeOfDay(s: Snapshot) {
    const wasFun = this.fun;
    this.fun = s.mood === "fun";
    const day = s.timeOfDay === "day" || this.fun;
    this.world.setTimeOfDay(day);
    this.haunt.setNight(!day);
    this.gfx.setNight(!day);
    this.scene.background = new THREE.Color(this.fun ? FUN_SKY : day ? 0x7a8a96 : DARK);
    this.renderer.toneMappingExposure = this.fun ? 1.72 : day ? 1.58 : 1.25;
    this.torchMul = this.fun ? 0.3 : day ? 0.42 : 1;
    this.funLight.intensity = this.fun ? 0.85 : 0;
    const fog = this.scene.fog;
    if (fog && "density" in fog) fog.density = this.fun ? this.fogDensity(this.f) : (day ? 0.011 : BASE_FOG) * this.twist.fog;
    if (wasFun !== this.fun) this.tintFog(this.f);
  }

  private fogDensity(f: number) {
    const day = this.snap?.timeOfDay === "day";
    const base = (this.fun ? FUN_FOG : day ? 0.011 : BASE_FOG) * this.twist.fog;
    return f === STREET_F ? base * 0.72 : base;
  }

  private tintFog(f: number) {
    const fog = this.scene.fog as THREE.FogExp2;
    const day = this.snap?.timeOfDay === "day";
    const tint = new THREE.Color(f === STREET_F ? 0x6b8f71 : FLOOR_TINTS[Math.max(0, f)] ?? FLOOR_TINTS[0]);
    if (this.fun) fog.color.set(FUN_SKY).lerp(tint, FUN_FOG_TINT);
    else fog.color.set(day ? 0x8a9aaa : DARK).lerp(tint, day ? 0.35 : 0.2);
  }

  /** Fun-mode stand-in for a jump scare: an office zombie says something silly. */
  private sillyPop(kind?: TalkerId): boolean {
    const who: TalkerId = kind ?? (["intern", "runner", "stalker"] as const)[Math.floor(Math.random() * 3)];
    const line = pickLine(who, !!this.snap?.isMonday, Math.random, this.lastPopLine);
    this.lastPopLine = line;
    this.onSubtitle?.({ text: line, speaker: ZOMBIE_NAMES[who].toUpperCase() });
    play("pickup", 0.35);
    const at = performance.now();
    this.popClearAt = at;
    setTimeout(() => {
      if (this.popClearAt === at) this.onSubtitle?.(null);
    }, 4000);
    return true;
  }

  private applySnapshot(s: Snapshot) {
    const before = this.snap;
    this.snap = s;
    if (s.rooms?.length) {
      const key = s.rooms.map((r) => r.name).join("\0");
      const prev = this.roomSkins.map((r) => r.name).join("\0");
      if (key !== prev) {
        this.roomSkins = s.rooms;
        this.world.resetThemes();
        this.world.show(this.f);
      }
    }
    this.applyTwist(s);
    const me = this.me;
    if (!before && me) {
      this.x = me.x;
      this.z = me.z;
    }
    if (before?.power !== s.power && !this.lightsOff) this.world.setPower(s.power);
    // Players who are out watch the first teammate still standing, wherever they are.
    const watched = me?.status === "dead" ? s.players.find((p) => p.status === "up") : undefined;
    const f = watched?.f ?? me?.f ?? 0;
    if (f !== this.f && (watched || me?.status === "dead" || s.phase !== "play")) this.enterFloor(f);
    const restarted = before && before.phase !== "play" && s.phase === "play";
    if (restarted) {
      this.pitch = 0;
      this.story.reset();
      this.guide.reset();
      this.bloodDecals.forEach((m) => {
        this.scene.remove(m);
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
      this.bloodDecals = [];
      this.playingSince = performance.now();
      this.scares.start();
      stopUiSpeech();
      const locale = s.locale === "hi" ? "hi" : "en";
      this.guide.onMatchStart(locale, (l) => {
        this.onGuide?.(l);
      });
    }
    if (s.phase === "over" && before?.phase !== "over") {
      this.scares.stop();
      stopUiSpeech();
      play(s.result === "escaped" ? "win" : "over");
      document.exitPointerLock();
    }
    if (s.phase !== "play" && before?.phase === "play") stopUiSpeech();
    if (s.phase === "play") {
      this.story.ingestSnapshot(s, {
        onSubtitle: (text, speaker) => this.onSubtitle?.({ text, speaker }),
        onSpeak: () => {},
        onScare: (kind) => this.storyScare(kind),
      }, { hasFloor5Artifact: s.hasFloor5Artifact });
    } else {
      this.onSubtitle?.(null);
    }
    if (me) {
      if (me.weapon !== this.weapon) {
        this.weapon = me.weapon;
        this.mag = me.mag;
      } else if (me.reloading || restarted || performance.now() - this.lastShot > 400) this.mag = me.mag;
      if (me.reloading && !before?.players.find((p) => p.id === me.id)?.reloading) {
        this.reloadFrom = performance.now();
        this.vm.onReloadStart();
      }
    }
    const alive = new Set(s.zombies.map((z) => z.id));
    this.sync(this.zombies, s.zombies.filter((z) => z.f === this.f), (z) => this.buildZombie(z.kind, z.id), (a, id) => {
      if (restarted || alive.has(id)) this.removeActor(a); // took the stairs
      else {
        playZombieDeath(a);
        this.corpses.push({ actor: a, since: performance.now() });
        const p = a.group.position;
        const at = new THREE.Vector3(p.x, 1.2 * a.group.scale.x, p.z);
        if (this.fun) {
          for (const c of [0xff6b6b, 0xffd93d, 0x6bcb77, 0x4d96ff]) this.fx.burst(at, c, 8, 3.6);
        } else {
          this.fx.burst(at, 0x7a1010, 22, 3.2);
          addBloodDecal(this.scene, p.x, p.z, this.bloodDecals);
        }
      }
    });
    for (const z of s.zombies) {
      if (z.f !== this.f) continue;
      const a = this.zombies.get(z.id);
      if (a) applyZombieVisualState(a.group, z.state);
    }
    const others = s.players.filter((p) => p.id !== this.myId && p.f === this.f);
    const color = (id: string) => PLAYER_COLORS[s.players.findIndex((p) => p.id === id) % PLAYER_COLORS.length];
    this.sync(this.mates, others, (p) => this.buildMate(p.name, color(p.id)), (a) => this.removeActor(a));
    for (const p of others) {
      const a = this.mates.get(p.id)!;
      const down = p.status === "down";
      a.tyaw = p.yaw + Math.PI; // body models face +Z; yaw 0 looks down -Z
      a.group.visible = p.status !== "dead";
      a.group.rotation.x = down ? -Math.PI / 2 : 0;
      a.group.position.y = down ? 0.25 : 0;
      a.label?.material.color.set(down ? 0xff4433 : 0xffffff);
    }
  }

  private sync<K, A extends { group: THREE.Group; tx: number; tz: number; tyaw: number }, T extends { id: K; x: number; z: number; yaw: number }>(
    actors: Map<K, A>, items: T[], make: (t: T) => A, gone: (a: A, id: K) => void,
  ) {
    const live = new Set(items.map((i) => i.id));
    for (const [id, a] of actors) {
      if (live.has(id)) continue;
      gone(a, id);
      actors.delete(id);
    }
    for (const i of items) {
      let a = actors.get(i.id);
      if (!a) {
        a = make(i);
        a.group.position.set(i.x, 0, i.z);
        a.group.rotation.y = i.yaw;
        actors.set(i.id, a);
      }
      a.tx = i.x;
      a.tz = i.z;
      a.tyaw = i.yaw;
    }
  }

  // ---- Input ----

  private bindInput() {
    const { signal } = this.cleanup;
    addEventListener("resize", () => this.resize(), { signal });
    addEventListener("blur", () => this.releaseInput(), { signal });
    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === this.canvas;
      if (!locked) this.releaseInput();
      this.setHud({ locked });
    }, { signal });
    document.addEventListener("mousemove", (e) => {
      if (!this.hud.locked) return;
      this.mouseX = e.movementX;
      this.mouseY = e.movementY;
      const aim = 1 - this.vm.adsAmount() * 0.35;
      this.yaw -= e.movementX * 0.0022 * aim;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0022 * aim));
      // Pulling down against the climb counts as recovering it, so letting go doesn't overshoot.
      if (e.movementY > 0) this.climb = Math.max(0, this.climb - e.movementY * 0.0022 * aim);
    }, { signal });
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    document.addEventListener("mousedown", (e) => {
      if (!this.hud.locked) return;
      if (e.button === 2) this.aiming = true;
      if (e.button !== 0) return;
      this.firing = true;
      this.tryShoot();
    }, { signal });
    addEventListener("mouseup", (e) => {
      if (e.button === 0) this.firing = false;
      if (e.button === 2) this.aiming = false;
    }, { signal });
    addEventListener("keydown", (e) => {
      if (!this.hud.locked) return;
      if (e.code === "Space" || e.code === "Tab") e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === "KeyR") this.reload();
      if (e.code === "KeyG") this.throwGrenade();
      if (e.code === "KeyV") {
        this.thirdPerson = !this.thirdPerson;
        this.setHud({ thirdPerson: this.thirdPerson && !this.aiming });
      }
      if (e.code === "KeyE") this.send({ t: "use", on: true });
    }, { signal });
    addEventListener("keyup", (e) => {
      if (this.keys.delete(e.code) && e.code === "KeyE") this.send({ t: "use", on: false });
    }, { signal });
  }

  lock() {
    void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {
      // Browsers refuse a re-lock for about a second after Esc; the next click works.
    });
  }

  private releaseInput() {
    if (this.keys.has("KeyE")) this.send({ t: "use", on: false });
    this.keys.clear();
    this.firing = false;
    this.aiming = false;
  }

  private resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.syncGfxResize();
  }

  private syncGfxResize() {
    this.gfx.resize(innerWidth, innerHeight, this.pixelRatio);
  }

  private gfxQuality(): GfxQuality {
    if (this.pixelRatio <= 0.75) return "low";
    if (this.pixelRatio < 1.25) return "medium";
    return "high";
  }

  // ---- Shooting ----

  private reload() {
    const me = this.me;
    if (!me || me.reloading || me.status !== "up" || this.mag >= WEAPONS[this.weapon].mag) return;
    if (this.weapon !== "pistol" && me.ammo <= 0) return play("dry");
    this.send({ t: "reload" });
    play("reload");
  }

  private tryShoot() {
    const now = performance.now();
    const w = WEAPONS[this.weapon];
    if (!this.playing || this.me?.status !== "up" || this.me.reloading || now - this.lastShot < w.interval) return;
    if (this.mag <= 0) {
      this.lastShot = now;
      return this.reload();
    }
    // Held fire stays on the weapon's cadence instead of drifting to the next frame after each interval.
    this.lastShot = now - this.lastShot < w.interval * 1.5 ? this.lastShot + w.interval : now;
    this.outbreakNoise = Math.min(12, this.outbreakNoise + 1.2);
    this.mag--;
    const ads = this.vm.adsAmount();
    const auto = w.auto;
    this.recoil = Math.min(0.13, this.recoil + (this.weapon === "shotgun" ? 0.11 : 0.045) * (1 - ads * 0.35));
    this.shake = Math.min(1, this.shake + (this.weapon === "shotgun" ? 0.3 : 0.07));
    if (auto) {
      // Spray climbs: the first rounds go where you aim, then the muzzle walks up with a little sideways wander.
      const kick = (0.006 + this.spray * 0.014) * (1 - ads * 0.5);
      this.pitch = Math.min(1.5, this.pitch + kick);
      this.climb += kick;
      this.yaw += (Math.random() - 0.5) * this.spray * 0.012 * (1 - ads * 0.5);
      this.spray = Math.min(1, this.spray + 0.11);
    }
    this.vm.onShot(now, this.weapon === "shotgun" ? 1.4 : 1 + this.spray * 0.4);
    this.gfx.pulseMuzzle(now);
    play(this.weapon);
    duckAmbience(90);

    this.camera.updateMatrixWorld();
    const muzzle = this.vm.muzzleWorldPosition();
    if (auto) this.fx.burst(muzzle.clone().add(new THREE.Vector3(0.06, 0.04, 0.3).applyQuaternion(this.camera.quaternion)), 0xd9a441, 1, 1.4);
    const spreadMul = (1 - ads * 0.55) * (1 + this.spray * (2.2 - ads * 1.4));
    const targets: THREE.Object3D[] = [...this.world.solids];
    for (const a of this.zombies.values()) {
      a.group.updateMatrixWorld();
      targets.push(a.group);
    }
    const hits: { id: number; head: boolean }[] = [];
    const ray = new THREE.Raycaster();
    ray.far = w.range;
    for (let i = 0; i < w.pellets; i++) {
      const sp = w.spread * spreadMul;
      const dir = new THREE.Vector3((Math.random() - 0.5) * 2 * sp, (Math.random() - 0.5) * 2 * sp, -1)
        .normalize().applyQuaternion(this.camera.quaternion);
      ray.set(this.camera.position, dir);
      const hit = ray.intersectObjects(targets, true)[0];
      this.fx.tracer(muzzle, hit?.point ?? this.camera.position.clone().addScaledVector(dir, w.range));
      if (!hit) continue;
      const zombie = hit.object.userData.zombie as number | undefined;
      let head = !!hit.object.userData.head;
      if (hit.object.userData.headY !== undefined) head = isGlbHeadHit(hit.object, hit.point);
      if (zombie === undefined) this.fx.burst(hit.point, 0xc9b48a, 4, 1.6);
      else {
        hits.push({ id: zombie, head });
        this.fx.burst(hit.point, head ? 0xff2a1a : 0x8a1414, head ? 12 : 6, head ? 3 : 2);
      }
    }
    if (hits.length) {
      const headshot = hits.some((h) => h.head);
      this.setHud({ hitAt: now, headshot });
      play(headshot ? "head" : "hit");
    }
    this.send({ t: "shoot", yaw: this.yaw, pitch: this.pitch, hits });
  }

  // ---- Frame ----

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.outbreakNoise = Math.max(0, this.outbreakNoise - dt * 0.55);
    this.movePlayer(dt);
    if (this.firing && WEAPONS[this.weapon].auto) this.tryShoot();
    this.updateNades(dt, now);
    this.updateUse();
    this.spinKeycards(now);
    this.updateBeacon();
    this.placeCamera(now);
    this.animate(dt, now);
    this.fx.update(dt, now);
    this.world.update(now, this.camera.position, this.f);
    this.updateTorch(now);
    this.gfx.setTorchBloom(this.torch.intensity);
    this.updateSound(now);
    this.cleanupSpawnMarks(now);
    const me = this.me;
    if (this.snap && me) {
      if (me.f === STREET_F) this.guide.setVisitedCourtyard(true);
      this.guide.tick(this.snap, me, `${this.snap.cards.length}:${this.snap.hasFloor5Artifact}:${this.snap.power}`, (line) => {
        this.onGuide?.(line);
      });
    }
    this.haunt.update(now, this.camera.position, this.f, this.playing);
    if (now - this.lastSend > 50) {
      this.lastSend = now;
      const sprinting = (this.keys.has("KeyW") || this.keys.has("KeyS") || this.keys.has("KeyA") || this.keys.has("KeyD")) && this.keys.has("ShiftLeft");
      this.send({ t: "move", f: this.f, x: this.x, z: this.z, yaw: this.yaw, sprint: sprinting });
    }
    const nearZ = (this.snap?.zombies ?? []).filter((z) => z.f === this.f && Math.hypot(z.x - this.x, z.z - this.z) < 22).length;
    const hpStress = this.me?.status === "up" ? (MAX_HP - this.me.hp) / MAX_HP : 0.5;
    const outbreakLevel = Math.min(5, Math.max(0, Math.round(this.outbreakNoise * 0.35 + nearZ * 0.45 + hpStress * 2)));
    const useTpp = this.thirdPerson && !this.aiming && this.me?.status === "up";
    this.setHud({
      ammo: this.mag, reloading: this.me?.reloading ?? false, aiming: this.aiming, outbreakLevel, thirdPerson: useTpp,
    });
    this.adjustQuality(dt, now);
    this.gfx.render(now);
  };

  /** Lowers the resolution on slow laptops instead of letting the frame rate drop. */
  private adjustQuality(dt: number, now: number) {
    this.frameMs += (dt * 1000 - this.frameMs) * 0.03;
    if (now < this.nextQualityCheck) return;
    this.nextQualityCheck = now + 2500;
    if (this.frameMs > 23 && this.pixelRatio > 0.7) {
      this.pixelRatio = Math.max(0.7, this.pixelRatio - 0.2);
      if (this.pixelRatio < 1) this.torch.shadow.mapSize.set(512, 512);
      this.torch.shadow.map?.dispose();
      this.torch.shadow.map = null;
      this.resize();
    }
    this.gfx.setQuality(this.gfxQuality());
  }

  private movePlayer(dt: number) {
    const on = (k: string) => (this.keys.has(k) ? 1 : 0);
    if (this.me?.status === "up") {
      const f = on("KeyW") - on("KeyS");
      const s = on("KeyD") - on("KeyA");
      const len = Math.hypot(f, s);
      if (len) {
        const sprint = BASE_SPRINT * ROLES[this.roleMult()].multipliers.sprintSpeed;
        const speed = ((on("ShiftLeft") ? sprint : WALK) * dt) / len;
        const sin = Math.sin(this.yaw);
        const cos = Math.cos(this.yaw);
        const next = slide(this.f, this.x, this.z, (-sin * f + cos * s) * speed, (-cos * f - sin * s) * speed, PLAYER_RADIUS);
        this.x = next.x;
        this.z = next.z;
        this.stride += speed * len * 1.7;
      }
    }
    this.recoil = Math.max(0, this.recoil - dt * 0.45);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const holding = this.firing && WEAPONS[this.weapon].auto && this.mag > 0;
    if (!holding) {
      this.spray = Math.max(0, this.spray - dt * 2.5);
      const back = this.climb * Math.min(1, dt * 6);
      this.climb -= back;
      this.pitch = Math.max(-1.5, this.pitch - back);
    }
  }

  private placeCamera(now: number) {
    const status = this.me?.status;
    const localMoving = this.keys.has("KeyW") || this.keys.has("KeyS") || this.keys.has("KeyA") || this.keys.has("KeyD");
    const sprinting = localMoving && this.keys.has("ShiftLeft");
    if (!this.playing) {
      this.camera.position.set(9.5, 1.7, 26);
      this.camera.rotation.set(-0.03, -0.55 + Math.sin(now * 0.00012) * 0.5, 0);
      return;
    }
    const watch = status === "dead" ? this.snap?.players.find((p) => p.status === "up") : undefined;
    const mate = watch && this.mates.get(watch.id);
    const gtaBob = Math.sin(this.stride * 2) * (sprinting ? 0.055 : 0.03);
    const tpp = this.thirdPerson && !this.aiming && status === "up" && !watch;
    const targetFov = BASE_FOV + (sprinting ? 5 : 0) - (this.aiming ? 7 : 0) + (tpp ? 2 : 0);
    this.camFov += (targetFov - this.camFov) * 0.12;
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();

    if (mate) {
      this.camera.position.set(mate.group.position.x, 2.7, mate.group.position.z);
    } else if (tpp) {
      const camY = TPP_HEIGHT + gtaBob;
      const backX = this.x + Math.sin(this.yaw) * TPP_DISTANCE;
      const backZ = this.z + Math.cos(this.yaw) * TPP_DISTANCE;
      const want = new THREE.Vector3(backX, camY, backZ);
      const eye = new THREE.Vector3(this.x, 1.35 + gtaBob * 0.5, this.z);
      const dir = want.clone().sub(eye);
      const len = dir.length();
      if (len > 0.01) {
        dir.normalize();
        this.tppRay.set(eye, dir);
        this.tppRay.far = len;
        const hit = this.tppRay.intersectObjects(this.world.solids, true)[0];
        if (hit) want.copy(hit.point).addScaledVector(dir, -TPP_COLLISION);
      }
      this.camera.position.copy(want);
    } else {
      this.camera.position.set(this.x, status === "up" ? EYE + gtaBob * 0.35 : 0.5, this.z);
    }
    const jolt = this.shake * this.shake * 0.05;
    const roll = tpp && sprinting ? Math.sin(this.stride * 2) * 0.04 : 0;
    this.camera.rotation.set(
      this.pitch + this.recoil * 0.3 + (Math.random() - 0.5) * jolt,
      this.yaw + (Math.random() - 0.5) * jolt,
      (status === "down" ? 0.35 : 0) + roll + (Math.random() - 0.5) * jolt,
    );
  }

  private updateUse() {
    const me = this.me;
    const use = me && this.playing
      ? findUse({ id: me.id, f: this.f, x: this.x, z: this.z, hp: me.hp, status: me.status }, this.snap!.players, this.items)
      : null;
    const key = JSON.stringify(use);
    if (key === this.useKey) return;
    this.useKey = key;
    this.setHud({ use });
  }

  private spinKeycards(now: number) {
    for (const g of this.pickups.values()) {
      const card = g.userData.keycard as THREE.Group | undefined;
      if (!card) continue;
      card.rotation.y = now * 0.0018;
      card.position.y = 1.05 + Math.sin(now * 0.003) * 0.12;
    }
  }

  /** Points at this floor's Access Card when the client knows where it is; otherwise at the way onward. */
  private updateBeacon() {
    const snap = this.snap;
    const me = this.me;
    const off = { beaconKind: null, beaconX: 0, beaconZ: 0, beaconDist: 0, beaconAngle: 0 } as const;
    if (!snap || !me || !this.playing || me.status !== "up") return this.setHud(off);
    const card = this.items.find((i) => i.kind === "card" && i.f === this.f && !snap.cards.includes(i.f));
    let kind: Hud["beaconKind"] = null;
    let tx = 0;
    let tz = 0;
    if (card) {
      kind = "card";
      tx = card.x;
      tz = card.z;
    } else if (snap.cards.length < CARDS) {
      const pending = Array.from({ length: CARDS }, (_, i) => i + 1).filter((f) => !snap.cards.includes(f));
      kind = this.f === STREET_F ? "enter" : pending.some((f) => f > this.f) ? "up" : "down";
      const [cx, cz] = STATIONS[kind].cell;
      tx = toWorld(cx);
      tz = toWorld(cz);
    }
    if (!kind) return this.setHud(off);
    const dx = tx - this.x;
    const dz = tz - this.z;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const angle = Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
    this.setHud({
      beaconKind: kind,
      beaconX: tx,
      beaconZ: tz,
      beaconDist: Math.round(Math.hypot(dx, dz)),
      beaconAngle: Math.round((angle * 180) / Math.PI / 4) * 4,
    });
  }

  private updateTorch(now: number) {
    const lit = this.playing ? this.me?.status !== "dead" : true;
    const me = this.me;
    const scout = ROLES[this.roleMult()].multipliers;
    const bright = BASE_TORCH * scout.torchBrightness;
    this.torch.distance = BASE_TORCH_RANGE * scout.torchRange;
  const dipped = now < this.torchDipUntil;
    this.torch.intensity = !lit ? 0 : dipped ? 5 : bright * this.torchMul;
    const low = me?.status === "up" && me.hp <= MAX_HP * 0.38;
    this.dangerRim.intensity = low ? 1.2 + (1 - me!.hp / MAX_HP) * 3.5 : 0;
    if (low) this.dangerRim.color.setHSL(0, 0.9, 0.45 + 0.08 * Math.sin(now * 0.012));
    // One shared glow stands in for teammates' torches.
    const mate = [...this.mates.values()].find((a) => a.group.visible);
    this.mateLight.intensity = mate ? 7 : 0;
    if (mate) this.mateLight.position.copy(mate.group.position).setY(1.5);
  }

  private animate(dt: number, now: number) {
    const ease = 1 - Math.exp(-12 * dt);
    const stepRemote = (a: Actor) => {
      const p = a.group.position;
      const moving = Math.hypot(a.tx - p.x, a.tz - p.z) > 0.03;
      p.x += (a.tx - p.x) * ease;
      p.z += (a.tz - p.z) * ease;
      const turn = a.tyaw - a.group.rotation.y;
      a.group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
      const sprint = moving && Math.hypot(a.tx - p.x, a.tz - p.z) > 0.12;
      animateMate(a, moving, sprint, dt, now);
    };
    for (const a of this.zombies.values()) {
      const p = a.group.position;
      const moving = Math.hypot(a.tx - p.x, a.tz - p.z) > 0.03;
      p.x += (a.tx - p.x) * ease;
      p.z += (a.tz - p.z) * ease;
      const turn = a.tyaw - a.group.rotation.y;
      a.group.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
      const st = this.snap?.zombies.find((z) => z.id === a.id)?.state ?? "hunt";
      const reach = zombieReach(a.kind) + 0.15;
      const meUp = this.playing && this.me?.status === "up";
      const inReach = (meUp && Math.hypot(this.x - p.x, this.z - p.z) < reach)
        || [...this.mates.values()].some((m) => Math.hypot(m.group.position.x - p.x, m.group.position.z - p.z) < reach);
      animateZombieCharacter(a, moving, dt, st, inReach);
    }
    for (const a of this.mates.values()) stepRemote(a);

    const localMoving = this.keys.has("KeyW") || this.keys.has("KeyS") || this.keys.has("KeyA") || this.keys.has("KeyD");
    const localSprint = localMoving && this.keys.has("ShiftLeft");
    if (this.playing && this.me?.status === "up") {
      if (!this.localBody) {
        const idx = this.snap?.players.findIndex((p) => p.id === this.myId) ?? 0;
        this.localBody = buildLocalBody(PLAYER_COLORS[idx % PLAYER_COLORS.length]);
        this.addShadow(this.localBody.group);
        this.scene.add(this.localBody.group);
        this.vm.attachBody(this.localBody.group);
      }
      this.localBody.group.position.set(this.x, 0, this.z);
      this.localBody.group.rotation.y = this.yaw + Math.PI;
      this.localBody.group.visible = this.thirdPerson && !this.aiming;
      animateMate(this.localBody, localMoving, localSprint, dt, now);
    } else if (this.localBody) {
      this.localBody.group.visible = false;
    }

    // The dead topple backwards, then sink into the ground (box rigs only).
    this.corpses = this.corpses.filter(({ actor, since }) => {
      const t = (now - since) / 1000;
      if (t > 2.4) {
        this.removeActor(actor);
        return false;
      }
      const glb = (actor as MateActor).glb ?? (actor as ZombieActor & { glb?: MateActor["glb"] }).glb;
      if (glb?.death) {
        glb.mixer.update(dt);
        return true;
      }
      actor.group.rotation.order = "YXZ";
      actor.group.rotation.x = -Math.min(1, (t / 0.35) ** 2) * (Math.PI / 2);
      actor.group.position.y = 0.15 - Math.max(0, t - 0.8) * 0.9;
      return true;
    });

    const moving = localMoving;
    const sprinting = localSprint;
    const reloading = this.me?.reloading ?? false;
    const reloadMs = WEAPONS[this.weapon].reload;
    this.vm.update({
      dt,
      now,
      stride: this.stride,
      moving,
      sprinting,
      mouseX: this.mouseX,
      mouseY: this.mouseY,
      recoil: this.recoil,
      ads: this.aiming,
      reloading,
      reloadT: reloading ? now - this.reloadFrom : 0,
      reloadMs,
      weapon: this.weapon,
      night: this.snap?.timeOfDay !== "day",
      visible: this.playing && this.me?.status === "up" && (!this.thirdPerson || this.aiming),
    });
    this.mouseX = 0;
    this.mouseY = 0;
  }

  private updateSound(now: number) {
    if (!this.playing) return;
    const me = this.me;
    const near = (kind?: ZombieKind) => Math.min(Infinity, ...(this.snap?.zombies ?? [])
      .filter((z) => z.f === this.f && (!kind || z.kind === kind)).map((z) => Math.hypot(z.x - this.x, z.z - this.z)));
    if (now > this.nextGrowl) {
      this.nextGrowl = now + 1200 + Math.random() * 3000;
      const d = near();
      if (d < Infinity) play(Math.random() < 0.4 ? "growl2" : "growl", Math.max(0.08, 1 - d / 25));
    }
    // Zombie proximity TTS disabled — growls/SFX only.
    if (this.stride > this.nextStep) {
      this.nextStep = this.stride + Math.PI;
      const sprint = this.keys.has("ShiftLeft") && (this.keys.has("KeyW") || this.keys.has("KeyS") || this.keys.has("KeyA") || this.keys.has("KeyD"));
      play("step", sprint ? 0.42 : 0.32, this.f);
    }
    if (now > this.nextCreak) {
      // Something moving on the floor above, or just the building.
      this.nextCreak = now + 7000 + Math.random() * 14000;
      if (Math.random() < 0.5) play("creak");
      else for (const i of [0, 1, 2]) setTimeout(() => play("thud", 0.2), i * 480);
    }
    const hunted = near("stalker");
    if (me?.status === "up") setAmbienceStress(me.hp, MAX_HP, hunted < 14);
    else setAmbienceStress(MAX_HP, MAX_HP, false);
    if (me?.status === "up" && hunted < 14 && now > this.nextBeat) {
      this.nextBeat = now + (hunted < 7 ? 520 : 900);
      play("thud", 0.55 - hunted / 30);
    }
  }
}

function flareTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.translate(32, 32);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  glow.addColorStop(0, "#fffbe6");
  glow.addColorStop(0.3, "#ffb340");
  glow.addColorStop(1, "transparent");
  g.fillStyle = glow;
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = i % 2 ? 9 : 30;
    g.lineTo(Math.cos((i * Math.PI) / 8) * r, Math.sin((i * Math.PI) / 8) * r);
  }
  g.fill();
  return new THREE.CanvasTexture(c);
}

