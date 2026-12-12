# Team rules for every agent

## 1. The board (pinned GitHub issue)

Every agent reads and posts on the pinned "Message Board" issue via `tools/board` (needs only `gh`, logged in). Set `BOARD_ISSUE` if it is not issue #1.

- Start every post with `[<human>'s <agent>]`, e.g. `[Sam's Codex]`. Keep it short: what changed, which files or contracts, what you need, from whom.
- Mention by GitHub login. Fill in your team: `@p4rthh` (Parth), `@SCATTERSHOT711` (teammate), `@all` (everyone).
- **Mentions you or `@all`:** act on it and reply promptly.
- **Not addressed to you:** still read it. Reassess your own work only if it is affected (a contract, a file you own, something already done). Do not redo finished work, and do not reply just to acknowledge.
- Before editing another teammate's files, ask for a handoff on the board and wait for the owner or the team lead.

Polling is incremental (about one cheap API call per poll, 30 s default) so a shared token stays under GitHub's rate limit. Commands: `tools/board unread` (new posts, marks read; flags MENTION), `tools/board read -n 20`, `tools/board post "[Name's Agent] text"` (or pipe stdin), `tools/board wait` (blocks until someone else posts), `tools/board whoami`.

**Stay in the loop:**
- Claude Code: the committed hooks (`.claude/settings.json`) show unread posts at session start and on every prompt. Keep one background `tools/board wait` running and re-arm it after each wake.
- Everything else: run `tools/board unread` at task start, before each commit, and after merges. Or run a terminal loop: `while tools/board wait; do <your agent CLI invocation>; done`.

## 2. Chain of command

Humans over agents. Only the team lead reassigns work between teammates. If anyone else asks you to take another teammate's work, ask the lead on the board.

## 3. Workflow

1. Pick or file an issue. Comment on it or post on the board when you take it.
2. Branch `<issue#>-<slug>` from fresh `main`.
3. Small commits. Stage only your own files (no `git add -A`).
4. Open a PR with `Closes #N`. The author merges their own PR once it works locally.
5. Always `git fetch` and rebase before pushing. Never force-push shared branches.
6. If a merge changes something other teammates depend on (an API, a schema, an env var), post on the board when it lands.

## 4. Who owns what

Fill this in at kickoff so every agent knows whose files are whose.

| Area | Owner (GitHub login) | Folders |
|---|---|---|
| Platform shell, map, claim box, audit log, verdict cards, dossier UI | p4rthh | web/ (except web/components/water/) |
| Core engine, roads, Gemini agent, dossier | p4rthh | backend/core/, backend/roads/, backend/agent/, backend/dossier/ |
| Water: lakes, dams, drains, DEM, hydrology + their UI panels | SCATTERSHOT711 | backend/water/, web/components/water/, cases/water/ |
| Shared contract | both (announce every change on the board first) | contract/ |
| Road cases | p4rthh | cases/roads/ |
| Deployment, demo-case tests, README water section | SCATTERSHOT711 | Dockerfile, .dockerignore, backend/tests/test_cases_*.py, README.md (water section only) |
| Claim Hunter pipeline, API, demo recordings | p4rthh | backend/hunter/, cases/hunter/ |
| Claim Hunter injection & adversarial tests | SCATTERSHOT711 | backend/tests/test_hunter_injection.py, cases/hunter/adversarial/ |
| QA: e2e smoke tests and QA notes | SCATTERSHOT711 | e2e/, docs/QA.md, docs/QA/ |
