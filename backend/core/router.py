from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/core", tags=["core"])


@router.get("")
def stub() -> None:
    raise HTTPException(status_code=501, detail="core: not implemented yet")
