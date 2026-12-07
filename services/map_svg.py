"""Server-side SVG command map. All text nodes are HTML-escaped."""

from __future__ import annotations

import html as _html

from agents import status as st


def render_map(world: dict, width: int = 640, height: int = 360) -> str:
    """Server-side SVG command map: shelters, depots, trucks, storm."""
    pts = [(s["lat"], s["lng"]) for s in world["shelters"]]
    pts += [(d["lat"], d["lng"]) for d in world["depots"]]
    pts += [(v["lat"], v["lng"]) for v in world["vehicles"]]
    storm = world.get("storm") or {}
    if storm:
        pts.append((storm["lat"], storm["lng"]))
    if not pts:
        return ""
    lats = [p[0] for p in pts]
    lngs = [p[1] for p in pts]
    pad_lat = (max(lats) - min(lats)) * 0.25 + 0.02
    pad_lng = max((max(lngs) - min(lngs)) * 0.25 + 0.02, 0.02)

    def xy(lat: float, lng: float) -> tuple[float, float]:
        x = (lng - (min(lngs) - pad_lng)) / ((max(lngs) + pad_lng) - (min(lngs) - pad_lng))
        y = 1 - (lat - (min(lats) - pad_lat)) / ((max(lats) + pad_lat) - (min(lats) - pad_lat))
        return round(x * width, 1), round(y * height, 1)

    parts = [f'<svg viewBox="0 0 {width} {height}" role="img" '
             'aria-label="Live map of shelters, depots, vehicles and storm">']
    shelters_by_id = {s["id"]: s for s in world.get("shelters", [])}
    depots_by_id = {d["id"]: d for d in world.get("depots", [])}
    for dispatch in world.get("dispatches", []):
        if dispatch.get("state") == st.DISPATCH_DELIVERED:
            continue
        shelter = shelters_by_id.get(dispatch.get("shelter_id"))
        if not shelter:
            continue
        sx, sy = xy(shelter["lat"], shelter["lng"])
        for leg in dispatch.get("legs", []):
            depot = depots_by_id.get(leg.get("depot_id"))
            if not depot:
                continue
            dx, dy = xy(depot["lat"], depot["lng"])
            parts.append(
                f'<line x1="{dx}" y1="{dy}" x2="{sx}" y2="{sy}" '
                f'class="m-route"><title>Route {dispatch.get("code", "")}</title></line>'
            )
    if storm:
        cx, cy = xy(storm["lat"], storm["lng"])
        r = storm["radius_km"] / 111.0 / ((max(lngs) + pad_lng) - (min(lngs) - pad_lng)) * width
        parts.append(
            f'<circle cx="{cx}" cy="{cy}" r="{round(r, 1)}" fill="rgba(255,77,109,.22)" '
            f'stroke="#ff4d6d" stroke-width="2"/>'
            f'<text x="{cx}" y="{cy}" class="maplabel" text-anchor="middle">STORM</text>'
        )
    for d in world["depots"]:
        x, y = xy(d["lat"], d["lng"])
        name = _html.escape(d.get("name", ""))
        parts.append(
            f'<rect x="{x - 7}" y="{y - 7}" width="14" height="14" rx="3" class="m-depot"/>'
            f'<text x="{x}" y="{y + 24}" class="maplabel" text-anchor="middle">{name}</text>'
        )
    for s in world["shelters"]:
        x, y = xy(s["lat"], s["lng"])
        name = _html.escape(s.get("name", ""))
        parts.append(
            f'<circle cx="{x}" cy="{y}" r="8" class="m-shelter"/>'
            f'<text x="{x}" y="{y - 13}" class="maplabel" text-anchor="middle">{name}</text>'
        )
    for v in world["vehicles"]:
        x, y = xy(v["lat"], v["lng"])
        cls = "m-truck-moving" if v.get("status") == st.TRUCK_EN_ROUTE else "m-truck"
        name = _html.escape(v.get("name", ""))
        parts.append(
            f'<circle cx="{x}" cy="{y}" r="5" class="{cls}">'
            f'<title>{name} ({v.get("status")})</title></circle>'
        )
    parts.append("</svg>")
    return "".join(parts)


