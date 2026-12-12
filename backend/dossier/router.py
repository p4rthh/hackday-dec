from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/dossier", tags=["dossier"])


@router.get("")
def stub() -> None:
    raise HTTPException(status_code=501, detail="dossier: not implemented yet")
