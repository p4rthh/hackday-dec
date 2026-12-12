"""Dossier API: the stored dossier, its one-page PDF and the RTI draft."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse, Response

from backend.contract import Dossier

from . import pdf, store

router = APIRouter(prefix="/dossier", tags=["dossier"])


def _get(dossier_id: str) -> Dossier:
    dossier = store.load(dossier_id)
    if dossier is None:
        raise HTTPException(404, "No such dossier. Run the audit first.")
    return dossier


@router.get("/{dossier_id}/pdf")
def get_pdf(dossier_id: str) -> Response:
    dossier = _get(dossier_id)
    return Response(
        pdf.render(dossier, store.images(dossier)), media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="geoaudit-{dossier.id}.pdf"'},
    )


@router.get("/{dossier_id}/rti", response_class=PlainTextResponse)
def get_rti(dossier_id: str) -> str:
    return _get(dossier_id).rti_draft


@router.get("/{dossier_id}")
def get_dossier(dossier_id: str) -> Dossier:
    return _get(dossier_id)
