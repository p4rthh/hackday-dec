# GeoAudit QA Report (Windows Chrome Real GPU)

- **Target:** `https://geoaudit-cyan.vercel.app` (verified against PR #34 offline map bundle + `?perf` meter + recorded Hardoi scan)
- **Browser / GPU:** Windows Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`) via Playwright, `ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- **Viewports:** `1440x900` (desktop) and `390x844` (mobile)
- **Automated smoke script:** [`e2e/demo.spec.ts`](../e2e/demo.spec.ts) (machine-readable output in [`docs/QA/report.json`](QA/report.json))

## How to run

```powershell
$env:NODE_PATH = "<path-to-node_modules-containing-playwright>"
node e2e/demo.spec.ts
```

## Summary

- **Console errors:** `0` across both viewports (`/` and `/audit`).
- **Uncaught page errors:** `0` across both viewports.
- **HTTP >= 400 responses:** `0` across both viewports.
- **Blank canvases / broken images:** `0` (`blankCanvas: false`, `incompleteImages: 0` on all 9 story beats in both viewports).
- **All 3 cached cases on `/audit`:** Verified verdicts, interactive map swipe sliders (`Ganga Expressway, Hardoi` and `Bellandur Lake, Bengaluru`), and non-empty `%PDF` dossier + RTI draft downloads.
- **Hunt tab (`Hardoi`):** Replays the recorded 12 December 2026 Hardoi scan with `6` checkable watchlist items (Vercel currently runs static replay mode with `NEXT_PUBLIC_GEOAUDIT_API` unset; backend live service is hosted separately at `https://geoaudit-api.onrender.com`).

## Story Scroll Performance (`/?perf`)

Measured across all 9 `[data-beat-track]` beats using a 650 ms eased programmatic scroll per beat plus the built-in `PerfMeter` (`/?perf`):

### Desktop (`1440x900`)

| Beat | Avg FPS | Min FPS | Max frame (ms) | Frames >33 ms / >50 ms | `PerfMeter` reading (`?perf`) |
|---|---:|---:|---:|---:|---|
| `hero` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 6 · caching` |
| `claim` | 39.1 | 4.3 | 233.2 | 2 / 1 | `52 fps · worst 67 ms · long tasks 9 · caching` |
| `compare` | 58.5 | 29.9 | 33.4 | 1 / 0 | `60 fps · worst 17 ms · long tasks 9 · caching` |
| `audit` | 52.7 | 10.0 | 100.0 | 1 / 1 | `60 fps · worst 17 ms · long tasks 10 · caching` |
| `verdict` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 10 · caching` |
| `dossier` | 60.0 | 59.5 | 16.8 | 0 / 0 | `54 fps · worst 67 ms · long tasks 10 · caching` |
| `water` | 58.5 | 29.9 | 33.4 | 1 / 0 | `60 fps · worst 17 ms · long tasks 10 · caching` |
| `drain` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 10 · caching` |
| `hunt` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 10 · caching` |

### Mobile (`390x844`)

| Beat | Avg FPS | Min FPS | Max frame (ms) | Frames >33 ms / >50 ms | `PerfMeter` reading (`?perf`) |
|---|---:|---:|---:|---:|---|
| `hero` | 60.0 | 59.2 | 16.9 | 0 / 0 | `60 fps · worst 17 ms · long tasks 2 · cached` |
| `claim` | 44.4 | 4.6 | 216.6 | 1 / 1 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `compare` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `audit` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `verdict` | 60.0 | 59.5 | 16.8 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `dossier` | 60.0 | 59.2 | 16.9 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `water` | 60.0 | 58.5 | 17.1 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `drain` | 60.0 | 58.8 | 17.0 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |
| `hunt` | 60.0 | 59.2 | 16.9 | 0 / 0 | `60 fps · worst 17 ms · long tasks 3 · cached` |

### Observed perf / UX notes

1. **Single-frame stall at `claim` beat (`hero -> claim` transition):** Both viewports hold 60 fps across almost the entire scroll, except a single frame spike on entering `claim` (`233.2 ms` on desktop while `caching`, `216.6 ms` on mobile even when `cached`), and one `100.0 ms` frame on `audit` at `1440x900` (`0` slow frames at `390x844` once `cached`).
2. **Pre-PR #34 vs post-PR #34:** In an earlier manual Chrome check before PR #34, a fast scroll briefly left the `claim` map scene blank before loading; after PR #34 (`data-story="cached"` offline map bundle), `blankCanvas` was `false` and `incompleteImages` was `0` on every beat.
3. **Verdict count-up settling:** The `Count` animation on `/` (`verdict` beat) takes ~0.8–0.9 s to reach `5.0`, `12.89`, `1.14` after entering the beat (before settling, intermediate values like `4.9` / `12.73` / `1.13` appear mid-animation).
4. **Mobile `/audit` verdict scroll:** On `390x844`, `.map-pane` sits at the top and `.rail` below; when a case finishes, `VerdictPanel` calls `scrollIntoView`, scrolling the map pane off the top of the viewport so users must scroll back up to drag the swipe handle.

## `/audit` Functional Verification

| Case / Flow | Expected Verdict | Desktop (`1440x900`) | Mobile (`390x844`) | PDF size (`%PDF`) | RTI size |
|---|---|---|---|---:|---:|
| Ganga Expressway, Hardoi | `Verified` (`0.85`) | Pass, swipe `56 -> 60` | Pass, swipe `56 -> 71` | 1,734,220 B | 1,662 B |
| Bellandur Lake, Bengaluru | `Cannot tell from space` (`0.2`) | Pass, swipe `60 -> 64` | Pass, swipe `71 -> 87` | 1,221,418 B | 1,507 B |
| C103 drain, Bengaluru | `Cannot tell from space` (`0.2`) | Pass (no swipe; profile rendered) | Pass (no swipe; profile rendered) | 2,834 B | 1,488 B |
| Hunt tab (`Hardoi`) | Recorded replay | Pass, `6` watchlist items | Pass, `6` watchlist items | — | — |

## Screenshots (`docs/QA/`)

- Desktop (`1440x900`):
  - `home-desktop-hero.png`, `home-desktop-compare.png`, `home-desktop-verdict.png`, `home-desktop-water.png`, `home-desktop-hunt.png`, `home-desktop-closing.png`
  - `audit-desktop-road.png`, `audit-desktop-lake.png`, `audit-desktop-drain.png`, `audit-desktop-hunt.png`
- Mobile (`390x844`):
  - `home-mobile-hero.png`, `home-mobile-compare.png`, `home-mobile-verdict.png`, `home-mobile-water.png`, `home-mobile-hunt.png`, `home-mobile-closing.png`
  - `audit-mobile-road.png`, `audit-mobile-lake.png`, `audit-mobile-drain.png`, `audit-mobile-hunt.png`
