# MediPath — Flood-Safe Medical Dispatch

Inspired by MedAir RoadSync, rebuilt fresh as MediPath.

A brand-new TypeScript + React + Vite command deck: flood-safe routing,
priority-first fleet dispatch, and clinical kit triage — with offline SVG
degradation, auth + validation on every route, and a keyboard-first UI.

## Problem → Feature → Test

| Problem | Feature | Test |
|---|---|---|
| Flooded roads cut off clinics | Shortest-path routing, auto-reroute around floods, safe error when all blocked, offline SVG fallback | `tests/routing.test.ts` (10) |
| Ad-hoc dispatch wastes vehicles | Nearest available vehicle, priority-first batching, no double-assign, IDLE → EN_ROUTE → ARRIVED → IDLE, cancel frees, correct ETA | `tests/fleet.test.ts` (10) |
| Floods strand trucks short of the clinic | Ground-air handoff: hybrid via mid-route node when roads detour and the drone passes wind, headway, and 20% battery-reserve gates; truck-only or safe hold otherwise | `tests/rendezvous.test.ts` (6) |
| Kits exceed what one sortie can lift | Exact 0/1 knapsack: highest clinical value under carrier capacity, deterministic | `tests/allocation.test.ts` (4) |
| Crises need one-click rehearsal | Three presets (levee crossing, squall line, twin clinics); dispatches leave a JSON/Markdown manifest with a per-service trace | `tests/scenarios.test.ts` (3), `tests/manifest.test.ts` (4) |
| Wrong kits reach the field | CRITICAL > URGENT > NORMAL triage, missing/expired/zero-qty flags, duplicate blocked, restock | `tests/kit.test.ts` (8) |
| Injection, abuse, oversized payloads | Auth on every route, SQLi/XSS/traversal rejection, same-origin rule, sanitized output, payload cap, rate limits | `tests/api.test.ts` (10), `tests/origin.test.ts` (2) |
| Slow or flaky networks | One cached call per tick, TTL expiry, sub-1.5 KB first paint, 100-request safety, API-down fallback | `tests/performance.test.ts` (6) |
| Excluded operators | Keyboard-reachable controls, visible focus, named labels, 4.5:1 contrast, 200% zoom, live regions | `tests/accessibility.test.ts` (6) |

Everything above exists to solve a row in this table. Nothing else shipped.

## Rules and docs

- [Architecture](docs/ARCHITECTURE.md) — layers, request flow, API contract
- [API contract](docs/openapi.yaml) — endpoint, schema, status codes
- [Security rules](SECURITY.md) — auth, validation, limits, secret hygiene
- `scripts/checks.sh` — local gate (typecheck, tests, build, secrets, size); CI runs the same gates

## DB schema

Full relational design first: [`schema.sql`](./schema.sql) — depots, vehicles,
road nodes/edges, kit items, requests, request↔kit allocations, dispatches,
weather snapshots, audit log, with keys and relationships. `src/models/types.ts`
mirrors it with enums only (no logic; logic lives in `src/services/`).

## How to run

```bash
npm install
npm run dev      # local command deck
npm test         # 50/50 green gate
npm run build    # type-check + production bundle
```

## What changed vs the reference

- Rebuilt from scratch: new architecture, new code, new UI, no copied files.
- New name and brand everywhere (MediPath); fresh pine/amber/paper look.
- Same problem flow: flood-aware routing → fleet dispatch → kit triage → manifest notice.
- Stricter per-tick caching, full DB schema up front, enums everywhere.
- Command-deck rebuild: mission-control rail (3 scenarios with deep-links, operator note, Demo/Live AI toggle, Dispatch swarm), 10-node SVG operations map (flood polygons with depths, truck route, drone corridor, closed-road crosses, handoff ring, compass, wind readout, legend, click-to-close roads, node popup, playback slider, empty-route safe state), road-blockage what-if panel (12 roads, ±5 wind stepper with 45 km/h ceiling, reset), 4-agent swarm trace with timing and token estimate, manifest with truck/drone/handoff/battery/payload bars plus Loaded/Deferred kit tables, JSON/Markdown export, print handover, and manifest dialog.
- Services unchanged in behavior: scenario presets keep canonical ids (UI shows demo titles and remaps floods onto the named grid); manifests gained an optional operator-note line and a token estimator.
