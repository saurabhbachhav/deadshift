# Vinchure (विंचुरे) — real-village region for Ghat Express: layout proposal

**Status:** proposal only. Nothing under `client/`, `app/`, `server/`, `shared/` has been changed. Waiting for your sign-off on the layout below before implementation.

**Summary.** Vinchure is at **20.6590 N, 74.1157 E**, ≈622 m above sea level, in Baglan (Satana) taluka. Kandhane ("Kandane") is 3.8 km south of it and Satana town is 11.2 km to the ESE. I propose bolting a **1:1 real-terrain region of ≈11.4 × 10.5 km** onto the **east side** of the existing Ghat Express world. In that region, roads come from OpenStreetMap (OSM), relief comes from SRTM and nearby villages come from the census. A short new pass road from **Devrai** joins **SH19** at the Dangsaundane end, so you can drive in without a loading screen. Real Baglan elevations (≈570–940 m in the region) sit almost exactly at the game's Deccan plateau height (≈680 m), so the join needs only a −11 m height offset. OSM coverage of the village itself is thin. Roads and rivers are real, but the village core, farms and most buildings will have to be generated in a "Maharashtra rural" style unless you can give more detail (see [Open questions](#11-open-questions-for-you)).

| Image | What it shows |
|---|---|
| ![layout](layout.png) | **`layout.png`**: the proposed 1:1 game region, including real roads with their game road class, rivers, OSM buildings, villages, temples, summits, game-coordinate ticks and the connector |
| ![context](context.png) | **`context.png`**: a wider 21 × 21 km area with Satana, SH7/SH17/SH19, NH752G and the hill forts (Mulher, Moragad, Bhilai, Bishta, Chaulher) |
| ![attach](attach.png) | **`attach.png`**: how the region attaches to the current ±4096 m Ghat Express world (heights offset, connector, blend zone) |

---

## 1. Location and confidence

| | Value | Source |
|---|---|---|
| Village | **Vinchure / विंचुरे**, Baglan taluka, Nashik district, Maharashtra, PIN 423301 | Census 2011 / LGD (via villageinfo.in, onefivenine.com) |
| LGD / census village code | **550117** (local body 182718) | same |
| Coordinates (centroid) | **20.659027 N, 74.115723 E** | villageinfo.in (census-derived centroid of the revenue village) |
| Elevation | **≈622 m** (SRTM at centroid); directories say 632 m | AWS Terrain Tiles / onefivenine |
| Area | 879.8 ha (8.8 km²): 596 ha sown, 108 ha forest, 118 ha barren, 17 ha pasture | Census 2011 village amenities |
| Population | 1,140 people, **244 households** (2011) | Census 2011 |
| Gram panchayat | Vinchure has its own panchayat. It has an Anganwadi, a Z.P. primary school (plus Z.P. school "Ranmala") and a public bus service in the village | directories |

**Disambiguation.** Nominatim only returns **Vinchur, Niphad taluka** (20.105 N, 74.225 E). That is a different, larger village 62 km south (the historic Vinchurkar seat), so it's the wrong one. Neither "Vinchure" nor "Winchure" exists in OSM. "Kandane" is spelled **Kandhane (कंधाणे)** in OSM and the census, at 20.6256 N, 74.1066 E, and the OSM node matches the census centroid exactly.

**Confidence: high on identity, medium on the exact spot (±1 km).** The census centroid agrees with OSM to within 0–1.2 km for every neighbour I could cross-check (Kandhane 0 km, Kersane 0.8 km, Vatar 1.2 km). Its distances and bearings also match the directory's neighbour list: Joran 2.2 km SW, Dongrej 2.6 km E, Kandhane 3.8 km S, Kersane 4.2 km N. A centroid is the middle of the revenue land, though, **not necessarily the gaothan (built-up core)**. OSM has no mapped settlement at that point. The nearest unnamed residential polygon (1.6 km SW) is most likely Joran's. **Please confirm the village core's position** (see Open questions).

---

## 2. Real data gathered (all under `data/`)

