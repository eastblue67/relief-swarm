"""Relief Swarm: autonomous emergency response and supply coordination."""

from __future__ import annotations

import os
import re
from datetime import datetime

from flask import Flask, abort, redirect, render_template, request, url_for

from agents import dispatcher as swarm
from agents import inventory as inventory_agent
from agents import weather as weather_agent
from services import store
from services.gemini import ai_available
from services.store import using_firestore
from sim import scenario

app = Flask(__name__)

_last_notes: list[str] = []


# ---------- helpers ----------


def _world() -> dict:
    scenario.seed(store)
    return scenario.load_world(store)


def _save(world: dict) -> None:
    scenario.save_world(store, world)


ITEM_RE = re.compile(r"^[a-z][a-z0-9 ]{1,30}$")


def parse_items(raw: str) -> tuple[dict, list[str]]:
    """Parse 'water:200, food:100' into {water: 200}. Returns (items, errors)."""
    errors: list[str] = []
    items: dict[str, int] = {}
    parts = [p.strip() for p in (raw or "").split(",") if p.strip()]
    if not parts:
        return {}, ["List at least one item like water:200."]
    if len(parts) > 6:
        return {}, ["At most 6 item lines per order."]
    for part in parts:
        if ":" not in part:
            errors.append(f"'{part}' needs a quantity like {part}:100.")
            continue
        name, qty = part.split(":", 1)
        name, qty = name.strip().lower(), qty.strip()
        if not ITEM_RE.match(name):
            errors.append(f"Bad item name '{name}'.")
            continue
        try:
            qty = int(qty)
        except ValueError:
            errors.append(f"Quantity for '{name}' must be a whole number.")
            continue
        if not 1 <= qty <= 2000:
            errors.append(f"Quantity for '{name}' must be 1-2000.")
            continue
        items[name] = items.get(name, 0) + qty
    if not errors and sum(items.values()) > 2000:
        errors.append("Total units per order must be 2000 or fewer.")
    return items, errors


def _autonomous_dispatch(order: dict, world: dict) -> str:
    """Try to serve a new order immediately. Returns a status line."""
    result = swarm.assign(order, world)
    if not result["ok"]:
        store.update("orders", order["id"],
                     {"status": "blocked", "reason": result["reason"]})
        order["status"] = "blocked"
        return f"queued as blocked: {result['reason']}"
    dispatch = store.put("dispatches", result["dispatch"])
    depots_by_id = {d["id"]: d for d in world["depots"]}
    inventory_agent.commit(result["plan"], depots_by_id)
    for leg in dispatch["legs"]:
        for vid in leg["vehicle_ids"]:
            vehicle = next(v for v in world["vehicles"] if v["id"] == vid)
            vehicle["status"] = "en-route"
            vehicle["dispatch_id"] = dispatch["id"]
    store.update("orders", order["id"],
                 {"status": "assigned", "dispatch_id": dispatch["id"]})
    return f"swarm assigned {dispatch['code']} ({dispatch['total_load']} units)"


# ---------- routes ----------


@app.get("/")
def index():
    world = _world()
    shelters = {s["id"]: s for s in world["shelters"]}
    active = [d for d in world["dispatches"] if d.get("state") != "delivered"]
    recent = sorted(world["dispatches"],
                    key=lambda d: d.get("created_at", 0), reverse=True)[:5]
    queued = [o for o in world["orders"] if o.get("status") in ("queued", "blocked")]
    return render_template(
        "index.html",
        storm=world["storm"],
        storm_text=weather_agent.describe(world["storm"]) if world["storm"] else "no storm",
        shelters=world["shelters"],
        vehicles=world["vehicles"],
        active=active,
        recent=recent,
        queued=queued,
        shelter_names={s["id"]: s["name"] for s in world["shelters"]},
        notes=_last_notes,
        ai_on=ai_available(),
        db="Firestore" if using_firestore() else "in-memory (set GOOGLE_CLOUD_PROJECT for Firestore)",
    )


@app.route("/orders", methods=["GET", "POST"])
def orders():
    errors: list[str] = []
    message = ""
    if request.method == "POST":
        shelter_id = (request.form.get("shelter_id") or "").strip()
        items, errors = parse_items(request.form.get("items") or "")
        if shelter_id not in {s["id"] for s in store.list_all("shelters")}:
            errors.append("Choose a known shelter.")
        if not errors:
            world = _world()
            order = store.put("orders", {"shelter_id": shelter_id,
                                         "items": items, "status": "queued"})
            # put() already registers the order; never append it again or
            # the confirmation page lists it twice.
            message = _autonomous_dispatch(order, world)
            _save(world)
    world = _world()
    shelters = {s["id"]: s for s in world["shelters"]}
    annotated = []
    for o in world["orders"]:
        o = dict(o)
        o["priority"] = swarm.priority(o, shelters.get(o.get("shelter_id"), {}))
        o["shelter_name"] = shelters.get(o.get("shelter_id"), {}).get("name", "?")
        annotated.append(o)
    annotated.sort(key=lambda o: o["priority"], reverse=True)
    return render_template("orders.html", orders=annotated,
                           shelters=world["shelters"],
                           errors=errors, message=message)


@app.get("/fleet")
def fleet():
    world = _world()
    dispatches = {d["id"]: d for d in world["dispatches"]}
    return render_template("fleet.html", vehicles=world["vehicles"],
                           dispatches=dispatches)


@app.get("/supplies")
def supplies():
    world = _world()
    return render_template("supplies.html", depots=world["depots"])


@app.get("/dispatch/<dispatch_id>")
def dispatch_detail(dispatch_id: str):
    world = _world()
    dispatch = next((d for d in world["dispatches"] if d["id"] == dispatch_id), None)
    if not dispatch:
        abort(404)
    shelters = {s["id"]: s for s in world["shelters"]}
    vehicles = {v["id"]: v for v in world["vehicles"]}
    return render_template("dispatch.html", dispatch=dispatch,
                           shelter=shelters.get(dispatch["shelter_id"], {}),
                           vehicles=vehicles)


@app.post("/tick")
def tick():
    global _last_notes
    world = _world()
    notes = swarm.tick(world)
    _save(world)
    for dispatch in world["dispatches"]:
        if dispatch.get("state") == "delivered":
            order = next((o for o in world["orders"]
                          if o.get("id") == dispatch.get("order_id")), None)
            if order is not None and order.get("status") != "delivered":
                store.update("orders", order["id"], {"status": "delivered"})
    _last_notes = notes or ["tick: storm drifted, no arrivals yet"]
    return redirect(url_for("index"))


@app.get("/health")
def health():
    world_storm = (store.get("weather", "storm") or {})
    return {"ok": True, "ai": ai_available(),
            "firestore": using_firestore(),
            "tick": world_storm.get("tick", 0)}


@app.template_filter("dt")
def _dt(epoch) -> str:
    try:
        return datetime.fromtimestamp(float(epoch)).strftime("%d %b, %H:%M")
    except (TypeError, ValueError):
        return ""


if __name__ == "__main__":
    app.run(
        host="0.0.0.0",
        port=int(os.environ.get("PORT", 8080)),
        debug=os.environ.get("FLASK_DEBUG") == "1",
    )
