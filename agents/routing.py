"""Routing agent: safe-route scoring.

score = distance_km + storm_overlap_frac * severity * RISK_PENALTY_KM
A route is refused when most of it lies inside the storm cell. Distance is
haversine; overlap is sampled along the straight-line path.
"""

from __future__ import annotations

import math
from functools import lru_cache

RISK_PENALTY_KM = 60.0
REFUSE_FRAC = 0.6
SAMPLES = 11


@lru_cache(maxsize=4096)
def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 3)


def storm_overlap(lat1: float, lng1: float, lat2: float, lng2: float,
                  storm: dict) -> float:
    """Fraction of sampled path points inside the storm radius, 0..1."""
    inside = 0
    for i in range(SAMPLES):
        t = i / (SAMPLES - 1)
        lat = lat1 + (lat2 - lat1) * t
        lng = lng1 + (lng2 - lng1) * t
        if haversine_km(lat, lng, storm["lat"], storm["lng"]) < storm["radius_km"]:
            inside += 1
    return round(inside / SAMPLES, 3)


def score_route(depot: dict, shelter: dict, storm: dict) -> dict:
    dist = haversine_km(depot["lat"], depot["lng"], shelter["lat"], shelter["lng"])
    frac = storm_overlap(depot["lat"], depot["lng"],
                         shelter["lat"], shelter["lng"], storm)
    score = round(dist + frac * storm["severity"] * RISK_PENALTY_KM, 3)
    refused = frac > REFUSE_FRAC
    reasons = [f"{dist} km direct"]
    if frac >= 0.6:
        reasons.append("most of the path crosses the storm — refused")
    elif frac >= 0.3:
        reasons.append("skirts the storm edge")
    else:
        reasons.append("clear of the storm")
    return {
        "depot_id": depot["id"],
        "distance_km": dist,
        "risk_frac": frac,
        "score": score,
        "refused": refused,
        "reasons": reasons,
    }


def best_route(depots: list[dict], shelter: dict, storm: dict) -> dict | None:
    """Cheapest non-refused route, or None when all options are unsafe."""
    options = [score_route(d, shelter, storm) for d in depots]
    viable = sorted(
        [o for o in options if not o["refused"]], key=lambda o: o["score"]
    )
    return viable[0] if viable else None
