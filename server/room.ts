import {
  BLEED_SECONDS,   CARDS, Cell, ClientMsg, FLOORS, GRENADE, GrenadeBody, Item, ItemKind, MAP_W, MATCH_SECONDS, MAX_AMMO, MAX_HP, PLAYER_RADIUS,
  Phase, PlayerSnap, RETURN_SECONDS, REVIVE_SECONDS, Result, SPOTS, STARTS, STATIONS, STREET_F, ServerMsg, Station, TOP, WEAPONS,
  hasStation,
  spotsFor,
  WeaponId, ZOMBIES, ZombieKind, ZombieSnap, ZombieState, blocked, clearPath, distances, findUse, lineOfSight, slide,
  STREET_TO_ENTER, START_GUN, START_RESERVE,
  solid, squadAtExit, stepGrenade, throwGrenade, toCell, toWorld,
} from "../shared/game";
import { Daily, dailyFor, seededRandom, shuffled } from "../shared/daily";
import { FLOOR5_INDEX, HELIX_ARTIFACT_KIND } from "../shared/floor5Mystery";
import { RoleId, ROLES, assignRoles } from "../shared/roles";
import { assignRoomThemes, type RoomSkin } from "../shared/themes";
import { canRestorePower, storyPhase } from "../shared/thriller";
import {
  BgmTrack, DEFAULT_BGM_ENABLED, DEFAULT_BGM_TRACK, DEFAULT_LOCALE, DEFAULT_MOOD, DEFAULT_TIME_OF_DAY, Locale, Mood, TimeOfDay,
  isMood,
} from "../shared/settings";

const MAX_MOVE_SPEED = 12; // generous: covers sprint plus network jitter
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const STALKER_FIRST = 118;
const STALKER_AWAY = 72;
const SPAWN_WARN_MS = 2800;
const STALKER_WARN_MS = 4200;
const FUSE_HOLD_SECONDS = 2;
const PROX_AGGRO_M = 4;
const SHOT_AGGRO_M = 22;
const SPRINT_NOISE_M = 6;
const DOOR_NOISE_M = 10;
const ALERT_MS = 1400;
const SPAWN_PAUSE_MIN = 14;
const SPAWN_PAUSE_MAX = 22;
const MAX_AMBUSH_EXTRA = 2;
const MAX_LIVE_ZOMBIES = 7;

interface Player extends Omit<PlayerSnap, "weapon" | "mag" | "reloading"> {
  send: (m: ServerMsg) => void;
  mags: Record<WeaponId, number>;
  reloadAt: number;
  /** Earliest the next shot is due. Advances one interval per shot, so the long-run rate never beats the weapon's RPM. */
  nextShot: number;
  nextThrow: number;
  lastMove: number;
  using: boolean;
}
interface Grenade extends GrenadeBody {
  id: number;
  owner: string;
  f: number;
  explodeAt: number;
}
interface Zombie extends ZombieSnap {
  hp: number;
  nextAttack: number;
  alertUntil: number;
  roamUntil: number;
  roamAngle: number;
}
interface PendingZombie extends ZombieSnap {
  hp: number;
  activatesAt: number;
}

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const fullMags = () =>
  Object.fromEntries(Object.entries(WEAPONS).map(([id, w]) => [id, w.mag])) as Record<WeaponId, number>;
/** Lets a shot land this fraction of an interval early (network jitter) without raising the sustained rate. */
const SHOT_SLACK = 0.3;

export class Room {
  players = new Map<string, Player>();
  zombies = new Map<number, Zombie>();
  items = new Map<number, Item>();
  grenades = new Map<number, Grenade>();
  phase: Phase = "lobby";
  result: Result | null = null;
  timer = MATCH_SECONDS;
  cards = new Set<number>();
  power = false;
  hasFloor5Artifact = false;
  floor5Entered = false;
  fuseProgress = 0;
  rooms: RoomSkin[] = [];
  timeOfDay: TimeOfDay = DEFAULT_TIME_OF_DAY;
  mood: Mood = DEFAULT_MOOD;
  bgmTrack: BgmTrack = DEFAULT_BGM_TRACK;
  bgmEnabled = DEFAULT_BGM_ENABLED;
  locale: Locale = DEFAULT_LOCALE;
  private daily: Daily = dailyFor(new Date());
  private progressKey = "";
  private lastProgressAt = 0;
  private nextId = 1;
  private scareIn = 0;
  private stalkerIn = 0;
  private pendingZombies: PendingZombie[] = [];
  private zombieBudget = 0;
  private zombiesSpawned = 0;
  private ambushExtra = 0;
  private spawnPause = 10;
  private fields = Array.from({ length: FLOORS }, (_, f) => distances(f, []));
  private streetField = distances(STREET_F, []);
  /** Which way zombies on each floor head: 0 when players are there, otherwise up or down the stairs. */
  private heading = new Array<number>(FLOORS).fill(0);
  private streetHeading = 0;
  private fieldIn = 0;

  constructor(readonly code: string, private now: () => number = Date.now) {}

