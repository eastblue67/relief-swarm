"""Dispatcher: the coordinating agent.

Priority decides WHAT goes first. Inventory decides WHERE stock comes from.
Routing decides WHICH path is safe. Fleet decides WHO drives. Every dispatch
keeps its full reason chain so judges see the swarm thinking.
"""

from __future__ import annotations

import secrets as _secrets
import time

from services.gemini import ai_available as _ai_on

from agents import fleet as fleet_agent
from agents import inventory as inventory_agent
from agents import routing as routing_agent
from agents import status as st
from agents import weather as weather_agent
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
    queued = [o for o in orders if o.get("status") == st.ORDER_QUEUED]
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

    storm = world["storm"]
    excluded: set[str] = set()
    while True:
        candidates = [d for d in world["depots"] if d["id"] not in excluded]
        plan, missing = inventory_agent.allocate(order.get("items", {}), candidates)
        if plan is None:
            if excluded:
                return {"ok": False,
                        "reason": f"no safe route to {shelter.get('name')} "
                                  f"(reachable depots lack {missing})"}
            return {"ok": False, "reason": f"out of stock: {missing}"}
        legs: list[dict] = []
        reserved: list[dict] = []
        total_load = 0
        ai_ms = 0.0
        refused_from: str | None = None
        short_trucks: int | None = None
        for depot_id, items in plan.items():
            depot = depots[depot_id]
            route = routing_agent.score_route(depot, shelter, storm)
            if route["refused"]:
                refused_from = depot_id
                break
            load = sum(items.values())
            carriers = fleet_agent.pick_carriers(
                world["vehicles"], depot["lat"], depot["lng"], load
            )
            if carriers is None:
                short_trucks = load
                break
            for v in carriers:
                v["status"] = st.TRUCK_EN_ROUTE  # reserve: later legs pick others
            reserved.extend(carriers)
            total_load += load
            started = time.perf_counter()
            explanation = explain_route(route, storm) or "; ".join(route["reasons"])
            ai_ms += (time.perf_counter() - started) * 1000
            legs.append({
                "depot_id": depot_id,
                "depot_name": depot.get("name"),
                "items": items,
                "load": load,
                "vehicle_ids": [v["id"] for v in carriers],
                "route": route,
                "explanation": explanation,
            })
        else:
            break  # every leg routed and trucked: dispatch below
        for v in reserved:
            v["status"] = st.TRUCK_IDLE  # release: retrying without a depot
        if refused_from is not None:
            excluded.add(refused_from)
            continue  # reroute around the storm via the next depot
        return {"ok": False,
                "reason": f"no idle trucks can carry {short_trucks} units"}

    code = "RW-" + "".join(_secrets.choice(CODE_ALPHABET) for _ in range(5))
    dispatch = {
        "order_id": order["id"],
        "shelter_id": shelter["id"],
        "legs": legs,
        "total_load": total_load,
        "state": st.DISPATCH_ASSIGNED,
        "ai_mode": "gemini" if _ai_on() else "fallback",
        "ai_ms": round(ai_ms, 1),
        "code": code,
        "events": [f"dispatch {code} created: {len(legs)} leg(s), {total_load} units"],
        "created_at": time.time(),
    }
    return {"ok": True, "dispatch": dispatch, "plan": plan}


def tick(world: dict) -> list[str]:
    """Advance the world one step: storm drifts, trucks move, arrivals land."""
    notes: list[str] = []
    world["storm"] = weather_agent.drift(world["storm"])
    shelters = {s["id"]: s for s in world["shelters"]}
    for dispatch in world["dispatches"]:
        if dispatch.get("state") in (st.DISPATCH_DELIVERED,):
            continue
        shelter = shelters.get(dispatch["shelter_id"])
        all_here = True
        for leg in dispatch["legs"]:
            for vid in leg["vehicle_ids"]:
                vehicle = next(v for v in world["vehicles"] if v["id"] == vid)
                if vehicle.get("status") != st.TRUCK_EN_ROUTE:
                    continue
                arrived = fleet_agent.move_toward(
                    vehicle, shelter["lat"], shelter["lng"]
                )
                if arrived:
                    vehicle["status"] = st.TRUCK_IDLE
                    vehicle.pop("dispatch_id", None)
                    notes.append(f"{vehicle.get('name')} reached {shelter.get('name')}")
                else:
                    all_here = False
        dispatch["state"] = st.DISPATCH_EN_ROUTE if dispatch["state"] == st.DISPATCH_ASSIGNED else dispatch["state"]
        if all_here:
            dispatch["state"] = st.DISPATCH_DELIVERED
            dispatch["events"].append("all legs arrived — delivered")
            notes.append(f"dispatch {dispatch.get('code')} delivered")
    return notes
