"""Fleet agent: vehicle selection and movement."""

from __future__ import annotations

from agents import status as st
from agents.routing import haversine_km

STEP_FRAC = 0.5
ARRIVED_KM = 0.5


def idle(vehicles: list[dict]) -> list[dict]:
    return [v for v in vehicles if v.get("status") == st.TRUCK_IDLE]


def can_carry(vehicle: dict, load: int) -> bool:
    try:
        return int(vehicle.get("capacity", 0)) >= int(load) > 0
    except (TypeError, ValueError):
        return False


def nearest_idle(vehicles: list[dict], lat: float, lng: float) -> list[dict]:
    """Idle vehicles sorted by distance to a point."""
    ranked = [
        (haversine_km(lat, lng, v["lat"], v["lng"]), v.get("created_at", 0), v)
        for v in idle(vehicles)
    ]
    ranked.sort(key=lambda r: (r[0], r[1]))
    return [v for _, _, v in ranked]


def pick_carriers(vehicles: list[dict], lat: float, lng: float,
                  total_load: int) -> list[dict] | None:
    """Fewest nearest idle vehicles whose combined capacity covers the load.

    Returns None when the idle fleet cannot carry it.
    """
    if total_load <= 0:
        return None
    chosen: list[dict] = []
    carried = 0
    for v in nearest_idle(vehicles, lat, lng):
        chosen.append(v)
        carried += int(v.get("capacity", 0))
        if carried >= total_load:
            return chosen
    return None


def move_toward(vehicle: dict, dest_lat: float, dest_lng: float) -> bool:
    """Advance a vehicle one tick toward its destination. Returns arrived."""
    vehicle["lat"] = round(
        vehicle["lat"] + (dest_lat - vehicle["lat"]) * STEP_FRAC, 5
    )
    vehicle["lng"] = round(
        vehicle["lng"] + (dest_lng - vehicle["lng"]) * STEP_FRAC, 5
    )
    return haversine_km(vehicle["lat"], vehicle["lng"], dest_lat, dest_lng) <= ARRIVED_KM
