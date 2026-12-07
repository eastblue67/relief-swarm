import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  ariaLabelForKit,
  ariaLabelForVehicle,
  liveRegionMessage,
  luminanceOf,
  meetsContrast,
  tabOrder,
  zoomScale,
} from "../src/services/a11y.js";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "..", "src", "styles.css"), "utf8");

describe("accessibility", () => {
  it("keeps every control keyboard reachable exactly once", () => {
    expect(tabOrder(["route", "fleet", "route", "kits"])).toEqual(["route", "fleet", "kits"]);
  });

  it("shows a visible focus indicator", () => {
    expect(css).toContain(":focus-visible");
    expect(css).toMatch(/outline:\s*3px/);
  });

  it("labels interactive controls by name", () => {
    const label = ariaLabelForVehicle("V-1", "IDLE");
    expect(label).toContain("V-1");
    expect(label).toContain("IDLE");
  });

  it("holds text contrast at or above 4.5:1", () => {
    const ratio = (luminanceOf("#ffffff") + 0.05) / (luminanceOf("#0b3b39") + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(meetsContrast(luminanceOf("#ffffff"), luminanceOf("#0b3b39"))).toBe(true);
  });

  it("stays usable at 200 percent zoom", () => {
    expect(zoomScale(200)).toBeCloseTo(0.5, 6);
    expect(zoomScale(100)).toBeCloseTo(1, 6);
  });

  it("announces state through screen-reader labels", () => {
    expect(ariaLabelForKit("K-1", "Trauma kit", "OK")).toContain("Trauma kit");
    expect(liveRegionMessage("Dispatch complete", "2 assigned.")).toContain("Dispatch complete");
  });
});
