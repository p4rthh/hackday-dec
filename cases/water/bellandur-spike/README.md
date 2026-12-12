# Bellandur Lake terrain spike

The 12 December 2026 run uses the OpenStreetMap lake outline (relation
[19751547](https://www.openstreetmap.org/relation/19751547)) and Copernicus
GLO-30 DEM from Microsoft Planetary Computer. IISc documents encroachment
and land-use changes around Bellandur in its [rejuvenation blueprint](https://wgbis.ces.iisc.ac.in/energy/water/paper/ETR116/sec5.html).

Run from the repository root with the project dependencies and matplotlib:

```
python -m backend.water.spike backend/water/bellandur-outline.geojson cache/water-spike
```

The median DEM elevation within 45 m of the mapped lake boundary is 873.9 m.
This is a provisional terrain contour, not a surveyed full tank level. The
red contour follows parts of the cyan OSM outline but also extends outside the
basin. The blue network is based on a 100-cell accumulation threshold; its
connectivity to the lake has not been independently verified. These results
do not meet the spike's visual acceptance criteria, so the contour is no-go
for use as a full-tank boundary without further validation.

On the test machine a cached rerun took 11.9 seconds end to end, including
Python startup. The initial run exceeded 60 seconds including imports and
first-time compilation; the script's internal timer reported 15.1 seconds
after imports. Network conditions and cache state affect timings.
