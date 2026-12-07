"""Weather agent: storm state, drift, and local severity."""

from __future__ import annotations

import math

DRIFT_LAT = 0.008
DRIFT_LNG = 0.012


def current(storm: dict) -> dict:
    return {
        "lat": storm["lat"],
        "lng": storm["lng"],
        "radius_km": storm["radius_km"],
        "severity": storm["severity"],
        "tick": storm.get("tick", 0),
    }


def drift(storm: dict) -> dict:
    """Move the storm cell one tick. Pure function over the storm dict."""
    storm = dict(storm)
    storm["lat"] = round(storm["lat"] + DRIFT_LAT, 5)
    storm["lng"] = round(storm["lng"] + DRIFT_LNG, 5)
    storm["tick"] = storm.get("tick", 0) + 1
    return storm


def severity_at(storm: dict, lat: float, lng: float) -> float:
    """0..severity depending on distance to the storm center."""
    from agents.routing import haversine_km

    dist = haversine_km(lat, lng, storm["lat"], storm["lng"])
    radius = max(storm["radius_km"], 0.001)
    if dist >= radius:
        return 0.0
    return round(storm["severity"] * (1.0 - dist / radius), 3)


def describe(storm: dict) -> str:
    if storm["severity"] >= 0.7:
        level = "severe"
    elif storm["severity"] >= 0.4:
        level = "moderate"
    else:
        level = "mild"
    return (
        f"{level} cell near ({storm['lat']:.3f}, {storm['lng']:.3f}), "
        f"radius {storm['radius_km']} km"
    )
