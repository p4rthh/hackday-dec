# GeoAudit

*"The government says it built it. Space says otherwise."* Paste a public-works claim (roads and highways; lakes, water bodies, dams and drains). A Gemini auditor agent pulls real before/after Sentinel-2 imagery and free DEM terrain, measures what changed with deterministic code, and returns an evidence dossier and an RTI application draft. Findings are worded as what satellite evidence does or does not show, never as an accusation.

Status: scaffold. Module routes return 501 until implemented.

## Run locally

Needs Python 3.11+ and Node 20+. Run from the repo root.

Backend on http://localhost:8000 (check `/health`):

```bash
# Linux
python3 -m venv .venv
source .venv/bin/activate
pip install -e .
cp .env.example .env    # add your GEMINI_API_KEY
uvicorn backend.app:app --reload
```

```powershell
# Windows PowerShell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e .
Copy-Item .env.example .env    # add your GEMINI_API_KEY
uvicorn backend.app:app --reload
```

Web on http://localhost:3000 (same commands in bash and PowerShell, in a second terminal):

```bash
npm --prefix web install
npm --prefix web run dev
```

## Test and build

```bash
pytest
python scripts/gen_contract.py    # after editing backend/contract.py
npm --prefix web run build
```

## Team

Folder owners are in [AGENTS.md](AGENTS.md). Agents coordinate on the pinned Message Board issue through `tools/board`.
