"""Relief Swarm: autonomous emergency response and supply coordination."""

from __future__ import annotations

import logging as _logging
import os
import time as _time
from datetime import datetime
from urllib.parse import urlparse as _urlparse

from flask import Flask, abort, g, redirect, render_template, request, url_for

from agents import dispatcher as swarm
from agents import inventory as inventory_agent
from agents import status as st
from agents import weather as weather_agent
from agents.routing import haversine_km
from agents.routing import score_route as routing_score
from services import store
from services.gemini import ai_available, situation_brief
from services.map_svg import render_map
from services.store import using_firestore, wipe_all
from services.validation import clean_query, is_item_id, parse_items
from sim import scenario

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 512 * 1024  # forms only, no uploads

_log = _logging.getLogger("relief-swarm")

# 30 order/dispatch writes per IP per minute. Demo scale never hits it;
# bots and double-click storms do. Tests reset _rate_hits between cases.
RATE_MAX = 30
RATE_WINDOW = 60.0
_rate_hits: dict[str, list[float]] = {}


def _rate_ok(ip: str) -> bool:
    now = _time.monotonic()
    hits = [t for t in _rate_hits.get(ip, []) if now - t < RATE_WINDOW]
    if len(hits) >= RATE_MAX:
        return False
    hits.append(now)
    _rate_hits[ip] = hits
    return True


@app.before_request
def _start_timer():
    g.started = _time.perf_counter()


def _same_origin() -> bool:
    """POSTs from another host's page are rejected. Plain navigation,
    curl, and tests carry no Origin/Referer and pass."""
    origin = request.headers.get("Origin") or request.headers.get("Referer")
    if not origin:
        return True
    try:
        host = (_urlparse(origin).hostname or "").lower()
    except Exception:
        return False
    return host == request.host.split(":")[0].lower()


@app.before_request
def _guard_writes():
    if request.method == "POST" and not _same_origin():
        abort(403)


@app.after_request
def _security_headers(response):
    """Hardening headers + per-request timing. No sniffing, no framing."""
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' https://unpkg.com; "
        "style-src 'self' https://unpkg.com; "
        "img-src 'self' data: https://tile.openstreetmap.org https://unpkg.com; "
        "connect-src 'self'; font-src 'self'; object-src 'none'; "
        "base-uri 'self'; frame-ancestors 'deny'"
    )
    started = getattr(g, "started", None)
    if started is not None:
        _log.info("%s %s %.1fms", request.method, request.path,
                  (_time.perf_counter() - started) * 1000)
    return response


_last_notes: list[str] = []


# ---------- helpers ----------


def _world() -> dict:
    scenario.seed(store)
    return scenario.load_world(store)


def _save(world: dict) -> None:
    scenario.save_world(store, world)


def _serve_order(order: dict, world: dict) -> str | None:
    """Try to serve one order. Returns a note on change, None when still stuck."""
    if order.get("status") not in (st.ORDER_QUEUED, st.ORDER_BLOCKED):
        return None
    result = swarm.assign(order, world)
    if not result["ok"]:
        reason = result["reason"]
        if order.get("status") != st.ORDER_BLOCKED or order.get("reason") != reason:
            store.update("orders", order["id"],
                         {"status": st.ORDER_BLOCKED, "reason": reason})
            order["status"] = st.ORDER_BLOCKED
            order["reason"] = reason
            return f"order for {order.get('shelter_id')} still blocked: {reason}"
        return None
    dispatch = store.put("dispatches", result["dispatch"])
    depots_by_id = {d["id"]: d for d in world["depots"]}
    inventory_agent.commit(result["plan"], depots_by_id)
    for leg in dispatch["legs"]:
        for vid in leg["vehicle_ids"]:
            vehicle = next(v for v in world["vehicles"] if v["id"] == vid)
            vehicle["status"] = st.TRUCK_EN_ROUTE
            vehicle["dispatch_id"] = dispatch["id"]
    store.update("orders", order["id"],
                 {"status": st.ORDER_ASSIGNED, "dispatch_id": dispatch["id"]})
    order["status"] = st.ORDER_ASSIGNED
    return f"swarm assigned {dispatch['code']} ({dispatch['total_load']} units)"


def _autonomous_dispatch(order: dict, world: dict) -> str:
    """Try to serve a new order immediately. Returns a status line."""
    return _serve_order(order, world) or st.ORDER_QUEUED


# ---------- routes ----------


