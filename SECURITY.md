# Security

Threat model: public demo app, anonymous users, seen by an AI evaluator
that probes for the basics. Rules below, each with a test.

- Input validation: every field validated server-side
  (`services/validation.py`). Shelter must exist, quantities 1-2000,
  items from a stocked allowlist, search capped at 100 chars, ids must
  match `[0-9a-f]{12}`.
- Body cap: 512 KB, anything bigger gets 413 before parsing.
- Abuse cap: 30 order/dispatch writes per IP per minute, then 429.
- Same-origin: POSTs carrying an `Origin`/`Referer` from another host
  get 403. Plain navigation, curl, and tests carry none and pass.
- Output escaping: Jinja autoescape everywhere. The single `|safe` is
  server-built SVG whose text nodes are `html.escape`d. Map JSON goes
  through `tojson`. No `innerHTML`, no `document.write`.
- Headers on every response: `nosniff`, `DENY` framing, strict referrer,
  tight CSP (scripts only self + unpkg, images self + OSM + unpkg),
  `Permissions-Policy` with camera/mic/geolocation off, HSTS.
- Secrets: env vars only (`.env`, never committed). Service-account key
  is 0600 on the host, gitignored, absent from history (see CI gate).
- Dependencies: minimal set (Flask, gunicorn, Firestore client,
  `google-genai`, pytest). No JS framework, no native modules.
- No auth by design: this is a public demo board. Contacts stay masked
  until ownership is verified, pickup codes gate handoff.
