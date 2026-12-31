# Vinchure (Baglan) region — implementation notes

The first real-data region of the Ghat Express world: a ~6 × 6 km core around
Vinchure (Satana taluka, Nashik), east of the procedural Ghats, reached from
Devrai over the Selbari Khind. Research and the original proposal are in
[LAYOUT.md](LAYOUT.md).

## Adding a region

1. Write `scripts/regions/<id>.json` (bbox, villages with census lat/lon, any
   hand-placed lanes) and run `node --import tsx scripts/bake-region.ts <id>`.
   It downloads OSM (Overpass) and SRTM terrain tiles once into the OS temp
   cache and writes `client/ghat/regions/<id>/data.ts` (~270 KB).
2. Add `client/ghat/regions/<id>/index.ts` (divide ridge, connector waypoints,
   village building programs, bus services) and append it to `REGIONS` in
   `client/ghat/regions/registry.ts`.

World bounds, terrain streaming, the minimap, the full map, settlements, roads
and bus services all read the registry; nothing else needs editing.

## Real vs approximate

| Item | Source | Accuracy |
| --- | --- | --- |
| Terrain heights | SRTM 30 m (AWS Terrain Tiles), 20 m grid, 25 m blur | Real shape; offset so the plateau sits at the Ghats plateau height (+49.7 m) |
| SH19, MDR 2/3/39, ODR 7/11, unclassified roads | OpenStreetMap | Real alignment, eased to bus-drivable curves (min radius 32 m SH, 24 m MDR, 18 m ODR) |
| Nalas (Hatni, Aram, Kaner) | OpenStreetMap waterways | Real alignment; bed depth/width are estimates |
| Village positions (Vinchure, Kandhane, Joran, Vatar, Dongrej, Nikwel) | Census 2011 village points, snapped to the nearest road | Within 0–134 m |
| Farm buildings outside villages | OpenStreetMap building footprints | Real position; generic rural model |
| Vinchure gaon road, Vinchure lanes, 4 farm tracks, Vatar gaon road and lanes, Nikwel gaon road | Hand-placed | **Approximate** (`approx: true` in data.ts). OSM has no lanes inside these villages |
| Village buildings, temples, schools | Procedural program per village | **Approximate**, generic labels only (Gram Mandir, Z.P. School, ST stand) |
| Fields and crops (onion, pomegranate, grapes, wheat, fallow, sugarcane by nalas) | Procedural parcels | **Approximate**, dry-winter look |
| Selbari divide and Selbari Khind connector | Procedural | **Approximate**: the real range is there, the pass road is invented to join the two maps |

Unnamed OSM roads use generic labels (Village road, Farm track); no proper
names were invented.

## Physics

The bus physics is unchanged. Region roads go through the same `RoadNet`
(height smoothing, grade clamp, parapets, junction pinning) and the region DEM
feeds the same `rawHeight` the terrain and colliders already use. The only
road-side change is that real roads can override their kind's width and turn
on parapets (`RoadDef.spec`). Village roads get parapets where an embankment
drops more than 2.2 m, typically at nala crossings, which also have pipe
culverts.

`client/ghat/regions/region.test.ts` checks:

- terrain: no steps or kinks at the region border, over the divide, or along the connector
  (worst second difference 0.29 vs 0.49 m/m² on the untouched Ghats plateau);
- roads: widths (SH 7 m, MDR 5.8 m, village ≥ 4 m, tracks 3.8 m), grade caps,
  bend radius ≥ 15 m (tracks ≥ 9 m), every ≥ 4 m drop beside a paved road walled;
- a headless bus drive on seven road types, compared with an existing road of the same surface;
- a bus steered at the connector's 11 m embankment is held by the parapet
  (the same run without walls ends 28 m off the road).

