import { fbm, smoothstep } from "../core/noise";
import type { Terrain } from "../terrain/terrain";
import { rideHeight } from "../world/layout";
import { riverAt } from "../world/rivers";
import { dryness } from "../regions/registry";
import { troddenEarth } from "../regions/ground";
import { seasonDry } from "../regions/season";
import type { GrassGround, GrassSample } from "../world/grass";
import { LUSH_OLIVE } from "../world/grass/material";

/** Where grass grows: not on roads, rock, water, building plots or steep faces. */
export function grassGround(terrain: Terrain): GrassGround {
  const out: GrassSample = { y: 0, density: 0, lush: 0 };
  return {
    sample(x, z) {
      const c = terrain.carve(x, z, rideHeight(x, z));
      const y = c.y;
      const w = c.w;
      out.y = y;
      out.density = 0;
      // Dry-winter regions go to straw; the monsoon keeps them green like the Ghats.
      const dry = dryness(x, z) * seasonDry();
      out.lush = (LUSH_OLIVE + (1 - LUSH_OLIVE) * (0.5 + 0.5 * fbm(x / 90, z / 90, 2, 23))) * (1 - dry);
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
      out.density = smoothstep(0.78, 0.92, ny) * (s === "mud" ? 0.35 : 1) * (1 - w / 0.35) * (1 - 0.5 * dry) * (1 - troddenEarth(terrain.net, x, z));
      return out;
    },
  };
}
