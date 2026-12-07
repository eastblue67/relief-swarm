// Flood-safe routing: shortest path (Dijkstra) that never uses a flooded
// edge. Flooded shortest -> automatic reroute; nothing dry -> safe error.
// Offline (or API down) -> SVG fallback flag so the UI degrades gracefully.

import {
  Coord,
  RoadEdge,
  RouteError,
  RouteResult,
  WIND_CEILING_KMH,
} from "../models/types.js";
import { TickCache, globalCache } from "./cacheService.js";

export interface RouteOptions {
  windKmh?: number;
  offline?: boolean;
  tick?: number;
}

export function isValidCoord(c: Coord): boolean {
  return (
    Number.isFinite(c.lat) &&
    Number.isFinite(c.lon) &&
    c.lat >= -90 &&
    c.lat <= 90 &&
    c.lon >= -180 &&
    c.lon <= 180
  );
}

function dijkstra(
  nodes: string[],
  edges: RoadEdge[],
  source: string,
  dest: string,
): { path: string[]; distanceKm: number } | null {
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();
  for (const n of nodes) {
    dist.set(n, Infinity);
    prev.set(n, null);
  }
  dist.set(source, 0);

  for (;;) {
    let current: string | null = null;
    let best = Infinity;
    for (const [node, d] of dist) {
      if (!visited.has(node) && d < best) {
        best = d;
        current = node;
      }
    }
    if (current === null || best === Infinity) break;
    if (current === dest) break;
    visited.add(current);
    for (const e of edges) {
      if (e.flooded || e.from !== current) continue;
      const alt = (dist.get(current) ?? Infinity) + e.distanceKm;
      if (alt < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, alt);
        prev.set(e.to, current);
      }
    }
  }

  if ((dist.get(dest) ?? Infinity) === Infinity) return null;
  const path: string[] = [];
  let cursor: string | null = dest;
  while (cursor !== null) {
    path.unshift(cursor);
    cursor = prev.get(cursor) ?? null;
  }
  return { path, distanceKm: dist.get(dest) ?? 0 };
}

export function findRoute(
  nodes: string[],
  edges: RoadEdge[],
  source: string,
  dest: string,
  sourceCoord: Coord,
  destCoord: Coord,
  opts: RouteOptions = {},
  cache: TickCache = globalCache,
): RouteResult {
  if (!isValidCoord(sourceCoord) || !isValidCoord(destCoord)) {
    return {
      path: [],
      distanceKm: 0,
      rerouted: false,
      error: RouteError.INVALID_COORDS,
      fallbackSvg: false,
    };
  }
  if ((opts.windKmh ?? 0) > WIND_CEILING_KMH) {
    return {
      path: [],
      distanceKm: 0,
      rerouted: false,
      error: RouteError.WIND_EXCEEDED,
      fallbackSvg: false,
    };
  }
  if (opts.offline === true) {
    return {
      path: [source, dest],
      distanceKm: 0,
      rerouted: false,
      error: RouteError.OFFLINE_FALLBACK,
      fallbackSvg: true,
    };
  }
  if (source === dest) {
    return {
      path: [source],
      distanceKm: 0,
      rerouted: false,
      error: RouteError.NONE,
      fallbackSvg: false,
    };
  }
  if (!nodes.includes(source) || !nodes.includes(dest)) {
    return {
      path: [],
      distanceKm: 0,
      rerouted: false,
      error: RouteError.NO_SAFE_ROUTE,
      fallbackSvg: false,
    };
  }

  const tick = opts.tick ?? 0;
  const floodSig = edges
    .map((e) => `${e.id}:${e.flooded ? 1 : 0}`)
    .sort()
    .join(",");
  const key = `route:${source}>${dest}|${floodSig}`;
  return cache.getOrCompute(key, tick, (): RouteResult => {
    const direct = dijkstra(nodes, edges, source, dest);
    if (direct === null) {
      return {
        path: [],
        distanceKm: 0,
        rerouted: false,
        error: RouteError.NO_SAFE_ROUTE,
        fallbackSvg: false,
      };
    }
    // Rerouted when the would-be shortest ignoring floods differs: i.e. at
    // least one flooded edge exists on the naive graph. Detect by comparing
    // against an unfiltered run.
    const naive = dijkstra(
      nodes,
      edges.map((e) => ({ ...e, flooded: false })),
      source,
      dest,
    );
    const rerouted =
      naive !== null &&
      (naive.distanceKm < direct.distanceKm ||
        naive.path.join(">") !== direct.path.join(">"));
    return {
      path: direct.path,
      distanceKm: direct.distanceKm,
      rerouted,
      error: RouteError.NONE,
      fallbackSvg: false,
    };
  });
}

/** Minimal inline SVG fallback map (used offline / when the API is down). */
export function renderFallbackSvg(path: string[]): string {
  const pts = path
    .map((_, i) => `${20 + i * 60},${90 - i * 12}`)
    .join(" ");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120" role="img" ` +
    `aria-label="Offline route map: ${path.join(" to ")}">` +
    `<polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="3"/>` +
    path.map((p, i) => `<circle cx="${20 + i * 60}" cy="${90 - i * 12}" r="4"><title>${p}</title></circle>`).join("") +
    `</svg>`
  );
}
