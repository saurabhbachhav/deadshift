import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CARDS, FLOORS, MAP_W, MATCH_SECONDS, REAL_OUTLINE, SPOTS, STARTS, STATIONS, STREET_F, ServerMsg, Station, distances, hasStation, spotsFor, toWorld,
} from "../shared/game";
import { FLOOR5_INDEX } from "../shared/floor5Mystery";
import { Room } from "./room";

function setup(names: string[]) {
  let clock = 1_000_000;
  const room = new Room("TEST", () => clock);
  const inbox: ServerMsg[] = [];
  names.forEach((n) => room.join(n, n, (m) => inbox.push(m)));
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 20; i++) {
      clock += 50;
      each?.();
      room.tick(0.05);
    }
  };
  const go = (id: string, station: Station) => {
    const p = room.players.get(id)!;
    p.x = toWorld(STATIONS[station].cell[0]);
    p.z = toWorld(STATIONS[station].cell[1]);
    press(id);
  };
  const press = (id: string) => {
    room.handle(id, { t: "use", on: true });
    room.handle(id, { t: "use", on: false });
  };
  const hold = (id: string, seconds: number) => {
    room.handle(id, { t: "use", on: true });
    run(seconds);
    room.handle(id, { t: "use", on: false });
  };
  return { room, run, inbox, go, press, hold, advance: (ms: number) => (clock += ms) };
}

test("street courtyard spots and enter door are connected", () => {
  const walk = distances(STREET_F, [STATIONS.enter.cell, STATIONS.street.cell]);
  for (const [x, z] of spotsFor(STREET_F).slice(0, 24)) {
    assert.ok(walk[z * MAP_W + x] >= 0, `street at ${x},${z}`);
  }
});

test("lobby street door sends players outside", () => {
  const { room, press } = setup(["a"]);
  room.handle("a", { t: "start" });
  const p = room.players.get("a")!;
  p.x = toWorld(STATIONS.street.cell[0]);
  p.z = toWorld(STATIONS.street.cell[1]);
  press("a");
  assert.equal(p.f, STREET_F);
  p.x = toWorld(STATIONS.enter.cell[0]);
  p.z = toWorld(STATIONS.enter.cell[1]);
  press("a");
  assert.equal(p.f, 0);
});

test("every floor's stairs, lift, start and item spots are connected", () => {
  assert.ok(REAL_OUTLINE);
  for (let f = 0; f < FLOORS; f++) {
    const walk = distances(f, [STATIONS.lift.cell]);
    const cells = [...SPOTS[f], ...(f ? [] : STARTS)];
    for (const [name, { cell }] of Object.entries(STATIONS)) if (hasStation(f, name as Station)) cells.push(cell);
    for (const [x, z] of cells) assert.ok(walk[z * MAP_W + x] >= 0, `floor ${f + 1} at ${x},${z}`);
  }
});

test("host can disable room music in lobby and toggle it during play", () => {
  const { room, inbox } = setup(["a", "b"]);
  room.handle("b", { t: "opts", bgmEnabled: false });
  assert.equal(room.bgmEnabled, true);
  room.handle("a", { t: "opts", bgmEnabled: false });
  assert.equal(room.bgmEnabled, false);
  room.handle("a", { t: "start", bgmEnabled: false });
  assert.equal(room.phase, "play");
  room.handle("a", { t: "opts", bgmEnabled: true });
  assert.equal(room.bgmEnabled, true);
  room.handle("b", { t: "opts", bgmTrack: "b" });
  assert.equal(room.bgmTrack, "a", "non-host cannot change track after start");
  room.sendSnapshot();
  const snap = inbox.filter((m) => "t" in m && m.t === "snap" && "bgmEnabled" in m).at(-1) as { bgmEnabled: boolean } | undefined;
  assert.equal(snap?.bgmEnabled, true);
});

