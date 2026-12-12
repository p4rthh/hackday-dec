# backend/agent

Owner: @p4rthh. Scope: Gemini auditor agent and tool registry.

## API

| Call | Does |
|---|---|
| `POST /agent/claim` `{"text": "..."}` | Claim text (or a PDF page as text) to a `Claim` with cited sources. |
| `POST /agent/audit` | Returns the `Dossier`. Body: `{"case": "<slug or claim id>"}`, `{"claim": {...}}` or `{"text": "..."}`; optional `geometry` (user-drawn), `before` and `after` date windows. |
| `GET /agent/audit/stream?case=` or `?claim_id=` or `?text=` | Server-sent events: `audit` (one `AuditEvent` per message), then `dossier` (`Dossier`) or `failed` (`{"message"}`). Close the `EventSource` on either, or it reconnects. |

`claim_id` is the id returned by `POST /agent/claim`. Gemini's visual observations, with `box_2d`
(`[ymin, xmin, ymax, xmax]`, 0-1000), are in `args.observations` of the `look_at_images` event;
removed narrative sentences are in `args.flags` of `check_numbers`.

## What Gemini does and does not do

Gemini reads the claim, chooses the tool calls, describes the images and drafts the findings.
Code measures, applies the honesty gate, decides the verdict, and removes any sentence with a
figure no tool produced or with accusatory wording. If Gemini is unavailable a fixed plan runs.

## Configuration

| Variable | Meaning |
|---|---|
| `GEMINI_API_KEY` | From the environment, `.env`, or `~/.config/.env`. |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite`; use `gemini-3.8-flash` for the demo run. |
| `GEOAUDIT_DEMO=1` | Replay `cases/*/*/recording.json`. No network, no Gemini. |

Gemini responses, OpenStreetMap lookups and dossiers are cached under `cache/`.
Google Search grounding needs search quota; without it intake still works and cites only links in the text.

Record a case: `python -m backend.agent.record <slug>`.

## Plugging in tools (backend/water)

Export `TOOLS` from `backend/water/tools.py`. A tool named `lake_audit`, `flow_check` or
`terrain_profile` replaces the stub of that name; stub data is never used in a dossier.

```python
def lake_audit(aoi, claim, out_dir, url_prefix, before_window, after_window) -> dict:
    # Take only the arguments you need; they are passed by name.
    return {
        "summary": "one line for the audit log",
        "change": ...,   # optional contract ChangeResult (model or dict)
        "terrain": ...,  # optional TerrainResult
        "flow": ...,     # optional FlowResult
        "gate": ...,     # optional GateResult; merged with the others, strictest cap wins
        "images": {"overlay": path},  # optional before / after / overlay PNG files
    }

TOOLS = [{
    "name": "lake_audit",
    "description": "What it measures, for Gemini to read.",
    "func": lake_audit,
    "claim_types": ("lake_restoration", "desilting"),
}]
```

A lake restoration can only be `Verified` when `change.water_area_series` holds more than two
dates; two snapshots give `Partly visible` or `Cannot tell from space`.
