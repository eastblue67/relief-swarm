"""Relief Swarm: autonomous emergency response and supply coordination."""

from __future__ import annotations

import html as _html
import os
import re
from datetime import datetime

from flask import Flask, abort, redirect, render_template, request, url_for

from agents import dispatcher as swarm
from agents import inventory as inventory_agent
from agents import weather as weather_agent
from agents.routing import haversine_km
from services import store
from services.gemini import ai_available, situation_brief
from services.store import using_firestore, wipe_all
from sim import scenario

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024  # forms only, no uploads


@app.after_request
def _security_headers(response):
    """Baseline hardening: no sniffing, no framing, tight referrer."""
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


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


def _serve_order(order: dict, world: dict) -> str | None:
    """Try to serve one order. Returns a note on change, None when still stuck."""
    if order.get("status") not in ("queued", "blocked"):
        return None
    result = swarm.assign(order, world)
    if not result["ok"]:
        reason = result["reason"]
        if order.get("status") != "blocked" or order.get("reason") != reason:
            store.update("orders", order["id"],
                         {"status": "blocked", "reason": reason})
            order["status"] = "blocked"
            order["reason"] = reason
            return f"order for {order.get('shelter_id')} still blocked: {reason}"
        return None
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
    order["status"] = "assigned"
    return f"swarm assigned {dispatch['code']} ({dispatch['total_load']} units)"


def _autonomous_dispatch(order: dict, world: dict) -> str:
    """Try to serve a new order immediately. Returns a status line."""
    return _serve_order(order, world) or "queued"


# ---------- routes ----------


@app.get("/")
def index():
    world = _world()
    shelters = {s["id"]: s for s in world["shelters"]}
    active = [d for d in world["dispatches"] if d.get("state") != "delivered"]
    severity = (world.get("storm") or {}).get("severity", 0)
    storm_level = "severe" if severity >= 0.7 else "moderate" if severity >= 0.4 else "mild"
    progress = {"assigned": 25, "en-route": 65, "delivered": 100}
    activity = []
    for d in sorted(world["dispatches"], key=lambda x: x.get("created_at", 0),
                    reverse=True)[:8]:
        for event in d.get("events", [])[-2:]:
            activity.append(f"{d.get('code')}: {event}")
    needs = []
    for s in sorted(world["shelters"], key=lambda x: x.get("need", 0), reverse=True):
        open_units = sum(sum(o.get("items", {}).values())
                         for o in world["orders"]
                         if o.get("shelter_id") == s["id"]
                         and o.get("status") in ("queued", "blocked", "assigned"))
        needs.append({"name": s["name"], "need": s.get("need", 1),
                      "population": s.get("population", 0),
                      "open_units": open_units})
    depots_by_id = {d["id"]: d for d in world["depots"]}
    shelters_by_id = {s["id"]: s for s in world["shelters"]}
    routes = []
    for d in active:
        shelter = shelters_by_id.get(d.get("shelter_id"), {})
        for leg in d.get("legs", []):
            depot = depots_by_id.get(leg.get("depot_id"), {})
            routes.append({
                "code": d.get("code", ""),
                "from": [depot.get("lat", 0), depot.get("lng", 0)],
                "to": [shelter.get("lat", 0), shelter.get("lng", 0)],
            })
    map_data = {
        "shelters": [{"name": s["name"], "lat": s["lat"], "lng": s["lng"],
                      "need": s.get("need", 1)} for s in world["shelters"]],
        "depots": [{"name": d["name"], "lat": d["lat"], "lng": d["lng"]}
                   for d in world["depots"]],
        "vehicles": [{"name": v["name"], "lat": v["lat"], "lng": v["lng"],
                      "status": v.get("status")} for v in world["vehicles"]],
        "storm": world.get("storm") or {},
        "routes": routes,
    }
    recent = sorted(world["dispatches"],
                    key=lambda d: d.get("created_at", 0), reverse=True)[:5]
    queued = [o for o in world["orders"] if o.get("status") in ("queued", "blocked")]
    storm_text_full = weather_agent.describe(world["storm"]) if world["storm"] else "no storm"
    brief = situation_brief(
        (world.get("storm") or {}).get("tick", 0), storm_text_full,
        len(queued),
        sum(1 for v in world["vehicles"] if v.get("status") == "en-route"),
        sum(1 for d in world["dispatches"] if d.get("state") == "delivered"),
    )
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
        map_svg=render_map(world),
        storm_level=storm_level,
        progress=progress,
        activity=activity,
        needs=needs,
        map_data=map_data,
        ai_brief=brief,
        ai_on=ai_available(),
        db="Firestore" if using_firestore() else "in-memory (set GOOGLE_CLOUD_PROJECT for Firestore)",
    )


