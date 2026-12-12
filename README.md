# GeoAudit

> **"The government says it built it. Space says otherwise."**

![GeoAudit hero view showing the pitch line and Natural Earth globe centered on the Hardoi audit site](docs/screens/1-hero.jpg)

Paste any public-works claim about a road, lake restoration, desilting project, check dam, or drain in India. A Gemini auditor agent locates the site on OpenStreetMap, pulls before/after Sentinel-2 (10 m) imagery and Copernicus GLO-30 (30 m) elevation via Microsoft Planetary Computer, and measures surface change and terrain profile with deterministic code. An honesty gate and automated numbers check verify every figure before returning a verdict, a one-page PDF evidence dossier, and a draft Right to Information (RTI Act, 2005) application.

---

## How Gemini is used

Every Gemini call goes through [`backend/agent/llm.py`](backend/agent/llm.py) (`google-genai`), cached on disk under `cache/gemini/` by input hash so identical requests never burn free-tier quota twice, with deterministic fallbacks if the API is unavailable:

1. **Structured claim intake (`backend/agent/claims.py` → `POST /agent/claim`)**: Uses `response_schema` JSON structured output (`temperature=0`) to parse pasted news lines, tender snippets, tweets, or PDF text (up to 8,000 characters) into a typed `Claim` (`road`, `lake_restoration`, `desilting`, `check_dam`, `drain`), `place`, optional `quantity` (`km`, `ha`, `m`), and `completion_date`. Code cross-checks extracted numbers against the raw text.
2. **Google Search grounding (`backend/agent/claims.py` → `find_sources`)**: Implemented using `types.Tool(google_search=types.GoogleSearch())` to retrieve underlying government notices or news citations from `grounding_metadata.grounding_chunks` (never invented from model prose). Search grounding has a separate quota and is **quota-limited on the free tier**; when a `429` occurs, GeoAudit falls back gracefully to links present in the pasted claim without blocking intake or the audit.
3. **Function-calling auditor agent over the tool registry (`backend/agent/auditor.py`, `registry.py`, `tools.py` → `POST /agent/audit`, `GET /agent/audit/stream`)**: Gemini plans and invokes tools across a multi-turn function-calling loop (`MAX_TURNS = 8`, manual function calling preserving thought signatures) over `Registry.for_claim(claim.type)` — spanning `find_claim_sources`, `get_geometry`, `fetch_imagery`, `road_corridor`, `compute_change`, and `backend.water.tools` (`lake_audit` for lakes, `flow_check` and `terrain_profile` for drains). Progress streams live over Server-Sent Events (`AuditEvent`); if Gemini skips a step or is unavailable, `PLAN[claim.type]` runs the missing tools deterministically.
4. **Multimodal visual reading & narrative drafting (`backend/agent/narrative.py`)**:
   - `look()` (`look_at_images`) inspects up to three rendered PNGs (`before`, `after`, `overlay`) and returns up to 5 visible features with `[ymin, xmin, ymax, xmax]` (0–1000) `box_2d` coordinates, explicitly labelled *"Visual reading by Gemini, not a measurement."*
   - `write()` (`write_narrative`) turns the JSON measurements, verdict, and honesty-gate checks into 4–6 neutral sentences (*"satellite evidence shows"* / *"does not show"*).
5. **Demo replay (`backend/agent/demo.py`, `record.py`)**: Setting `GEOAUDIT_DEMO=1` replays recorded audits (`cases/*/*/recording.json`, captured via `python -m backend.agent.record <slug>`) over SSE with paced step timings (`0.6`–`3.0 s` per step) — requiring zero network access and zero Gemini quota. When the backend is offline, `/audit` replays the cached case in the browser.

Default model is `gemini-3.5-flash-lite` (`GEMINI_MODEL` overrides; `gemini-3.8-flash` is used for hero/demo recordings).

---

## Architecture

