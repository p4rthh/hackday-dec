# backend/roads

Owner: @p4rthh. Scope: corridor change and gradient profile.

```
POST /roads/audit   {"centreline": <GeoJSON LineString>, "before": [start, end], "after": [start, end],
                     "claimed_km"?, "claim_date"?, "half_width_m"? (15), "road_width_m"?}
GET  /roads/cases   cached results, no network
GET  /roads/files/{cases|audits}/{id}/{name}
```

Both return `{aoi, change, terrain, gate, detail}`; the first four are contract objects.
`detail` holds the per-segment status, scenes used, image corners (for a map overlay),
grade profile, timings and `reliability_note`.

Python: `from backend.roads.audit import audit_road`. Rebuild the cached cases with
`python -m backend.roads.cases`.

## How to read a result

Segment status (100 m each): `changed` (new paved-like or cleared surface), `unchanged`
(vegetation growing before **and** after: the only thing reported as a gap), `inconclusive`
(neither) and `no_data` (no clear view). The pixel thresholds are documented in `corridor.py`.

- Compare the same green-crop season. In north India that is January to mid-March; after the
  harvest, bare fields look like pavement.
- Ground already bare before (for example, widening onto an existing shoulder) comes out
  `inconclusive`, never "not built".
- The gate caps the verdict at "Cannot tell from space" when control strips beside the road
  change too, or when more than half the line is inconclusive or unseen. In those cases the gate's
  checks can all read as passed; `detail.reliability_note` says why.
- Grades come from a 2011-2015 elevation model, so they describe the ground along the route,
  not the finished road.
