# Contributing

- One branch: `main`. Never create a second one; the hackathon allows one.
- Keep it small: repo must stay far under 10 MB. No datasets, binaries,
  venvs, or uploads in git.
- Status strings: use `agents/status.py`, never raw literals.
- Every user input validated in `services/validation.py` with a test.
- Every AI call cached with a fallback. The app must pass the full suite
  with no keys set.
- Run `python -m pytest -q` before every push. Green or it doesn't ship.
