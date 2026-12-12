from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.agent.router import router as agent_router
from backend.core import quota
from backend.core.router import router as core_router
from backend.dossier.router import router as dossier_router
from backend.hunter.router import router as hunter_router
from backend.roads.router import router as roads_router
from backend.water.router import router as water_router

load_dotenv()

ALLOWED_ORIGINS = [
    "https://geoaudit-cyan.vercel.app",
    "http://localhost:3102",
]

app = FastAPI(title="GeoAudit")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

for router in (core_router, roads_router, water_router, agent_router, dossier_router, hunter_router):
    app.include_router(router)


@app.get("/health")
def health() -> dict[str, str | bool | int]:
    return {"status": "ok", **quota.quota.health_status()}
