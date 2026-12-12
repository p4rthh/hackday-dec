# Design system

A survey office's evidence table: dark room, paper records, a cut block of real terrain under one light.

## Layout rules

- Story: one full-screen scene, no columns or frames. Each beat has an empty `[data-slot]` region that the
  camera composes the subject into (`scene/frame.ts`), and its copy sits in the space left over, moving
  from corner to corner between beats. Phones: heading, subject, details, stacked.
- A slight overlap at the edge of the model is fine; the copy must stay readable. Each copy block carries a
  soft pool of ink behind it.
- One visual subject per viewport. At most one 3D scene renders at a time.
- Desk: 384 px rail beside the map; dates and legend in a bar under the map.
- No eyebrows above headings, no card grids, no glass, glow, gradients on text, or emoji.

## Colour (`app/globals.css`)

| Token | Value | Use |
|---|---|---|
| `--ink` | `#0f1115` | page |
| `--graphite` | `#1a1d23` | inputs, hover |
| `--line` / `--line-strong` | `#2a2e36` / `#3b404a` | hairlines |
| `--paper` / `--paper-ink` | `#ede8df` / `#1b1a17` | text, primary button, records, "new surface" |
| `--muted` | `#9aa0a6` | secondary text |
| `--signal` | `#d9573b` | discrepancies |
| `--signal-lit` (story) | `#e8684a` | accent: second headline line, primary button, handles, marker |
| `--water` | `#6f8fa6` | water (`#8fb0c8` for thin drainage lines on sand) |
| `--sand` | `#b3a283` | land |

The story adds a dusk behind the scene (sea blue overhead, ember along the low edge), a haze round the
globe, deep blue ocean and warm sand land. No neon, nothing green-dominant.

"Verified" is paper weight, a serif with a rule under it and a small drawn check. There is no success green.
Satellite imagery on the 3D block is colour-adjusted for display (greens pulled toward umber), and the
caption says so. The audit desk map and the dossier use their own treatment.

## Type

- Newsreader (optical size axis): headlines, verdicts, sheet titles. Tracking -0.018em.
- Geist: interface and body.
- Geist Mono, tabular: every measured number, tool names, dates.

## Motion

- Curves: `--ease-out` `cubic-bezier(.23,1,.32,1)`, `--ease-in-out` `(.77,0,.175,1)`, `--ease-drawer` `(.32,.72,0,1)`.
- Scroll is the timeline. The 3D scene damps toward the scroll position, so reversing is always continuous.
- One entrance per beat: headline words rise in turn, then each copy block arrives from its own edge. Exits
  are quick and together. Between beats there is no copy while the camera travels. Press feedback is
  `scale(.97)`, 160 ms.
- DOM motion uses `transform` and `opacity` only (the drain sketch draws its line with a dash offset).
- `prefers-reduced-motion`: one fixed camera shot per beat, no travel; CSS keeps opacity and colour only.

## Terrain

Copernicus GLO-30, smoothed for display; vertical exaggeration is always stated in the caption
(road ×7, lake ×9). Rebuild the data with `python web/scripts/build-data.py`.
