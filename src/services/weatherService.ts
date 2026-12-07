// Weather snapshot, cached to one underlying read per tick.

import { TickCache, globalCache } from "./cacheService.js";

export interface WeatherSnapshot {
  windKmh: number;
  floodLevel: number;
  offline: boolean;
}

export function readWeather(
  tick: number,
  source: () => WeatherSnapshot,
  cache: TickCache = globalCache,
): WeatherSnapshot {
  return cache.getOrCompute("weather", tick, source);
}