```mermaid
flowchart TD
    UI["Web App (Next.js 16, MapLibre GL, Three.js)"]
    API["FastAPI Backend (/agent, /roads, /water, /dossier)"]
    Intake["Structured Claim Intake + Optional Search Grounding (Gemini)"]
    Agent["Function-Calling Auditor Loop + Deterministic Plan Fallback"]
    OSM["Geometry Lookup (Nominatim + Overpass / OpenStreetMap)"]
    STAC["Raster & Terrain Fetch (Microsoft Planetary Computer STAC)"]
    Engine["Deterministic Change Engine & Terrain (NumPy, Rasterio, pysheds)"]
    Gate["Honesty Gate & Verdict Code (Code Decides Verdict)"]
    Vision["Multimodal Reading & Prose Draft (Gemini)"]
    NumCheck["Numbers Check & Anti-Accusation Filter (Regex + Tool Whitelist)"]
    Out["Dossier JSON, 1-Page A4 PDF (fpdf2) & RTI Act 2005 Draft"]
    Demo["Demo Replay Mode (GEOAUDIT_DEMO=1, cached recording.json)"]

    UI -->|"POST /agent/claim & SSE /agent/audit/stream"| API
    API -->|"Demo mode"| Demo
    Demo -->|"SSE AuditEvent + Dossier"| UI
    API --> Intake
    Intake --> Agent
    Agent -->|"get_geometry"| OSM
    Agent -->|"fetch_imagery / DEM"| STAC
    OSM --> Engine
    STAC --> Engine
    Engine --> Gate
    Gate --> Vision
    Vision --> NumCheck
    Gate --> Out
    NumCheck --> Out
    Out -->|"Dossier, PDF, RTI"| UI
```

---

## Honesty gate & numbers check (code decides the verdict)

**Gemini never chooses the verdict and never invents a metric.** All verdicts and safety checks are enforced in deterministic Python:

- **Honesty gate ([`backend/core/gate.py`](backend/core/gate.py))**: Evaluates only checks whose inputs are known and applies the strictest cap among failures:
  - `feature_width`: requires `>= 20 m` (two 10 m Sentinel-2 pixels); narrower features cap at `Cannot tell from space`.
  - `cloud_cover`: requires `<= 30%` unclear area; cloudier composites cap at `Cannot tell from space`.
  - `recency`: latest clear after-image must be `>= 60 days` after the claimed completion date (`< 0 days` caps at `Cannot tell from space`; `0–59 days` caps at `Partly visible`).
  - `dem_resolution`: flags when a claim needs finer elevation data than the `30 m` Copernicus GLO-30 DEM (e.g., `5 m` for drains → caps at `Partly visible`).
- **Seasonal & coverage controls ([`backend/roads/corridor.py`](backend/roads/corridor.py), [`backend/roads/audit.py`](backend/roads/audit.py))**:
  - Measures 100 m corridor segments (`±15 m` half-width) using four pixel criteria (`ΔNDBI >= 0.10`, `ΔNDVI <= -0.15`, `after NDVI <= 0.25`, `after brightness >= 0.07`).
  - Only reports a gap (`unchanged`) when vegetation was growing both before and after (`NDVI >= 0.35` on `>= 50%` of clear pixels); already-bare ground is marked `inconclusive`, never "not built".
  - Runs the identical test on control strips `250 m` either side of the road: if `> 25%` of control segments pass, a seasonal mismatch is flagged (`reliable = False`) and the verdict is capped at `Cannot tell from space`. Over `50%` inconclusive/unobserved length also caps at `Cannot tell from space`.
