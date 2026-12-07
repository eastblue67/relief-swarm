import { describe, expect, it } from "vitest";
import { addKit, flagKit, restock, triage } from "../src/services/kitService.js";
import { KitFlag, Severity, type KitItem } from "../src/models/types.js";

const FUTURE = "2030-01-01";
const PAST = "2000-01-01";

function kit(partial: Partial<KitItem> & { id: string }): KitItem {
  return {
    name: "Kit",
    qty: 5,
    severity: Severity.NORMAL,
    expiresIso: FUTURE,
    depotId: null,
    ...partial,
  };
}

describe("kit triage", () => {
  it("orders Critical above Urgent above Normal", () => {
    const out = triage([
      kit({ id: "n", severity: Severity.NORMAL }),
      kit({ id: "c", severity: Severity.CRITICAL }),
      kit({ id: "u", severity: Severity.URGENT }),
    ]);
    expect(out.map((k) => k.id)).toEqual(["c", "u", "n"]);
  });

  it("flags kits with no name as missing", () => {
    expect(flagKit(kit({ id: "m", name: "  " }))).toBe(KitFlag.MISSING);
  });

  it("rejects expired kits on add", () => {
    const stock: KitItem[] = [];
    const res = addKit(stock, kit({ id: "e", expiresIso: PAST }));
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("EXPIRED");
    expect(stock).toHaveLength(0);
  });

  it("flags zero quantity without rejecting triage", () => {
    const k = kit({ id: "z", qty: 0 });
    expect(flagKit(k)).toBe(KitFlag.ZERO_QTY);
    expect(triage([k]).map((x) => x.id)).toEqual(["z"]);
  });

  it("blocks duplicate kit ids", () => {
    const stock = [kit({ id: "d" })];
    const res = addKit(stock, kit({ id: "d" }));
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("DUPLICATE");
    expect(stock).toHaveLength(1);
  });

  it("rejects empty ids", () => {
    const res = addKit([], kit({ id: "   " }));
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("EMPTY_ID");
  });

  it("rejects invalid severity values", () => {
    const res = addKit([], kit({ id: "s", severity: "HOT" as Severity }));
    expect(res.ok).toBe(false);
    expect(res.reason).toBe("INVALID_SEVERITY");
  });

  it("restock updates inventory in place", () => {
    const stock = [kit({ id: "r", qty: 2 })];
    const res = restock(stock, "r", 5);
    expect(res).toEqual({ ok: true, qty: 7 });
    expect(stock[0].qty).toBe(7);
    expect(restock(stock, "nope", 5).ok).toBe(false);
  });
});
