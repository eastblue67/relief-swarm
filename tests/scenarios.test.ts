import { describe, expect, it } from "vitest";
import { CRISIS_PRESETS, loadPreset } from "../src/services/scenarioService.js";
import { Severity } from "../src/models/types.js";

describe("crisis scenarios", () => {
  it("loads the levee crossing with a flooded river road", () => {
    const p = loadPreset("levee-crossing");
    expect(p?.floods).toEqual(["B-C"]);
    expect(p?.windKmh).toBe(20);
  });

  it("loads the squall line with grounding winds and twin clinics with one sortie", () => {
    expect(loadPreset("squall-line")?.windKmh).toBe(55);
    expect(loadPreset("twin-clinics")?.capacityKg).toBe(5);
    expect(CRISIS_PRESETS).toHaveLength(3);
  });

  it("rejects unknown presets and keeps ids unique with valid focus", () => {
    expect(loadPreset("nope")).toBeNull();
    const ids = CRISIS_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of CRISIS_PRESETS) {
      expect(Object.values(Severity)).toContain(p.focus);
    }
  });
});