- **Verdict logic ([`backend/agent/verdict.py`](backend/agent/verdict.py))**: `decide()` assigns `Verified`, `Partly visible`, `No evidence of change`, or `Cannot tell from space` with confidence (`0.1`–`0.85`) purely from `ChangeResult`, `FlowResult`, and `GateResult`. For example, road claims covering `< 1/1.2` of claimed length are capped at `Partly visible`, and lake restorations require `> 2` dates in `water_area_series` to reach `Verified`.
- **Numbers check & anti-accusation filter ([`backend/agent/numbers.py`](backend/agent/numbers.py))**: `check_narrative()` parses Gemini's narrative and visual descriptions sentence by sentence. Every number, spelled-out quantity, and calendar date must match a real tool output, claim fact, gate value, or verdict figure (with bulk arrays and IDs excluded via `SKIP_KEYS`). Any sentence with an ungrounded number or accusatory wording (`fraud`, `scam`, `corrupt`, `never built`, etc.) is dropped and logged in `check_numbers` (`args.flags`). Findings always say *"satellite evidence shows"* or *"satellite evidence does not show"*, never accusing individuals.

---

## Claim Hunter: code first, LLM last

Claim Hunter ([`backend/hunter/`](backend/hunter/README.md)) discovers public-works claims across a district or region (`POST /hunter/scan`) while treating every external page as hostile data. Deterministic Python enforces every security, grounding, and checkability gate before and after a single narrow LLM extraction step:

1. **Deterministic search & SSRF-guarded fetch (`fetch.py`, `search.py`)**: Queries only GDELT DOC 2.0 and Google News RSS (never fetches URLs emitted by an LLM). Enforces `https://` only, max `25` articles, `10 s` timeout, `200 KB` max page size, `text/html` content-type only, at most `2` redirects, DNS resolution IP checks blocking private/loopback/link-local/reserved IPs on every hop, no cookies, and fixed `User-Agent: GeoAudit-ClaimHunter`.
2. **Deterministic HTML & Unicode sanitization (`clean.py`)**: Strips `<script>`, `<style>`, comments, and all attributes (`alt`, `title`, etc.), NFKC-normalizes Unicode, drops zero-width, bidi override, and tag characters, collapses whitespace, and caps at `8,000` chars.
3. **Rule-based pre-filter (`prefilter.py`, `places.py`)**: Keeps only windows containing a work-type keyword, a quantity regex (`km`, `ha`, `acre`, `m`, `crore`, `lakh`), and an Indian place match. Everything else is dropped before Gemini sees it.
4. **Narrow structured LLM extraction (`extract.py`)**: Uses `gemini-3.5-flash-lite` structured JSON output (`CandidateClaimList`, `temperature=0`) with **no tools, no function calling, and no browsing**. Article text is wrapped inside `<UNTRUSTED_ARTICLE_DATA>` tags with delimiters escaped/stripped.
5. **Deterministic post-validation (`extract.py`)**: Rejects any claim whose quantity, place, or date does not appear verbatim (after normalization) in the source window, clamps `ClaimType` enums, drops URLs/markdown/HTML, rejects directive/injection strings, dedupes, and logs every failure as `rejected:<rule>`.
6. **Code-only checkability scoring (`score.py`)**: Scores claim type support, expected width `>= 20 m` (highways/expressways/`>= 2` lanes and lakes, rejecting narrow/buried drains), completion date (`>= 60` days ago and after `2017`), and OpenStreetMap line/polygon match.
7. **Isolated audit queue (`pipeline.py`)**: Sends the top `N` (default `3`) checkable claims to `backend/agent` using only the synthesized structured `Claim` and source citation URL — never raw article text.

---

## Ganga Expressway result (`cases/roads/ganga-expressway-hardoi/`)

All numbers below come directly from [`cases/roads/ganga-expressway-hardoi/result.json`](cases/roads/ganga-expressway-hardoi/result.json), [`claim.json`](cases/roads/ganga-expressway-hardoi/claim.json), [`recording.json`](cases/roads/ganga-expressway-hardoi/recording.json), and [`README.md`](cases/roads/ganga-expressway-hardoi/README.md). This audits a **5.0 km sample** (OSM way `1282502212`, km 5 to 10) near Hardoi, Uttar Pradesh, of the 594 km Meerut–Prayagraj expressway (December 2025 deadline; inaugurated 29 April 2026) and says nothing about the remaining 589 km.

