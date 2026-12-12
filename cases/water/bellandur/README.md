# Bellandur Lake satellite comparison

This case compares Sentinel-2 L2A cloud-masked composites from January–February
2021 and February–March 2024. The OSM boundary is relation
[19751547](https://www.openstreetmap.org/relation/19751547). Historic water is
the JRC Global Surface Water maximum extent from 1984–2020, limited to a 300 m
buffer around the mapped lake. The imagery and JRC data come from
[Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/).
IISc describes encroachment and land-use change around Bellandur in its
[rejuvenation blueprint](https://wgbis.ces.iisc.ac.in/energy/water/paper/ETR116/sec5.html).

Blue in `overlay.png` is MNDWI-positive water in the later image; orange is
an NDBI increase that may indicate built-up or bare ground. Grey is historic
water extent. The two dates do not establish restoration, desilting, or
encroachment. Spectral thresholds are not independently validated, the
buffer can include other water, and the two dates may differ seasonally.
Only pixels observed clearly on both dates contribute to the measurements.
The DEM full-tank boundary is omitted because the preceding spike failed its
boundary-quality check.
