// Exact 0/1 kit allocation: picks the subset of kits with the highest total
// clinical value that fits the carrier capacity. Weights resolve to the gram
// so the dynamic programme is exact; reconstruction is deterministic.

import { KitItem, SEVERITY_RANK } from "../models/types.js";
import { TickCache, globalCache } from "./cacheService.js";

export interface Allocation {
  selected: KitItem[];
  deferred: KitItem[];
  totalValue: number;
  totalKg: number;
}

export function clinicalValue(kit: KitItem): number {
  return 3 - SEVERITY_RANK[kit.severity];
}

export function selectKits(
  kits: KitItem[],
  capacityKg: number,
  weightKg: (kit: KitItem) => number,
  tick = 0,
  cache: TickCache = globalCache,
): Allocation {
  const key = `alloc:${capacityKg}|${kits.map((k) => `${k.id}:${weightKg(k)}:${k.severity}`).sort().join(",")}`;
  return cache.getOrCompute(key, tick, (): Allocation => {
    const cap = Math.max(0, Math.round(capacityKg * 1000));
    const weights = kits.map((k) => Math.max(0, Math.round(weightKg(k) * 1000)));
    let best: number[] = new Array<number>(cap + 1).fill(0);
    const take: Uint8Array[] = [];
    kits.forEach((kit, i) => {
      const w = weights[i] ?? 0;
      const value = clinicalValue(kit);
      const next = best.slice();
      const row = new Uint8Array(cap + 1);
      for (let c = w; c <= cap; c += 1) {
        const candidate = (best[c - w] ?? 0) + value;
        if (candidate > (next[c] ?? 0)) {
          next[c] = candidate;
          row[c] = 1;
        }
      }
      take.push(row);
      best = next;
    });
    const chosen = new Set<number>();
    let c = cap;
    for (let i = kits.length - 1; i >= 0; i -= 1) {
      if (take[i]?.[c] === 1) {
        chosen.add(i);
        c -= weights[i] ?? 0;
      }
    }
    const selected = kits.filter((_, i) => chosen.has(i));
    return {
      selected,
      deferred: kits.filter((_, i) => !chosen.has(i)),
      totalValue: selected.reduce((sum, k) => sum + clinicalValue(k), 0),
      totalKg: selected.reduce((sum, k) => sum + weightKg(k), 0),
    };
  });
}
