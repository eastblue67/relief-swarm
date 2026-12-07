from agents import fleet as fleet_agent
from agents import routing as routing_agent


def _place(id_, lat, lng, **kw):
    base = {"id": id_, "lat": lat, "lng": lng}
    base.update(kw)
    return base


def _storm(lat=0.0, lng=0.1, radius_km=8.0, severity=0.9):
    return {"lat": lat, "lng": lng, "radius_km": radius_km, "severity": severity}


def test_safe_route_beats_flooded_route():
    shelter = _place("sh", 0.0, 0.2)
    near = _place("dp-near", 0.0, 0.0)  # path runs through the storm
    far = _place("dp-far", 0.3, 0.2)  # path stays clear of it
    storm = _storm()
    assert routing_agent.score_route(near, shelter, storm)["refused"]
    best = routing_agent.best_route([near, far], shelter, storm)
    assert best is not None and best["depot_id"] == "dp-far"


def test_all_routes_refused_returns_none():
    shelter = _place("sh", 0.0, 0.2)
    depot = _place("dp", 0.0, 0.0)
    storm = _storm(radius_km=30.0)
    assert routing_agent.best_route([depot], shelter, storm) is None


def test_overload_rejected_and_split_load_chosen():
    vehicles = [
        {"id": "a", "capacity": 300, "status": "idle", "lat": 0.0, "lng": 0.0},
        {"id": "b", "capacity": 200, "status": "idle", "lat": 0.0, "lng": 0.0},
    ]
    assert fleet_agent.pick_carriers(vehicles, 0.0, 0.0, 600) is None
    assert not fleet_agent.can_carry(vehicles[1], 250)
    two = fleet_agent.pick_carriers(vehicles, 0.0, 0.0, 400)
    assert two is not None and len(two) == 2
    one = fleet_agent.pick_carriers(vehicles, 0.0, 0.0, 150)
    assert one is not None and len(one) == 1
