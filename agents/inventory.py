"""Inventory agent: match order needs against depot stock."""

from __future__ import annotations


def allocate(items: dict, depots: list[dict]) -> tuple[dict | None, str | None]:
    """Greedily split each item across depots with stock.

    Returns ({depot_id: {item: qty}}, None) or (None, missing_item_name).
    Never mutates the depot docs; the caller commits the stock change.
    """
    plan: dict[str, dict[str, int]] = {}
    for name, qty in items.items():
        need = int(qty)
        for depot in sorted(depots, key=lambda d: d.get("created_at", 0)):
            stock = int((depot.get("stock") or {}).get(name, 0))
            if stock <= 0 or need <= 0:
                continue
            take = min(stock, need)
            plan.setdefault(depot["id"], {})[name] = take
            need -= take
        if need > 0:
            return None, name
    if not plan:
        return None, "nothing requested"
    return plan, None


def commit(plan: dict, depots_by_id: dict) -> None:
    """Decrement depot stock per an allocation plan (in place)."""
    for depot_id, items in plan.items():
        stock = depots_by_id[depot_id].setdefault("stock", {})
        for name, qty in items.items():
            stock[name] = max(0, int(stock.get(name, 0)) - int(qty))
