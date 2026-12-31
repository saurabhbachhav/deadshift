import { RoadNet } from "../roads/network";
import { buildRouteDefs } from "../roads/routes";
import { scatterCell, SCATTER_CELL } from "../world/scatter";
import { buildChunk, CHUNK, chunkOrigin } from "./chunkData";
import { Terrain } from "./terrain";
import { WORLD } from "../world/layout";
import { type Season, setSeason } from "../regions/season";

export interface ChunkRequest {
  id: number;
  ix: number;
  iz: number;
  lod: number;
  trees: boolean;
  season: Season;
}

interface WorkerScope {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ChunkRequest>) => void) | null;
}

const scope = self as unknown as WorkerScope;
const net = new RoadNet();
net.build(buildRouteDefs());
const terrain = new Terrain(net);
scope.postMessage({ type: "ready" });

scope.onmessage = (e) => {
  const req = e.data;
  setSeason(req.season);
  const data = buildChunk(terrain, req.ix, req.iz, req.lod);
  let trees: Float32Array | null = null;
  if (req.trees) {
    const [ox, oz] = chunkOrigin(req.ix, req.iz);
    const c0x = Math.floor((ox - WORLD.minX) / SCATTER_CELL);
    const c0z = Math.floor((oz - WORLD.minZ) / SCATTER_CELL);
    const per = CHUNK / SCATTER_CELL;
    const parts: Float32Array[] = [];
    let total = 0;
    for (let j = 0; j < per; j++) {
      for (let i = 0; i < per; i++) {
        const p = scatterCell(terrain, c0x + i, c0z + j);
        parts.push(p);
        total += p.length;
      }
    }
    trees = new Float32Array(total);
    let o = 0;
    for (const p of parts) {
      trees.set(p, o);
      o += p.length;
    }
  }
  const transfer: Transferable[] = [data.positions.buffer, data.normals.buffer, data.colors.buffer, data.uvs.buffer];
  if (trees) transfer.push(trees.buffer);
  if (data.indices) transfer.push(data.indices.buffer);
  scope.postMessage({ type: "chunk", id: req.id, data, trees }, transfer);
};
