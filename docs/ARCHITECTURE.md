# MediPath architecture

MediPath is a TypeScript + React + Vite app. All decision-making lives in
small services; components only render state and forward user intent.

## Layers

- `schema.sql` — the data design, written first. Depots, vehicles, the road
  graph (`road_nodes` + `road_edges`), kit items, requests, the
  `request_kits` allocation table, dispatches, weather snapshots, audit log.
- `src/models/types.ts` — enums and shapes only, mirroring the schema.
  No behavior, no string literals for status-like values.
- `src/services/` — the only place with logic:
  - `routingService` finds the shortest dry path (Dijkstra over unflooded
    edges), auto-reroutes around floods, refuses fully blocked or
    over-wind-limit runs, and degrades to an SVG fallback offline.
  - `fleetService` assigns the nearest available vehicle, serves critical
    requests first, claims vehicles atomically, and walks
    `IDLE -> EN_ROUTE -> ARRIVED -> IDLE` with cancel releasing the vehicle.
  - `rendezvousService` plans the ground-air handoff: wind-triangle
    groundspeed, payload and 20% battery-reserve gates, then
    `HYBRID | TRUCK_ONLY | HOLD` with a reason.
  - `allocationService` solves the exact 0/1 knapsack for kit loading under
    carrier capacity, cached per tick.
  - `scenarioService` holds the three one-click crisis presets.
  - `manifestService` builds the JSON/Markdown mission manifest plus the
    per-service dispatch trace.
  - `kitService` triages `CRITICAL > URGENT > NORMAL`, flags missing,
    expired, and zero-quantity kits, blocks duplicates, and restocks.
  - `cacheService` gives at most one underlying compute per tick, with TTL
    expiry. Routing, fleet, and weather all read through it.
  - `apiService` enforces auth, validation, sanitization, payload caps,
    and rate limits (see `SECURITY.md`).
  - `weatherService`, `pageService`, `a11y` cover cached weather reads,
    the sub-1.5 KB first-paint summary, and accessibility helpers.
- `src/components/` — lazy-loaded panels (`MapView`, `FleetBoard`,
  `KitPanel`, `DispatchConsole`) with ARIA labels, keyboard support, and
  visible focus. `App.tsx` wires state to services.

## Request flow

User action -> service call (cached per tick) -> state update -> render.
If routing reports `NO_SAFE_ROUTE` or the app is offline, the UI shows the
safe error or the SVG fallback instead of a broken map.

## API contract

`docs/openapi.yaml` pins the dispatch endpoint: paths, headers, body
schema, and every status code the service can return.