| Metric | Measured Value | Notes / Threshold |
|---|---|---|
| Claimed completion date | `2025-12-31` | Claim states no stretch length; covers 5.0 km audited sample |
| Before Sentinel-2 composite | `2021-02-15` to `2021-03-02` | 3 L2A scenes on tile `44RMQ` (`2021-03-02` latest, `0.0%` cloud) |
| After Sentinel-2 composite | `2026-02-14` to `2026-03-06` | 3 L2A scenes on tile `44RMQ` (`2026-03-06` latest, `0.0%` cloud) |
| New paved-like surface | **5.0 of 5.0 km** (`100%`) | 50 segments of 100 m; `0` gaps (`0.0 km` unchanged/inconclusive) |
| Changed area | **12.89 ha** | Inside `14.99 ha` corridor (`15.0 m` half-width) |
| Corridor index deltas (mean) | `ΔNDBI +0.4209`, `ΔNDVI -0.4763` | `ΔBrightness +0.061` reflectance |
| 250 m background controls | `3%` segments (`5%` pixels) | Well below `25%` seasonal-mismatch limit |
| Ground terrain (`cop-dem-glo-30`) | `130.6`–`135.3 m` (`0.53°` slope) | Steepest gradient **1.14%**, mean **0.32%** (2011–2015 DSM ground) |
| Honesty gate | **Passed (`3 / 3`)** | Width `22.5 m` (≥ `20 m`), cloud `0.0%` (≤ `30%`), recency `65 d` (≥ `60 d`) |
| Verdict | **Verified** (`confidence 0.85`) | At 10 m, asphalt, concrete, and compacted bare earth look alike |

### Why season matching matters (same 5 km stretch, 12 Dec 2026 code)

| Before / After Window | New Surface | Verdict Allowed by Honesty Gate |
|---|---|---|
| Jan–Mar 2021 / Jan–Mar 2026 (case above) | `5.0 km` | **Verified** |
| Feb–Mar 2021 / mid-Mar 2026 | `5.0 km` | **Cannot tell** (harvest starting; controls pass on `27%`) |
| Sep–Oct 2021 / Sep–Oct 2026 | `0.5 km`, `4.3 km` inconclusive | **Cannot tell** (fields harvested, grassed verges) |
| Oct–Nov 2021 / Oct–Nov 2026 | `1.6 km`, `3.1 km` inconclusive | **Cannot tell** (harvest) |

Water terrain spike ([`cases/water/bellandur-spike/`](cases/water/bellandur-spike/README.md)): Copernicus GLO-30 DEM and `pysheds` drainage (`100`-cell accumulation threshold) over Bellandur Lake, Bengaluru (OSM relation `19751547`) give a median shore elevation of `873.9 m`, whose contour spills beyond the lake basin — flagged honestly as an unverified terrain study (`not a verdict`).

The [Bellandur lake comparison](cases/water/bellandur/README.md) uses JRC maximum water extent and two Sentinel-2 composites. Its NDBI increase is an **unverified built-up proxy**, which may also reflect bare ground, vegetation or water changes. Two snapshots cannot establish restoration or desilting. The [C103 drain case](cases/water/c103-drain/README.md) uses a 30 m DEM surface profile and returns **Cannot tell from space** because part of the mapped line is a tunnel.

---

## Interface

| Audit log & 3D ground profile | Honesty gate & segment verdict |
|---|---|
| ![Audit log and 3D ground profile](docs/screens/3-audit-log.jpg) | ![Verdict and honesty gate checks](docs/screens/4-verdict.jpg) |
| **Bellandur Lake terrain spike (873.9 m contour)** | **Map-first `/audit` desk with swipe slider** |
| ![Bellandur Lake DEM and drainage](docs/screens/5-lake.jpg) | ![Audit desk with before/after swipe](docs/screens/6-audit-desk.jpg) |

---

## Data sources & licences

