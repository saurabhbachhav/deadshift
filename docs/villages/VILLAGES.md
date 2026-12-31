# Villages around Vinchure

Every named village in the region is built, each to a different plan. Vinchure itself is unchanged (`docs/vinchure/village-env/PLACEMENT.md`).

| Village | Layout | Homes and shops | Position from |
|---|---|---|---|
| Kandhane कंधाणे | Bazaar: shops with homes above along SH 19, three gallis climbing behind, a weekly-market ground | RCC, some brick and sheet | Census point and OSM residential area |
| Joran | Crossroads: shops at the MDR 2 × MDR 3 junction, a row of homes down each arm | Brick, RCC, mud-and-tile | OSM residential area at the junction (unnamed there; taken to be Joran's) |
| Vatar | Rings: temple, panchayat, well and paar in an open chowk, ring lanes round it | Mostly old tile-roofed houses, wadas | OSM place node, Grampanchyat node and residential area |
| Dongrej | Farmsteads: 12 wastis scattered over the fields, each round its own yard | Mixed, with cattle sheds, wells, fodder | OSM residential area |
| Nikwel | Terraces: rows stepping down from SH 19 to the river behind stone walls | Laterite and mud-and-tile | Census point, moved about 370 m to its nearest point on SH 19 |
| Virgaon विरगाव | Ribbon: homes both sides of ODR 7, cattle sheds and stacks behind | RCC and sheet | OSM place node and residential area |

## What is real and what is not

- Real: village names, roads, and roughly where each village stands.
- Invented: every plot, lane and building. No map of the houses was available.
- The number of buildings follows the 2011 census loosely (about one for every five households); it is not a house count.
- Virgaon runs past the region's edge, so only the part inside is built.
- Temples, schools and shops carry generic signs only (मंदिर, प्राथमिक शाळा). No names were made up.

## How it works

- `client/ghat/regions/vinchure/villages.ts` holds the six plans as data: trodden earth, footpaths, and an ordered list of rows, single buildings, pole lines and name boards.
- `client/ghat/world/villages.ts` lays a plan out plot by plot, seeded by the village's id, so it comes out the same every time.
- `client/ghat/world/settlements.ts` refuses a plot that touches a road, junction, river, nala, steep ground or a neighbour. The buildings get the same walls, level pads and night lights as every other town.
- Each village is one batch of up to three meshes, hidden beyond the fog.
- Roads, their heights and all 235 earlier buildings are identical to commit `40bc735`.
