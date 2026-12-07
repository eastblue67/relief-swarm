import { describe, expect, it } from "vitest";
import { TickCache } from "../src/services/cacheService.js";
import { findRoute, renderFallbackSvg } from "../src/services/routingService.js";
import { dispatchBatch, makeVehicle } from "../src/services/fleetService.js";
import { Severity, VehicleKind, type RoadEdge } from "../src/models/types.js";
import { readWeather } from "../src/services/weatherService.js";
import { buildPageSummary, pageSummaryBytes } from "../src/services/pageService.js";

const NODES = ["A", "B", "C"];
const EDGES: RoadEdge[] = [
  { id: "A-B", from: "A", to: "B", distanceKm: 5, flooded: false },
  { id: "B-C", from: "B", to: "C", distanceKm: 5, flooded: false },
];
const GA = { lat: 12.9, lon: 77.5 };
const GC = { lat: 13.1, lon: 77.7 };

describe("performance", () => {
  it("answers the second identical tick from cache", () => {
    let calls = 0;
    const cache = new TickCache();
    const run = (): string => cache.getOrCompute("k", 1, () => {
      calls += 1;
      return "v";
    });
    expect(run()).toBe("v");
    expect(run()).toBe("v");
    expect(calls).toBe(1);
  });

  it("expires cache entries after the TTL", () => {
    let now = 0;
    const cache = new TickCache(() => now);
    let calls = 0;
    const run = (): number => cache.getOrCompute("k", 1, () => {
      calls += 1;
      return calls;
    });
    expect(run()).toBe(1);
    now = 61_000;
    expect(run()).toBe(2);
  });

  it("issues at most one weather read per tick", () => {
    let reads = 0;
    const cache = new TickCache();
    const src = (): { windKmh: number; floodLevel: number; offline: boolean } => {
      reads += 1;
      return { windKmh: 10, floodLevel: 0, offline: false };
    };
    readWeather(3, src, cache);
    readWeather(3, src, cache);
    readWeather(3, src, cache);
    expect(reads).toBe(1);
  });

  it("keeps the first-paint summary under 1.5 KB", () => {
    const bytes = pageSummaryBytes(buildPageSummary(1, 12, 40, 30));
    expect(bytes).toBeLessThan(1536);
  });

  it("survives 100 concurrent dispatch requests", () => {
    const fleet = [makeVehicle("V-1", VehicleKind.TRUCK, GA)];
    const many = Array.from({ length: 100 }, (_, i) => ({
      id: `R-${i}`,
      severity: Severity.NORMAL,
      destination: GC,
      kitIds: [],
    }));
    const out = dispatchBatch(fleet, many, () => 10);
    expect(out.assigned.length + out.queued.length).toBe(100);
  });

  it("degrades to the SVG fallback when the API is down", () => {
    const r = findRoute(NODES, EDGES, "A", "C", GA, GC, { offline: true, tick: 1 }, new TickCache());
    expect(r.fallbackSvg).toBe(true);
    const svg = renderFallbackSvg(r.path);
    expect(svg.length).toBeGreaterThan(0);
    expect(svg).toContain("<svg");
  });
});
