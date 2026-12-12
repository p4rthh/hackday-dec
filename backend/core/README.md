# backend/core

Owner: @p4rthh. Scope: STAC fetch, composites, change engine, honesty gate.

| Module | What it gives you |
|---|---|
| `stac.py` | `fetch_composite(aoi, (start, end))`: median cloud-masked Sentinel-2 L2A at 10 m (B02, B03, B04, B08, B11). `fetch_dem(aoi)`: Copernicus GLO-30 at 30 m. Both take a lon/lat shapely geometry, need no key and cache under `cache/` (`GEOAUDIT_CACHE` overrides). |
| `indices.py` | NDVI, NDBI, MNDWI, brightness, deltas, area in hectares, UTM zone. |
| `gate.py` | `check(...)` returns the contract's `GateResult`. A check appears only when its input is known. |
| `types.py` | `Grid`, `Composite`, `Dem`. |

Limits the gate applies: feature narrower than 20 m, more than 30% of the area with no clear view,
newest image less than 60 days after the claimed completion (older than the claim: cannot tell),
and a DEM coarser than the question needs.
