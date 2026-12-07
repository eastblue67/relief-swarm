from agents import dispatcher as swarm


def _world():
    return {
        "shelters": [
            {"id": "big", "name": "Big Camp", "lat": 0.0, "lng": 0.0,
             "need": 3, "population": 800},
            {"id": "small", "name": "Small Hall", "lat": 1.0, "lng": 1.0,
             "need": 1, "population": 150},
        ],
        "depots": [
            {"id": "dp", "name": "Depot", "lat": 0.5, "lng": 0.5,
             "stock": {"water": 1000, "food": 800}},
        ],
        "vehicles": [
            {"id": "v1", "name": "T1", "lat": 0.5, "lng": 0.5,
             "capacity": 500, "status": "idle"},
        ],
        "orders": [],
        "dispatches": [],
        "storm": {"lat": 9.0, "lng": 9.0, "radius_km": 1.0,
                  "severity": 0.9, "tick": 0},
    }


def test_priority_serves_biggest_need_first():
    world = _world()
    shelters = {s["id"]: s for s in world["shelters"]}
    low = {"id": "o-low", "shelter_id": "small", "items": {"water": 10},
           "status": "queued", "created_at": 1.0}
    high = {"id": "o-high", "shelter_id": "big", "items": {"water": 10},
            "status": "queued", "created_at": 2.0}
    assert swarm.next_queued([low, high], shelters, now=100.0)["id"] == "o-high"


def test_out_of_stock_blocks_with_reason():
    world = _world()
    order = {"id": "o1", "shelter_id": "big", "items": {"vaccines": 10},
             "status": "queued", "created_at": 1.0}
    result = swarm.assign(order, world)
    assert result["ok"] is False
    assert "out of stock" in result["reason"]


def test_no_safe_route_blocks_with_reason():
    world = _world()
    world["storm"] = {"lat": 0.25, "lng": 0.25, "radius_km": 60.0,
                      "severity": 0.9, "tick": 0}
    order = {"id": "o1", "shelter_id": "big", "items": {"water": 10},
             "status": "queued", "created_at": 1.0}
    result = swarm.assign(order, world)
    assert result["ok"] is False
    assert "no safe route" in result["reason"]


def test_failed_multileg_releases_reserved_trucks():
    world = _world()
    order = {"id": "o-big", "shelter_id": "big", "items": {"water": 1100},
             "status": "queued", "created_at": 1.0}
    result = swarm.assign(order, world)
    assert result["ok"] is False  # second leg finds no idle trucks left
    assert all(v["status"] == "idle" for v in world["vehicles"])


def test_assign_creates_coded_dispatch():
    world = _world()
    order = {"id": "o1", "shelter_id": "big", "items": {"water": 100},
             "status": "queued", "created_at": 1.0}
    result = swarm.assign(order, world)
    assert result["ok"] is True
    dispatch = result["dispatch"]
    assert dispatch["code"].startswith("RW-")
    assert dispatch["legs"] and dispatch["legs"][0]["vehicle_ids"] == ["v1"]
    assert dispatch["legs"][0]["route"]["refused"] is False
