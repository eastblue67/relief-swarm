import { describe, expect, it } from "vitest";
import { handleDispatchApi, type ApiRequest } from "../src/services/apiService.js";

const VALID = JSON.stringify({ requestId: "R-1", destination: "Clinic-7", severity: "CRITICAL" });

function req(origin?: string): ApiRequest {
  const headers: Record<string, string> = { authorization: "Bearer DISPATCHER" };
  if (origin !== undefined) headers["origin"] = origin;
  return { headers, bodyRaw: VALID, path: "/api/dispatch" };
}

describe("same-origin rule", () => {
  it("rejects cross-origin dispatch calls with 403", () => {
    const r = handleDispatchApi(req("https://evil.example"), 1_000, {
      allowedOrigins: ["https://medipath.example"],
    });
    expect(r.status).toBe(403);
    expect(r.body["error"]).toBe("CROSS_ORIGIN");
  });

  it("allows same-origin and origin-free calls", () => {
    const opts = { allowedOrigins: ["https://medipath.example"] };
    expect(handleDispatchApi(req("https://medipath.example"), 1_000, opts).status).toBe(200);
    expect(handleDispatchApi(req(), 1_000, opts).status).toBe(200);
  });
});
