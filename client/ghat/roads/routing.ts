import { newHit, type RoadNet, SPACING } from "./network";

/** A drivable route: legs along roads, in order. */
export interface Route {
  legs: { road: number; a: number; b: number }[];
  /** Metres along the roads. */
  length: number;
}

interface Node {
  road: number;
  i: number;
}

/** Shortest paths over the road network: road ends that meet another road are junctions. */
export class Router {
  private onRoad = new Map<number, number[]>();
  private links: [Node, Node][] = [];

  constructor(private net: RoadNet) {
    const nodes = new Map<number, Set<number>>();
    const add = (n: Node) => {
      let s = nodes.get(n.road);
      if (!s) nodes.set(n.road, (s = new Set()));
      s.add(n.i);
    };
    const hit = newHit();
    for (const r of net.roads) {
      for (const e of [0, r.n - 1]) {
        add({ road: r.id, i: e });
        const h = net.nearest(r.x[e], r.z[e], 20, hit, r.id);
        if (h && h.road.id !== r.id) {
          add({ road: h.road.id, i: h.i });
          this.links.push([{ road: r.id, i: e }, { road: h.road.id, i: h.i }]);
        }
      }
    }
    for (const [road, s] of nodes) this.onRoad.set(road, [...s].sort((a, b) => a - b));
  }

  /** Nearest road point within `reach` metres, or null. */
  snap(x: number, z: number, reach = 400): Node | null {
    const h = this.net.nearest(x, z, reach, newHit());
    if (h) return { road: h.road.id, i: h.i };
    // RoadNet.nearest only looks in the neighbouring grid cells; places can sit further off the road.
    let best: Node | null = null;
    let bd = reach;
    for (const r of this.net.roads) {
      for (let i = 0; i < r.n; i++) {
        const d = Math.hypot(r.x[i] - x, r.z[i] - z);
        if (d < bd) [bd, best] = [d, { road: r.id, i }];
      }
    }
    return best;
  }

  /** Shortest route between two road points; null if they aren't connected. */
  route(from: Node, to: Node): Route | null {
    const key = (n: Node) => n.road * 100000 + n.i;
    const adj = new Map<number, [Node, number][]>();
    const edge = (a: Node, b: Node, w: number) => {
      for (const [p, q] of [[a, b], [b, a]]) {
        let l = adj.get(key(p));
        if (!l) adj.set(key(p), (l = []));
        l.push([q, w]);
      }
    };
    for (const [road, list] of this.onRoad) {
      const idx = [...list];
      for (const n of [from, to]) if (n.road === road && !idx.includes(n.i)) idx.push(n.i);
      idx.sort((a, b) => a - b);
      for (let k = 1; k < idx.length; k++) edge({ road, i: idx[k - 1] }, { road, i: idx[k] }, (idx[k] - idx[k - 1]) * SPACING);
    }
    for (const [a, b] of this.links) edge(a, b, 0);
    const dist = new Map<number, number>([[key(from), 0]]);
    const prev = new Map<number, Node>();
    const done = new Set<number>();
    const open: Node[] = [from];
    while (open.length) {
      let best = 0;
      for (let k = 1; k < open.length; k++) if (dist.get(key(open[k]))! < dist.get(key(open[best]))!) best = k;
      const u = open.splice(best, 1)[0];
      const ku = key(u);
      if (done.has(ku)) continue;
      done.add(ku);
      if (ku === key(to)) break;
      for (const [v, w] of adj.get(ku) ?? []) {
        const d = dist.get(ku)! + w;
        if (d < (dist.get(key(v)) ?? Infinity)) {
          dist.set(key(v), d);
          prev.set(key(v), u);
          open.push(v);
        }
      }
    }
    if (!dist.has(key(to))) return null;
    const path = [to];
    while (key(path[0]) !== key(from)) path.unshift(prev.get(key(path[0]))!);
    const legs: Route["legs"] = [];
    for (let k = 1; k < path.length; k++) {
      const [p, q] = [path[k - 1], path[k]];
      if (p.road !== q.road || p.i === q.i) continue;
      const last = legs[legs.length - 1];
      if (last && last.road === q.road && last.b === p.i && Math.sign(last.b - last.a) === Math.sign(q.i - p.i)) last.b = q.i;
      else legs.push({ road: q.road, a: p.i, b: q.i });
    }
    return { legs, length: dist.get(key(to))! };
  }

  /** Route as a polyline for drawing. */
  polyline(r: Route, step = 3): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (const l of r.legs) {
      const road = this.net.roads[l.road];
      const d = Math.sign(l.b - l.a);
      for (let i = l.a; d * (l.b - i) > 0; i += d * step) out.push({ x: road.x[i], z: road.z[i] });
      out.push({ x: road.x[l.b], z: road.z[l.b] });
    }
    return out;
  }
}
