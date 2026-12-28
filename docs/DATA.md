# Data sources and limits

Every source is free and needs no key or credit card.

| What | Source | Date | Terms |
|---|---|---|---|
| County outlines and heights | San Bernardino County, 2D Building Footprints 2021 | 2021 | Public, with a no-warranty notice. No clear reuse licence. |
| Microsoft outlines | Microsoft US Building Footprints, copy hosted by Esri | Date not given | Open Database License |
| Laser scan | USGS 3DEP, SoCal Wildfires B1 | Flown July 30, 2018 | Public domain |
| Infrared photos | USDA NAIP | Aug 2018 and May 6, 2024 | Public domain |
| Sharp aerial photos | San Bernardino County map server | 2021 and May 23, 2026 | Public, with a no-warranty notice. No clear reuse licence. |
| Background photo | USGS National Map | Varies | Public domain |
| Terrain | Mapzen Terrain Tiles on AWS | Varies | Open, credit required |
| Streets | OpenStreetMap through OpenFreeMap | Live | Open Database License, credit required |
| Fire hazard zones | CAL FIRE, local responsibility areas | 2025 | Public, no warranty |
| Past fires | National Interagency Fire Center | Through the latest season listed | Public |
| Weather | National Weather Service | Live | Public domain |
| Address search | OpenStreetMap Nominatim | Live | At most one search a second |

Software: MapLibre GL JS (BSD), Lucide icons (ISC), Geist font (OFL).

## Permissions to check before making it public

- **San Bernardino County.** The county shares its outlines and photos openly but does not state a reuse licence. Email gis@itd.sbcounty.gov and ask. If they say no to the photos, set `photo: 'naip'` in `site/js/core.js` to use the government photo saved with the site.
- **Homes.** No names, addresses or parcel numbers are in the site. The homes themselves are visible, as on any map. An address typed into search goes to OpenStreetMap.

## What it cannot tell you

- **Whether a passing outline is truly right.** There is no surveyed truth to compare with. A pass at 50% finds gross errors, not wall positions.
- **What changed after July 2018.** The scan is older than the outlines, and the 2026 photo is only for looking.
- **Whether county heights are independent.** They agree with the scan (middle gap 0.3 m), but the county does not say how it measured. They could come from similar laser data.
- **What a house is made of.** Roof material, vents, siding, windows, decks and fences are missing. So are plant types and wind at the house. Because of that, no home here is called ready to simulate.
- **Branches over a roof.** A tree must start at least 1 m outside an outline to be counted.
- **Dead plants.** Green cover counts living plants only. Dry grass and mulch are missed.
- **Which data Stand uses.** Unknown. This shows problems in public data, not in theirs.

Homes near the edge of the sample may have neighbors that are not in it. The page marks those values as estimates.
