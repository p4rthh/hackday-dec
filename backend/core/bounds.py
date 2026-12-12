"""Geographic bounds and AOI size guards for India-only audits."""

from __future__ import annotations

INDIA_WEST = 67.5
INDIA_SOUTH = 6.0
INDIA_EAST = 97.5
INDIA_NORTH = 37.5
INDIA_BBOX = (INDIA_WEST, INDIA_SOUTH, INDIA_EAST, INDIA_NORTH)

MAX_AOI_AREA_M2 = 50_000_000.0  # 50 sq km
MAX_AOI_BBOX_AREA_M2 = 400_000_000.0  # 400 sq km


def is_inside_india(west: float, south: float, east: float, north: float) -> bool:
    """Return True when the bounding box lies within India's geographic extent."""
    return (
        INDIA_WEST <= west <= east <= INDIA_EAST
        and INDIA_SOUTH <= south <= north <= INDIA_NORTH
    )
