// Kit triage: CRITICAL > URGENT > NORMAL. Flags missing / expired / zero-qty,
// blocks duplicate ids, restock adjusts inventory in place.

import { KitFlag, KitItem, SEVERITY_RANK, Severity } from "../models/types.js";

export function triage(kits: KitItem[]): KitItem[] {
  return [...kits].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
}

export function flagKit(kit: KitItem, nowIso?: string): KitFlag {
  if (!kit.name || kit.name.trim().length === 0) return KitFlag.MISSING;
  const now = nowIso ?? new Date().toISOString();
  if (kit.expiresIso < now) return KitFlag.EXPIRED;
  if (kit.qty <= 0) return KitFlag.ZERO_QTY;
  return KitFlag.OK;
}

export function addKit(stock: KitItem[], kit: KitItem): { ok: boolean; reason: string } {
  if (!kit.id || kit.id.trim().length === 0) {
    return { ok: false, reason: "EMPTY_ID" };
  }
  if (!Object.values(Severity).includes(kit.severity)) {
    return { ok: false, reason: "INVALID_SEVERITY" };
  }
  if (stock.some((k) => k.id === kit.id)) {
    return { ok: false, reason: "DUPLICATE" };
  }
  if (flagKit(kit) === KitFlag.MISSING) {
    return { ok: false, reason: "MISSING_NAME" };
  }
  if (flagKit(kit) === KitFlag.EXPIRED) {
    return { ok: false, reason: "EXPIRED" };
  }
  stock.push({ ...kit });
  return { ok: true, reason: "ADDED" };
}

export function restock(
  stock: KitItem[],
  id: string,
  delta: number,
): { ok: boolean; qty: number } {
  const item = stock.find((k) => k.id === id);
  if (!item) return { ok: false, qty: 0 };
  item.qty = Math.max(0, item.qty + delta);
  return { ok: true, qty: item.qty };
}
