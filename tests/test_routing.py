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


def test_tie_break_is_deterministic_first_depot():
    shelter = _place("sh", 0.0, 0.2)
    a = _place("dp-a", 0.0, 0.0)
    b = _place("dp-b", 0.0, 0.0)
    storm = _storm(radius_km=0.01, severity=0.1)
    assert routing_agent.best_route([a, b], shelter, storm)["depot_id"] == "dp-a"


def test_fleet_moves_and_reports_arrival():
    v = {"id": "t", "capacity": 100, "status": "idle", "lat": 0.0, "lng": 0.0}
    assert fleet_agent.move_toward(v, 10.0, 10.0) is False
    assert (v["lat"], v["lng"]) != (0.0, 0.0)
    assert fleet_agent.move_toward(v, v["lat"], v["lng"]) is True


def test_busy_trucks_are_never_picked():
    vehicles = [
        {"id": "busy", "capacity": 500, "status": "en-route",
         "lat": 0.0, "lng": 0.0, "created_at": 0},
        {"id": "free", "capacity": 500, "status": "idle",
         "lat": 5.0, "lng": 5.0, "created_at": 0},
    ]
    picked = fleet_agent.pick_carriers(vehicles, 0.0, 0.0, 100)
    assert [v["id"] for v in picked] == ["free"]


def test_weather_severity_falls_with_distance():
    from agents import weather as weather_agent
    storm = {"lat": 0.0, "lng": 0.0, "radius_km": 10.0, "severity": 0.9}
    near = weather_agent.severity_at(storm, 0.01, 0.0)
    far = weather_agent.severity_at(storm, 5.0, 5.0)
    assert near > far >= 0.0
    assert "severe" in weather_agent.describe(storm)
    assert "mild" in weather_agent.describe({**storm, "severity": 0.1})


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
