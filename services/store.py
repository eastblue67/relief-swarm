"""Storage: Firestore when configured, in-memory otherwise.

The app demos identically with or without credentials. With Firestore it
shares state across restarts and instances; without it everything still
works for the demo and the tests.
"""

from __future__ import annotations

import logging as _logging

_log = _logging.getLogger("relief-swarm.store")

import os
import threading
import time
import uuid

_USE_FIRESTORE = False
_db = None

try:
    if os.environ.get("GOOGLE_CLOUD_PROJECT") or os.environ.get("FIRESTORE_PROJECT"):
        from google.cloud import firestore  # type: ignore

        _db = firestore.Client(
            project=os.environ.get("GOOGLE_CLOUD_PROJECT")
            or os.environ.get("FIRESTORE_PROJECT")
        )
        _USE_FIRESTORE = True
except Exception:
    _USE_FIRESTORE = False
    _db = None


def using_firestore() -> bool:
    return _USE_FIRESTORE


_lock = threading.Lock()
_mem: dict[str, dict[str, dict]] = {
    "shelters": {},
    "depots": {},
    "vehicles": {},
    "orders": {},
    "dispatches": {},
    "weather": {},
}


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


def put(col: str, record: dict) -> dict:
    record = dict(record)
    record.setdefault("id", _new_id())
    record.setdefault("created_at", time.time())
    if _USE_FIRESTORE:
        try:
            _db.collection(col).document(record["id"]).set(record)
        except Exception:
            _log.warning("Firestore unavailable, using memory", exc_info=True)
    with _lock:
        _mem[col][record["id"]] = record
    return record


def get(col: str, record_id: str) -> dict | None:
    if _USE_FIRESTORE:
        try:
            doc = _db.collection(col).document(record_id).get()
            if doc.exists:
                with _lock:
                    _mem[col][record_id] = doc.to_dict()
                return doc.to_dict()
        except Exception:
            _log.warning("Firestore unavailable, using memory", exc_info=True)
    with _lock:
        return _mem[col].get(record_id)


def list_all(col: str) -> list[dict]:
    if _USE_FIRESTORE:
        try:
            docs = [d.to_dict() for d in _db.collection(col).stream()]
            with _lock:
                for d in docs:
                    _mem[col][d["id"]] = d
            return sorted(docs, key=lambda d: d.get("created_at", 0), reverse=True)
        except Exception:
            _log.warning("Firestore unavailable, using memory", exc_info=True)
    with _lock:
        return sorted(
            _mem[col].values(), key=lambda d: d.get("created_at", 0), reverse=True
        )


def update(col: str, record_id: str, patch: dict) -> dict | None:
    with _lock:
        record = _mem[col].get(record_id)
        if record is None:
            return None
        record.update(patch)
    if _USE_FIRESTORE:
        try:
            _db.collection(col).document(record_id).update(patch)
        except Exception:
            _log.warning("Firestore unavailable, using memory", exc_info=True)
    return record


def delete(col: str, record_id: str) -> None:
    """Delete one document, in memory and in Firestore."""
    with _lock:
        _mem[col].pop(record_id, None)
    if _USE_FIRESTORE:
        try:
            _db.collection(col).document(record_id).delete()
        except Exception:
            _log.warning("Firestore unavailable, using memory", exc_info=True)


def reset() -> None:
    """Clears in-memory state (never touches Firestore)."""
    with _lock:
        for k in _mem:
            _mem[k].clear()


def wipe_all() -> None:
    """Delete EVERYTHING including Firestore. Demo reset only."""
    for col in list(_mem.keys()):
        for doc in list_all(col):
            delete(col, doc["id"])
    reset()
