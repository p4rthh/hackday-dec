# backend/hunter

Owner: `@p4rthh`. Scope: code-first Claim Hunter discovery, SSRF-guarded fetching, HTML sanitization, deterministic pre-filtering, LLM structured extraction, verbatim post-validation, rule-based checkability scoring, and audit queuing.

## API

| Method & Path | Purpose |
|---|---|
| `POST /hunter/scan` | Body `{"region": "Hardoi", "limit": 3}`. Streams Server-Sent Events: `audit` (`AuditEvent` JSON) followed by `watchlist` (`Watchlist` JSON) or `failed` (`{"message": "..."}`). |
| `GET /hunter/watchlist/{id}` | Returns the stored `Watchlist` JSON for `{id}` (or `404`). |
| `GET /hunter/cases` | Lists recorded demo scans available under `cases/hunter/`. |

### Request shape (`POST /hunter/scan`)

```json
{
  "region": "Hardoi",
  "limit": 3
}
```

- `region`: required string (`1..120` chars), normalized and stripped of control chars.
- `limit`: optional integer (`1..5`, default `3`) — maximum checkable claims queued to `backend/agent`.
- `articles_override`: optional `[{"url": "...", "title": "...", "text": "..."}]` — **accepted only when `GEOAUDIT_TEST=1`** (returns `403` otherwise) so injection test suites can bypass live search.

### SSE event types

Close the stream once `watchlist` or `failed` arrives:

1. `event: audit` — payload is a contract [`AuditEvent`](../../contract/schema.json). `tool` values emitted in order:
   - `search` — GDELT DOC 2.0 API + Google News RSS query (`args.count`, `args.warnings`)
   - `fetched` — SSRF-guarded HTTPS fetch + HTML-to-text cleaning (`args.articles_fetched`)
   - `filtered` — deterministic pre-filter keeping windows with work-type + quantity + Indian place (`args.windows_kept`)
   - `extracted` — Gemini structured extraction (`temperature=0`, no tools) + verbatim validator (`args.accepted`, `args.rejected`)
   - `rejected:<rule>` — emitted once per dropped claim (`directive_text`, `unsupported_type`, `ungrounded_place`, `ungrounded_quantity`, `ungrounded_date`, `duplicate`, etc.) with `args.rule`, `args.place`, `args.source_url`
   - `scored` — deterministic rule-based checkability scoring (`args.checkable`, `args.total`)
   - `queued` — top `N` checkable claims sent as structured `Claim`s (no raw article text) to `backend/agent` (`args.claim_id`, `args.candidate_id`, `args.score`)
   - `verdict` — audit result (`args.claim_id`, `args.dossier_id`, `args.verdict`, `args.confidence`)
2. `event: watchlist` — final payload is a contract [`Watchlist`](../../contract/schema.json).
3. `event: failed` — `{"message": "..."}`.

### Watchlist JSON shape (`Watchlist`)

Generated TypeScript types live in [`web/lib/contract.ts`](../../web/lib/contract.ts):

```json
{
  "id": "hunt-a1b2c3d4e5",
  "region": "Hardoi",
  "generated_at": "2026-12-12T10:30:00Z",
  "articles_found": 12,
  "articles_fetched": 10,
  "windows_kept": 4,
  "articles": [{"title": "...", "url": "https://..."}],
  "items": [
    {
      "candidate": {
        "id": "cand-...",
        "type": "road",
        "text": "...",
        "place": "Ganga Expressway, Hardoi",
        "quantity": {"value": 594.0, "unit": "km"},
        "raw_quantity": "594 km",
        "completion_date": "2026-04-29",
        "raw_date": "29 Apr 2026",
        "source": {"title": "...", "url": "https://..."},
        "snippet": "..."
      },
      "checkability": {
        "claim_id": "cand-...",
        "score": 1.0,
        "checkable": true,
        "type_supported": true,
        "expected_width_ok": true,
        "date_ok": true,
        "osm_located": true,
        "osm_geometry_type": "LineString",
        "expected_width_m": 21.0,
        "reasons": ["..."]
      },
      "queued": true,
      "claim_id": "claim-...",
      "dossier_id": "audit-...",
      "verdict": {
        "claim_id": "claim-...",
        "value": "Verified",
        "confidence": 0.85,
        "summary": "...",
        "reasons": ["..."]
      },
      "aoi_bbox": [80.1, 27.03, 80.13, 27.07],
      "audit_error": null
    }
  ],
  "rejected": [
    {
      "rule": "ungrounded_quantity",
      "detail": "Quantity '999.0 km' is not verbatim in the source window",
      "text": "999 km road in Hardoi",
      "place": "Hardoi",
      "source_url": "https://..."
    }
  ],
  "events": []
}
```

### Demo mode & recording

- `GEOAUDIT_DEMO=1`: `POST /hunter/scan` replays `cases/hunter/<region-slug>/recording.json` over SSE and hydrates any bundled dossiers so `GET /dossier/{dossier_id}` works offline with zero network or Gemini calls.
- Record a scan: `python -m backend.hunter.record "<region>"`.
