from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/agent", tags=["agent"])


@router.get("")
def stub() -> None:
    raise HTTPException(status_code=501, detail="agent: not implemented yet")
