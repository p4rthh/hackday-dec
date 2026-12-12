"""Rebuild the cached road cases: ``python -m backend.roads.cases [slug]``.

The centreline is saved beside each case, so a rebuild only asks OpenStreetMap for
it when the file is missing.
"""

from __future__ import annotations

import json
import sys

from shapely.geometry import LineString, mapping, shape

from backend.contract import Claim, Source

from .audit import audit_road
from .osm import cut_km, fetch_way
from .router import CASES_DIR

CASES = {
    "ganga-expressway-hardoi": {
        "claim": Claim(
            id="ganga-expressway",
            type="road",
            text=(
                "CM Yogi Adityanath, October 2025 review: the 594 km Ganga Expressway from "
                "Meerut to Prayagraj is to be completed by December 2025"
            ),
            place="Hardoi district, Uttar Pradesh",
            completion_date="2025-12-31",
            sources=[
                Source(
                    title="Swarajya, 30 Oct 2025: December 2025 deadline set for the Ganga Expressway",
                    url="https://swarajyamag.com/news-brief/yogi-adityanath-sets-december-2025-deadline-for-completion-of-ganga-expressway-construction",
                ),
                Source(
                    title="News On AIR, 29 Apr 2026: PM inaugurates 594-km Ganga Expressway",
                    url="https://newsonair.gov.in/pm-modi-inaugurates-594-km-long-ganga-expressway-connecting-meerut-to-prayagraj/",
                ),
            ],
        ),
        "name": "Ganga Expressway, 5 km sample near Hardoi",
        "osm_way": 1282502212,
        "km": (5.0, 10.0),
        # Green wheat on both dates; the latest "after" scene is over 60 days past the deadline.
        "before": ("2021-01-15", "2021-03-05"),
        "after": ("2026-01-15", "2026-03-10"),
        "road_width_m": 22.5,  # six lanes of 3.75 m, not counting median and shoulders
    },
}


def build(slug: str, *, use_cache: bool = True) -> dict:
    case = CASES[slug]
    directory = CASES_DIR / slug
    directory.mkdir(parents=True, exist_ok=True)
    centreline_file = directory / "centreline.geojson"
    if centreline_file.exists():
        line = shape(json.loads(centreline_file.read_text()))
    else:
        line = cut_km(fetch_way(case["osm_way"]), *case["km"])
        line = LineString([(round(x, 7), round(y, 7)) for x, y in line.coords])
        centreline_file.write_text(json.dumps(mapping(line)))
    claim = case["claim"]
    (directory / "claim.json").write_text(claim.model_dump_json(indent=1))
    return audit_road(
        line,
        case["before"],
        case["after"],
        out_dir=directory,
        aoi_id=slug,
        claim_id=claim.id,
        name=case["name"],
        url_prefix=f"/roads/files/cases/{slug}",
        claim_date=claim.completion_date,
        road_width_m=case["road_width_m"],
        use_cache=use_cache,
    )


def main(argv: list[str]) -> None:
    for slug in argv or list(CASES):
        result = build(slug)
        change = result["change"]
        print(slug, result["detail"]["timings_s"])
        print(f"  changed {change['changed_length_km']} km, gate passed: {result['gate']['passed']}")


if __name__ == "__main__":
    main(sys.argv[1:])