  get host() {
    return this.players.keys().next().value ?? "";
  }
  private get elapsed() {
    return MATCH_SECONDS - this.timer;
  }
  private get standing() {
    return [...this.players.values()].filter((p) => p.status === "up");
  }

  join(id: string, name: string, send: (m: ServerMsg) => void) {
    const p: Player = {
      id, name, send, role: null, f: 0, x: 0, z: 0, yaw: 0, hp: MAX_HP, status: "up", wait: 0, revive: 0, kills: 0,
      gun: START_GUN, ammo: START_RESERVE, grenades: GRENADE.start, mags: fullMags(), reloadAt: 0, nextShot: 0, nextThrow: 0,
      lastMove: 0, using: false,
    };
    this.players.set(id, p);
    send({ t: "joined", id, code: this.code });
    send({ t: "items", items: [...this.items.values()] });
    this.toStart(p);
    if (this.phase !== "play") this.assignAllRoles();
  }

  leave(id: string) {
    this.players.delete(id);
    this.checkDown();
  }

  handle(id: string, m: ClientMsg) {
    const p = this.players.get(id);
    if (!p) return;
    switch (m.t) {
      case "start":
        if (id !== this.host || this.phase === "play") break;
        if (m.timeOfDay === "day" || m.timeOfDay === "night") this.timeOfDay = m.timeOfDay;
        if (isMood(m.mood)) this.mood = m.mood;
        if (m.bgmTrack === "a" || m.bgmTrack === "b" || m.bgmTrack === "rotate") this.bgmTrack = m.bgmTrack;
        if (m.bgmEnabled === true || m.bgmEnabled === false) this.bgmEnabled = m.bgmEnabled;
        if (m.locale === "hi" || m.locale === "en") this.locale = m.locale;
        this.start();
        break;
      case "opts":
        if (id !== this.host) break;
        if (m.bgmEnabled === true || m.bgmEnabled === false) this.bgmEnabled = m.bgmEnabled;
        if (this.phase === "play") break;
        if (m.timeOfDay === "day" || m.timeOfDay === "night") this.timeOfDay = m.timeOfDay;
        if (isMood(m.mood)) this.mood = m.mood;
        if (m.bgmTrack === "a" || m.bgmTrack === "b" || m.bgmTrack === "rotate") this.bgmTrack = m.bgmTrack;
        if (m.locale === "hi" || m.locale === "en") this.locale = m.locale;
        break;
      case "move":
        this.move(p, m);
        break;
      case "shoot":
        this.shoot(p, m);
        break;
      case "reload":
        this.reload(p);
        break;
      case "grenade":
        this.throwGrenade(p, m);
        break;
      case "use":
        p.using = m.on;
        if (m.on && this.phase === "play") this.use(p);
        break;
    }
  }

  // ---- Match ----

  private place(p: Player, f: number, [cx, cz]: Cell, yaw?: number) {
    p.f = f;
    p.x = toWorld(cx);
    p.z = toWorld(cz);
    p.lastMove = this.now();
    p.send({ t: "spawn", f, x: p.x, z: p.z, yaw });
  }

  private toStart(p: Player) {
    this.place(p, 0, STARTS[[...this.players.keys()].indexOf(p.id) % STARTS.length], 0);
  }

  private assignAllRoles() {
    const map = assignRoles([...this.players.keys()], Math.random);
    for (const [id, role] of map) this.players.get(id)!.role = role;
  }

  private start() {
    this.zombies.clear();
    this.items.clear();
    this.grenades.clear();
    this.cards.clear();
    this.power = false;
    this.hasFloor5Artifact = false;
    this.floor5Entered = false;
    this.fuseProgress = 0;
    this.result = null;
    this.timer = MATCH_SECONDS;
    this.daily = dailyFor(new Date());
    this.rooms = assignRoomThemes(this.daily.seed, this.code);
    this.pendingZombies = [];
    this.zombieBudget = this.missionZombieBudget();
    this.zombiesSpawned = 0;
    this.ambushExtra = 0;
    this.spawnPause = 8;
    this.scareIn = 9999;
    this.stalkerIn = STALKER_FIRST * this.daily.twist.modifiers.bossDelay;
    for (const p of this.players.values()) {
      Object.assign(p, {
        hp: MAX_HP, status: "up", wait: 0, revive: 0, kills: 0, gun: START_GUN, ammo: START_RESERVE, grenades: GRENADE.start,
        mags: fullMags(), reloadAt: 0, nextShot: 0, nextThrow: 0, using: false,
      });
      this.toStart(p);
    }
    this.assignAllRoles();
    this.stock();
    this.seedMissionZombies();
    this.phase = "play";
    this.progressKey = `${this.cards.size}:${this.hasFloor5Artifact}:${this.power}`;
    this.lastProgressAt = this.now();
    this.rebuildFields();
  }

  private noteProgress() {
    const key = `${this.cards.size}:${this.hasFloor5Artifact}:${this.power}`;
    if (key !== this.progressKey) {
      this.progressKey = key;
      this.lastProgressAt = this.now();
    }
  }

