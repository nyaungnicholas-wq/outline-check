# How it works

## In plain words

Two organizations drew the outline of every building here: the county and Microsoft. If both drew the same shape, the outline is probably fine. If they disagree, or one is missing, someone should look before a computer spends time simulating a fire there.

1. **Overlap.** Lay one outline on the other. Divide the area they share by the total area they cover. 100% means identical. Under 50% gets flagged.
2. **The attached-home problem.** The county draws each townhouse. Microsoft draws the whole row as one shape. Compare one townhouse with the row and it looks wrong, even when both are fine.
3. **The fix.** First join county outlines that share a wall. Then compare the whole building with Microsoft's shape.
4. **The witness.** A plane measured this area with a laser in 2018. Where the outlines disagree, see which one fits the measured roof.

## The exact rules

| Step | Rule |
|---|---|
| Included | County outlines of 60 m² or more, at least 15 m inside the sample edge |
| Shared wall | At least 3 m of one outline's edge runs within 0.6 m of the other |
| Grouping | If A touches B and B touches C, all three are one building |
| Overlap | Shared area / combined area, drawn at 4 pixels per metre |
| Microsoft shapes used | Those sharing at least 20% of the smaller of the two areas |
| Missing | Microsoft covers less than 10% of this home |
| Pass | Overlap of 50% or more |
| Scan verdict | One outline must fit the scanned roof at least 10 points better |

The numbers 50%, 3 m and 0.6 m are choices, not laws. They sit at the top of `pipeline/check.py`.

## Lining up the maps

The laser scan and government photos use a US survey system called NAD83. The outlines use WGS84, the system GPS uses. In Chino Hills the same spot reads 1.29 m further east and 0.39 m further south in NAD83. The clue was that every roof in the scan sat to the east of both outline sets. The published conversion between the two systems matched that gap. `grid.py` corrects for it.

After that, Microsoft's outlines still sit about 0.5 to 0.75 m south of the scan. That is left alone and stated on the page, because correcting it would clear only 10 to 14 flags.

## Measuring a roof

- **Roof or tree?** The scan says how high each point is, not what it hit. The infrared photo from the same summer shows living plants, so tall and green means tree, tall and not green means roof.
- **Height.** The 98th percentile of roof points, above the ground around the building.
- **Slope.** A flat plane is fitted to each 2 m patch. The middle value is reported.
- **Fair scoring.** If one Microsoft shape covers several county buildings, it is compared with all of them together. Otherwise it would get credit for a neighbor's roof. An early version had that mistake.

## How the site is built

`check.py` decides each result. `build.py` adds measurements next to it and never changes it. The website only reads the finished files.

    public data -> fetch.py -> private/ -> check.py + build.py -> site/data/ -> browser

- **Map:** MapLibre GL JS draws the photos, terrain, outlines and simple 3D boxes.
- **Roofs and laser points:** `scan.js` draws these itself with WebGL inside the same 3D scene. It lays the aerial photo over the measured roof.
- **Why not Cesium, Three.js or deck.gl?** MapLibre already did terrain, photos and buildings for free. The one missing piece was small enough to write, so a second large library was not worth it.
- **If a server fails:** a 2024 photo is saved with the site, and the page says when something is unavailable.

## How it was checked

- The counts match version 1 for all 1,851 homes.
- Overlap was recomputed for 46 homes with random points in place of pixels. The largest difference was 3 points.
- A separate reviewer rebuilt the scan scoring and roof slopes with different code. Slopes differed by half a degree in the middle case.
- Automated browser tests click every control and open 24 homes.
- **Not done:** no person has graded the results against surveyed outlines.
