from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/water", tags=["water"])


@router.get("")
def stub() -> None:
    raise HTTPException(status_code=501, detail="water: not implemented yet")
