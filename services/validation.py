"""Order input validation. Every rule lives here, tested in isolation."""

from __future__ import annotations

import re

ITEM_RE = re.compile(r"^[a-z][a-z0-9 ]{1,30}$")

# Only supplies the depots can plausibly stock. Unknown items are rejected
# at the form so the swarm never plans around fantasy inventory.
ALLOWED_ITEMS = frozenset({
    "water", "food", "medicine", "blankets", "tents", "fuel", "clothes",
})

MAX_LINES = 6
MAX_QTY = 2000
MAX_TOTAL = 2000
MAX_QUERY = 100


def parse_items(raw: str) -> tuple[dict, list[str]]:
    """Parse 'water:200, food:100' into {water: 200}. Returns (items, errors)."""
    errors: list[str] = []
    items: dict[str, int] = {}
    parts = [p.strip() for p in (raw or "").split(",") if p.strip()]
    if not parts:
        return {}, ["List at least one item like water:200."]
    if len(parts) > MAX_LINES:
        return {}, [f"At most {MAX_LINES} item lines per order."]
    for part in parts:
        if ":" not in part:
            errors.append(f"'{part}' needs a quantity like {part}:100.")
            continue
        name, qty = part.split(":", 1)
        name, qty = name.strip().lower(), qty.strip()
        if not ITEM_RE.match(name):
            errors.append(f"Bad item name '{name}'.")
            continue
        if name not in ALLOWED_ITEMS:
            errors.append(
                f"'{name}' is not a stocked supply "
                f"({', '.join(sorted(ALLOWED_ITEMS))})."
            )
            continue
        try:
            qty = int(qty)
        except ValueError:
            errors.append(f"Quantity for '{name}' must be a whole number.")
            continue
        if not 1 <= qty <= MAX_QTY:
            errors.append(f"Quantity for '{name}' must be 1-{MAX_QTY}.")
            continue
        items[name] = items.get(name, 0) + qty
    if not errors and sum(items.values()) > MAX_TOTAL:
        errors.append(f"Total units per order must be {MAX_TOTAL} or fewer.")
    return items, errors


def clean_query(raw: str | None) -> str:
    """Search box: stripped, length-capped, never trusted raw."""
    return (raw or "").strip()[:MAX_QUERY]


def is_item_id(value: str) -> bool:
    """Store ids are 12 lowercase hex chars. Anything else is a 404."""
    return bool(re.fullmatch(r"[0-9a-f]{12}", value or ""))
