# Relief Swarm — Autonomous Emergency Response & Supply Chain Logistics

An AI-coordinated relief platform: it watches a storm cell, tracks rescue
trucks, checks depot stock, scores safe delivery routes, and dispatches
relief orders by itself through specialised agents. Built for PromptWars.

## Problem statement coverage

| Demand | Where it lives |
|---|---|
| Monitor weather conditions | `agents/weather.py` — drifting storm cell, per-point severity |
| Monitor vehicle locations | Fleet board + live map (`agents/fleet.py`, SVG + Leaflet) |
| Identify available supplies | Depot stock with low-stock flags (`agents/inventory.py`) |
| Determine safe delivery routes | Distance + storm-overlap scoring with refusal (`agents/routing.py`) |
| Autonomously coordinate orders and deliveries | Dispatcher + tick auto-retry (`agents/dispatcher.py`) |

Every dispatch keeps its reason chain (route signals, chosen trucks,
events, pickup code), so the swarm's thinking is visible, not magic.

## Agents

- Weather: storm drift and severity snapshots.
- Fleet: nearest-idle selection, split-load carriers, movement.
- Inventory: multi-depot allocation with commit/rollback semantics.
- Routing: `haversine` distance plus storm-overlap penalty; refuses flooded paths.
- Dispatcher: priority queue, assignment, reservations with release on failure.
- Notifier: delivery events on every dispatch plus the live activity feed.

Deterministic logic always decides. Gemini only sharpens priority,
explains routes, and writes the situation brief — every call cached,
every call optional.

## Google services (all genuine, all visible)

- Cloud Run: `Dockerfile`, `$PORT`, single worker, public `/health`.
- Firestore: native client when `GOOGLE_CLOUD_PROJECT` is set, memory fallback.
- Gemini: priority nudges, route explanations, situation brief (`google-genai` SDK).
- Maps: interactive board, per-leg directions links, fleet and depot links.

## Run locally (conda)

```
conda activate promptwars
cd projects/promptwars-relief-swarm
python app.py
```

Open http://127.0.0.1:8080. Health: `/health`.

## Tests

```
conda activate promptwars
python -m pytest -q
```

Covers routing refusal, split loads, reservation rollback, priority order,
full request-to-delivered flow, blocked rendering, cancel, search, reset,
oversized bodies, and security headers.

## Demo in 60 seconds

1. Press One-click demo request.
2. Advance time twice. Watch the route draw and trucks move.
3. Open the dispatch for reasons, ETA, and directions.

## Docker / Cloud Run

```
docker build -t relief-swarm .
docker run -p 8080:8080 relief-swarm
gcloud run deploy relief-swarm --source . --allow-unauthenticated --region asia-south1
```

Keep the Cloud Run URL public and live until winners are announced.
The submitted GitHub link must end in `.git`, repo public, 1 branch, under 10 MB.
