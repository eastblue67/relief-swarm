import app as appmod
from services import store


def _client():
    store.reset()
    appmod._rate_hits.clear()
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
        "shelter_id": "sh-river", "items": "medicine:50"})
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
        "shelter_id": "sh-river", "items": "medicine:50"})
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
    assert len(store.list_all("shelters")) == 4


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
        "shelter_id": "sh-river", "items": "medicine:50"})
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


def test_rate_limit_blocks_abuse_then_resets():
    client = _client()
    codes = [client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:1"}).status_code
        for _ in range(31)]
    assert codes[-1] == 429
    appmod._rate_hits.clear()
    assert client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:1"}).status_code == 200


def test_malformed_ids_are_404():
    client = _client()
    assert client.get("/dispatch/..%2F..").status_code == 404
    assert client.get("/dispatch/!!!").status_code == 404
    assert client.post("/order/xyz").status_code == 404


def test_search_injection_is_inert():
    client = _client()
    page = client.get("/orders?q=%22%3E%3Csvg+onload%3Dx%3E").data.decode()
    assert "<svg onload" not in page
    assert client.get("/orders?q=$where").status_code == 200
    weird = client.post("/orders", data={
        "shelter_id": '{"$gt": ""}', "items": "water:10"})
    assert weird.status_code == 200
    assert store.list_all("orders") == []


def test_double_post_creates_two_orders_by_design():
    client = _client()
    for _ in range(2):
        client.post("/orders", data={
            "shelter_id": "sh-market", "items": "blankets:10"})
    assert len(store.list_all("orders")) == 2


def test_reset_twice_stays_clean():
    client = _client()
    client.post("/reset")
    client.post("/reset", follow_redirects=False)
    assert store.list_all("orders") == []
    assert len(store.list_all("shelters")) == 4


def test_ridge_refused_then_rescued_by_drift():
    client = _client()
    resp = client.post("/orders", data={
        "shelter_id": "sh-ridge", "items": "medicine:100"})
    assert b"still blocked" in resp.data
    assert "REFUSED" in client.get("/").data.decode()
    for _ in range(14):
        client.post("/tick")
    assert store.list_all("orders")[0]["status"] in ("assigned", "en-route",
                                                     "delivered")


def test_pickup_code_shape_and_low_flag():
    import re as _re
    client = _client()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    code = store.list_all("dispatches")[0]["code"]
    assert _re.fullmatch(r"RW-[A-Z0-9]{5}", code)
    store.put("depots", {"id": "dp-test", "name": "Test Depot",
                         "lat": 0.0, "lng": 0.0, "stock": {"water": 50}})
    page = client.get("/supplies").data.decode()
    assert "LOW" in page


def test_labels_progressbars_maptext_present():
    import re as _re
    client = _client()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    for path in ["/", "/orders"]:
        html = client.get(path).data.decode()
        for i in _re.findall(r'<(?:input|select|textarea)[^>]*id="([^"]+)"', html):
            assert f'for="{i}"' in html, f"unlabelled #{i} on {path}"
    home = client.get("/").data.decode()
    assert 'role="progressbar"' in home
    assert "Map data as text" in home and "<figcaption>" in home
    assert 'aria-current="page"' in client.get("/orders").data.decode()


def test_foreign_origin_posts_are_rejected():
    client = _client()
    bad = {"Origin": "https://evil.test"}
    assert client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:10"},
        headers=bad).status_code == 403
    assert client.post("/tick", headers=bad).status_code == 403
    assert client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:10"}).status_code == 200


def test_scenarios_behave():
    client = _client()
    ridge = client.post("/scenario/ridge-rescue")
    assert ridge.status_code == 200
    assert b"Scenario ridge-rescue" in ridge.data
    assert store.list_all("orders")[0]["status"] == "blocked"
    surge = client.post("/scenario/storm-surge")
    assert surge.status_code == 200
    assert b"Scenario storm-surge" in surge.data
    assert client.post("/scenario/nope").status_code == 404


def test_dispatch_shows_ai_mode():
    client = _client()
    client.post("/orders", data={
        "shelter_id": "sh-river", "items": "water:200, food:100"})
    dispatch = store.list_all("dispatches")[0]
    assert dispatch["ai_mode"] == "fallback"  # no key in tests
    page = client.get(f"/dispatch/{dispatch['id']}").data.decode()
    assert "Decided by deterministic engines" in page


def test_health_is_fast_and_keyless():
    import time as _t
    client = _client()
    start = _t.perf_counter()
    health = client.get("/health").get_json()
    assert (_t.perf_counter() - start) < 2.0
    assert health["ok"] is True and set(health) == {"ok", "ai", "firestore"}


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
