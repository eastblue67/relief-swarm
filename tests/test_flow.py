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
