import { describe, expect, it, beforeEach } from "vitest";
import {
  handleDispatchApi,
  resetRateLimits,
  sanitizeText,
  type ApiRequest,
} from "../src/services/apiService.js";

function req(bodyRaw: string, auth = "Bearer DISPATCHER"): ApiRequest {
  return { headers: { authorization: auth }, bodyRaw, path: "/api/dispatch" };
}

const VALID = JSON.stringify({ requestId: "R-1", destination: "Clinic-7", severity: "CRITICAL" });

describe("api + security", () => {
  beforeEach(() => resetRateLimits());

  it("rejects missing credentials with 401", () => {
    const r = handleDispatchApi(req(VALID, ""));
    expect(r.status).toBe(401);
    expect(r.body["error"]).toBe("UNAUTHORIZED");
  });

  it("rejects viewers with 403", () => {
    const r = handleDispatchApi(req(VALID, "Bearer VIEWER"));
    expect(r.status).toBe(403);
  });

  it("rejects SQL injection patterns", () => {
    const evil = JSON.stringify({ requestId: "x'; DROP TABLE kits;--", destination: "C", severity: "CRITICAL" });
    const r = handleDispatchApi(req(evil));
    expect(r.status).toBe(400);
    expect(r.body["error"]).toBe("REJECTED_INPUT");
  });

  it("sanitizes cross-site scripting input", () => {
    const xss = JSON.stringify({ requestId: "R-2", destination: "<script>alert(1)</script>", severity: "URGENT" });
    const r = handleDispatchApi(req(xss));
    expect(r.status).toBe(200);
    expect(String(r.body["destination"])).toBe("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(sanitizeText("<b>hi</b>")).toBe("&lt;b&gt;hi&lt;/b&gt;");
  });

  it("rejects invalid JSON with 400", () => {
    const r = handleDispatchApi(req("{not json"));
    expect(r.status).toBe(400);
    expect(r.body["error"]).toBe("INVALID_JSON");
  });

  it("rejects missing fields with 400", () => {
    const r = handleDispatchApi(req(JSON.stringify({ requestId: "R-1" })));
    expect(r.status).toBe(400);
    expect(r.body["error"]).toBe("MISSING_FIELD");
  });

  it("rate-limits expensive dispatch calls with 429", () => {
    let last = 0;
    for (let i = 0; i < 6; i += 1) {
      last = handleDispatchApi(req(VALID), 1_000).status;
    }
    expect(last).toBe(429);
  });

  it("rejects oversized payloads", () => {
    const big = "x".repeat(5000);
    const r = handleDispatchApi(req(big));
    expect(r.status).toBe(413);
  });

  it("rejects unknown enum values with 400", () => {
    const bad = JSON.stringify({ requestId: "R-1", destination: "C", severity: "HOT" });
    const r = handleDispatchApi(req(bad));
    expect(r.status).toBe(400);
    expect(r.body["error"]).toBe("INVALID_SEVERITY");
  });

  it("accepts a valid dispatch with 200", () => {
    const r = handleDispatchApi(req(VALID));
    expect(r.status).toBe(200);
    expect(r.body["ok"]).toBe(true);
  });
});