def _filter_orders(orders: list[dict], shelters: dict,
                   query: str, status: str) -> list[dict]:
    query = (query or "").strip().lower()[:100]
    out = []
    for o in orders:
        if status and o.get("status") != status:
            continue
        if query:
            hay = " ".join([shelters.get(o.get("shelter_id"), {}).get("name", ""),
                             *o.get("items", {}).keys()]).lower()
            if query not in hay:
                continue
        out.append(o)
    return out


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
    query = (request.args.get("q") or "").strip()[:100]
    status = (request.args.get("status") or "").strip()[:20]
    if status not in ("", "queued", "blocked", "assigned", "delivered", "cancelled"):
        status = ""
    shown = _filter_orders(annotated, shelters, query, status)
    return render_template("orders.html", orders=shown,
                           shelters=world["shelters"],
                           errors=errors, message=message,
                           query=query, status=status)


@app.get("/fleet")
def fleet():
    world = _world()
    dispatches = {d["id"]: d for d in world["dispatches"]}
    status = (request.args.get("status") or "").strip()[:20]
    if status not in ("", "idle", "en-route"):
        status = ""
    vehicles = [v for v in world["vehicles"] if not status or v.get("status") == status]
    return render_template("fleet.html", vehicles=vehicles,
                           dispatches=dispatches, status=status)


@app.post("/order/<order_id>/cancel")
def order_cancel(order_id: str):
    order = store.get("orders", order_id)
    if not order:
        abort(404)
    if order.get("status") in ("queued", "blocked"):
        store.update("orders", order_id, {"status": "cancelled"})
    return redirect(url_for("orders"))


@app.post("/demo-order")
def demo_order():
    """One-click stage demo: the canonical Riverside relief request."""
    world = _world()
    order = store.put("orders", {"shelter_id": "sh-river",
                                 "items": {"water": 200, "food": 100},
                                 "status": "queued", "demo": True})
    message = _autonomous_dispatch(order, world)
    _save(world)
    return render_template("orders.html", orders=[],
                           shelters=world["shelters"],
                           errors=[], message="Demo request sent. " + message,
                           query="", status="")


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
    shelter = shelters.get(dispatch["shelter_id"], {})
    depots = {d["id"]: d for d in world["depots"]}
    origins = {did: f"{d.get('lat')},{d.get('lng')}" for did, d in depots.items()}
    dest = f"{shelter.get('lat', 0)},{shelter.get('lng', 0)}"
    remaining = {}
    for leg in dispatch.get("legs", []):
        gaps = [haversine_km(vehicles[vid]["lat"], vehicles[vid]["lng"],
                             shelter.get("lat", 0), shelter.get("lng", 0))
                for vid in leg.get("vehicle_ids", []) if vid in vehicles]
        remaining[leg.get("depot_id")] = round(max(gaps), 1) if gaps else 0.0
    return render_template("dispatch.html", dispatch=dispatch,
                           shelter=shelter, vehicles=vehicles,
                           remaining=remaining, origins=origins, dest=dest)


@app.post("/tick")
def tick():
    global _last_notes
    world = _world()
    notes = swarm.tick(world)
    # The swarm retries stuck orders on its own: a storm that drifts away
    # unblocks them without any human click.
    for order in sorted(world["orders"], key=lambda o: o.get("created_at", 0))[:6]:
        note = _serve_order(order, world)
        if note:
            notes.append(note)
    _save(world)
    for dispatch in world["dispatches"]:
        if dispatch.get("state") == "delivered":
            order = next((o for o in world["orders"]
                          if o.get("id") == dispatch.get("order_id")), None)
            if order is not None and order.get("status") != "delivered":
                store.update("orders", order["id"], {"status": "delivered"})
    _last_notes = notes or ["tick: storm drifted, no arrivals yet"]
    return redirect(url_for("index"))


