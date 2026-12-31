import assert from "node:assert/strict";
import test from "node:test";
import { newHit, RoadNet } from "../roads/network";
import { buildRouteDefs } from "../roads/routes";
import { Router } from "../roads/routing";
import { Terrain } from "../terrain/terrain";
import { PLACES } from "../world/layout";
import { overlaps, type Site, type SiteKind } from "../world/settlements";
import { gaothanWeight } from "./registry";
import { guideSigns } from "./signs";
import { VINCHURE } from "./vinchure";

const net = new RoadNet();
net.build(buildRouteDefs());
const { sites } = new Terrain(net).settlements;
const { villages } = VINCHURE;
const sitesOf = (id: string) => sites.filter((s) => s.place === id);
const homes: SiteKind[] = ["pakkaGhar", "ruralHouse", "patraHouse", "gavGhar", "chiraHouse", "wada", "dukanMajli"];

test("villages: every named village in the region is built, with the essentials and a size that suits it", () => {
  const named = PLACES.filter((p) => p.id === "virgaon" || VINCHURE.region.data.places.some((d) => d.id === p.id));
  assert.deepEqual(named.map((p) => p.id).filter((id) => id !== "vinchure").sort(), villages.map((v) => v.id).sort());
  for (const { id } of villages) {
    const kinds = sitesOf(id).map((s) => s.kind);
    const count = (...of: SiteKind[]) => kinds.filter((k) => of.includes(k)).length;
    assert.equal(count("busStand"), 1, `${id}: one bus stand`);
    assert.equal(count("shala"), 1, `${id}: one school`);
    assert.equal(count("gaonMandir", "maruti"), 1, `${id}: one temple`);
    assert.ok(count("dukan", "dukanMajli") >= 1, `${id}: a shop`);
    assert.ok(count("vihir", "hatpump", "waterTank") >= 1, `${id}: water`);
    assert.ok(count("gavFalak") >= 2, `${id}: a name board each way`);
    assert.ok(count("vijKhamb") >= 6, `${id}: electric poles`);
    assert.ok(count(...homes) >= 20 && kinds.length <= 260, `${id}: ${count(...homes)} homes of ${kinds.length} sites`);
  }
  const people = (id: string) => sitesOf(id).filter((s) => homes.includes(s.kind)).length;
  assert.ok(Math.min(people("kandhane"), people("virgaon")) > people("dongrej"), "bigger villages have more homes");
});

test("villages: each is laid out its own way", () => {
  assert.equal(new Set(villages.map((v) => v.layout)).size, villages.length);
  /** How elongated the homes' spread is: 1 for a round village, near 0 for a line of houses. */
  const roundness = (id: string) => {
    const at = sitesOf(id).filter((s) => homes.includes(s.kind));
    const mean = (f: (s: Site) => number) => at.reduce((sum, s) => sum + f(s), 0) / at.length;
    const [mx, mz] = [mean((s) => s.x), mean((s) => s.z)];
    const [xx, zz, xz] = [mean((s) => (s.x - mx) ** 2), mean((s) => (s.z - mz) ** 2), mean((s) => (s.x - mx) * (s.z - mz))];
    const spread = Math.hypot(xx - zz, 2 * xz);
    return Math.sqrt((xx + zz - spread) / (xx + zz + spread));
  };
  assert.ok(roundness("virgaon") < 0.25, `the ribbon is long and thin (${roundness("virgaon").toFixed(2)})`);
  assert.ok(roundness("vatar") > 0.7, `the ring village is round (${roundness("vatar").toFixed(2)})`);
  assert.ok(sitesOf("nikwel").filter((s) => s.kind === "dagadiBandh").length > 40, "the terraces have their walls");
});

test("villages: buildings keep off each other, the footpaths and the guide signs", () => {
  const router = new Router(net);
  const home = PLACES.find((p) => p.id === VINCHURE.guide.home)!;
  assert.ok(router.snap(home.x, home.z));
  const signs = guideSigns(net, router, { road: 0, i: 0 });
  const planned = sites.filter((s) => villages.some((v) => v.id === s.place));
  for (const [k, a] of planned.entries()) {
    for (const b of planned.slice(k + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 40 || !overlaps(a, b, 0), `${a.place}: ${a.kind} and ${b.kind} overlap`);
    for (const sign of signs) assert.ok(!overlaps(a, { kind: "vijKhamb", x: sign.x, z: sign.z, rot: 0 }, 0), `${a.place}: ${a.kind} clear of a guide sign`);
  }
  for (const { id, lanes } of villages)
    for (const [x, z] of lanes.flat())
      for (const s of sitesOf(id)) assert.ok(!overlaps(s, { kind: "vijKhamb", x, z, rot: s.rot }, 0), `${id}: ${s.kind} stands on a footpath`);
});

test("villages: the same plots every time, on trodden earth, and poles wired to each other", () => {
  const again = new Terrain(net).settlements.sites;
  assert.deepEqual(again, sites);
  const hit = newHit();
  for (const { id, earth } of villages) {
    const [x, z] = earth[0];
    assert.equal(gaothanWeight(x, z), 1, `${id}: bare earth in the middle`);
    for (const pole of sitesOf(id).filter((s) => s.wire)) {
      const [dx, , dz] = pole.wire!;
      assert.ok(sites.some((s) => s.kind === "vijKhamb" && Math.hypot(s.x - pole.x - dx, s.z - pole.z - dz) < 0.01), `${id}: the wire ends at a pole`);
      const road = net.nearest(pole.x, pole.z, 30, hit);
      assert.ok(!road || road.dist > road.road.flat + 0.8, `${id}: pole off the road`);
    }
  }
});
