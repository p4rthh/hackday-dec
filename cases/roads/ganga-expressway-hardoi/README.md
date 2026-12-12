# Ganga Expressway, 5 km sample near Hardoi (Uttar Pradesh)

A 5 km sample of the 594 km Meerut-Prayagraj expressway, chosen to test the engine on a
road whose construction is well documented. It says nothing about the other 589 km.

## Claim audited

The Chief Minister directed in October 2025 that the expressway be completed by
December 2025 ([Swarajya, 30 Oct 2025](https://swarajyamag.com/news-brief/yogi-adityanath-sets-december-2025-deadline-for-completion-of-ganga-expressway-construction)).
It was inaugurated on 29 April 2026
([News On AIR](https://newsonair.gov.in/pm-modi-inaugurates-594-km-long-ganga-expressway-connecting-meerut-to-prayagraj/)).

## What the images show

New paved-like surface appears along **5.0 of 5.0 km** (12.9 ha inside a 30 m corridor).
Control strips 250 m either side pass the same test on 3% of segments.

| | Dates | Sentinel-2 L2A scenes (tile 44RMQ) |
|---|---|---|
| Before | 2021-02-15 to 2021-03-02 | 3, median composite |
| After | 2026-02-14 to 2026-03-06 | 3, median composite |

Gradient of the ground along the route: at most 1.1%, on average 0.3%.

This does not show that the road was finished, open or built to specification on any date.
At 10 m, asphalt, concrete and bare compacted earth look alike.

## The season matters

The same stretch with other date pairs (same code, 12 Dec 2026):

| Before / after | New surface | Verdict the gate allows |
|---|---|---|
| Jan-Mar 2021 / Jan-Mar 2026 (this case) | 5.0 km | Verified |
| Feb-Mar 2021 / mid-Mar 2026 | 5.0 km | Cannot tell (harvest starting, controls pass on 27%) |
| Sep-Oct 2021 / Sep-Oct 2026 | 0.5 km, 4.3 km inconclusive | Cannot tell (fields harvested, grassed verges) |
| Oct-Nov 2021 / Oct-Nov 2026 | 1.6 km, 3.1 km inconclusive | Cannot tell (harvest) |

The September and October-November rows are on a road that is plainly visible in the
imagery, so those short lengths are failures of the method, which is why the verdict is withheld.

## Files

`before.png`, `after.png`, `overlay.png`, `segments.geojson`, `centreline.geojson`,
`claim.json` (contract `Claim`), `result.json` (contract `AOI`, `ChangeResult`,
`TerrainResult`, `GateResult` plus `detail`).

Rebuild: `python -m backend.roads.cases ganga-expressway-hardoi` (about 85 s cold).

## Sources

- Imagery: Copernicus Sentinel-2 data (2021, 2026), via Microsoft Planetary Computer.
- Elevation: Copernicus DEM GLO-30, via Microsoft Planetary Computer.
- Centreline: OpenStreetMap way 1282502212 (one carriageway), km 5 to 10, © OpenStreetMap contributors (ODbL).