test("only the host picks the room mood, and only before the match", () => {
  const { room, inbox } = setup(["a", "b"]);
  assert.equal(room.mood, "horror");
  room.handle("b", { t: "opts", mood: "fun" });
  assert.equal(room.mood, "horror");
  room.handle("a", { t: "opts", mood: "fun" });
  assert.equal(room.mood, "fun");
  room.handle("a", { t: "start", mood: "fun" });
  room.handle("a", { t: "opts", mood: "horror" });
  assert.equal(room.mood, "fun", "mood is locked during play");
  room.sendSnapshot();
  const snap = inbox.filter((m) => "t" in m && m.t === "snap" && "mood" in m).at(-1) as { mood: string } | undefined;
  assert.equal(snap?.mood, "fun");
});

test("only the host can start", () => {
  const { room } = setup(["a", "b"]);
  room.handle("b", { t: "start" });
  assert.equal(room.phase, "lobby");
  room.handle("a", { t: "start" });
  assert.equal(room.phase, "play");
});

test("the whole task can be finished: cards, power, lift, exit", () => {
  const { room, go, press, hold } = setup(["a", "b"]);
  room.handle("a", { t: "start" });
  const [a, b] = [room.players.get("a")!, room.players.get("b")!];
  for (let f = 1; f < FLOORS; f++) {
    go("a", "up");
    assert.equal(a.f, f);
    const card = [...room.items.values()].find((i) => i.kind === "card" && i.f === f)!;
    a.x = card.x;
    a.z = card.z;
    // Another item may lie closer to hand, so press until the card is taken.
    for (let i = 0; i < 5 && !room.cards.has(f); i++) press("a");
    assert.ok(room.cards.has(f));
  }
  assert.equal(room.cards.size, CARDS);
  go("a", "fuse");
  assert.equal(room.power, false, "fuse needs the Helix drive");
  const drive = [...room.items.values()].find((i) => i.kind === "drive")!;
  while (a.f > FLOOR5_INDEX) go("a", "down");
  assert.equal(a.f, FLOOR5_INDEX);
  a.x = drive.x;
  a.z = drive.z;
  for (let i = 0; i < 4 && !room.hasFloor5Artifact; i++) press("a");
  assert.ok(room.hasFloor5Artifact);
  while (a.f < FLOORS - 1) go("a", "up");
  go("a", "fuse");
  hold("a", 3);
  assert.equal(room.power, true);
  go("a", "lift");
  assert.equal(a.f, 0);
  b.f = 3;
  go("a", "exit");
  assert.equal(room.phase, "play", "nobody standing is left behind");
  b.f = 0;
  b.x = toWorld(STATIONS.exit.cell[0]);
  b.z = toWorld(STATIONS.exit.cell[1]);
  a.x = b.x;
  a.z = b.z;
  for (let i = 0; i < 8 && room.result !== "escaped"; i++) press("a");
  assert.equal(room.result, "escaped");
});

test("zombies climb the stairs after players, and everyone down ends the run", () => {
  const { room, run } = setup(["a", "b"]);
  room.handle("a", { t: "start" });
  for (const p of room.players.values()) p.f = 2;
  room.zombies.clear();
  room["addZombie"]("intern", 0, STATIONS.exit.cell, "hunt");
  const z = [...room.zombies.values()][0];
  run(60, () => {
    for (const p of room.players.values()) p.hp = 100;
  });
  assert.equal(z.f, 2);
  run(120);
  assert.equal(room.result, "down");
});

test("running out of time loses", () => {
  const { room, run } = setup(["a"]);
  room.handle("a", { t: "start" });
  run(MATCH_SECONDS + 1, () => (room.players.get("a")!.hp = 100));
  assert.equal(room.result, "time");
});

test("a teammate can revive a downed player, but not through the floor", () => {
  const { room, run } = setup(["a", "b"]);
  room.handle("a", { t: "start" });
  const [a, b] = [room.players.get("a")!, room.players.get("b")!];
  Object.assign(a, { status: "down", hp: 0, wait: 30 });
  b.f = 1;
  [b.x, b.z] = [a.x, a.z];
  room.handle("b", { t: "use", on: true });
  run(3.5);
  assert.equal(a.status, "down");
  b.f = 0;
  room.handle("b", { t: "use", on: true });
  run(3.5);
  assert.equal(a.status, "up");
});