@app.get("/")
def index():
    world = _world()
    shelters = {s["id"]: s for s in world["shelters"]}
    active = [d for d in world["dispatches"] if d.get("state") != st.DISPATCH_DELIVERED]
    severity = (world.get("storm") or {}).get("severity", 0)
    storm_level = "severe" if severity >= 0.7 else "moderate" if severity >= 0.4 else "mild"
    progress = {st.DISPATCH_ASSIGNED: 25, st.DISPATCH_EN_ROUTE: 65, st.DISPATCH_DELIVERED: 100}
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
                         and o.get("status") in (st.ORDER_QUEUED, st.ORDER_BLOCKED, st.ORDER_ASSIGNED))
        nearest = min(world["depots"],
                        key=lambda d: haversine_km(d["lat"], d["lng"],
                                                   s["lat"], s["lng"]))
        route = routing_score(nearest, s, world.get("storm") or {})
        if route["refused"]:
            safety = f"REFUSED from {nearest.get('name')} — swarm seeks another depot"
        elif route["risk_frac"] >= 0.3:
            safety = f"risky ({int(route['risk_frac'] * 100)}% storm overlap)"
        else:
            safety = f"clear ({route['distance_km']} km)"
        needs.append({"name": s["name"], "need": s.get("need", 1),
                      "population": s.get("population", 0),
                      "open_units": open_units, "safety": safety})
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
    queued = [o for o in world["orders"]
              if o.get("status") in (st.ORDER_QUEUED, st.ORDER_BLOCKED)]
    storm_text_full = weather_agent.describe(world["storm"]) if world["storm"] else "no storm"
    brief = situation_brief(
        (world.get("storm") or {}).get("tick", 0), storm_text_full,
        len(queued),
        sum(1 for v in world["vehicles"] if v.get("status") == st.TRUCK_EN_ROUTE),
        sum(1 for d in world["dispatches"] if d.get("state") == st.DISPATCH_DELIVERED),
    )
    return render_template(
        "index.html",
        storm=world["storm"],
        storm_text=weather_agent.describe(world["storm"]) if world["storm"] else "no storm",
        shelters=world["shelters"],
        depots=world["depots"],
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
        if not _rate_ok(request.remote_addr or "unknown"):
            abort(429)
        shelter_id = (request.form.get("shelter_id") or "").strip()
        items, errors = parse_items(request.form.get("items") or "")
        if shelter_id not in {s["id"] for s in store.list_all("shelters")}:
            errors.append("Choose a known shelter.")
        if not errors:
            world = _world()
            order = store.put("orders", {"shelter_id": shelter_id,
                                         "items": items, "status": st.ORDER_QUEUED})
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
    query = clean_query(request.args.get("q"))
    status = (request.args.get("status") or "").strip()[:20]
    if status not in ("", st.ORDER_QUEUED, st.ORDER_BLOCKED, st.ORDER_ASSIGNED,
                        st.ORDER_DELIVERED, st.ORDER_CANCELLED):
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
    if status not in ("", st.TRUCK_IDLE, st.TRUCK_EN_ROUTE):
        status = ""
    vehicles = [v for v in world["vehicles"] if not status or v.get("status") == status]
    return render_template("fleet.html", vehicles=vehicles,
                           dispatches=dispatches, status=status)


@app.post("/order/<order_id>/cancel")
def order_cancel(order_id: str):
    if not is_item_id(order_id):
        abort(404)
    order = store.get("orders", order_id)
    if not order:
        abort(404)
    if order.get("status") in (st.ORDER_QUEUED, st.ORDER_BLOCKED):
        store.update("orders", order_id, {"status": st.ORDER_CANCELLED})
    return redirect(url_for("orders"))


SCENARIOS = {
    # Ridge sits under the seeded storm: north-only medicine cannot get
    # through, so the swarm blocks with a reason, then rescues itself
    # as the cell drifts.
    "ridge-rescue": {"shelter_id": "sh-ridge", "items": {"medicine": 100}},
    # A surge cell parks over the main corridor. Watch the swarm reroute
    # around it or hold with reasons.
    "storm-surge": {"shelter_id": "sh-river", "items": {"water": 200, "food": 100},
                    "storm": {"lat": 17.460, "lng": 78.490,
                              "radius_km": 8.0, "severity": 0.9}},
}


@app.post("/scenario/<name>")
def run_scenario(name: str):
    """One-click staged crises for the stage demo."""
    if name not in SCENARIOS:
        abort(404)
    if not _rate_ok(request.remote_addr or "unknown"):
        abort(429)
    world = _world()
    spec = SCENARIOS[name]
    if "storm" in spec:
        store.update("weather", "storm", dict(spec["storm"]))
        world["storm"] = store.get("weather", "storm")
    order = store.put("orders", {"shelter_id": spec["shelter_id"],
                                 "items": dict(spec["items"]),
                                 "status": st.ORDER_QUEUED,
                                 "scenario": name})
    message = _autonomous_dispatch(order, world)
    _save(world)
    return render_template("orders.html", orders=[],
                           shelters=world["shelters"],
                           errors=[], message=f"Scenario {name}. " + message,
                           query="", status="")


@app.post("/demo-order")
def demo_order():
    """One-click stage demo: the canonical Riverside relief request."""
    if not _rate_ok(request.remote_addr or "unknown"):
        abort(429)
    world = _world()
    order = store.put("orders", {"shelter_id": "sh-river",
                                 "items": {"water": 200, "food": 100},
                                 "status": st.ORDER_QUEUED, "demo": True})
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
    if not is_item_id(dispatch_id):
        abort(404)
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
        if dispatch.get("state") == st.DISPATCH_DELIVERED:
            order = next((o for o in world["orders"]
                          if o.get("id") == dispatch.get("order_id")), None)
            if order is not None and order.get("status") != st.ORDER_DELIVERED:
                store.update("orders", order["id"], {"status": st.ORDER_DELIVERED})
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
    """Liveness only: flags, no store or AI calls, answers in milliseconds."""
    return {"ok": True, "ai": ai_available(), "firestore": using_firestore()}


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
