# backend/dossier

Owner: @p4rthh. Scope: evidence dossier, PDF and RTI draft.

- `GET /dossier/{id}`: the stored `Dossier` (the id comes from the audit).
- `GET /dossier/{id}/pdf`: one-page PDF.
- `GET /dossier/{id}/rti`: RTI application draft as text.

The PDF uses the built-in Latin-1 fonts, so text in other scripts shows as `?`.
