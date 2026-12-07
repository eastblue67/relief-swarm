"""Seeded disaster world: shelters, depots, trucks, one storm cell.

Fixed ids and coordinates keep the demo reproducible. Seeding runs once:
when shelters already exist, the world is left alone.
"""

from __future__ import annotations

from agents import status as st


def seed(store) -> bool:
    """Populate the world if empty. Returns True when it seeded."""
    if store.list_all("shelters"):
        return False
    for s in [
        {"id": "sh-river", "name": "Riverside Camp", "lat": 17.420, "lng": 78.480,
         "need": 3, "population": 800},
        {"id": "sh-hill", "name": "Hilltop School", "lat": 17.460, "lng": 78.550,
         "need": 2, "population": 400},
        {"id": "sh-market", "name": "Market Hall", "lat": 17.380, "lng": 78.440,
         "need": 1, "population": 150},
        # Ridge sits under the seeded storm cell: its routes start REFUSED,
        # then clear as the storm drifts. The demo shows refusal, then rescue.
        {"id": "sh-ridge", "name": "Ridge Outpost", "lat": 17.490, "lng": 78.560,
         "need": 2, "population": 300},
    ]:
        store.put("shelters", s)
    for d in [
        {"id": "dp-north", "name": "North Depot", "lat": 17.500, "lng": 78.500,
         "stock": {"water": 1000, "food": 800, "medicine": 200}},
        {"id": "dp-south", "name": "South Depot", "lat": 17.350, "lng": 78.420,
         "stock": {"water": 600, "food": 500, "blankets": 300}},
    ]:
        store.put("depots", d)
    for v in [
        {"id": "v-1", "name": "Truck Alpha", "lat": 17.500, "lng": 78.500,
         "capacity": 300, "status": st.TRUCK_IDLE},
        {"id": "v-2", "name": "Truck Beta", "lat": 17.500, "lng": 78.500,
         "capacity": 300, "status": st.TRUCK_IDLE},
        {"id": "v-3", "name": "Truck Gamma", "lat": 17.350, "lng": 78.420,
         "capacity": 200, "status": st.TRUCK_IDLE},
        {"id": "v-4", "name": "Truck Delta", "lat": 17.350, "lng": 78.420,
         "capacity": 200, "status": st.TRUCK_IDLE},
        {"id": "v-5", "name": "Van Echo", "lat": 17.500, "lng": 78.500,
         "capacity": 100, "status": st.TRUCK_IDLE},
    ]:
        store.put("vehicles", v)
    store.put("weather", {"id": "storm", "lat": 17.490, "lng": 78.560,
                          "radius_km": 4.0, "severity": 0.9, "tick": 0})
    return True


def load_world(store) -> dict:
    storm = store.get("weather", "storm") or {}
    return {
        "shelters": store.list_all("shelters"),
        "depots": store.list_all("depots"),
        "vehicles": store.list_all("vehicles"),
        "orders": store.list_all("orders"),
        "dispatches": store.list_all("dispatches"),
        "storm": storm,
    }


def save_world(store, world: dict) -> None:
    for col in ("depots", "vehicles", "orders", "dispatches"):
        for doc in world[col]:
            store.update(col, doc["id"], doc)
    if world.get("storm"):
        store.update("weather", "storm", world["storm"])
