from fastapi import APIRouter, HTTPException

router = APIRouter(prefix="/roads", tags=["roads"])


@router.get("")
def stub() -> None:
    raise HTTPException(status_code=501, detail="roads: not implemented yet")
