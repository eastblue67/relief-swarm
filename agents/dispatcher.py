"""Dispatcher: the coordinating agent.

Priority decides WHAT goes first. Inventory decides WHERE stock comes from.
Routing decides WHICH path is safe. Fleet decides WHO drives. Every dispatch
keeps its full reason chain so judges see the swarm thinking.
"""

from __future__ import annotations

import time

from agents import fleet as fleet_agent
from agents import inventory as inventory_agent
from agents import routing as routing_agent
from services.gemini import explain_route, priority_adjust

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def priority(order: dict, shelter: dict, now: float | None = None) -> float:
    """Higher means serve first. Deterministic base plus a cached AI nudge."""
    now = now if now is not None else time.time()
    age_hours = max(0.0, (now - order.get("created_at", now)) / 3600.0)
    base = int(shelter.get("need", 1)) * 2.0 + int(shelter.get("population", 0)) / 500.0
    base += min(age_hours * 0.1, 2.0)
    nudge = priority_adjust(
        shelter.get("name", ""), int(shelter.get("need", 1)),
        int(shelter.get("population", 0)), order.get("items", {}),
    )
    return round(base + (nudge or 0.0), 3)


def next_queued(orders: list[dict], shelters_by_id: dict,
                now: float | None = None) -> dict | None:
    queued = [o for o in orders if o.get("status") == "queued"]
    if not queued:
        return None
    queued.sort(
        key=lambda o: (
            priority(o, shelters_by_id.get(o.get("shelter_id"), {}), now),
            o.get("created_at", 0),
        ),
        reverse=True,
    )
    return queued[0]


def assign(order: dict, world: dict) -> dict:
    """Turn one queued order into a dispatch, or block it with a reason."""
    shelters = {s["id"]: s for s in world["shelters"]}
    depots = {d["id"]: d for d in world["depots"]}
    shelter = shelters.get(order.get("shelter_id"))
    if shelter is None:
        return {"ok": False, "reason": "unknown shelter"}

    plan, missing = inventory_agent.allocate(order.get("items", {}), world["depots"])
    if plan is None:
        return {"ok": False, "reason": f"out of stock: {missing}"}

    storm = world["storm"]
    legs = []
    reserved: list[dict] = []
    total_load = 0
    for depot_id, items in plan.items():
        depot = depots[depot_id]
        route = routing_agent.score_route(depot, shelter, storm)
        if route["refused"]:
            for v in reserved:
                v["status"] = "idle"  # release: no dispatch was created
            return {"ok": False,
                    "reason": f"no safe route from {depot.get('name')}"}
        load = sum(items.values())
        carriers = fleet_agent.pick_carriers(
            world["vehicles"], depot["lat"], depot["lng"], load
        )
        if carriers is None:
            for v in reserved:
                v["status"] = "idle"  # release: no dispatch was created
            return {"ok": False,
                    "reason": f"no idle trucks can carry {load} units"}
        for v in carriers:
            v["status"] = "en-route"  # reserve now: later legs pick others
        reserved.extend(carriers)
        total_load += load
        legs.append({
            "depot_id": depot_id,
            "depot_name": depot.get("name"),
            "items": items,
            "load": load,
            "vehicle_ids": [v["id"] for v in carriers],
            "route": route,
            "explanation": explain_route(route, storm)
                           or "; ".join(route["reasons"]),
        })

    import secrets as _secrets

    code = "RW-" + "".join(_secrets.choice(CODE_ALPHABET) for _ in range(5))
    dispatch = {
        "order_id": order["id"],
        "shelter_id": shelter["id"],
        "legs": legs,
        "total_load": total_load,
        "state": "assigned",
        "code": code,
        "events": [f"dispatch {code} created: {len(legs)} leg(s), {total_load} units"],
        "created_at": time.time(),
    }
    return {"ok": True, "dispatch": dispatch, "plan": plan}


def tick(world: dict) -> list[str]:
    """Advance the world one step: storm drifts, trucks move, arrivals land."""
    from agents import weather as weather_agent

    notes: list[str] = []
    world["storm"] = weather_agent.drift(world["storm"])
    shelters = {s["id"]: s for s in world["shelters"]}
    for dispatch in world["dispatches"]:
        if dispatch.get("state") in ("delivered",):
            continue
        shelter = shelters.get(dispatch["shelter_id"])
        all_here = True
        for leg in dispatch["legs"]:
            for vid in leg["vehicle_ids"]:
                vehicle = next(v for v in world["vehicles"] if v["id"] == vid)
                if vehicle.get("status") != "en-route":
                    continue
                arrived = fleet_agent.move_toward(
                    vehicle, shelter["lat"], shelter["lng"]
                )
                if arrived:
                    vehicle["status"] = "idle"
                    vehicle.pop("dispatch_id", None)
                    notes.append(f"{vehicle.get('name')} reached {shelter.get('name')}")
                else:
                    all_here = False
        dispatch["state"] = "en-route" if dispatch["state"] == "assigned" else dispatch["state"]
        if all_here:
            dispatch["state"] = "delivered"
            dispatch["events"].append("all legs arrived — delivered")
            notes.append(f"dispatch {dispatch.get('code')} delivered")
    return notes
