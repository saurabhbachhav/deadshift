# Vinchure village: what is placed where

Game coordinates in metres: x east, z south. The village lines both sides of
MDR 3 around the ST stop at (7174, 36), about 1.4 km SSW of the census centroid.
Looks come from the [reference photos](../photos/PHOTO-INDEX.md).

**All positions are approximate.** The photos show what the buildings look like,
not where they stand, so the landmarks are grouped at the stop.

## Landmarks

| Landmark | Kind | x, z | Side of MDR 3 | From the photo | Approximate |
| --- | --- | --- | --- | --- | --- |
| एस.टी. स्थानक | `busStand` | 7174, 24 | North | Not in the photos; same place as before | Shelter design |
| Memorial | `smarak` | 7180, 49 | South | Golden bust, stone pedestal, railing, saffron flag | Bust is low-poly; no nameplate, as none is legible |
| काजल किराणा सेंटर | `kajalKirana` | 7158, 44 | South | Blue sign, counter, cream house with mosaic front | Side and rear walls |
| पवनपुत्र हनुमान मंदिर | `hanumanMandir` | 7197, 30 | North | Green mesh front, painted board, arched gate, saffron flag | Interior is not modelled |

## Houses and shelters

48 plots in two rows from x 6971 to 7376, within about 217 m of the stop. None
stands for a particular family's house.

| Kind | Count | Look |
| --- | --- | --- |
| `gavGhar` | 24 | Mud or lime-washed walls, hipped tile roof, verandah |
| `chiraHouse` | 10 | Laterite blocks, rubble compound wall; some with an upper floor or green sheet roof |
| `patraHouse` | 9 | Grey plaster, corrugated sheet roof, washing line |
| `mandav` | 5 | Pole and straw shelter |

## Ground and plants

- Bare village earth within 190 m of the stop, fading out by 290 m: red murum in
  the dry season, dark mud in monsoon.
- Palms and bananas among the houses; sugarcane can grow in fields within 650 m.

## Moving something

The order of `GAOTHAN` in `client/ghat/regions/vinchure/index.ts` sets the plots:
the first entry gets the plot nearest the stop. Walls, levelled ground and
spacing follow from `RURAL_FOOTPRINTS`.

## Not built yet

Electric poles and wires, paddy, cattle, the painted temple spire (photo 11) and
the festival canopy at the memorial. MDR 3 stays asphalt.