  /** Lays out a fresh set of items and sleeping zombies on every floor. */
  private stock() {
    const squad = this.players.size;
    const guns: WeaponId[] = ["shotgun", "smg", "rifle"];
    const { ammo: ammoMod, medkits: kitMod } = this.daily.twist.modifiers;
    const rng = seededRandom(this.daily.seed);
    for (let f = 0; f < FLOORS; f++) {
      const free = shuffled(SPOTS[f], rng);
      const taken: Cell[] = [];
      const next = () => {
        const i = free.findIndex(([x, z]) => taken.every(([tx, tz]) => Math.hypot(tx - x, tz - z) > 3));
        const cell = free.splice(Math.max(0, i), 1)[0];
        taken.push(cell);
        return cell;
      };
      const lay = (kind: ItemKind, weapon?: WeaponId) => this.drop(kind, f, toWorld(next()[0]), toWorld(taken[taken.length - 1][1]), weapon);
      if (f > 0) lay("card");
      if (f === FLOOR5_INDEX) lay(HELIX_ARTIFACT_KIND);
      for (let i = 0; i < 1 + Math.floor(squad / 4); i++) lay("gun", guns[(f + i) % guns.length]);
      const ammoCount = Math.max(1, Math.round((1 + Math.floor(squad / 3)) * ammoMod));
      const kitCount = Math.max(1, Math.round((1 + Math.floor(squad / 4)) * kitMod));
      for (let i = 0; i < ammoCount; i++) lay("ammo");
      for (let i = 0; i < kitCount; i++) lay("medkit");
      if (f > 0) lay("grenade");
    }
    const streetSpots = shuffled(spotsFor(STREET_F), rng).slice(0, 14);
    const streetLay = (kind: ItemKind) => {
      const [cx, cz] = streetSpots.pop()!;
      this.drop(kind, STREET_F, toWorld(cx), toWorld(cz));
    };
    streetLay("ammo");
    streetLay("ammo");
    streetLay("medkit");
    streetLay("grenade");
    if (squad > 1 && streetSpots.length) streetLay("medkit");
    if (squad > 2 && streetSpots.length) {
      const [cx, cz] = streetSpots.pop()!;
      this.drop("gun", STREET_F, toWorld(cx), toWorld(cz), "shotgun");
    }
    this.sendItems();
  }

  private drop(kind: ItemKind, f: number, x: number, z: number, weapon?: WeaponId) {
    const id = this.nextId++;
    this.items.set(id, { id, kind, weapon, f, x, z });
  }

  private sendItems() {
    this.broadcast({ t: "items", items: [...this.items.values()] });
  }

  private finish(result: Result) {
    this.phase = "over";
    this.result = result;
  }

  private checkDown(): boolean {
    if (this.phase !== "play" || this.standing.length) return false;
    this.finish("down");
    return true;
  }

  // ---- Player actions ----

  private move(p: Player, m: Extract<ClientMsg, { t: "move" }>) {
    if (m.f !== p.f) return; // sent before the player heard about changing floor
    const now = this.now();
    const dt = Math.min(1, (now - p.lastMove) / 1000);
    p.lastMove = now;
    p.yaw = m.yaw;
    if (p.status !== "up") return;
    const tooFast = Math.hypot(m.x - p.x, m.z - p.z) > MAX_MOVE_SPEED * dt + 1;
    if (tooFast || blocked(p.f, m.x, m.z, PLAYER_RADIUS - 0.05)) {
      p.send({ t: "spawn", f: p.f, x: p.x, z: p.z });
      return;
    }
    p.x = m.x;
    p.z = m.z;
    if (this.phase === "play" && m.sprint) this.noiseAggro(p.f, p.x, p.z, SPRINT_NOISE_M, false);
    if (this.phase === "play") {
      if (p.f === FLOOR5_INDEX && p.status === "up") this.floor5Entered = true;
      this.collectAmmo(p);
    }
  }

  /** Ammo boxes and grenades are picked up by walking over them. */
  private collectAmmo(p: Player) {
    for (const i of this.items.values()) {
      if (i.f !== p.f || Math.hypot(i.x - p.x, i.z - p.z) > 1.1) continue;
      if (i.kind === "ammo" && p.ammo < MAX_AMMO) p.ammo = Math.min(MAX_AMMO, p.ammo + 40);
      else if (i.kind === "grenade" && p.grenades < GRENADE.max) p.grenades++;
      else continue;
      this.take(p, i);
    }
  }

  private take(p: Player, item: Item) {
    this.items.delete(item.id);
    this.broadcast({ t: "took", id: p.id, kind: item.kind, f: item.f });
    this.sendItems();
  }

  private use(p: Player) {
    const use = findUse(p, this.players.values(), this.items.values());
    if (!use || use.kind === "revive") return; // reviving happens while E is held, in updatePlayers
    if (use.kind === "station") return this.useStation(p, use.station);
    const { item } = use;
    if (item.kind === "medkit") p.hp = Math.min(MAX_HP, p.hp + 60);
    if (item.kind === "gun") {
      if (p.gun) this.drop("gun", p.f, p.x, p.z, p.gun);
      p.gun = item.weapon!;
      p.mags[p.gun] = WEAPONS[p.gun].mag;
      p.reloadAt = 0;
    }
    if (item.kind === "card") this.cards.add(item.f);
    if (item.kind === HELIX_ARTIFACT_KIND) this.hasFloor5Artifact = true;
    this.take(p, item);
    if (item.kind === "card") this.ambush(p);
    if (item.kind === HELIX_ARTIFACT_KIND) this.ambush(p);
    if (item.kind === "card" || item.kind === HELIX_ARTIFACT_KIND) this.noteProgress();
  }

