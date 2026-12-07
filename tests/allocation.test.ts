import { describe, expect, it } from "vitest";
import { clinicalValue, selectKits } from "../src/services/allocationService.js";
import { TickCache } from "../src/services/cacheService.js";
import { Severity, type KitItem } from "../src/models/types.js";

function kit(id: string, severity: Severity): KitItem {
  return { id, name: id, qty: 4, severity, expiresIso: "2030-01-01", depotId: null };
}

const WEIGHTS: Record<string, number> = { C: 2, U: 3, N: 4 };
const weight = (k: KitItem): number => WEIGHTS[k.id] ?? 1;

describe("knapsack allocation", () => {
  it("picks the exact optimum under capacity", () => {
    const kits = [kit("N", Severity.NORMAL), kit("C", Severity.CRITICAL), kit("U", Severity.URGENT)];
    const out = selectKits(kits, 5, weight, 1, new TickCache());
    expect(out.selected.map((k) => k.id).sort()).toEqual(["C", "U"]);
    expect(out.deferred.map((k) => k.id)).toEqual(["N"]);
    expect(out.totalValue).toBe(5);
  });

  it("never exceeds the carrier capacity", () => {
    const kits = [kit("C", Severity.CRITICAL), kit("U", Severity.URGENT), kit("N", Severity.NORMAL)];
    const out = selectKits(kits, 5, weight, 2, new TickCache());
    expect(out.totalKg).toBeLessThanOrEqual(5);
  });

  it("handles empty input", () => {
    const out = selectKits([], 5, weight, 3, new TickCache());
    expect(out.selected).toEqual([]);
    expect(out.totalValue).toBe(0);
  });

  it("defers everything at zero capacity and ranks critical highest", () => {
    expect(clinicalValue(kit("C", Severity.CRITICAL))).toBeGreaterThan(
      clinicalValue(kit("N", Severity.NORMAL)),
    );
    const kits = [kit("C", Severity.CRITICAL)];
    const out = selectKits(kits, 0, weight, 4, new TickCache());
    expect(out.selected).toEqual([]);
    expect(out.deferred.map((k) => k.id)).toEqual(["C"]);
  });
});