| Drive | Distance | Climb | Max speed | Lateral / edge | Body vs road | Peak vertical |
| --- | --- | --- | --- | --- | --- | --- |
| Reference: Ambeghat ghat road | 600 m | +40 m | 29 km/h | 3.34 / 4.90 m | 0.17 m | 0.42 g |
| SH19 highway | 1180 m | +6 m | 47 km/h | 3.14 / 4.90 m | 0.12 m | 0.23 g |
| Flat village road | 796 m | −10 m | 28 km/h | 1.25 / 3.10 m | 0.19 m | 0.20 g |
| Uneven dirt track | 1256 m | −6 m | 23 km/h | 1.21 / 2.50 m | 0.21 m | 0.32 g |
| Steep up to the khind | 504 m | +48 m | 25 km/h | 1.56 / 4.10 m | 0.14 m | 0.27 g |
| Steep down from the khind | 464 m | −37 m | 37 km/h | 2.32 / 4.10 m | 0.11 m | 0.24 g |
| Sharp ghat turn (R 17 m) | 280 m | −27 m | 37 km/h | 2.29 / 4.10 m | 0.16 m | 0.25 g |
| Narrow village lane | 164 m | +1 m | 17 km/h | 1.62 / 2.80 m | 0.19 m | 0.09 g |

The same drives were repeated in the real game (Chrome, `/bus` dev build, same
autopilot, 160 m each, low graphics preset), all completing without leaving the
road:

| Drive | Max speed | Lateral / edge | Screenshot |
| --- | --- | --- | --- |
| Reference: Ambeghat ghat road | 24 km/h | 2.19 / 4.90 m | `0-reference-ambeghat-ghat.png` |
| SH19 highway | 33 km/h | 2.73 / 4.90 m | `1-sh19-highway.png` |
| Flat village road | 29 km/h | 1.15 / 3.10 m | `2-flat-village-road.png` |
| Uneven dirt track | 22 km/h | 0.98 / 2.50 m | `3-uneven-dirt-track.png` |
| Steep up to the khind | 24 km/h | 1.55 / 4.10 m | `4-steep-up-selbari-khind.png` |
| Steep down from the khind | 37 km/h | 1.55 / 4.10 m | `5-steep-down-from-khind.png` |
| Sharp ghat turn | 37 km/h | 2.43 / 4.10 m | `6-sharp-ghat-turn-parapet.png` |
| Narrow village lane | 17 km/h | 1.61 / 2.80 m | `7-narrow-village-lane.png` |

Screenshots are in `docs/screenshots/vinchure/`.

## Getting there

About 20 km from the spawn, all paved:

1. Climb the Ambeghat Ghat Road to the plateau (6.7 km).
2. Take the Devrai Road south to Devrai (3.7 km).
3. At Devrai, turn left at the green sign (Selbari Khind / Kandhane / Vinchure 9.3 km / Satana) onto the Selbari Khind Road, over the pass (3.3 km).
4. Bear right onto SH 19 toward Kandhane (1.7 km).
5. Turn left onto MDR 2, north (2.2 km).
6. Turn right onto MDR 3, east (0.7 km).
7. Turn left onto the Vinchure gaon road, north into the village (1.5 km).

Every turn from step 3 on has a guide sign, and the milestones on the Selbari Khind Road count down to Vinchure. Shortcuts: "Start at Vinchure" on the start screen, the pause menu's Travel tab (Vinchure is always open), or pick Vinchure in the map's place list and "Set GPS" for a blue route line on the minimap and map.

Two things used to stop buses on the way in: Devrai's bus shelter stood on the inside of the turn onto the Selbari Khind Road (buildings now keep 18 m clear of junctions), and the connector met SH 19 in a 93° kink between embankment parapets (it now curves in and joins at about 34°). `region.test.ts` drives Devrai to Vinchure past every building and wall to keep it that way.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Terrain: SRTM, public domain,
via AWS Terrain Tiles. Shown in the store Credits, on the in-game map, in
`public/assets/LICENSE.txt` and in the header of the generated data file.

## Later

- Satana and the SH19 continuation south (the road stub already heads there).
- More villages east and north: new folder + registry entry.
