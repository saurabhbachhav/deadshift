import * as THREE from "three";
import type { RoadNet } from "../roads/network";
import type { Route, Router } from "../roads/routing";
import { PLACES } from "../world/layout";
import { REGIONS } from "./registry";

export type Arrow = "left" | "right" | "ahead";

export interface GuideSign {
  x: number;
  y: number;
  z: number;
  /** Yaw of the board's face (it faces traffic coming toward the junction). */
  rot: number;
  lines: { arrow: Arrow | null; name: string; km: number | null }[];
}

type Leg = Route["legs"][number];
type Node = { road: number; i: number };

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function heading(net: RoadNet, l: Leg, i: number): number {
  return net.roads[l.road].h[i] + (l.b < l.a ? Math.PI : 0);
}

/** Which way the route turns from leg `from` into leg `to`. Heading grows toward the driver's left. */
function arrow(net: RoadNet, from: Leg, to: Leg): Arrow {
  const d = Math.sign(to.b - to.a);
  const t = wrap(heading(net, to, to.a + d * Math.min(4, Math.abs(to.b - to.a))) - heading(net, from, from.b));
  return t > 0.35 ? "left" : t < -0.35 ? "right" : "ahead";
}

const km = (m: number) => Math.round(m / 100) / 10;

/** Signs at every junction from the road the player arrives on, over each region's connector, to the region's home village. */
export function guideSigns(net: RoadNet, router: Router, start: Node): GuideSign[] {
  const out: GuideSign[] = [];
  for (const r of REGIONS) {
    const home = PLACES.find((p) => p.id === r.guide.home);
    const conn = net.roads.find((q) => q.name === r.connector.name);
    const dest = home && router.snap(home.x, home.z);
    const route = dest && router.route(start, dest);
    if (!home || !conn || !dest || !route) continue;
    // Village name boards ~150 m out on the home road, one for each direction of travel.
    const hr = net.roads[dest.road];
    const names = [home.marathi, home.name].filter((n): n is string => !!n).map((name) => ({ arrow: null, name, km: null }));
    for (const d of [1, -1]) {
      const i = dest.i - d * 38;
      if (i < 2 || i > hr.n - 3) continue;
      const p = hr.point(i, d * (hr.flat + 1.8));
      out.push({ x: p.x, y: p.y, z: p.z, rot: hr.h[i] + (d > 0 ? Math.PI : 0), lines: names });
    }
    const k0 = route.legs.findIndex((l) => l.road === conn.id);
    if (k0 < 1) continue;
    for (let k = k0; k < route.legs.length; k++) {
      const [from, to] = [route.legs[k - 1], route.legs[k]];
      const fromJunction = router.route({ road: to.road, i: to.a }, dest);
      const turn = arrow(net, from, to);
      const lines: GuideSign["lines"] = [{ arrow: turn, name: home.name, km: fromJunction ? km(fromJunction.length) : null }];
      if (k === k0) {
        let last = turn;
        for (const id of r.guide.via) {
          const p = PLACES.find((q) => q.id === id);
          const n = p && router.snap(p.x, p.z);
          const pr = n && router.route({ road: from.road, i: from.b }, n);
          if (!p || !pr || !pr.legs.length) continue;
          last = pr.legs[0].road === from.road ? "ahead" : arrow(net, from, pr.legs[0]);
          lines.splice(lines.length - 1, 0, { arrow: last, name: p.name, km: km(pr.length) });
        }
        if (r.guide.beyond) lines.push({ arrow: last, name: r.guide.beyond, km: null });
      }
      const road = net.roads[from.road];
      const d = Math.sign(from.b - from.a);
      const s = Math.abs(from.b - from.a) > 16 ? from.b - d * 14 : from.a + d * Math.min(2, Math.abs(from.b - from.a));
      // Driving is on the left: the sign stands on the left verge, facing oncoming traffic.
      const p = road.point(s, d * (road.flat + 1.8));
      out.push({ x: p.x, y: p.y, z: p.z, rot: heading(net, from, s) + Math.PI, lines });
    }
  }
  return out;
}

/** Milestones on each connector count down to the region's home village along the road. */
export function regionKmStones(net: RoadNet, router: Router) {
  for (const r of REGIONS) {
    const home = PLACES.find((p) => p.id === r.guide.home);
    const conn = net.roads.find((q) => q.name === r.connector.name);
    const dest = home && router.snap(home.x, home.z);
    if (!home || !conn || !dest) continue;
    for (const ks of net.kmStones) {
      if (ks.road !== conn.id) continue;
      const route = router.route({ road: conn.id, i: ks.i }, dest);
      if (!route) continue;
      ks.text = home.name;
      ks.km = Math.max(1, Math.round(route.length / 1000));
    }
  }
}

const GLYPH: Record<Arrow, string> = { left: "←", right: "→", ahead: "↑" };

/** Green guide boards on two galvanised posts. */
export function signView(signs: GuideSign[]): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 8);
  postGeo.translate(0, 0.5, 0);
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.6 });
  const back = new THREE.MeshStandardMaterial({ color: 0x5f6a70, roughness: 0.8 });
  disposables.push(postGeo, steel, back);
  const W = 3.4;
  for (const s of signs) {
    const H = 0.3 + 0.5 * s.lines.length;
    const px = 512;
    const py = Math.round((px * H) / W);
    const c = document.createElement("canvas");
    c.width = px;
    c.height = py;
    const g = c.getContext("2d")!;
    g.fillStyle = "#0b6b3b";
    g.fillRect(0, 0, px, py);
    g.strokeStyle = "#f4f4ef";
    g.lineWidth = 6;
    g.strokeRect(8, 8, px - 16, py - 16);
    g.fillStyle = "#f4f4ef";
    g.textBaseline = "middle";
    const row = (py - 0.3 * (py / H)) / s.lines.length;
    s.lines.forEach((l, k) => {
      const y = 0.15 * (py / H) + row * (k + 0.5);
      g.textAlign = "left";
      if (l.arrow) {
        g.font = "800 52px 'Rajdhani', 'Arial Black', sans-serif";
        g.fillText(GLYPH[l.arrow], 26, y);
      }
      g.font = "700 44px 'Rajdhani', 'Noto Sans Devanagari', 'Arial Narrow', sans-serif";
      if (l.arrow) {
        g.fillText(l.name, 92, y);
      } else {
        g.textAlign = "center";
        g.fillText(l.name, px / 2, y);
      }
      if (l.km !== null) {
        g.textAlign = "right";
        g.fillText(`${l.km} km`, px - 26, y);
      }
    });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const face = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const boardGeo = new THREE.BoxGeometry(W, H, 0.06);
    disposables.push(tex, face, boardGeo);
    const sign = new THREE.Group();
    sign.position.set(s.x, s.y - 0.1, s.z);
    sign.rotation.y = s.rot;
    const board = new THREE.Mesh(boardGeo, [back, back, back, back, face, back]);
    board.position.set(0, 2.2 + H / 2, 0);
    board.castShadow = true;
    sign.add(board);
    for (const x of [-W * 0.32, W * 0.32]) {
      const post = new THREE.Mesh(postGeo, steel);
      post.position.set(x, 0, -0.06);
      post.scale.y = 2.2 + H;
      sign.add(post);
    }
    sign.updateMatrixWorld(true);
    group.add(sign);
  }
  return {
    group,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