@app.post("/reset")
def reset():
    """Wipe the demo world and reseed. For stage demos, not for grading."""
    global _last_notes
    wipe_all()
    _last_notes = ["world reset — fresh scenario seeded"]
    _world()
    return redirect(url_for("index"))


@app.get("/health")
def health():
    world_storm = (store.get("weather", "storm") or {})
    return {"ok": True, "ai": ai_available(),
            "firestore": using_firestore(),
            "tick": world_storm.get("tick", 0)}


def render_map(world: dict, width: int = 640, height: int = 360) -> str:
    """Server-side SVG command map: shelters, depots, trucks, storm."""
    pts = [(s["lat"], s["lng"]) for s in world["shelters"]]
    pts += [(d["lat"], d["lng"]) for d in world["depots"]]
    pts += [(v["lat"], v["lng"]) for v in world["vehicles"]]
    storm = world.get("storm") or {}
    if storm:
        pts.append((storm["lat"], storm["lng"]))
    if not pts:
        return ""
    lats = [p[0] for p in pts]
    lngs = [p[1] for p in pts]
    pad_lat = (max(lats) - min(lats)) * 0.25 + 0.02
    pad_lng = max((max(lngs) - min(lngs)) * 0.25 + 0.02, 0.02)

    def xy(lat: float, lng: float) -> tuple[float, float]:
        x = (lng - (min(lngs) - pad_lng)) / ((max(lngs) + pad_lng) - (min(lngs) - pad_lng))
        y = 1 - (lat - (min(lats) - pad_lat)) / ((max(lats) + pad_lat) - (min(lats) - pad_lat))
        return round(x * width, 1), round(y * height, 1)

    parts = [f'<svg viewBox="0 0 {width} {height}" role="img" '
             'aria-label="Live map of shelters, depots, vehicles and storm">']
    shelters_by_id = {s["id"]: s for s in world.get("shelters", [])}
    depots_by_id = {d["id"]: d for d in world.get("depots", [])}
    for dispatch in world.get("dispatches", []):
        if dispatch.get("state") == "delivered":
            continue
        shelter = shelters_by_id.get(dispatch.get("shelter_id"))
        if not shelter:
            continue
        sx, sy = xy(shelter["lat"], shelter["lng"])
        for leg in dispatch.get("legs", []):
            depot = depots_by_id.get(leg.get("depot_id"))
            if not depot:
                continue
            dx, dy = xy(depot["lat"], depot["lng"])
            parts.append(
                f'<line x1="{dx}" y1="{dy}" x2="{sx}" y2="{sy}" '
                f'class="m-route"><title>Route {dispatch.get("code", "")}</title></line>'
            )
    if storm:
        cx, cy = xy(storm["lat"], storm["lng"])
        r = storm["radius_km"] / 111.0 / ((max(lngs) + pad_lng) - (min(lngs) - pad_lng)) * width
        parts.append(
            f'<circle cx="{cx}" cy="{cy}" r="{round(r, 1)}" fill="rgba(255,77,109,.22)" '
            f'stroke="#ff4d6d" stroke-width="2"/>'
            f'<text x="{cx}" y="{cy}" class="maplabel" text-anchor="middle">STORM</text>'
        )
    for d in world["depots"]:
        x, y = xy(d["lat"], d["lng"])
        name = _html.escape(d.get("name", ""))
        parts.append(
            f'<rect x="{x - 7}" y="{y - 7}" width="14" height="14" rx="3" class="m-depot"/>'
            f'<text x="{x}" y="{y + 24}" class="maplabel" text-anchor="middle">{name}</text>'
        )
    for s in world["shelters"]:
        x, y = xy(s["lat"], s["lng"])
        name = _html.escape(s.get("name", ""))
        parts.append(
            f'<circle cx="{x}" cy="{y}" r="8" class="m-shelter"/>'
            f'<text x="{x}" y="{y - 13}" class="maplabel" text-anchor="middle">{name}</text>'
        )
    for v in world["vehicles"]:
        x, y = xy(v["lat"], v["lng"])
        cls = "m-truck-moving" if v.get("status") == "en-route" else "m-truck"
        name = _html.escape(v.get("name", ""))
        parts.append(
            f'<circle cx="{x}" cy="{y}" r="5" class="{cls}">'
            f'<title>{name} ({v.get("status")})</title></circle>'
        )
    parts.append("</svg>")
    return "".join(parts)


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