  private useStation(p: Player, station: Station) {
    switch (station) {
      case "up":
        this.travel(p, p.f + 1, "down");
        break;
      case "down":
        this.travel(p, p.f - 1, "up");
        break;
      case "lift":
        if (this.power && p.f > 0) this.travel(p, 0, "lift");
        break;
      case "fuse":
        return; // fuse is advanced while E is held, in updatePlayers
      case "street":
      case "streetWest":
      case "streetEast": {
        const enter = STREET_TO_ENTER[station] ?? "enter";
        this.travel(p, STREET_F, enter);
        break;
      }
      case "enter":
      case "enterWest":
      case "enterEast": {
        const lobby = STREET_TO_ENTER[station] ?? "street";
        this.travel(p, 0, lobby);
        break;
      }
      case "exit":
        if (this.power && squadAtExit([...this.players.values()])) this.finish("escaped");
        break;
    }
  }

  private travel(p: Player, f: number, arrive: Station) {
    this.broadcast({ t: "scare", kind: "door", f: p.f, x: p.x, z: p.z }, p.id);
    if (f === STREET_F || p.f === STREET_F) this.noiseAggro(p.f, p.x, p.z, DOOR_NOISE_M, false);
    this.place(p, f, STATIONS[arrive].cell, STATIONS[arrive].yaw);
    if (p.f === FLOOR5_INDEX && p.status === "up") this.floor5Entered = true;
    this.fieldIn = 0;
  }

  /** The found gun while it has rounds left, otherwise the pistol. */
  private inHand(p: Player): WeaponId {
    return p.gun && (p.mags[p.gun] > 0 || p.ammo > 0) ? p.gun : "pistol";
  }

  private reload(p: Player) {
    const id = this.inHand(p);
    if (p.reloadAt || p.status !== "up" || p.mags[id] >= WEAPONS[id].mag) return;
    if (id !== "pistol" && p.ammo <= 0) return;
    p.reloadAt = this.now() + WEAPONS[id].reload;
  }

  private shoot(p: Player, m: Extract<ClientMsg, { t: "shoot" }>) {
    const id = this.inHand(p);
    const w = WEAPONS[id];
    const now = this.now();
    if (this.phase !== "play" || p.status !== "up" || p.reloadAt || p.mags[id] <= 0) return;
    if (now < p.nextShot - w.interval * SHOT_SLACK) return;
    p.nextShot = Math.max(p.nextShot, now - w.interval * SHOT_SLACK) + w.interval;
    p.mags[id]--;
    this.broadcast({ t: "shot", id: p.id, weapon: id, yaw: m.yaw, pitch: m.pitch }, p.id);
    this.noiseAggro(p.f, p.x, p.z, SHOT_AGGRO_M, true);
    for (const hit of m.hits.slice(0, w.pellets)) {
      const z = this.zombies.get(hit.id);
      if (!z || z.f !== p.f || Math.hypot(z.x - p.x, z.z - p.z) > w.range + 2) continue;
      if (!lineOfSight(p.f, p.x, p.z, z.x, z.z)) continue;
      this.damageZombie(p, z, w.damage * (hit.head ? 2 : 1));
    }
  }

  private damageZombie(p: Player | undefined, z: Zombie, damage: number) {
    z.hp -= damage;
    if (z.hp > 0) return;
    this.zombies.delete(z.id);
    if (p) p.kills++;
    if (z.kind === "stalker") this.stalkerIn = STALKER_AWAY; // it never stays dead
    this.broadcast({ t: "kill", name: p?.name ?? "Grenade", kind: z.kind });
  }

  private throwGrenade(p: Player, m: Extract<ClientMsg, { t: "grenade" }>) {
    const now = this.now();
    if (this.phase !== "play" || p.status !== "up" || p.grenades <= 0 || now < p.nextThrow) return;
    if (!Number.isFinite(m.yaw) || !Number.isFinite(m.pitch)) return;
    p.grenades--;
    p.nextThrow = now + GRENADE.cooldownMs;
    const id = this.nextId++;
    const g: Grenade = { id, owner: p.id, f: p.f, explodeAt: now + GRENADE.fuseMs, ...throwGrenade(p.f, p.x, p.z, m.yaw, m.pitch) };
    this.grenades.set(id, g);
    this.broadcast({ t: "nade", id, f: g.f, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz });
  }

  private updateGrenades(dt: number) {
    const now = this.now();
    for (const g of this.grenades.values()) {
      stepGrenade(g.f, g, dt);
      if (now >= g.explodeAt) this.explode(g);
    }
  }

