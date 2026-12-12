# GeoAudit — Hackathon Submission

## Project Name
**GeoAudit**

## Tagline
The government says it built it. Space says otherwise.

## Live Links
- **Live Site:** [https://geoaudit-cyan.vercel.app](https://geoaudit-cyan.vercel.app) (`/` map walkthrough, `/audit` working desk & Claim Hunter)
- **Live API:** [https://geoaudit-api.onrender.com](https://geoaudit-api.onrender.com) (Render free tier — sleeps when idle; the site falls back seamlessly to recorded runs whenever the API is sleeping, offline, or at quota)

---

## Project Description

GeoAudit audits Indian public-works claims against satellite imagery and terrain before drafting a Right to Information (RTI Act, 2005) application, inside a **light Apple-Maps-style interface** (Next.js 16 + MapLibre GL JS over a repainted OpenFreeMap Positron basemap with a bundled offline globe and vector tiles).

Users can either paste a single claim about a road, lake restoration, desilting project, check dam, or drain, or launch **Claim Hunter** on a district (e.g., `Hardoi`). Claim Hunter follows a strict **code-first, LLM-last** pipeline ([`backend/hunter/README.md`](../backend/hunter/README.md)): deterministic GDELT DOC 2.0 and Google News RSS discovery, SSRF-guarded HTTPS fetching (`https://` only, max `25` articles, `10 s` timeout, `200 KB` page limit, `text/html` only, private/loopback/link-local/reserved IPs blocked, max `2` redirects), HTML/Unicode stripping (`8,000`-char cap), and rule-based pre-filtering before a tool-free Gemini structured extraction inside `<UNTRUSTED_ARTICLE_DATA>` tags. Verbatim Python post-validation drops any ungrounded claim or prompt-injection attempt (`rejected:<rule>`), scores satellite checkability (`width >= 20 m`, `>= 60` days old, after `2017`, OSM geometry), and queues only structured `Claim` objects (never raw article text) into the auditor. An independent red-team suite ([`backend/tests/test_hunter_injection.py`](../backend/tests/test_hunter_injection.py), [`cases/hunter/adversarial/articles.json`](../cases/hunter/adversarial/articles.json)) tests **13 adversarial and boundary cases**—all **13 pass**.

A Gemini function-calling auditor streams every tool call live over Server-Sent Events—locating OpenStreetMap geometry, fetching Sentinel-2 L2A (10 m) before/after composites and Copernicus GLO-30 (30 m) elevation via Microsoft Planetary Computer, and running deterministic NumPy/Rasterio/Shapely checks (`pysheds` was used only in the offline `backend/water/spike.py` terrain spike). **Code alone decides the verdict** and enforces an honesty gate (`feature_width >= 20 m`, `cloud_cover <= 30%`, `recency >= 60 days`, `250 m` seasonal controls, `dem_resolution`) plus a sentence-by-sentence numbers and anti-accusation filter. Live deployments are protected by in-memory per-visitor token buckets (`3` audits/hr, `2` scans/hr, `6` claim parses/hr, `1` concurrent run/IP), a `40` run/day global cap, `90 s` run timeouts, India-only AOI bounds, and automatic replay fallback (the web app runs a `2.5 s` `/health` check via `checkService()`, replays cached cases by default, and exposes a **`Run live with Gemini`** button whenever `live: true`).

- **Road case (`cases/roads/ganga-expressway-hardoi/`):** On a `5.0 km` Ganga Expressway sample near Hardoi, GeoAudit measures **5.0 of 5.0 km** new paved-like surface (`12.89 ha` changed inside `14.99 ha` corridor, steepest ground gradient `1.14%`, `3%` control segments) → **Verified (`confidence 0.85`)**.
- **Water cases (`cases/water/bellandur/`, `cases/water/c103-drain/`):** On **Bellandur Lake, Bengaluru**, Sentinel-2 snapshots show `128.29 ha` open water (`2022-10-25`) and `6.56 ha` (`2026-11-23`) against `222.04 ha` JRC historic maximum extent (`1984–2020`), `9.45 ha` NDBI built-up increase (**explicitly an unverified proxy**), and Copernicus GLO-30 elevation **`860.13–906.44 m`** (`2.53°` mean slope) → **`Cannot tell from space`** (`confidence 0.2`, as two snapshots cannot establish or rule out restoration/desilting). On Bengaluru's **`490.4 m` C103 drain** (`875.00–877.85 m` surface DEM), GeoAudit returns **`Cannot tell from space`** because part of the drain is a tunnel (`buried: true`) and a `30 m` surface DEM cannot see inside a buried drain; check-dam claims (no measurement tool yet) likewise return **`Cannot tell from space`**.

---

## How Gemini Is Used

All Gemini calls go through [`backend/agent/llm.py`](../backend/agent/llm.py) (`google-genai`, cached on disk under `cache/gemini/` by input hash, default `gemini-3.5-flash-lite` via [`backend/agent/config.py`](../backend/agent/config.py); `gemini-3.8-flash` used for recorded runs):

| Gemini Feature | Implementation Files | Role & Deterministic Guard |
|---|---|---|
| **Structured claim extraction** | [`backend/agent/claims.py`](../backend/agent/claims.py) (`extract_claim`, `Extracted`), [`backend/agent/llm.py`](../backend/agent/llm.py) (`Gemini.structured`) | Parses pasted text (up to `300` chars) at `temperature=0` into typed `Claim`; Python cross-checks every extracted number and year against raw input. Optional Google Search grounding (`find_sources`, `types.Tool(google_search=types.GoogleSearch())`) cites only `grounding_chunks` and falls back cleanly on `429`. |
| **Function-calling auditor** | [`backend/agent/auditor.py`](../backend/agent/auditor.py) (`Run.agent_loop`), [`backend/agent/registry.py`](../backend/agent/registry.py), [`backend/agent/tools.py`](../backend/agent/tools.py), [`backend/water/tools.py`](../backend/water/tools.py) | Manual multi-turn function calling (`MAX_TURNS = 8`, thought signatures preserved) over claim-filtered tools (`find_claim_sources`, `get_geometry`, `fetch_imagery`, `road_corridor`, `lake_audit`, `flow_check`, `terrain_profile`), with deterministic `PLAN[claim.type]` fallback. |
| **Multimodal image reading & prose** | [`backend/agent/narrative.py`](../backend/agent/narrative.py) (`look`, `write`), [`backend/agent/numbers.py`](../backend/agent/numbers.py) (`check_narrative`) | `look()` reads up to 3 PNGs (`before`, `after`, `overlay`) and emits up to 5 `[ymin, xmin, ymax, xmax]` `box_2d` observations labelled *"Visual reading by Gemini, not a measurement."* `write()` drafts 4–6 neutral sentences; `numbers.py` strips any sentence with ungrounded figures or accusatory wording. |
| **Claim Hunter extraction** | [`backend/hunter/extract.py`](../backend/hunter/extract.py) (`CandidateClaimList`), [`backend/hunter/clean.py`](../backend/hunter/clean.py), [`backend/hunter/prefilter.py`](../backend/hunter/prefilter.py) | Tool-free `temperature=0` structured extraction inside `<UNTRUSTED_ARTICLE_DATA>` delimiters; verbatim Python post-validation rejects ungrounded quantities/places/dates and injection directives. |
| **Live quota guards & replay fallback** | [`backend/core/quota.py`](../backend/core/quota.py), [`backend/core/stream.py`](../backend/core/stream.py), [`backend/agent/router.py`](../backend/agent/router.py), [`backend/hunter/router.py`](../backend/hunter/router.py) | `GEOAUDIT_LIVE=1` enforces per-IP hourly buckets (`3` audits, `2` scans, `6` claim parses), `1` concurrent run/IP, `40`/day global cap, `90 s` run timeout, secret redaction, and automatic replay fallback (`cases/*/*/recording.json`, `cases/hunter/hardoi/recording.json`). |

---

## Tech List

- **Gemini & AI:** `google-genai` (`gemini-3.5-flash-lite` default, `gemini-3.8-flash` demo recordings), structured JSON output, manual function calling (`MAX_TURNS = 8`), multimodal `box_2d` visual reading, Google Search grounding, disk hash cache (`cache/gemini/`), per-IP/daily quota guards, and offline replay (`GEOAUDIT_DEMO=1`).
- **Backend & Geospatial:** Python 3.11+, FastAPI, Uvicorn, Pydantic v2, `pystac-client`, `planetary-computer`, `odc-stac`, `rasterio`, `numpy`, `shapely`, `pyproj`, `pysheds` (offline terrain spike in `backend/water/spike.py`), `scikit-image`, `Pillow`, `fpdf2`, `httpx`.
- **Frontend & Mapping:** Next.js 16, React 19, TypeScript, MapLibre GL JS (`^6.22.0`), light repainted OpenFreeMap Positron basemap (`web/public/map/v1/`), Server-Sent Events (`EventSource`).
- **Open Data:** Copernicus Sentinel-2 L2A & Copernicus DEM GLO-30 (Microsoft Planetary Computer), JRC Global Surface Water (1984–2020), OpenStreetMap (Nominatim, Overpass, OpenFreeMap), GDELT DOC 2.0 & Google News RSS.

---

## 2-Minute Demo Video Script & Shot List (`https://geoaudit-cyan.vercel.app`)

> **Target runtime:** `02:00` (120 seconds max).
> **Strict truthfulness:** Every on-screen action runs directly on [https://geoaudit-cyan.vercel.app](https://geoaudit-cyan.vercel.app) and every number comes directly from `cases/roads/ganga-expressway-hardoi/result.json`, `cases/water/bellandur/result.json`, `cases/water/c103-drain/result.json`, and `cases/hunter/hardoi/recording.json`.

### Beat-by-Beat Script (`0:00 – 2:00`)

| Time | Beat | On-Screen Actions (`geoaudit-cyan.vercel.app`) | Narration (Voiceover) |
|---|---|---|---|
| **0:00 – 0:15** | **1. Hero** | Open `https://geoaudit-cyan.vercel.app/` (`docs/screens/1-hero.jpg`). Hold on the light Apple-Maps-style globe centered on Hardoi with headline *"The government says it built it. Space says otherwise."* Click **Follow one audit** (or scroll cleanly) into the **Start with what was said** clipping (`docs/screens/2-claim.jpg`) and wipe the **2 Mar 2021 → 6 Mar 2026** Sentinel-2 compare scrubber across the farmland-to-expressway transformation. | *"Governments announce thousands of kilometres of roads and restored lakes every year. Space sees what actually changed. GeoAudit checks Indian public-works claims against Sentinel-2 satellites, Copernicus terrain, and Gemini—then writes a ready-to-file RTI."* |
| **0:15 – 0:32** | **2. Claim + Audit Log** | Scroll `/` to **Gemini runs the audit. Code does the measuring** (`docs/screens/3-audit-log.jpg`) showing the timed tool trace (`find_claim_sources` → `get_geometry` → `fetch_imagery` → `road_corridor` → `decide_verdict` → `look_at_images` `40.6 s` → `write_narrative` `30.0 s` → `check_numbers`) and the `130.6–135.3 m` ground elevation profile (`1.14%` steepest gradient). Switch to `/audit` and click **Run audit** on the Ganga Expressway case. | *"Paste any notice or press line. A Gemini function-calling agent streams every step over SSE—locating OpenStreetMap way 1282502212, pulling three cloud-free Sentinel-2 scenes each from 2021 and 2026, measuring ΔNDBI and ΔNDVI in deterministic Python, and reading the images multimodally."* |
| **0:32 – 0:50** | **3. Verdict + Swipe** | On `/audit` (`docs/screens/6-audit-desk.jpg`) and `/` Verdict (`docs/screens/4-verdict.jpg`), drag the vertical swipe handle back and forth between `Left 2 Mar 2021` and `Right 6 Mar 2026`. Highlight **Verified (`confidence 0.85`)**: **5.0 of 5.0 km** new surface, **12.89 ha** changed area, **1.14%** steepest gradient, and the three passing honesty-gate checks (`22.5 m` ≥ `20 m`, `0%` ≤ `30%`, `65 days` ≥ `60`). | *"Crucially, Gemini never chooses the verdict and cannot invent a figure. Deterministic code enforces width, cloud, recency, and 250-metre seasonal control checks—returning Verified at 0.85 confidence on this 5 km Hardoi sample while stripping any ungrounded sentence."* |
| **0:50 – 1:06** | **4. Lake (Bellandur)** | Click **Bellandur Lake, Bengaluru** under **Cached cases** on `/audit` (`docs/screens/9-audit-lake.jpg`, plus `/` Water beat `docs/screens/5-lake.jpg`). Drag the swipe handle between `25 Oct 2022` and `23 Nov 2026`. Point to the left rail: **`128.29 ha`** before vs **`6.56 ha`** after inside `222.04 ha` JRC historic extent, **`9.45 ha`** NDBI built-up clearly badged **Unverified**, `860.13–906.44 m` elevation, and **`Cannot tell from space`**. | *"Water gets stricter restraint. At Bellandur Lake, Sentinel-2 measures 128.29 hectares of open water in 2022 versus 6.56 hectares in 2026, plus a 9.45-hectare NDBI built-up signal we explicitly mark unverified. Because two snapshots cannot prove restoration or desilting, GeoAudit withholds a verdict."* |
| **1:06 – 1:20** | **5. Drain (C103)** | Click **C103 drain, Bengaluru** on `/audit` (`docs/screens/10-audit-drain.jpg`, plus `/` Drain beat `docs/screens/7-drain.jpg`). Orbit/view the `490 m` (`490.4 m`) alignment on the 3D-building basemap and point to **`Cannot tell from space`** with the `875.0 to 877.9 m` (`875.00–877.85 m`) ground profile and the failed check: *"The question needs terrain detail of 5 m; the free elevation model is 30 m."* | *"For Bengaluru's 490-metre C103 drain, part of the mapped line runs through a tunnel. Rather than guessing from a 30-metre surface DEM, the honesty gate fails the resolution check and reports Cannot tell from space."* |
| **1:20 – 1:39** | **6. Claim Hunter (Hardoi)** | Scroll `/` to **Don't have a claim? Name a district** (`docs/screens/8-hunt.jpg`), showing **Hardoi · 25 articles found** with rejected claims **visibly struck through** (`ungrounded_place`, `duplicate`, `not_checkable`). Click **Hunt in your district** → `/audit?tab=hunt`, type **`Hardoi`**, and click **Hunt for claims** (`docs/screens/11-audit-hunt.jpg`) to display the ranked Hardoi Watchlist. | *"Don't have a claim? Claim Hunter scans GDELT and Google News under strict SSRF and 200-kilobyte guards, cleans HTML, filters by rule, and runs tool-free Gemini inside escaped data tags. Any ungrounded place, number, or prompt injection—tested by 13 independent adversarial checks—is struck through in code."* |
| **1:39 – 1:51** | **7. Dossier / RTI** | Click **Open audit** on a Hardoi Watchlist item (or scroll to the `/` Dossier beat) and click **Download dossier PDF** and **Download RTI draft** (`docs/screens/6-audit-desk.jpg`). Flash the one-page `fpdf2` A4 PDF alongside the Section 6(1) RTI Act, 2005 letter requesting the completion certificate and measurement book. | *"Every audit ends in a question, never an accusation: a one-page PDF evidence dossier paired with a ready-to-file RTI Act 2005 request for the completion certificate and measurement book."* |
| **1:51 – 2:00** | **8. Close** | Scroll to the closing footer (*"Paste a claim."*), show `https://geoaudit-cyan.vercel.app` and `https://geoaudit-api.onrender.com` (noting quota guards & recorded replay fallback), end card with **GeoAudit**, tagline, and `@p4rthh` & `@SCATTERSHOT711`. | *"Live runs are quota-guarded and fall back cleanly to recorded audits when the free-tier API sleeps—so anyone can inspect the proof."* |

### Shot List (`1440×900` Live Site Captures)

| Shot | Time | Route / Action on `geoaudit-cyan.vercel.app` | Reference Screen |
|---|---|---|---|
| **Shot 1** | `0:00–0:07` | `/` Hero — light globe centered on Hardoi, headline & CTA | [`docs/screens/1-hero.jpg`](screens/1-hero.jpg) |
| **Shot 2** | `0:07–0:15` | `/` Claim + Compare beats — press clipping & `2 Mar 2021` → `6 Mar 2026` wipe scrubber | [`docs/screens/2-claim.jpg`](screens/2-claim.jpg) |
| **Shot 3** | `0:15–0:32` | `/` Audit beat + `/audit` **Run audit** — SSE tool log & `130.6–135.3 m` profile (`1.14%` grade) | [`docs/screens/3-audit-log.jpg`](screens/3-audit-log.jpg) |
| **Shot 4** | `0:32–0:50` | `/` Verdict + `/audit` MapPane — drag swipe handle on Hardoi (`Verified 0.85`, `5.0 of 5.0 km`, `12.89 ha`) | [`docs/screens/4-verdict.jpg`](screens/4-verdict.jpg), [`docs/screens/6-audit-desk.jpg`](screens/6-audit-desk.jpg) |
| **Shot 5** | `0:50–1:06` | `/audit` click **Bellandur Lake, Bengaluru** + `/` Water beat — swipe `25 Oct 2022` / `23 Nov 2026`, `128.29 ha` vs `6.56 ha`, `9.45 ha` NDBI unverified | [`docs/screens/9-audit-lake.jpg`](screens/9-audit-lake.jpg), [`docs/screens/5-lake.jpg`](screens/5-lake.jpg) |
| **Shot 6** | `1:06–1:20` | `/audit` click **C103 drain, Bengaluru** + `/` Drain beat — `490 m` tunnel drain, `875.0–877.9 m` profile, `Cannot tell from space` | [`docs/screens/10-audit-drain.jpg`](screens/10-audit-drain.jpg), [`docs/screens/7-drain.jpg`](screens/7-drain.jpg) |
| **Shot 7** | `1:20–1:39` | `/` Hunt beat (`Hardoi · 25 articles found`, struck-through rejections) → `/audit?tab=hunt` enter **`Hardoi`**, click **Hunt for claims** | [`docs/screens/8-hunt.jpg`](screens/8-hunt.jpg), [`docs/screens/11-audit-hunt.jpg`](screens/11-audit-hunt.jpg) |
| **Shot 8** | `1:39–1:51` | `/audit` **Download dossier PDF** & **Download RTI draft** — A4 `fpdf2` PDF & Section 6(1) RTI text | [`docs/screens/6-audit-desk.jpg`](screens/6-audit-desk.jpg) |
| **Shot 9** | `1:51–2:00` | `/` Closing footer + end card (`geoaudit-cyan.vercel.app`, `geoaudit-api.onrender.com`, `@p4rthh` & `@SCATTERSHOT711`) | [`docs/screens/1-hero.jpg`](screens/1-hero.jpg) |

---

## Team

- **[@p4rthh](https://github.com/p4rthh)** — Core engine, road corridor audit, Gemini auditor agent & numbers check, Claim Hunter pipeline & API, dossier PDF & RTI generator, platform UI & Ganga Expressway case.
- **[@SCATTERSHOT711](https://github.com/SCATTERSHOT711)** — Water module (Bellandur Lake & C103 drain), hydrology & water UI panels, independent Claim Hunter adversarial injection tests (`13 / 13` passing), deployment & e2e QA.
