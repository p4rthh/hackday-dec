# Design system

A survey office's evidence table: dark room, paper records, a cut block of real terrain under one light.

## Layout rules

- Text sits on solid ink or on paper. Never on imagery or on the 3D stage.
- One visual subject per viewport. At most one 3D scene renders at a time.
- Story: copy column (40%) beside a framed stage; captions sit under the frame. Phones: stage on top, copy below.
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
| `--signal` | `#d9573b` | discrepancies only |
| `--water` | `#6f8fa6` | water (`#8fb0c8` for thin drainage lines on sand) |
| `--sand` | `#b3a283` | land |

"Verified" is paper weight, a serif with a rule under it and a small drawn check. There is no success green.
Satellite imagery is colour-muted for display only (saturation 0.5, warm), and the caption says so.

## Type

- Newsreader (optical size axis): headlines, verdicts, sheet titles. Tracking -0.018em.
- Geist: interface and body.
- Geist Mono, tabular: every measured number, tool names, dates.

## Motion

- Curves: `--ease-out` `cubic-bezier(.23,1,.32,1)`, `--ease-in-out` `(.77,0,.175,1)`, `--ease-drawer` `(.32,.72,0,1)`.
- Scroll is the timeline. The 3D scene damps toward the scroll position, so reversing is always continuous.
- One entrance per beat: the column settles together, the heading first. Press feedback is `scale(.97)`, 160 ms.
- DOM motion uses `transform` and `opacity` only (the drain sketch draws its line with a dash offset).
- `prefers-reduced-motion`: one fixed camera shot per beat, no travel; CSS keeps opacity and colour only.

## Terrain

Copernicus GLO-30, smoothed for display; vertical exaggeration is always stated in the caption
(road ×7, lake ×9). Rebuild the data with `python web/scripts/build-data.py`.
