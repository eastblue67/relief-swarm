// Single per-tick memo cache shared by routing / fleet / weather.
// Rule: at most ONE underlying compute per (key, tick). Repeats in the same
// tick return the stored value without recomputing. Entries expire by TTL.

import { CACHE_TTL_MS } from "../models/types.js";

interface Entry<T> {
  value: T;
  tick: number;
  storedAt: number;
}

export class TickCache {
  private store = new Map<string, Entry<unknown>>();
  private computeCount = 0;
  private now: () => number;

  constructor(now?: () => number) {
    this.now = now ?? Date.now;
  }

  getOrCompute<T>(key: string, tick: number, compute: () => T): T {
    const hit = this.store.get(key) as Entry<T> | undefined;
    if (hit && hit.tick === tick && this.now() - hit.storedAt < CACHE_TTL_MS) {
      return hit.value;
    }
    this.computeCount += 1;
    const value = compute();
    this.store.set(key, { value, tick, storedAt: this.now() });
    return value;
  }

  peek<T>(key: string): T | undefined {
    const hit = this.store.get(key) as Entry<T> | undefined;
    if (!hit || this.now() - hit.storedAt >= CACHE_TTL_MS) return undefined;
    return hit.value;
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }

  get computations(): number {
    return this.computeCount;
  }
}

export const globalCache = new TickCache();
