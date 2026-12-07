# MediPath security rules

These rules describe what the code in this repo actually enforces.
Nothing here is aspirational: every item maps to a service or a CI gate.

## Authentication and authorization

- Every dispatch call requires an `Authorization: Bearer <role>` header.
- Missing or empty credentials are rejected with `401 UNAUTHORIZED`.
- Any role other than `DISPATCHER` is rejected with `403 FORBIDDEN`.
- There are no sessions, cookies, or ambient privileges. Each call stands alone.

## Input validation

- Bodies must be valid JSON objects with `requestId` (string),
  `destination` (string), and `severity` (one of
  `CRITICAL | URGENT | NORMAL`). Anything else is `400`.
- Coordinates are range-checked (`lat` within -90..90, `lon` within
  -180..180). Out-of-range values never reach routing.
- Kit ids must be non-empty; unknown severity values are rejected;
  duplicate kit ids are refused.

## Injection and traversal defense

- Inputs matching SQL patterns (`SELECT`, `UNION`, comment sequences,
  tautologies) or path traversal (`../`, encoded variants) are rejected
  with `400 REJECTED_INPUT`.
- Accepted strings are HTML-escaped before they appear in any response,
  so reflected markup cannot execute.

## Abuse limits

- Payloads over 4096 bytes are refused with `413 PAYLOAD_TOO_LARGE`
  before parsing.
- Expensive dispatch calls are rate-limited to 5 per minute per role
  (`429 RATE_LIMITED`). The bucket is in-memory per instance, so deploy
  more than one instance behind a shared limiter for production use.

## Secret hygiene

- No keys, tokens, or credentials live in this repo. CI fails the build
  if a scan finds key-like patterns in `src`, `tests`, config, or docs.
- Local-only files (`.env`, `sa.json`) are gitignored and never committed.

## What this repo does not do

- MediPath ships as a static front end plus a documented API contract;
  transport security (TLS), network allow-listing, and production rate
  limiting belong to the hosting layer, not to this code.
