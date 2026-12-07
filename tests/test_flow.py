import app as appmod
from services import store


def _client():
    store.reset()
    client = appmod.app.test_client()
    assert client.get("/").status_code == 200  # seeds the world
    return client


def test_pages_and_health():
    client = _client()
    for path in ["/", "/orders", "/fleet", "/supplies"]:
        assert client.get(path).status_code == 200, path
    health = client.get("/health").get_json()
    assert health["ok"] is True


def test_security_headers_on_every_page():
    client = _client()
    for path in ["/", "/orders", "/fleet", "/supplies", "/health"]:
        resp = client.get(path)
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("X-Frame-Options") == "DENY"
        assert "strict-origin" in resp.headers.get("Referrer-Policy", "")


def test_full_flow_request_to_delivered():
    client = _client()
    resp = client.post("/orders", data={
        "shelter_id": "sh-river",
        "items": "water:200, food:100",
    })
    assert resp.status_code == 200
    assert b"swarm assigned" in resp.data
    assert resp.data.count(b"Riverside Camp") == 2  # form option + one listing

    orders = store.list_all("orders")
    assert len(orders) == 1 and orders[0]["status"] == "assigned"
    dispatches = store.list_all("dispatches")
    assert len(dispatches) == 1
    assert store.list_all("vehicles")[0]["status"] in ("en-route", "idle")

    for _ in range(12):
        assert client.post("/tick").status_code == 302
        if store.list_all("orders")[0]["status"] == "delivered":
            break
    assert store.list_all("orders")[0]["status"] == "delivered"
    assert store.list_all("dispatches")[0]["state"] == "delivered"

    dispatch_id = store.list_all("dispatches")[0]["id"]
    assert client.get(f"/dispatch/{dispatch_id}").status_code == 200


def test_blocked_order_renders_with_reason():
    client = _client()
    store.update("weather", "storm", {"lat": 17.460, "lng": 78.490,
                                      "radius_km": 8.0, "severity": 0.9})
    resp = client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    assert resp.status_code == 200
    assert b"still blocked" in resp.data
    assert b"no safe route" in resp.data
    orders = store.list_all("orders")
    assert len(orders) == 1 and orders[0]["status"] == "blocked"


def test_tick_retries_blocked_order_on_its_own():
    client = _client()
    store.update("weather", "storm", {"lat": 17.460, "lng": 78.490,
                                      "radius_km": 8.0, "severity": 0.9})
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    assert store.list_all("orders")[0]["status"] == "blocked"
    store.update("weather", "storm", {"lat": 19.000, "lng": 80.000,
                                      "radius_km": 1.0, "severity": 0.2})
    client.post("/tick")
    assert store.list_all("orders")[0]["status"] == "assigned"
    assert store.list_all("dispatches")[0]["state"] in ("assigned", "en-route")


def test_map_draws_routes_and_storm_pill():
    client = _client()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    home = client.get("/").data.decode()
    assert 'class="m-route"' in home
    assert "storm-severe" in home
    assert "m-shelter" in home and "m-truck" in home


def test_reset_wipes_and_reseeds():
    client = _client()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    assert store.list_all("orders")
    assert client.post("/reset", follow_redirects=False).status_code == 302
    assert store.list_all("orders") == []
    assert len(store.list_all("shelters")) == 3


def test_oversized_body_rejected():
    client = _client()
    resp = client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:" + "9" * 600000})
    assert resp.status_code == 413
    assert store.list_all("orders") == []


def test_cancel_stops_retry_and_serving():
    client = _client()
    store.update("weather", "storm", {"lat": 17.460, "lng": 78.490,
                                      "radius_km": 8.0, "severity": 0.9})
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    order_id = store.list_all("orders")[0]["id"]
    assert store.get("orders", order_id)["status"] == "blocked"
    assert client.post(f"/order/{order_id}/cancel",
                       follow_redirects=False).status_code == 302
    assert store.get("orders", order_id)["status"] == "cancelled"
    client.post("/tick")
    assert store.get("orders", order_id)["status"] == "cancelled"
    assert store.list_all("dispatches") == []
    assert client.post("/order/nope/cancel").status_code == 404


def test_search_and_status_filters():
    client = _client()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    page = client.get("/orders?q=blankets").data.decode()
    assert "Riverside Camp" not in page.replace(
        '<option value="sh-river">Riverside Camp', "")
    assert "Riverside Camp" in client.get("/orders?q=riverside").data.decode()
    assert "Riverside Camp" in client.get("/orders?status=assigned").data.decode()
    assert "No orders yet" in client.get("/orders?status=delivered").data.decode()
    assert "Truck Beta" in client.get("/fleet?status=idle").data.decode()
    assert "Truck Alpha" in client.get("/fleet?status=en-route").data.decode()
    assert "Truck Alpha" not in client.get("/fleet?status=idle").data.decode()


def test_demo_order_and_eta():
    client = _client()
    resp = client.post("/demo-order")
    assert resp.status_code == 200
    assert b"Demo request sent" in resp.data
    dispatch = store.list_all("dispatches")[0]
    page = client.get(f"/dispatch/{dispatch['id']}").data.decode()
    assert "Farthest truck" in page and "km from" in page
    home = client.get("/").data.decode()
    assert "Live activity" in home and "Shelter needs" in home
    assert "leaflet" in home.lower()


def test_ai_brief_falls_back_without_key_and_directions_link():
    from services import gemini
    assert gemini.ai_available() is False
    assert gemini.situation_brief(0, "mild cell", 0, 0, 0) is None
    client = _client()
    assert "AI brief offline" in client.get("/").data.decode()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    dispatch = store.list_all("dispatches")[0]
    page = client.get(f"/dispatch/{dispatch['id']}").data.decode()
    assert "maps/dir/?api=1" in page


def test_validation_rejects_bad_requests():
    client = _client()
    bad_items = client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:abc"})
    assert bad_items.status_code == 200
    unknown = client.post("/orders", data={
        "shelter_id": "nowhere", "items": "water:10"})
    assert unknown.status_code == 200
    assert store.list_all("orders") == []
    assert client.get("/dispatch/nope").status_code == 404
