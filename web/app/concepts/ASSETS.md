# GeoAudit Concept Assets (`web/public/concepts/` & Vector SVGs)

All raster textures were generated via the Antigravity `image-generator` subagent (`generate_image`, powered by Nano Banana; exact internal model version string is not exposed by the tool output), visually inspected via `read_file`, and converted from `.jpg` artifacts to optimized `.png` assets under `web/public/concepts/<a|b|c>/`. All icons, logos, corridor diagrams, and map silhouettes were hand-authored as React SVG components in `web/app/concepts/_components/VectorIcons.tsx`.

---

## Raster Assets

### Concept A (`web/public/concepts/a/`)
1. **`web/public/concepts/a/earth-india-orbit.png`** *(1344×756)*
   - **Prompt:** Equirectangular / centered Earth-from-space orbital satellite plate focused on the Indian subcontinent at twilight/terminator light. Deep space black oceans (#05070B), subtle amber city light clusters across India (Bengaluru, Mumbai, Delhi), crisp sunlit edge along the Western Ghats and Himalayas with delicate cyan atmospheric rim glow. Clean photorealistic Earth observation look, NO text, NO labels, NO grid lines, NO borders.
2. **`web/public/concepts/a/cloud-layer.png`** *(1024×1024)*
   - **Prompt:** Top-down atmospheric wispy white monsoon cumulus and cirrus cloud formations isolated against a pure pitch-black (#000000) background so it blends cleanly via additive/screen blending in a Three.js 3D atmosphere shader. Crisp fine cloud edges, natural meteorological swirl patterns, NO text, NO borders, NO sun flare.
3. **`web/public/concepts/a/sat-before-road.png`** *(1024×1024)*
   - **Prompt:** Strictly orthographic top-down (nadir 90-degree) Sentinel-2 10m-resolution natural-color satellite photograph of rural Karnataka India farmland (patchwork of dry red-brown soil plots, muted olive fields, small scrub trees) with a narrow, faded unpaved tan/red dirt track running diagonally from bottom-left corner to top-right corner. Realistic Earth observation satellite imagery, slightly gritty 10m spatial detail, NO text, NO labels, NO compass, NO borders, NO perspective tilt.
4. **`web/public/concepts/a/sat-after-road.png`** *(1024×1024)*
   - **Prompt:** Strictly orthographic top-down (nadir 90-degree) Sentinel-2 10m-resolution natural-color satellite photograph matching rural Karnataka farmland (patchwork of dry red-brown soil, muted green fields, scrub), with a diagonal corridor running bottom-left to top-right where ONLY the bottom-left 26% of the track is freshly paved dark-charcoal asphalt highway with clean bright road edges, and the remaining 74% going toward top-right abruptly stops and remains an unpaved narrow dusty red-brown dirt track. Realistic Earth observation satellite imagery, NO text, NO labels, NO overlays, NO borders, NO perspective tilt.
5. **`web/public/concepts/a/terrain-heightmap.png`** *(1024×1024)*
   - **Prompt:** Pure 2D top-down grayscale elevation heightmap (DEM texture) for 3D terrain mesh displacement in Three.js. Smooth gradients from dark charcoal (#111111) river valleys and drainage basins to bright off-white (#EEEEEE) rolling Deccan plateau ridges, featuring a natural diagonal saddle valley running bottom-left to top-right. Smooth continuous shading (no contour lines, no shaded 3D side relief, no text, no borders).

### Concept B (`web/public/concepts/b/`)
1. **`web/public/concepts/b/india-relief-vellum.png`** *(1024×1024)*
   - **Prompt:** Top-down architectural museum-grade plaster and warm ivory vellum (#F3EFE6) physical 3D relief map centered on the Indian subcontinent, softly lit from upper-left so the Himalayas, Western Ghats, and Deccan Plateau cast delicate crisp terrain shadows. Muted slate-teal ocean bathymetry, subtle fine mineral paper grain, scholarly cartographic art object aesthetic. NO text, NO city labels, NO border frame.
2. **`web/public/concepts/b/sat-before-lake.png`** *(1024×1024)*
   - **Prompt:** Strictly orthographic top-down (nadir 90-degree) Sentinel-2 natural-color satellite image of a peri-urban Indian lake tank basin in warm daylight: deep teal-green standing water filling the rounded earthen bund shoreline, surrounded by dry tan fields and faint rural roads. Realistic Earth observation photography, NO text, NO borders, NO labels.
3. **`web/public/concepts/b/sat-after-lake.png`** *(1024×1024)*
   - **Prompt:** Strictly orthographic top-down (nadir 90-degree) Sentinel-2 natural-color satellite image of a shrunken, encroached peri-urban Indian lake basin matching the rural surroundings: water extent has shrunk inward to the south, while 14 small crisp rectangular gray/white concrete building roofs and cleared sandy construction plots sit inside the dry northern shoreline bed. Realistic Earth observation photography, NO text, NO borders, NO labels.
4. **`web/public/concepts/b/vellum-paper.png`** *(1024×1024)*
   - **Prompt:** Seamless, subtle warm archival cotton survey paper texture (#F3EFE6 cream ivory tone) with extremely delicate organic paper fibers and ultra-faint natural rag grain under completely flat, even studio illumination. No shadows, no folds, no vignette, no text.

### Concept C (`web/public/concepts/c/`)
1. **`web/public/concepts/c/spectral-falsecolor.png`** *(1024×1024)*
   - **Prompt:** Strictly orthographic top-down (nadir 90-degree) Sentinel-2 false-color multispectral infrared composite of an Indian rural highway corridor and adjacent reservoir basin: healthy vegetation rendered in glowing electric acid-lime and emerald, water rendered deep obsidian-cyan, bare soil deep charcoal-slate, and freshly paved concrete/asphalt highway segments glowing crisp high-contrast white-gold. Crisp 10m satellite pixel aesthetic, NO text, NO borders, NO labels.
2. **`web/public/concepts/c/radar-heightmap.png`** *(1024×1024)*
   - **Prompt:** Pure 2D top-down grayscale elevation heightmap (DEM texture) for 3D terrain mesh displacement in Three.js, depicting a dramatic watershed canyon and branching dendritic drainage valleys flanked by steep terraced ridges. Smooth continuous grayscale shading from black (#090909) canyon channels to bright white (#F5F5F5) ridge crests, NO contour lines, NO 3D shaded perspective, NO text, NO borders.

---

## Hand-Written Vector SVG Assets (`web/app/concepts/_components/VectorIcons.tsx`)
- `GeoAuditReticleLogo`: 1.5px dual-ring orbital crosshair & diagonal pass trajectory mark.
- `SatellitePassIcon`: Sentinel orbital swath & telemetry frame glyph.
- `SpectralLayerIcon`: Stacked multispectral band layers glyph.
- `CorridorVectorIcon`: Solid paved vs dashed unbuilt corridor comparison glyph.
- `DemContourIcon`: Dual contour isolines & elevation datum marker.
- `HonestyGateShieldIcon`: Deterministic verification shield emblem.
- `RtiDocumentIcon`: Folded RTI Section 6(1) legal document glyph.
- `SwipeCaliperGlyph`: Caliper hairline drag indicator for `BeforeAfterCompare`.
- `IndiaVectorOutline`: Hand-plotted minimal vector perimeter of India with target beacon.
- `CorridorSplitDiagram`: Dynamic chainage split vector showing built vs unpaved gap fraction.
