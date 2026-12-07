# Architecture

```
browser -> Flask (app.py) -> agents -> services -> Firestore/memory
```

- `app.py`: HTTP only. Validation (`services/validation.py`), pictures
  (`services/map_svg.py`), nothing else. Under 300 lines by design.
- `agents/`: one job each. `dispatcher.py` coordinates, never decides alone:
  inventory answers stock, routing answers safety, fleet answers trucks.
- `services/store.py`: Firestore when configured, memory otherwise.
- `services/gemini.py`: priority nudges, route explanations, situation brief.
  Cached, optional, never on the critical path.
- `sim/scenario.py`: seeded Ridge City world. Same seed, same demo.
- States live in `agents/status.py`. No raw status strings anywhere else.

Data flow per order: parse -> allocate stock -> score routes ->
pick trucks (reserved, released on failure) -> dispatch with reasons ->
tick moves trucks -> delivered. Blocked orders retry themselves each tick.
