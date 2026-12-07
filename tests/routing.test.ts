import { describe, expect, it } from "vitest";
import { TickCache } from "../src/services/cacheService.js";
import {
  findRoute,
  renderFallbackSvg,
} from "../src/services/routingService.js";
import type { RoadEdge } from "../src/models/types.js";
import { RouteError } from "../src/models/types.js";

const NODES = ["A", "B", "C", "D", "E"];
const EDGES: RoadEdge[] = [
  { id: "A-B", from: "A", to: "B", distanceKm: 12, flooded: false },
  { id: "B-C", from: "B", to: "C", distanceKm: 10, flooded: false },
  { id: "C-D", from: "C", to: "D", distanceKm: 14, flooded: false },
  { id: "D-E", from: "D", to: "E", distanceKm: 9, flooded: false },
  { id: "A-C", from: "A", to: "C", distanceKm: 30, flooded: false },
  { id: "B-D", from: "B", to: "D", distanceKm: 28, flooded: false },
];
const GA = { lat: 12.9, lon: 77.5 };
const GE = { lat: 13.3, lon: 77.9 };

const flood = (id: string): RoadEdge[] =>
  EDGES.map((e) => (e.id === id ? { ...e, flooded: true } : e));

describe("routing", () => {
  it("finds the shortest route", () => {
    const r = findRoute(NODES, EDGES, "A", "E", GA, GE, { tick: 1 }, new TickCache());
    expect(r.error).toBe(RouteError.NONE);
    expect(r.path).toEqual(["A", "B", "C", "D", "E"]);
    expect(r.distanceKm).toBe(45);
  });

  it("reroutes automatically when a flood blocks the shortest road", () => {
    const r = findRoute(NODES, flood("B-C"), "A", "E", GA, GE, { tick: 2 }, new TickCache());
    expect(r.error).toBe(RouteError.NONE);
    expect(r.rerouted).toBe(true);
    expect(r.path).toEqual(["A", "B", "D", "E"]);
    expect(r.distanceKm).toBe(49);
  });

  it("returns a safe error when every road is blocked", () => {
    const blocked = EDGES.map((e) =>
      e.from === "A" ? { ...e, flooded: true } : e,
    );
    const r = findRoute(NODES, blocked, "A", "E", GA, GE, { tick: 3 }, new TickCache());
    expect(r.error).toBe(RouteError.NO_SAFE_ROUTE);
    expect(r.path).toEqual([]);
  });

  it("refuses to fly when wind exceeds the ceiling", () => {
    const r = findRoute(NODES, EDGES, "A", "E", GA, GE, { windKmh: 55, tick: 4 }, new TickCache());
    expect(r.error).toBe(RouteError.WIND_EXCEEDED);
  });

  it("allows wind exactly at the ceiling", () => {
    const r = findRoute(NODES, EDGES, "A", "E", GA, GE, { windKmh: 45, tick: 5 }, new TickCache());
    expect(r.error).toBe(RouteError.NONE);
  });

  it("reports no safe route for unknown nodes", () => {
    const r = findRoute(NODES, EDGES, "A", "Z", GA, GE, { tick: 6 }, new TickCache());
    expect(r.error).toBe(RouteError.NO_SAFE_ROUTE);
  });

  it("handles source equal to destination", () => {
    const r = findRoute(NODES, EDGES, "A", "A", GA, GA, { tick: 7 }, new TickCache());
    expect(r.error).toBe(RouteError.NONE);
    expect(r.path).toEqual(["A"]);
    expect(r.distanceKm).toBe(0);
  });

  it("rejects invalid coordinates", () => {
    const r = findRoute(NODES, EDGES, "A", "E", { lat: 999, lon: 0 }, GE, { tick: 8 }, new TickCache());
    expect(r.error).toBe(RouteError.INVALID_COORDS);
  });

  it("serves repeats from cache without recomputing", () => {
    const cache = new TickCache();
    findRoute(NODES, EDGES, "A", "E", GA, GE, { tick: 9 }, cache);
    findRoute(NODES, EDGES, "A", "E", GA, GE, { tick: 9 }, cache);
    expect(cache.computations).toBe(1);
  });

  it("falls back to an SVG map when offline", () => {
    const cache = new TickCache();
    const r = findRoute(NODES, EDGES, "A", "E", GA, GE, { offline: true, tick: 10 }, cache);
    expect(r.fallbackSvg).toBe(true);
    expect(r.error).toBe(RouteError.OFFLINE_FALLBACK);
    const svg = renderFallbackSvg(r.path);
    expect(svg).toContain("<svg");
    expect(svg).toContain('role="img"');
  });
});