| Source | Use in GeoAudit | Licence / Terms |
|---|---|---|
| **Copernicus Sentinel-2 L2A** via Microsoft Planetary Computer (`sentinel-2-l2a`) | 10 m cloud-masked composites (`B02`, `B03`, `B04`, `B08`, `B11`, `SCL`) for road/water indices & RGB imagery | Free & open access under **Copernicus Sentinel Data Terms** (*Contains modified Copernicus Sentinel data [Year]*) |
| **Copernicus DEM GLO-30** via Microsoft Planetary Computer (`cop-dem-glo-30`) | 30 m terrain elevation, road longitudinal gradients, slope, lake contours, and `pysheds` drainage | Free & open access under **Copernicus / ESA User Licence** (TanDEM-X source © DLR e.V. and Airbus Defence and Space GmbH) |
| **JRC Global Surface Water (GSW)** | Historical maximum water extent for two-date lake audits in `backend/water/` | Free & open access under **Copernicus open access terms** (*Source: EC JRC/Google*, Pekel et al., *Nature* 2016; tagged `proprietary` in Planetary Computer STAC pointing to Copernicus terms) |
| **OpenStreetMap** via Overpass API, Nominatim & OpenFreeMap | Road centrelines, lake outlines, waterways, geocoding, and dark map basemap | **Open Database License (ODbL 1.0)** (`© OpenStreetMap contributors`) |
| **Natural Earth** (`ne_50m_land`, `ne_50m_rivers_lake_centerlines`) | Land polygons and river centerlines for the 3D globe texture (`web/scripts/build-data.py`) | **Public Domain** |

---

## Run locally

Requires **Python 3.11+** and **Node.js 20+**. Run all commands from the repository root.

### 1. Backend (`http://localhost:8000`, health check at `/health`)

**Linux (bash):**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env    # add GEMINI_API_KEY=... (optional: GEMINI_MODEL=gemini-3.8-flash)
uvicorn backend.app:app --reload
```

**Windows (PowerShell):**

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e .
Copy-Item .env.example .env    # add GEMINI_API_KEY=... (optional: $env:GEMINI_MODEL="gemini-3.8-flash")
uvicorn backend.app:app --reload
```

**Offline demo mode** (replays `cases/*/*/recording.json` with zero network or Gemini calls):

```bash
# Linux
GEOAUDIT_DEMO=1 uvicorn backend.app:app --reload
```

```powershell
# Windows PowerShell
$env:GEOAUDIT_DEMO="1"; uvicorn backend.app:app --reload
```

### 2. Frontend (`http://localhost:3000`, routes `/` and `/audit`)

Run in a second terminal (identical on Linux and Windows; `/api/*` proxies to `GEOAUDIT_API`, defaulting to `http://127.0.0.1:8000`):

```bash
npm --prefix web install
npm --prefix web run dev
```

### Tests & data utilities

```bash
pytest                                                        # run backend unit & API tests
python scripts/gen_contract.py                                # regenerate schema.json & web/lib/contract.ts
python -m backend.roads.cases ganga-expressway-hardoi         # rebuild cached road case (~85 s cold)
python -m backend.agent.record ganga-expressway-hardoi        # record SSE demo replay
pip install matplotlib && python -m backend.water.spike backend/water/bellandur-outline.geojson cache/water-spike
python web/scripts/build-data.py                              # rebuild web terrain & Natural Earth globe assets
npm --prefix web run build                                    # production Next.js build
```

---

## Team

- **[@p4rthh](https://github.com/p4rthh)** — Core STAC/indices/honesty-gate engine, road corridor audit, Gemini auditor agent & numbers check, dossier PDF & RTI generator, platform UI (`web/`), Ganga Expressway Hardoi case.
- **[@SCATTERSHOT711](https://github.com/SCATTERSHOT711)** — Water module (`backend/water/`), Copernicus GLO-30 DEM & `pysheds` hydrology, Bellandur Lake terrain spike (`cases/water/bellandur-spike/`), water UI panels (`web/components/water/`).
