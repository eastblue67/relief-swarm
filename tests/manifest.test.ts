import { describe, expect, it } from "vitest";
import {
  buildManifest,
  manifestToJson,
  manifestToMarkdown,
  recordTrace,
} from "../src/services/manifestService.js";
import { TraceMode, type TraceEntry } from "../src/models/types.js";

function input(trace: TraceEntry[] = []) {
  return {
    requestId: "R-1",
    mode: "HYBRID",
    path: ["A", "B", "D", "E"],
    distanceKm: 49,
    etaMinutes: 42,
    vehicleId: "V-1",
    selectedKits: ["K-1"],
    deferredKits: ["K-2"],
    trace,
  };
}

describe("mission manifest", () => {
  it("round-trips through JSON", () => {
    const m = buildManifest(input(), "2026-01-01T00:00:00.000Z");
    expect(JSON.parse(manifestToJson(m))).toMatchObject({ requestId: "R-1", mode: "HYBRID" });
  });

  it("renders every section in Markdown", () => {
    const md = manifestToMarkdown(buildManifest(input(), "2026-01-01T00:00:00.000Z"));
    expect(md).toContain("# MediPath manifest — R-1");
    expect(md).toContain("A → B → D → E");
    expect(md).toContain("K-1");
    expect(md).toContain("## Trace");
  });

  it("appends trace entries with rounded non-negative latency", () => {
    const log = recordTrace([], "routing", TraceMode.CACHED, 2.7);
    expect(log).toHaveLength(1);
    expect(log[0]).toEqual({ service: "routing", mode: "CACHED", latencyMs: 3 });
  });

  it("stamps generation time", () => {
    expect(buildManifest(input(), "2026-06-01T00:00:00.000Z").generatedAt).toBe(
      "2026-06-01T00:00:00.000Z",
    );
  });
});