| File | Content | Licence |
|---|---|---|
| `data/osm_raw.json` (1.3 MB) | Overpass dump for bbox **20.565–20.755 N, 74.015–74.225 E** (≈21.9 × 21.0 km): highways, buildings, landuse, natural, waterways, places, amenities, forts, power lines | **ODbL**. Attribution "© OpenStreetMap contributors" is required. Derived game data is a "Produced Work" or a derivative database. Keep attribution in the game credits/map, and share-alike applies to the *database* if it is redistributed |
| `data/overpass_query.txt` | The exact query | n/a |
| `data/heightmap_16bit.png` + `data/heightmap.json` (+ `.npy`) | DEM resampled to a **20 m** equirectangular grid, 1094 × 1050, north-up, **min 531 m / max 1346 m**. The JSON holds uint16 decimetres plus bounds metadata; the PNG maps 0..65535 to min..max | AWS Terrain Tiles (terrarium z13). In India the source is **SRTM** (NASA, public domain) plus GMTED/ETOPO fill. Attribution per the [Tilezen joerd attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| `data/dem_raw_z13.png`, `data/tiles/` | Raw terrarium tiles (cache) | as above |
| `data/census_villages.json` | Centroid, Marathi name, area, population, households, sown and forest area for 20 villages nearby | Census of India 2011 facts (public), republished by villageinfo.in |
| `data/web/*.html` | Saved directory pages used as evidence | Third-party pages, kept only as research evidence. Do not ship them |
| `data/ghat_world.json` | Read-only snapshot of the current game world (heights at 32 m, roads, rivers, places) made by `export_ghat_world.ts` | ours |
| Scripts | `fetch_dem.py`, `fetch_census_villages.py`, `summarise_osm.py`, `render_layout.py`, `export_ghat_world.ts` | ours |

To reproduce, run `python3 -m venv /tmp/vinchure-venv && /tmp/vinchure-venv/bin/pip install numpy pillow matplotlib`, then run the scripts in the order above.

**Not used:** Google Maps/Earth and Esri imagery. Their terms forbid tracing, so nothing was traced. You may cross-check this proposal against them visually.

### OSM coverage

| Feature | Whole 21 km box | Proposed region (11.4 × 10.5 km) | Within 3 km of Vinchure |
|---|---|---|---|
| Roads | ≈516 km (most of the residential/lane km is inside Satana town) | **≈106 km**: 16.6 km SH19/SH7 (primary), 21.7 km MDR2/MDR3/MDR39 (secondary), 29.3 km ODR7/ODR11/VR (tertiary), 38.5 km unclassified | ≈29 km (nearest mapped road: an unnamed village road 0.65 km from the centroid; MDR3 1.4 km SW; MDR2 1.5–1.8 km W) |
| Buildings | 175 | **53** (scattered farmhouses; one named "Annashri Bunglow" 1.1 km SE) | 20 |
| Landuse | 30 residential, 1 farmland, 1 orchard, 1 industrial | 4 residential (Joran, Kandhane, Vatar, Virgaon) | **0 farm polygons** |
| Water | 10 water bodies; rivers Aram, Hatni, Kaner (+ unnamed streams) | **Hatni Nadi** (1.7 km), **Kaner Nadi** (2.2 km), **Aram Nadi** (5 km, along SH19), 2 ponds/bandharas | Hatni, Kaner |
| Forest | 19 wood polygons (hills to the NW/N) | 1 | 0 |
| Places | 62 named places (e.g. Satana, Kandhane, Kersane, Vatar, Virgaon, Nirpur, Khamtane, Taharabad, Mulher) | Kandhane, Kersane, Vatar, Virgaon (OSM), plus 9 more from census centroids | Vatar |
| Temples / schools / panchayat / shops | 2 temples in OSM (≈10 km away), no schools | **none in OSM** | none |
| Forts | Mulher, Moragad, Bhilai, Bishta, Chaulher (9–12 km) | none | none |

### What's real and what's approximated

| Real (from data) | Approximated (needs your input to improve) |
|---|---|
| Relief: hills, nadi valleys, slopes (SRTM 30 m, smoothed) | Position and shape of the **Vinchure gaothan** (built-up core); I'll assume around the centroid, beside MDR3 |
| Road network geometry and classes (SH19, SH7, MDR2, MDR3, ODR7, ODR11, village roads) | Village lanes (gallis) inside every village; none are mapped |
| Rivers: Hatni, Kaner, Aram (OSM centrelines) | River widths and banks (seasonal, mostly dry from Jan to May) |
| Neighbouring villages and their relative positions (OSM and census) | Temples: Kapaleshwar Mandir ("Kikwari Bk., ≈2 km"), Devi Mandir (Kandhane), Hanuman Mandir (Dahindule) are known by name and distance only |
| 53 farmhouse footprints | All other buildings: about 244 Vinchure homes in 2011; in-game target is 80–120 placed procedurally |
| Village sizes, populations and land use mix (census) drive building and farm density | Field boundaries, crops, wells, bandharas, temple style, school and panchayat buildings |

---

## 3. Proposed in-game region

**Region:** real bbox **20.610–20.705 N, 74.050–74.160 E**, ≈ **11.46 km (E–W) × 10.50 km (N–S)** at **scale 1:1**.

**Placement in game coordinates** (x east, z south, metres; same frame as `world/layout.ts`):

- West edge of the region is at **x = 4600**, which leaves a 504 m blend/pass zone beyond today's `WORLD_HALF = 4096`. The region spans **x 4600 → 16058, z −5702 → 4802**.
- The region's centre latitude maps to **z = −450** (level with Ambeghat).
- **Vertical:** `y_game = elevation_SRTM − 11 m`. The region's west-edge median elevation (690 m) then meets the procedural plateau median (679 m). Vinchure sits at **≈611 m game-y**, region relief is ≈555–925 m, and the forts' 1,300 m peaks fall outside the region.
- **Connector (recommended):** a new ≈2.5 km road from **Devrai (2250, 2350)** eastward over a **saddle cut into the east rim**, which I've named **"Selbari Khind"** after the real Selbari range to the NW. It joins **SH19 at its west entry (4600, 1927)** near Dangsaundane. Alternative: Ambeghat (1750, −450) → region west edge (≈2.9 km).
- **Satana** (11 km ESE) is outside phase 1. SH19 leaves the region's SE corner with a "Satana 9 km" milestone/sign; Satana can be added in phase 2 by extending the region east.

> **Size warning.** This region (120 km²) is **larger than the whole current world** (67 km²). If that's too much for the first cut, a **6 × 6 km "Vinchure core"** (Kapaleshwar → Dongrej, Kersane road → Kandhane) is the fallback. Everything below works the same way at either size.

### Real places included (positions are game x, z)

| Place | Marathi | Lat, Lon | From Vinchure | Game (x, z) | Pop. 2011 | Role in game |
|---|---|---|---|---|---|---|
| **Vinchure** | विंचुरे | 20.6590, 74.1157 | — | **11446, −619** | 1,140 | Home village (hand-authored core) |
| Joran | जोरण | 20.6454, 74.1008 | 2.2 km SW | 9896, 887 | 2,245 | Village on MDR2/MDR3 junction |
| Dongrej | डोंगरेज | 20.6613, 74.1404 | 2.6 km E | 14012, −865 | 1,460 | Village, MDR3 east end |
| Vatar | वटार | 20.6455, 74.1388 | 2.8 km SE | 13845, 878 | 2,579 | Village + gram panchayat |
| Kapaleshwar | कपालेश्वर | 20.6531, 74.0814 | 3.6 km W | 7866, 39 | 1,370 | Village (Kapaleshwar Mahadev link) |
| Kapaleshwar Mandir | — | ≈2 km NW | ≈2 km NW | ≈10030, −2030 | — | Temple POI (approx.) |
| Nikwel | निकवेल | 20.6280, 74.1027 | 3.7 km SSW | 10093, 2817 | 1,556 | Village on SH19 |
| **Kandhane** | कंधाणे | 20.6256, 74.1066 | 3.8 km S | 10500, 3078 | 2,911 | Town-sized village on SH19 × MDR2, with ST bus stop and Devi Mandir |
| Kersane | केरसाणे | 20.6966, 74.1110 | 4.2 km N | 10950, −4776 | 2,230 | Village on MDR2 north |
| Kikwari Kh. | किकवारी खुर्द | 20.6758, 74.0776 | 4.4 km NW | 7476, −2478 | 1,578 | Village (Kikwari Bk. is next to it, position unknown) |
| Virgaon | विरगाव | 20.6876, 74.1465 | 4.5 km NE | 14651, −3773 | 4,940 | Largest village, on SH7 |
| Chaundhane | चौंधाणे | 20.6240, 74.1492 | 5.2 km SE | 14931, 3257 | 3,021 | Village toward Satana |
| Dahindule | दहिंदुले | 20.6157, 74.0816 | 6.0 km SW | 7892, 4175 | 1,868 | Hill village with Hanuman Mandir |
| Dangsaundane | डांगसौंदाणे | 20.6329, 74.0594 | 6.5 km WSW | 5575, 2275 | 3,325 | **Gateway town on SH19**: bus stand, rural hospital, college, petrol pump |
| Hills | — | NW of Kersane (832 m), Dahindule ridge (848 m), the ridge N of Vinchure | — | see `layout.png` | — | Dry-deciduous hill backdrop and viewpoints |
| Rivers | — | Hatni Nadi, Kaner Nadi, Aram Nadi | 1.7 / 2.2 / 5 km | traced from OSM | — | Seasonal rivers with causeways and bandharas |

### Road hierarchy (OSM → game)

| Real | OSM tag / ref | Game `RoadKind` | Half-width (hw) | Notes |
|---|---|---|---|---|
| State highway | `primary` SH19 (Dangsaundane–Kandhane–Satana), SH7 (east edge, Virgaon) | `highway` | 3.5 m | Km stones "सटाणा / Satana" |
| Major district road | `secondary` MDR2 (Mulher–Kersane–Joran–Kandhane), MDR3 (Dongrej–Vinchure–west), MDR39 | **new `district`** | ≈3.0 m | Single-lane-plus asphalt, no parapets, patchy edges |
| Other district / village road | `tertiary` ODR7, ODR11, VR13, VR53 | `village` | 2.6 m | |
| Unnamed connecting roads | `unclassified` | `village` (or `dirt` where OSM says unpaved) | 2.6 / 2.2 m | |
| Village lanes (gallis) | not mapped | generated `lane` | ≈1.8 m | Inside the gaothan only; bus can't fit (good gameplay) |
| Farm tracks (shet raste) | 4 km mapped `track`; the rest generated | `dirt` | 2.2 m | Between field bunds, to wells and farmhouses |

Phase-1 import should take SH19, MDR2, MDR3, ODR7, ODR11 and the unclassified roads within ≈3 km of Vinchure (≈45 km). That's already more than all nine roads of today's world combined. The remaining ≈60 km can be imported later.

---

## 4. Vinchure village core (proposed, to be hand-authored)

OSM has no gaothan for Vinchure, so the core would be a **hand-placed JSON layout** around the centroid, on the unnamed village road that links it to MDR3/MDR2. It would follow the typical Baglan pattern:

- **Ves / entrance** off the village road with a **Maruti (Hanuman) mandir** and a pipal/banyan *par* (platform). Nearly every Nashik village has one.
- **ST bus stop shelter** ("Vinchure फाटा"): a red-and-yellow MSRTC concrete shelter at the village road's junction with MDR3. This becomes the in-game bus stop.
- **Chowk** with a **gram panchayat office** (single-storey, painted, flag pole), **Z.P. primary school** (blue/white or yellow with a compound wall and Warli-style murals), an **Anganwadi**, 2–3 **kirana / pan shops**, a **pithachi girni** (flour mill), a **dairy collection centre**, and the **water tank** (ESR on columns).
- **Main temple** (Vitthal-Rukmini or a gramdevata): a small stone or plastered shikhara temple with a deepmala and saffron flag.
- **Houses:** 80–120 in game (the 2011 census counted 244), in lanes 3–5 m wide.
- **Edges:** a vihir (well), a cattle shed, haystacks, and a small **bandhara** (check dam) on the nearest nala.

Other villages (Kandhane, Joran, Vatar, etc.) reuse the existing procedural `Settlements` program with new Baglan-style building variants. Kandhane and Dangsaundane get the "town" program (bus stand, petrol pump, garage).

## 5. Architecture kit (new building variants)

| Building | Look |
|---|---|
| Rural house (most common) | Single storey, brick/block, cement plaster painted pastel (pink, sky-blue, lime green) or bare. **Tin (GI) sheet roof** weighted with stones, or flat RCC slab with steel bars poking out. A *ota* (raised front platform) and a tulsi vrindavan |
| Older house | **Mangalore-tile** (red clay) pitched roof on wooden rafters, mud/stone walls, small windows |
| Wada | Two-storey courtyard house: carved wooden door, tiled roof, stone plinth. One or two per village (the Patil wada) |
| Temple | Small black-basalt or plastered temple, conical/shikhara top, saffron flag, deepmala lamp pillar |
| Gram panchayat / school | Single-storey RCC, painted walls with slogans, compound wall, flag pole |
| Farmhouse | Bungalow-style RCC or tin shed at the field edge, with a cattle shed and a drip-irrigation tank |
| Infrastructure | Water tank (ESR), MSRTC bus shelter, electricity poles plus a transformer, open well with a pump house, kanda chaal (onion storage shed with ventilated sides) |

The existing `SITE_FOOTPRINTS` / `world/kit` would gain these as new `SiteKind`s. The kit and footprint tables are mirrored in `settlements.ts`, and a test keeps them equal.

## 6. Vegetation, fields and season

- **Trees:** neem, babul (Acacia), mango, tamarind and banyan/pipal at temples and village entrances. Eucalyptus/subabul rows mark farm edges. Hills carry sparse dry-deciduous scrub (teak, palas, ain) and bare basalt crests. The existing forest density must be **much lower** here than in the Sahyadri: Vinchure is only 12% forest.
- **Fields (67% of land is sown):** **onion** is the signature crop of Baglan; **pomegranate orchards** in drip-irrigated rows; **grapes** on trellis; **sugarcane** patches beside the nadi; maize/bajra in kharif. Fields are small rectangles (0.2–1 ha) bounded by earth bunds and babul hedges, generated along roads and tracks and coloured by crop.
- **Season (recommend late winter, Jan–Feb):** golden-brown hills, green irrigated onion/wheat patches, dry riverbeds with pools, onion heaps beside the kanda chaal. This contrasts with the lush Konkan/ghat side of the existing world. A monsoon variant (green everything, flowing nadis) is optional and fits the existing weather.

---

## 7. Integration points in the current ghat code

| Area | Today | What must change |
|---|---|---|
| World frame | `world/layout.ts`: square `WORLD_HALF = 4096`, `PLAY_HALF = 3950`, x east / z south / y up in metres | Replace the square with **`WORLD_BOUNDS = {minX, maxX, minZ, maxZ}`** (e.g. x −4096 → 16384, z −6144 → 5120). Every `WORLD_HALF` user needs updating: `chunkData` (CHUNKS), `TerrainView` (hard-coded `4096` in `update()`), `roads/network` (grid), `physics/colliders` (grid), `world/scatter`, `world/settlements` (bounds check), `ui/mapImage` and `MapScreen` (square map), `env/water`, `env/sky/clouds`, `vehicle/busPhysics` (PLAY_HALF wall), and `terrain.worker`. That's ≈14 files whose logic depends on the world bounds |
| Terrain heights | `rawHeight = carveRivers(baseHeight)`. `baseHeight` is pure noise: escarpment, plateau at 640, coast, and an **edge rim** that rises 380+ m where `max(|z|, x) > 3550` | `baseHeight` dispatches by region: inside a real region, sample the **baked DEM** (bicubic on a 20 m grid, minus 11 m, plus a small fbm for sub-20 m detail). Across a blend band of 300–500 m it lerps with the procedural plateau. The **rim term** gets a saddle at the connector z, and the region's edges get their own rim. The function must stay pure, deterministic and fast; it's called for physics, chunks, the map and the worker |
| Chunk streaming | 256 m chunks, 4 LODs, built in a Web Worker that rebuilds `RoadNet` + `Terrain` on startup | No change to streaming itself, which already avoids loading screens. The worker needs the region data **bundled or statically imported** (the worker calls `buildRouteDefs()` synchronously) |
| Roads | `RoadDef {name, kind, pts}` polylines resampled at 4 m. Heights come from smoothed `rawHeight` with grade limits. Ends snap to earlier roads within 18 m. Bridges and tunnels are auto-detected. Kinds are `highway`, `ghat`, `village`, `dirt` | OSM ways become **merged, smoothed polylines** (join by ref/name; Douglas–Peucker; enforce a minimum curve radius of about 25 m for buses) and are **appended to `buildRouteDefs()`**, highest class first so T-junctions snap. Add the `district` kind (KINDS, `ROAD_STYLE`, `RoadView` materials). **Perf note:** `RoadNet.build()` re-indexes the grid after every road (O(roads²)). With ≈60–100 imported roads it should index once per batch |
| Rivers | `world/rivers.ts`: two hard-coded `RiverDef` control-point lists, Catmull-Rom with meanders, carving, waterfalls | Add Hatni/Kaner/Aram from OSM as `RiverDef`s **without** the procedural meander, plus a `seasonal` flag (low water, dry bed). Road crossings already level into causeways/bridges |
| Settlements | `PLACES` list. `Settlements` fills each place's road frontage with a `PROGRAM` of site kinds, levels pads and avoids rivers/parapets | Region places join `PLACES` (new `kind`s, `marathi` names). Add **explicit site lists** (hand-authored or from OSM footprints) on top of the procedural program, and new Baglan site kinds. The 53 OSM farmhouses become sites at their real positions |
| Fields and flora | `world/scatter.ts` + `flora.ts` use `forestDensity()`. `chunkData.groundColor()` colours by height/slope/forest | Add a **field layer**: generated parcels → ground colour and crop scatter (pomegranate rows, grape trellis, sugarcane). Lower forest density inside the region |
| Map / minimap | `ui/mapImage.ts` renders `rawHeight` into a 2048 px square once, plus roads, rivers and `allPlaces()` | Render over `WORLD_BOUNDS` (non-square; ≈10 m/px). The extra size may need lazy rendering. Region place labels and the OSM attribution line go on the map screen |
| Gameplay systems | `systems/` (routes, depots, traffic, police, career, services) key off road names and places | New bus route "Satana–Kandhane–Vinchure" (ST red bus), a depot at Kandhane, traffic of bullock carts and tractors on `district`/`dirt` roads |

## 8. Implementation plan (after you approve the layout)

1. **Regions registry (data, no behaviour).** Create `client/ghat/regions/index.ts` exporting a `REGIONS` list. Each entry has: id, name, real bbox, game origin, height offset, blend width, connectors, and imports of the baked data. Then add `client/ghat/regions/vinchure/` with `region.json` (config), `terrain.bin` (Int16 decimetres, 20 m grid, ≈1.2 MB; or 30 m ≈ 0.5 MB), `roads.json`, `rivers.json`, `places.json`, `sites.json` (hand-authored core and OSM farmhouses) and `ATTRIBUTION.md`. Future villages are added as a new folder plus one registry line.
2. **Bake pipeline.** `scripts/bake-region.ts <id>` follows the existing `scripts/bake-area.ts` pattern (Overpass → local metres, Douglas–Peucker). It also fetches the DEM, way-merges and smooths the roads, and writes the files above. It runs offline; the game never calls OSM at runtime.
3. **World bounds generalisation.** Replace `WORLD_HALF` with `WORLD_BOUNDS` everywhere (pure refactor, existing tests must pass unchanged).
4. **Terrain blend and connector.** Add DEM sampling plus the blend in `baseHeight`, the rim saddle, and the "Selbari Khind" connector road in `routes.ts`.
5. **Road import.** Add the phase-1 roads, the `district` kind, and the batch indexing fix. Tune min radius and grades so the bus can drive every road.
6. **Village core and kit.** Add the new building kinds, the hand-authored Vinchure core, and Baglan programs for the other villages.
7. **Fields and vegetation.** Add the parcel generator, crop colours and scatter, and lower forest density.
8. **Map, routes and tests.** Update map bounds and attribution; add the ST route, depot and stops. Add tests for DEM blend continuity (no seam steps over 0.5 m), road drivability (grade and radius), and determinism (worker equals main thread).

### Effort (one engineer, sequential)

| Step | Estimate |
|---|---|
| 1–2 Registry and bake pipeline | 2 days |
| 3 World bounds refactor | 1–1.5 days |
| 4 Terrain blend and connector | 1 day |
| 5 Road import and tuning | 2 days |
| 6 Village core and new buildings | 2–3 days |
| 7 Fields and vegetation | 2 days |
| 8 Map, routes, tests and polish | 1.5 days |
| **Total** | **≈11–13 dev-days** (≈6–7 for the 6 × 6 km fallback) |

## 9. Risks

- **Ownership and timing.** `client/ghat` is being hot-fixed by its owner right now. The world-bounds refactor touches ≈14 files, so it should start only after that lands and be agreed with the owner.
- **Scale.** The region more than doubles the world. That affects startup time (worker rebuilds the RoadNet and settlements), map render time and memory. Mitigations: batch indexing, pre-baked road heights, and the 6 × 6 km fallback.
- **Data accuracy.** SRTM is 30 m and smooths small features (bunds, nala banks, village plinths); a ±5–10 m vertical error is normal. OSM road geometry here is coarse in places and may have sharp kinks that need smoothing. The village core position is unverified (±1 km).
- **Seams.** Blending real relief into noise can leave visible "edges" in colour or forest density; tune the blend band and ground colour together.
- **Licensing.** OSM ODbL attribution must appear in-game (map screen and credits). SRTM is public domain. Don't use Google or Esri data.
- **Privacy.** If you want your *own home* placed exactly, remember the game ships to other people. A landmark-level layout ("near the Maruti mandir") is safer than exact house coordinates.

## 10. What you could provide to improve accuracy

- A **pin or rough sketch** of the gaothan: where the houses cluster relative to MDR3, the bus stop, the temple(s) and the school.
- **Names** of the temple(s) and deity, lanes/wadis (is "Ranmala" a wadi of Vinchure?), the nala near the village, local hill names, and the bandhara/talav.
- **Photos** (street level, your own) of typical houses, the temple, the school, the bus stop and fields. I'll use them as style references only.
- Which **crops** you see most around Vinchure (onion, pomegranate, grapes, sugarcane?) and the **season** you want the game to show.
- Optional: you or a friend could add the village to OpenStreetMap (gaothan outline, temple, school). That improves both the game and OSM.

## 11. Open questions for you

1. **Is this the right Vinchure?** It is Vinchure (विंचुरे), Baglan, PIN 423301, 3.8 km north of Kandhane, between Joran, Vatar and Dongrej, just north of MDR3. It is *not* Vinchur in Niphad.
2. **Region size:** the full ≈11.4 × 10.5 km (Kapaleshwar → Virgaon, Kersane → Kandhane/Dahindule), or start with the 6 × 6 km core?
3. **Connector:** from **Devrai** (recommended, ≈2.5 km to SH19) or from **Ambeghat** (main hub)? Is the name "Selbari Khind" OK?
4. **Satana:** include it now (extends the region about 7 km east), or later as phase 2?
5. Which places matter most to you (e.g. Kandhane bazaar, Kapaleshwar Mandir, a specific school, farm or relative's village)?
6. Do you want your **home** or a family landmark marked, and at what precision?
7. **Season / look:** dry winter (recommended) or monsoon green?

---

*Map data © OpenStreetMap contributors, available under the Open Database Licence (ODbL). Elevation: SRTM (NASA/USGS, public domain) via AWS Terrain Tiles. Village facts: Census of India 2011 (via villageinfo.in / onefivenine.com).*