  private explode(g: Grenade) {
    this.grenades.delete(g.id);
    const owner = this.players.get(g.owner);
    for (const z of [...this.zombies.values()]) {
      const d = Math.hypot(z.x - g.x, z.z - g.z);
      if (z.f !== g.f || d > GRENADE.radius || !lineOfSight(g.f, g.x, g.z, z.x, z.z)) continue;
      this.damageZombie(owner, z, GRENADE.damage * (1 - 0.7 * (d / GRENADE.radius)));
    }
    this.noiseAggro(g.f, g.x, g.z, GRENADE.noise, true);
    this.broadcast({ t: "boom", id: g.id, f: g.f, x: g.x, y: g.y, z: g.z });
  }

  // ---- Tick ----

  tick(dt: number) {
    if (this.phase !== "play") return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0;
      return this.finish("time");
    }
    this.updatePlayers(dt);
    if (this.checkDown()) return;
    this.updateGrenades(dt);
    this.fieldIn -= dt;
    if (this.fieldIn <= 0) {
      this.rebuildFields();
      this.fieldIn = 0.25;
    }
    this.missionSpawns(dt);
    this.updateZombies(dt);
    this.checkDown();
  }

  private finishPower() {
    if (this.power) return;
    this.power = true;
    this.fuseProgress = 1;
    this.noteProgress();
    this.broadcast({ t: "power" });
    for (const z of this.zombies.values()) if (z.f === 0) z.state = "hunt";
    const cell = this.doorSpawnCell(0);
    if (cell && this.canSpawnMore()) this.scheduleSpawn(Math.random() < 0.3 ? "runner" : "intern", 0, cell, SPAWN_WARN_MS, { scare: "door" });
  }

  private updateFuse(dt: number) {
    if (this.power) {
      this.fuseProgress = 1;
      return;
    }
    let held = false;
    for (const p of this.standing) {
      const use = p.using && findUse(p, this.players.values(), this.items.values());
      if (!use || use.kind !== "station" || use.station !== "fuse") continue;
      held = true;
      const speed = ROLES[p.role ?? "engineer"].multipliers.powerSpeed;
      this.fuseProgress = Math.min(1, this.fuseProgress + (dt * speed) / FUSE_HOLD_SECONDS);
      if (this.fuseProgress >= 1) return this.finishPower();
    }
    if (!held && this.fuseProgress > 0) this.fuseProgress = Math.max(0, this.fuseProgress - dt * 2);
  }

  private updatePlayers(dt: number) {
    const now = this.now();
    if (canRestorePower({ cards: [...this.cards], hasFloor5Artifact: this.hasFloor5Artifact, power: this.power })) {
      this.updateFuse(dt);
    } else if (this.fuseProgress > 0) {
      this.fuseProgress = 0;
    }
    for (const p of this.players.values()) {
      if (p.reloadAt && now >= p.reloadAt) {
        const id = this.inHand(p);
        const need = WEAPONS[id].mag - p.mags[id];
        const got = id === "pistol" ? need : Math.min(need, p.ammo);
        p.mags[id] += got;
        if (id !== "pistol") p.ammo -= got;
        p.reloadAt = 0;
      }
      if (p.status === "up") continue;
      if (p.status === "dead") {
        p.wait -= dt;
        const mate = this.standing[0];
        if (p.wait > 0 || !mate) continue;
        Object.assign(p, { status: "up", hp: 60, wait: 0, revive: 0, gun: START_GUN, mags: fullMags(), reloadAt: 0 });
        this.place(p, mate.f, [toCell(mate.x), toCell(mate.z)]);
        continue;
      }
      let reviveSpeed = 0;
      for (const o of this.standing) {
        const use = o.using && findUse(o, this.players.values(), []);
        if (!use || use.kind !== "revive" || use.id !== p.id) continue;
        reviveSpeed = Math.max(reviveSpeed, ROLES[o.role ?? "medic"].multipliers.reviveSpeed);
      }
      if (reviveSpeed > 0) {
        p.revive += (dt * reviveSpeed) / REVIVE_SECONDS;
        if (p.revive >= 1) Object.assign(p, { status: "up", hp: 50, revive: 0, wait: 0 });
        continue;
      }
      p.revive = 0;
      p.wait -= dt;
      if (p.wait <= 0) Object.assign(p, { status: "dead", wait: RETURN_SECONDS });
    }
  }

  private rebuildFields() {
    const squad = this.standing;
    if (!squad.length) return;
    for (let f = 0; f < FLOORS; f++) {
      const here = squad.filter((p) => p.f === f);
      if (here.length) {
        this.heading[f] = 0;
        distances(f, here.map((p): Cell => [toCell(p.x), toCell(p.z)]), this.fields[f]);
        continue;
      }
      const near = squad.reduce((a, b) => (Math.abs(b.f - f) < Math.abs(a.f - f) ? b : a));
      this.heading[f] = Math.sign(near.f - f);
      distances(f, [STATIONS[near.f > f ? "up" : "down"].cell], this.fields[f]);
    }
    const outside = squad.filter((p) => p.f === STREET_F);
    if (outside.length) {
      this.streetHeading = 0;
      distances(STREET_F, outside.map((p): Cell => [toCell(p.x), toCell(p.z)]), this.streetField);
    } else {
      this.streetHeading = 0;
      distances(STREET_F, [STATIONS.enter.cell], this.streetField);
    }
  }

  /** A checked spot on this floor that no player can see and that isn't too close. */
  private hiddenSpot(f: number, nearest = false): Cell | null {
    const here = this.standing.filter((p) => p.f === f);
    const field = f === STREET_F ? this.streetField : this.fields[f];
    const steps = ([x, z]: Cell) => field[z * MAP_W + x];
    const spots = spotsFor(f).filter((c) =>
      steps(c) >= 9 && here.every((p) => !lineOfSight(f, p.x, p.z, toWorld(c[0]), toWorld(c[1]))));
    if (!spots.length) return null;
    return nearest ? pick(spots.sort((a, b) => steps(a) - steps(b)).slice(0, 8)) : pick(spots);
  }

  private zombieHp(kind: ZombieKind) {
    const squad = kind === "stalker" ? 1 + (this.players.size - 1) * 0.4 : 1;
    let hp = ZOMBIES[kind].hp * squad * (1 + (this.elapsed / MATCH_SECONDS) * 0.45);
    if (kind === "stalker") hp *= this.daily.twist.modifiers.bossSpeed;
    return Math.round(hp);
  }

  private missionZombieBudget() {
    const squad = this.players.size;
    return Math.min(18, Math.max(12, 12 + Math.floor(squad * 1.5)));
  }

  private canSpawnMore() {
    const allowance = this.zombieBudget + this.ambushExtra;
    return this.zombiesSpawned < allowance
      && this.zombies.size + this.pendingZombies.length < MAX_LIVE_ZOMBIES;
  }

  private seedMissionZombies() {
    const doors = 4 + Math.floor(this.players.size / 2);
    for (let i = 0; i < doors && this.canSpawnMore(); i++) {
      const f = pick([STREET_F, ...Array.from({ length: FLOORS - 1 }, (_, x) => x + 1)]);
      const cell = this.doorSpawnCell(f) ?? pick(spotsFor(f));
      if (!cell) continue;
      this.addZombie("intern", f, cell, "dormant");
    }
  }

  private noiseAggro(f: number, x: number, z: number, radius: number, toHunt: boolean) {
    for (const zm of this.zombies.values()) {
      if (zm.f !== f || Math.hypot(zm.x - x, zm.z - z) > radius) continue;
      if (toHunt || zm.state === "alert") zm.state = "hunt";
      else if (zm.state === "dormant") this.setAlert(zm);
    }
  }

  private setAlert(z: Zombie) {
    if (z.state !== "dormant") return;
    z.state = "alert";
    z.alertUntil = this.now() + ALERT_MS;
  }

  /** Dormant ghosts placed at doors — no cinematic warning. */
  private addZombie(kind: ZombieKind, f: number, [cx, cz]: Cell, state: ZombieState = "dormant") {
    const id = this.nextId++;
    this.zombiesSpawned++;
    this.zombies.set(id, {
      id, kind, f, x: toWorld(cx), z: toWorld(cz), yaw: Math.random() * 6.28, state,
      hp: this.zombieHp(kind), nextAttack: 0, alertUntil: 0, roamUntil: 0, roamAngle: Math.random() * 6.28,
    });
  }

  /** Elevator, stairs, street, or lobby doors — never on top of a player. */
  private doorSpawnCell(f: number): Cell | null {
    const here = this.standing.filter((p) => p.f === f);
    const stations: Station[] = [];
    if (f === STREET_F) stations.push("enter");
    else if (f === 0) stations.push("street", "exit", "lift", "up", "down");
    else {
      stations.push("up", "down");
      if (hasStation(f, "lift")) stations.push("lift");
    }
    const candidates = stations
      .filter((s) => hasStation(f, s))
      .map((s) => STATIONS[s].cell)
      .filter(([cx, cz]) => {
        const wx = toWorld(cx);
        const wz = toWorld(cz);
        return here.every((p) => Math.hypot(p.x - wx, p.z - wz) > 6.5);
      });
    if (candidates.length) return pick(candidates);
    return this.hiddenSpot(f);
  }

  private activatePending() {
    const now = this.now();
    for (let i = this.pendingZombies.length - 1; i >= 0; i--) {
      const p = this.pendingZombies[i];
      if (p.activatesAt > now) continue;
      this.zombies.set(p.id, {
        id: p.id, kind: p.kind, f: p.f, x: p.x, z: p.z, yaw: p.yaw, state: "dormant",
        hp: p.hp, nextAttack: 0, alertUntil: 0, roamUntil: 0, roamAngle: Math.random() * 6.28,
      });
      this.pendingZombies.splice(i, 1);
    }
  }

  private scheduleSpawn(
    kind: ZombieKind,
    f: number,
    cell: Cell,
    warnMs: number,
    opts?: { waveLead?: boolean; scare?: "door" | "stalker" | "burst" },
  ) {
    if (!this.canSpawnMore()) return;
    const id = this.nextId++;
    this.zombiesSpawned++;
    const x = toWorld(cell[0]);
    const z = toWorld(cell[1]);
    this.pendingZombies.push({
      id, kind, f, x, z, yaw: Math.random() * 6.28, state: "dormant",
      hp: this.zombieHp(kind), activatesAt: this.now() + warnMs,
    });
    this.broadcast({
      t: "zombieSpawning",
      id,
      kind,
      f,
      x,
      z,
      warnMs,
      waveLead: opts?.waveLead,
    });
    if (opts?.scare === "stalker") this.broadcast({ t: "scare", kind: "stalker", f, x, z });
    else if (opts?.scare === "burst") this.broadcast({ t: "scare", kind: "burst", f, x, z });
    else if (opts?.scare === "door") this.broadcast({ t: "scare", kind: "door", f, x, z });
  }

  /** Finite scripted spawns + rare stalker; no endless waves. */
  private missionSpawns(dt: number) {
    const squad = this.standing;
    this.activatePending();

    this.spawnPause -= dt;
    if (this.spawnPause <= 0 && this.canSpawnMore() && squad.length) {
      const f = pick(squad).f;
      const cell = this.doorSpawnCell(f) ?? this.hiddenSpot(f);
      if (cell) {
        const late = this.elapsed / MATCH_SECONDS;
        const runP = Math.min(0.4, 0.1 + late * 0.28);
        const kind: ZombieKind = Math.random() < runP ? "runner" : "intern";
        this.scheduleSpawn(kind, f, cell, SPAWN_WARN_MS, { scare: "door" });
      }
      this.spawnPause = SPAWN_PAUSE_MIN + Math.random() * (SPAWN_PAUSE_MAX - SPAWN_PAUSE_MIN);
    }

    const stalkerLive = [...this.zombies.values(), ...this.pendingZombies].some((z) => z.kind === "stalker");
    if (!stalkerLive && this.canSpawnMore()) {
      this.stalkerIn -= dt;
      if (this.stalkerIn <= 0 && squad.length) {
        let f = pick(squad).f;
        if (this.floor5Entered && !this.hasFloor5Artifact) f = FLOOR5_INDEX;
        const cell = this.doorSpawnCell(f);
        if (cell) {
          this.scheduleSpawn("stalker", f, cell, STALKER_WARN_MS, { waveLead: true, scare: "stalker" });
          this.stalkerIn = STALKER_AWAY * this.daily.twist.modifiers.bossDelay;
        } else {
          this.stalkerIn = 8;
        }
      }
    }
  }

  /** Taking a keycard — lights flicker, nearby zombies alert, at most one extra spawn. */
  private ambush(p: Player) {
    this.broadcast({ t: "scare", kind: "blackout", f: p.f, x: p.x, z: p.z });
    this.noiseAggro(p.f, p.x, p.z, DOOR_NOISE_M + 6, false);
    if (this.ambushExtra >= MAX_AMBUSH_EXTRA) return;
    const cell = this.doorSpawnCell(p.f) ?? this.hiddenSpot(p.f, true);
    if (!cell) return;
    this.ambushExtra++;
    this.scheduleSpawn("runner", p.f, cell, SPAWN_WARN_MS, { scare: "burst" });
  }

  private updateZombies(dt: number) {
    const now = this.now();
    const all = [...this.zombies.values()];
    const squad = this.standing;
    for (const z of all) {
      const stats = ZOMBIES[z.kind];
      let target: Player | null = null;
      let dist = Infinity;
      for (const p of squad) {
        const d = p.f === z.f && p.status === "up" ? Math.hypot(p.x - z.x, p.z - z.z) : Infinity;
        if (d < dist) [target, dist] = [p, d];
      }
      if (target && dist < PROX_AGGRO_M && lineOfSight(z.f, z.x, z.z, target.x, target.z)) {
        if (z.state === "dormant") this.setAlert(z);
      }
      if (z.state === "alert" && now >= z.alertUntil) z.state = "hunt";
      if (z.state !== "hunt") {
        const roamSpeed = stats.speed * (z.state === "dormant" ? 0.28 : 0.12);
        if (now >= z.roamUntil) {
          z.roamUntil = now + 2200 + Math.random() * 2800;
          z.roamAngle = Math.random() * 6.28;
        }
        if (target && z.state === "alert") z.yaw = Math.atan2(target.x - z.x, target.z - z.z);
        else if (roamSpeed > 0) {
          const vx = Math.sin(z.roamAngle);
          const vz = Math.cos(z.roamAngle);
          z.yaw = Math.atan2(vx, vz);
          const next = slide(z.f, z.x, z.z, vx * roamSpeed * dt, vz * roamSpeed * dt, 0.3);
          z.x = next.x;
          z.z = next.z;
        }
        continue;
      }
      const speed = stats.speed * (z.kind === "stalker" ? this.daily.twist.modifiers.bossSpeed : 1);
      if (target && dist < 1.1 + stats.scale * 0.3 && lineOfSight(z.f, z.x, z.z, target.x, target.z)) {
        z.yaw = Math.atan2(target.x - z.x, target.z - z.z);
        if (now >= z.nextAttack) {
          z.nextAttack = now + stats.every;
          this.hurt(target, stats.damage);
        }
        continue;
      }
      const field = z.f === STREET_F ? this.streetField : this.fields[z.f];
      const cx = toCell(z.x);
      const cz = toCell(z.z);
      const here = field[cz * MAP_W + cx];
      const up = z.f === STREET_F ? 0 : this.heading[z.f];
      if (!target && up && here >= 0 && here <= 1) {
        this.climb(z, up);
        continue;
      }
      let gx = target?.x ?? z.x;
      let gz = target?.z ?? z.z;
      if (here > 0 && !(target && dist < 25 && clearPath(z.f, z.x, z.z, target.x, target.z))) {
        let best = here;
        for (const [dx, dz] of AROUND) {
          const steps = field[(cz + dz) * MAP_W + cx + dx];
          if (solid(z.f, cx + dx, cz + dz) || steps < 0 || steps >= best) continue;
          if (dx && dz && (solid(z.f, cx + dx, cz) || solid(z.f, cx, cz + dz))) continue; // no cutting corners
          best = steps;
          gx = toWorld(cx + dx);
          gz = toWorld(cz + dz);
        }
      }
      const len = Math.hypot(gx - z.x, gz - z.z);
      if (len < 0.01) continue;
      let vx = (gx - z.x) / len;
      let vz = (gz - z.z) / len;
      z.yaw = Math.atan2(vx, vz);
      for (const o of all) {
        if (o === z || o.f !== z.f) continue;
        const ox = z.x - o.x;
        const oz = z.z - o.z;
        const d = Math.hypot(ox, oz);
        if (d < 0.8 && d > 0.001) {
          vx += (ox / d) * 0.5;
          vz += (oz / d) * 0.5;
        }
      }
      const next = slide(z.f, z.x, z.z, vx * speed * dt, vz * speed * dt, 0.3);
      z.x = next.x;
      z.z = next.z;
    }
  }

  private climb(z: Zombie, way: number) {
    z.f = Math.max(0, Math.min(TOP, z.f + way));
    const { cell } = STATIONS[way > 0 ? "down" : "up"];
    z.x = toWorld(cell[0]);
    z.z = toWorld(cell[1]);
    z.nextAttack = this.now() + 1200; // a moment to react when one comes through the door behind you
    if (this.heading[z.f] !== 0) return;
    this.broadcast({ t: "scare", kind: z.kind === "stalker" ? "stalker" : "door", f: z.f, x: z.x, z: z.z });
  }

  private hurt(p: Player, damage: number) {
    p.hp = Math.max(0, p.hp - damage);
    p.send({ t: "hurt" });
    if (p.hp === 0) Object.assign(p, { status: "down", wait: BLEED_SECONDS, revive: 0, using: false, reloadAt: 0 });
  }

  // ---- Network ----

  broadcast(m: ServerMsg, except?: string) {
    for (const p of this.players.values()) if (p.id !== except) p.send(m);
  }

  sendSnapshot() {
    const r = (n: number) => Math.round(n * 100) / 100;
    if (this.phase !== "play") this.daily = dailyFor(new Date());
    const cards = [...this.cards];
    const thriller = {
      phase: this.phase,
      result: this.result,
      timer: Math.ceil(this.timer),
      cards,
      power: this.power,
      hasFloor5Artifact: this.hasFloor5Artifact,
      floor5Entered: this.floor5Entered,
      players: [...this.players.values()].map((p) => ({ f: p.f, status: p.status })),
    };
    this.broadcast({
      t: "snap", phase: this.phase, result: this.result, timer: Math.ceil(this.timer), host: this.host,
      rooms: this.rooms,
      cards, power: this.power,
      twistId: this.daily.twist.id, isMonday: this.daily.isMonday,
      storyPhase: storyPhase(thriller),
      hasFloor5Artifact: this.hasFloor5Artifact,
      floor5Entered: this.floor5Entered,
      fuseProgress: r(this.fuseProgress),
      timeOfDay: this.timeOfDay,
      mood: this.mood,
      bgmTrack: this.bgmTrack,
      bgmEnabled: this.bgmEnabled,
      locale: this.locale,
      players: [...this.players.values()].map((p) => {
        const weapon = this.inHand(p);
        return {
          id: p.id, name: p.name, role: p.role,
          f: p.f, x: r(p.x), z: r(p.z), yaw: r(p.yaw), hp: Math.ceil(p.hp), status: p.status,
          wait: Math.ceil(p.wait), revive: r(p.revive), kills: p.kills, gun: p.gun, weapon, mag: p.mags[weapon],
          ammo: p.ammo, reloading: p.reloadAt > 0, grenades: p.grenades,
        };
      }),
      zombies: [...this.zombies.values()].map((z) => ({
        id: z.id, kind: z.kind, f: z.f, x: r(z.x), z: r(z.z), yaw: r(z.yaw), state: z.state,
      })),
      zombiesAlive: this.zombies.size,
      zombiesTotal: this.zombieBudget,
    });
  }
}
