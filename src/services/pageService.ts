// Tiny page-summary payload used by shell/top-bar renders. Must stay under
// 1.5 KB so first paint is instant; heavy panels lazy-load behind tabs.

export interface PageSummary {
  app: string;
  tick: number;
  counts: { vehicles: number; requests: number; kits: number };
  notice: string;
}

export function buildPageSummary(
  tick: number,
  vehicles: number,
  requests: number,
  kits: number,
): PageSummary {
  return { app: "MediPath", tick, counts: { vehicles, requests, kits }, notice: "ok" };
}

export function pageSummaryBytes(s: PageSummary): number {
  return new TextEncoder().encode(JSON.stringify(s)).length;
}
