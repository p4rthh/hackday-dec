# Design system

A light map you can fly over, in the manner of Apple Maps: white ground, grey roads, blue water, soft
shadows, one warm colour for what does not add up.

## Layout rules

- Story: one full-screen map, no columns or frames. Each beat has an empty `[data-slot]` region that the camera
  composes its subject into (`scene/camera.ts`), and copy sits on white cards in the space left over, moving
  from corner to corner between beats. Phones: heading, subject, cards, stacked.
- Headlines sit straight on the map over a soft pool of white. Everything else sits on a card.
- Satellite images keep crisp edges, never a fade. While one is visible the camera looks straight down, on
  both pages: tilted, a rectangle reads as a wedge.
- Desk: the map fills the screen; a 384 px panel floats on it; dates float along the bottom. Phones: map first.
- One map subject per viewport. No eyebrows above headings, no card grids, no glass, gradient text or emoji.

- Claim Hunter: a scan is a list, not a map. The story's last beat fades the map back for it; on the desk it
  is the second tab of the panel. Rejected claims stay, struck through, with the rule that rejected them.
  Until the service answers, both show invented articles and say so (`data/hunter/scan.json`).

## Colour (`app/globals.css`, `lib/basemap.ts`)

| Token | Value | Use |
|---|---|---|
| `--bg` / `--wash` | `#ffffff` / `#f2f4f7` | page, cards / inputs, footer |
| `--text` / `--muted` | `#16202e` / `#576375` | type |
| `--line` / `--line-strong` | `#e5e8ed` / `#cbd1da` | hairlines |
| `--accent` | `#0a6cdf` | actions, measured road, lake outline, drain, "Verified" |
| `--signal` | `#d24b28` (`#e8603c` on the map) | discrepancies, failed checks, unverified, the pin |
| `--water` | `#2f8fd8` | water in data; basemap water is `#a6d4f5` |

Basemap: OpenFreeMap Positron repainted (land `#f3f4f2`, roads grey `#c6ccd6`, buildings raised in 3D),
with boundary lines removed. Nothing neon, nothing green-dominant. Satellite imagery is shown in its own colours.

## Type

- Geist, semibold and tight: headlines and interface.
- Newsreader: documents only (the printed claim, the dossier and RTI pages).
- Geist Mono, tabular: every measured number, tool names, dates.

## Motion

- Curves: `--ease-out` `cubic-bezier(.23,1,.32,1)`, `--ease-in-out` `(.77,0,.175,1)`, `--ease-drawer` `(.32,.72,0,1)`.
- Scroll is the timeline: one damped number drives the camera, so reversing is always continuous. A move
  keeps its destination steady and never zooms out to come back in: distant places (dossier to lake, and
  between desk sites) cut behind a short fade.
- The story reads nothing from outside: style, tiles, fonts, sprite and imagery are bundled in
  `public/map/v1` (`node scripts/bundle-map.mjs` with the dev server up), cached as immutable and preloaded
  on arrival, first beats first. The camera rests on the hero until those are in. Change the camera path or an
  image and rerun it; a changed file needs a new name or a new version folder.
- Scrolling only writes transforms and opacity, once per frame. A jump to somewhere not yet drawn keeps the
  last complete frame up (`components/story/scene/hold.ts`). `?perf` shows frame rate and long tasks.
- One entrance per beat: headline words rise in turn, then each card arrives from its own edge. Exits are quick
  and together. Between beats there is no copy while the camera travels.
- `prefers-reduced-motion`: one fixed shot per beat, no flights; CSS keeps opacity and colour only.

## Data

`python web/scripts/build-data.py` copies the cached cases into `web/`. Nothing is smoothed or invented;
the built-up figure for Bellandur is always labelled unverified, and the C103 profile is labelled as the
ground above the drain.
