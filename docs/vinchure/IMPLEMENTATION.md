# Vinchure (Baglan) region — implementation notes

The first real-data region of the Ghat Express world: a ~6 × 6 km core around
Vinchure (Satana taluka, Nashik), east of the procedural Ghats, reached from
Devrai over the Selbari Khind. Research and the original proposal are in
[LAYOUT.md](LAYOUT.md). Since the real-layout pass the region shows only what
OpenStreetMap, SRTM and the census show, plus a Vinchure village modelled on
photos; see "Real layout and seasons" and "Village from photos" below.

## Adding a region

1. Write `scripts/regions/<id>.json` (bbox, villages with census lat/lon; a
   village whose stop is known to be on a particular road gets `onRoad`, e.g.
   `"MDR3"`) and run `node --import tsx scripts/bake-region.ts <id>`.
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
| Kandhane, Joran, Vatar, Dongrej, Nikwel, Virgaon | Census 2011 village points, OSM residential areas and place nodes | Position roughly real; every plot and building is **invented** ([VILLAGES.md](../villages/VILLAGES.md)) |
| Vinchure | Census point, moved to its stop on MDR 3 (player's home cluster) | MDR 3's nearest point to the census centroid, 1.4 km SSW of it: one ST bus stop and a name board each way |
| Vinchure village | 21 reference photos | Looks follow the photos; every position is **approximate** ([PLACEMENT.md](village-env/PLACEMENT.md)) |
| Farm buildings | 35 OpenStreetMap building footprints | Real position and orientation; generic rural model |
| Fields and crops (onion, pomegranate, grapes, wheat, fallow, sugarcane by nalas) | Procedural parcels | **Approximate**; dry-winter or monsoon colours per the Season setting |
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
- a headless bus drive on five stretches (SH19, an unnamed OSM village road, three on the connector), compared with an existing road of the same surface;
- a bus steered at the connector's 11 m embankment is held by the parapet
  (the same run without walls ends 28 m off the road).

| Drive | Distance | Climb | Max speed | Lateral / edge | Body vs road | Peak vertical |
| --- | --- | --- | --- | --- | --- | --- |
| Reference: Ambeghat ghat road | 600 m | +40 m | 29 km/h | 3.34 / 4.90 m | 0.20 m | 0.46 g |
| SH19 highway | 1180 m | +3 m | 47 km/h | 3.12 / 4.90 m | 0.10 m | 0.22 g |
| OSM village road (unnamed) | 788 m | −12 m | 27 km/h | 3.07 / 3.40 m | 0.19 m | 0.19 g |
| Steep up to the khind | 504 m | +48 m | 32 km/h | 1.59 / 4.10 m | 0.14 m | 0.35 g |
| Steep down from the khind | 464 m | −36 m | 37 km/h | 2.35 / 4.10 m | 0.11 m | 0.23 g |
| Sharp ghat turn (R 17 m) | 280 m | −27 m | 37 km/h | 2.33 / 4.10 m | 0.15 m | 0.24 g |

The same drives were repeated in the real game (Chrome, `/bus` dev build, same
autopilot, 160 m each, low graphics preset, before the 3-speed gearbox), all
completing without leaving the road:

| Drive | Max speed | Lateral / edge | Screenshot |
| --- | --- | --- | --- |
| Reference: Ambeghat ghat road | 24 km/h | 2.19 / 4.90 m | `0-reference-ambeghat-ghat.png` |
| SH19 highway | 33 km/h | 2.73 / 4.90 m | `1-sh19-highway.png` |
| Steep up to the khind | 24 km/h | 1.55 / 4.10 m | `4-steep-up-selbari-khind.png` |
| Steep down from the khind | 37 km/h | 1.55 / 4.10 m | `5-steep-down-from-khind.png` |
| Sharp ghat turn | 37 km/h | 2.43 / 4.10 m | `6-sharp-ghat-turn-parapet.png` |

Screenshots are in `docs/screenshots/vinchure/`.

## Getting there

About 18 km from the spawn, all paved:

1. Climb the Ambeghat Ghat Road to the plateau (6.7 km).
2. Take the Devrai Road south to Devrai (3.7 km).
3. At Devrai, turn left at the green sign (Selbari Khind / Kandhane / Vinchure 7.8 km / Satana) onto the Selbari Khind Road, over the pass (3.3 km).
4. Bear right onto SH 19 toward Kandhane (1.7 km).
5. Turn left onto MDR 2, north (2.2 km).
6. Turn right onto MDR 3, east, 0.6 km to the Vinchure ST stop, between the two "विंचुरे / Vinchure" boards.

Every turn from step 3 on has a guide sign, and the milestones on the Selbari Khind Road count down to Vinchure. Shortcuts: "Start at Vinchure" on the start screen, the pause menu's Travel tab (Vinchure is always open), or pick Vinchure in the map's place list and "Set GPS" for a blue route line on the minimap and map.

Two things used to stop buses on the way in: Devrai's bus shelter stood on the inside of the turn onto the Selbari Khind Road (buildings now keep 18 m clear of junctions), and the connector met SH 19 in a 93° kink between embankment parapets (it now curves in and joins at about 34°). `region.test.ts` drives Devrai to Vinchure past every building and wall to keep it that way.

## Real layout and seasons

Approved from the real-layout proposal (OSM, census and SRTM only; no photos):

- **Removed:** every hand-placed road (Vinchure gaon road, three lanes, three farm
  tracks, Vatar gaon road and lane, Nikwel gaon road) and every procedural village
  program in the region (about 155 building slots, generic temple, school and
  panchayat labels). The bake no longer has lanes to place.
- **Kept:** the real OSM roads (SH19, MDR 2/3/39, ODR 7/11, unnamed village roads),
  nalas, the 35 OSM farm buildings and the SRTM terrain.
- **Vinchure:** OSM maps no gaothan, so the village is its ST bus stop on MDR 3, where
  the player's home cluster is, at MDR 3's nearest point to the census centroid.
  There's one generic MSRTC shelter ("एस.टी. स्थानक") and a green "विंचुरे / Vinchure"
  board 150 m out on each side; the houses came later, from photos. The census centroid stays in the data
  (`census` on the place) and on the comparison map.
- **Neighbours:** Kandhane, Joran, Vatar, Dongrej and Nikwel were left as map labels at
  this stage. They were built later, with Virgaon ([VILLAGES.md](../villages/VILLAGES.md)).
- **Season** (pause menu, Graphics): *Monsoon* (default) or *Dry winter*. It changes
  colours only (ground and crop palette, grass from green to straw, tree and bush
  tint, the map) and repaints in place; terrain shape, trees and colliders are
  identical in both.

`real-0-before-after.png` compares the baked region before and after (red dashed
= removed invented roads). In-game: `real-1-mdr3-stop-monsoon.png`,
`real-2-mdr3-stop-dry.png`, `real-3-name-board-dry.png`, `real-4-map-dry.png`.

## Village from photos

Saurabh's photos ([index](photos/PHOTO-INDEX.md)) replaced the empty stop with a
village of 52 sites along MDR 3: the ST stand, the Hanuman mandir, Kajal Kirana
Center, the memorial, and 48 houses and shelters.

- **Kit:** `world/kit/vinchure.ts`, seven procedural kinds. They use the same
  footprints, wall colliders, levelled pads and night glow as every other building.
- **Ground:** bare earth in the village, coloured by season (`regions/ground.ts`).
- **Unchanged:** road centrelines, heights, widths and parapets; bus physics; every
  site outside Vinchure.

In-game: `village-1-square-monsoon.jpg`, `village-2-temple-dry.jpg`,
`village-3-kirana-monsoon.jpg`, `village-4-aerial-dry.jpg`.

## Attribution

Map data © OpenStreetMap contributors (ODbL). Terrain: SRTM, public domain,
via AWS Terrain Tiles. Shown in the store Credits, on the in-game map, in
`public/assets/LICENSE.txt` and in the header of the generated data file.

## Later

- Satana and the SH19 continuation south (the road stub already heads there).
- More villages east and north: new folder + registry entry.
