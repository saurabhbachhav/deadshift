import { fbm, smoothstep } from "../core/noise";
import type { Terrain } from "../terrain/terrain";
import { rawHeight } from "../world/layout";
import { riverAt } from "../world/rivers";
import type { GrassGround, GrassSample } from "../world/grass";

/** Where grass grows: not on roads, rock, water, building plots or steep faces. */
export function grassGround(terrain: Terrain): GrassGround {
  const out: GrassSample = { y: 0, density: 0, lush: 0 };
  return {
    sample(x, z) {
      const c = terrain.carve(x, z, rawHeight(x, z));
      const y = c.y;
      const w = c.w;
      out.y = y;
      out.density = 0;
      out.lush = 0.5 + 0.5 * fbm(x / 90, z / 90, 2, 23);
      if (w > 0.35) return out;
      const e = 1;
      const gx = (terrain.height(x + e, z) - y) / e;
      const gz = (terrain.height(x, z + e) - y) / e;
      const ny = 1 / Math.hypot(gx, 1, gz);
      const s = terrain.surfaceAt(x, z, y, ny);
      if (s !== "grass" && s !== "mud") return out;
      const river = riverAt(x, z);
      if (river && river.d < river.halfW + 3) return out;
      if (terrain.settlements.blocked(x, z, 1)) return out;
      out.density = smoothstep(0.78, 0.92, ny) * (s === "mud" ? 0.35 : 1) * (1 - w / 0.35);
      return out;
    },
  };
}