test("bullets only hit zombies on the same floor and use up rounds", () => {
  const { room, advance } = setup(["a"]);
  room.handle("a", { t: "start" });
  const a = room.players.get("a")!;
  if (![...room.zombies.values()].some((o) => o.f === 1)) {
    room["addZombie"]("intern", 1, SPOTS[1][0], "dormant");
  }
  const z = [...room.zombies.values()].find((o) => o.f === 1)!;
  [a.x, a.z] = [z.x, z.z];
  const fire = () => {
    advance(300);
    room.handle("a", { t: "shoot", yaw: 0, pitch: 0, hits: [{ id: z.id, head: false }] });
  };
  for (let i = 0; i < 4; i++) fire();
  assert.equal(a.kills, 0);
  a.f = 1;
  for (let i = 0; i < 4; i++) fire();
  assert.equal(a.kills, 1);
  assert.equal(a.mags.rifle, 22, "everyone starts with the AK-47");
  assert.equal(a.mags.pistol, 12);
});

test("the server holds the AK-47 to its fire rate, even when shots are spammed", () => {
  const { room, advance } = setup(["a"]);
  room.handle("a", { t: "start" });
  const a = room.players.get("a")!;
  const shoot = () => room.handle("a", { t: "shoot", yaw: 0, pitch: 0, hits: [] });
  assert.equal(a.gun, "rifle");
  shoot();
  shoot();
  assert.equal(a.mags.rifle, 29, "a second shot in the same instant is rejected");
  for (let i = 0; i < 20; i++) {
    advance(50);
    shoot();
  }
  // 1 s of 20 Hz spam at a 100 ms rifle: at most ~10 more rounds, never 20.
  const fired = 30 - a.mags.rifle;
  assert.ok(fired >= 10 && fired <= 12, `fired ${fired}`);
  advance(1000);
  const before = a.mags.rifle;
  for (let i = 0; i < 5; i++) {
    shoot();
    advance(100);
  }
  assert.equal(before - a.mags.rifle, 5, "held fire at exactly 600 RPM is never dropped");
});

test("a grenade bursts after its fuse, hurts zombies in range only, and is used up", () => {
  const { room, run } = setup(["a"]);
  room.handle("a", { t: "start" });
  const a = room.players.get("a")!;
  room.zombies.clear();
  const [cx, cz] = STARTS[0];
  room["addZombie"]("intern", 0, [cx, cz], "dormant");
  const far = spotsFor(0).find(([x, z]) => Math.hypot(toWorld(x) - a.x, toWorld(z) - a.z) > 12)!;
  room["addZombie"]("intern", 0, far, "dormant");
  const [near, away] = [...room.zombies.values()];
  [a.x, a.z] = [near.x, near.z];
  const awayHp = away.hp;
  room.handle("a", { t: "grenade", yaw: 0, pitch: -1.5 });
  room.handle("a", { t: "grenade", yaw: 0, pitch: -1.5 });
  assert.equal(a.grenades, 1, "one throw per cooldown");
  assert.equal(room.grenades.size, 1);
  run(1, () => (a.hp = 100));
  assert.ok(room.zombies.has(near.id), "fuse has not burnt down yet");
  run(2, () => (a.hp = 100));
  assert.equal(room.grenades.size, 0);
  assert.ok(!room.zombies.has(near.id), "zombie at the blast is killed");
  assert.equal(a.kills, 1);
  assert.equal(away.hp, awayHp, "zombie outside the radius is untouched");
});

test("match uses a finite zombie pool in snapshots", () => {
  const { room, inbox } = setup(["a", "b"]);
  room.handle("a", { t: "start" });
  room.sendSnapshot();
  const snap = inbox.filter((m) => m.t === "snap").at(-1) as { zombiesTotal: number; zombiesAlive: number };
  assert.equal(snap.zombiesTotal, 15);
  assert.ok(snap.zombiesAlive > 0 && snap.zombiesAlive <= 7);
});

test("teleporting and moves from the wrong floor are rejected", () => {
  const { room } = setup(["a"]);
  const a = room.players.get("a")!;
  const x = a.x;
  room.handle("a", { t: "move", f: 0, x: x + 20, z: a.z, yaw: 0 });
  room.handle("a", { t: "move", f: 3, x: x + 0.1, z: a.z, yaw: 0 });
  assert.equal(a.x, x);
});
