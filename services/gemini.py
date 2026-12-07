"""Gemini layer: priority help and route explanations, JSON-based.

Same contract everywhere: try Gemini, fall back, never raise. The swarm
decides deterministically; Gemini only sharpens priority and wording.
"""

from __future__ import annotations

import json
import os
import re

MODEL_NAME = "gemini-3.5-flash-lite"

_api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
_client = None

if _api_key:
    try:
        from google import genai  # type: ignore

        _client = genai.Client(api_key=_api_key)
    except Exception:
        _client = None


def ai_available() -> bool:
    return _client is not None


_priority_cache: dict[str, float] = {}


def _generate(prompt: str) -> str | None:
    if _client is None:
        return None
    try:
        resp = _client.models.generate_content(model=MODEL_NAME, contents=prompt)
        return resp.text
    except Exception:
        return None


def priority_adjust(shelter_name: str, need: int, population: int,
                    items: dict) -> float | None:
    """Small -1..1 nudge to order priority. Cached per shelter+items."""
    key = f"{shelter_name}|{need}|{population}|{sorted(items.items())}"
    if key in _priority_cache:
        return _priority_cache[key]
    if _client is None:
        return None
    reply = _generate(
        "You triage disaster relief orders. Reply with only JSON like "
        '{"adjust": 0.5} where adjust is -1 to 1: positive means this order '
        "is more urgent than its numbers suggest.\n"
        f"Shelter: {shelter_name}, need level {need}/3, population {population}, "
        f"requested: {dict(items)}"
    )
    if not reply:
        return None
    try:
        cleaned = re.sub(r"```(?:json)?", "", reply).strip()
        value = max(-1.0, min(1.0, float(json.loads(cleaned).get("adjust", 0))))
    except (ValueError, TypeError, AttributeError):
        return None
    _priority_cache[key] = value
    return value


BRIEF_TTL = 60.0

_brief_cache: dict[tuple, tuple[str, float]] = {}


def situation_brief(tick: int, storm_text: str, open_orders: int,
                    en_route: int, delivered: int) -> str | None:
    """Two-sentence commander brief. Cached 60s per situation; None keeps fallback."""
    import time as _time

    key = (tick, open_orders, en_route, delivered, storm_text)
    hit = _brief_cache.get(key)
    if hit is not None and _time.monotonic() - hit[1] < BRIEF_TTL:
        return hit[0]
    if _client is None:
        return None
    reply = _generate(
        "You are a disaster-relief coordinator. Write a two-sentence situation "
        "brief for the command board. Plain words, no numbers dump beyond what "
        "is given.\n"
        f"Storm: {storm_text}. Open orders: {open_orders}. "
        f"Trucks en route: {en_route}. Delivered: {delivered}."
    )
    if not reply:
        return None
    text = re.sub(r"```", "", reply).strip().split("\n")[0][:400]
    if text:
        _brief_cache[key] = (text, _time.monotonic())
    return text or None


def explain_route(route: dict, storm: dict) -> str | None:
    """One-sentence human explanation of why this route was chosen."""
    if _client is None:
        return None
    reply = _generate(
        "Explain in one short sentence why this relief route is safe. "
        "Plain words, no numbers dump.\n"
        f"Distance {route.get('distance_km')} km, storm overlap "
        f"{route.get('risk_frac')}, storm severity {storm.get('severity')}."
    )
    if not reply:
        return None
    line = re.sub(r"```", "", reply).strip().splitlines()
    text = line[0].strip()[:220] if line else ""
    return text or None
