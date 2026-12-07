import { describe, expect, it } from "vitest";
import {
  decideRendezvous,
  groundSpeedKmh,
  planDroneLeg,
} from "../src/services/rendezvousService.js";
import {
  AbortReason,
  FlightStatus,
  RendezvousMode,
  RouteError,
  type RouteResult,
} from "../src/models/types.js";

function route(path: string[], rerouted: boolean): RouteResult {
  return { path, distanceKm: 49, rerouted, error: RouteError.NONE, fallbackSvg: false };
}

const OK_DRONE = {
  status: FlightStatus.OK,
  reason: AbortReason.NONE,
  minutes: 20,
  batteryRemainingPct: 55,
};

describe("rendezvous", () => {
  it("chooses hybrid handoff when the road detours and the drone can fly", () => {
    const d = decideRendezvous(route(["A", "B", "D", "E"], true), OK_DRONE);
    expect(d.mode).toBe(RendezvousMode.HYBRID);
    expect(d.handoffNode).toBe("D");
  });

  it("keeps the truck alone when the road is clear", () => {
    const d = decideRendezvous(route(["A", "B", "C", "D", "E"], false), OK_DRONE);
    expect(d.mode).toBe(RendezvousMode.TRUCK_ONLY);
    expect(d.handoffNode).toBeNull();
  });

  it("holds when no safe road exists", () => {
    const blocked: RouteResult = {
      path: [], distanceKm: 0, rerouted: false,
      error: RouteError.NO_SAFE_ROUTE, fallbackSvg: false,
    };
    const d = decideRendezvous(blocked, OK_DRONE);
    expect(d.mode).toBe(RendezvousMode.HOLD);
  });

  it("aborts the drone over the wind ceiling and trucks the detour", () => {
    const flight = planDroneLeg(
      { lat: 12.9, lon: 77.5 }, { lat: 13.0, lon: 77.6 },
      45, { speedKmh: 55, fromDeg: 90 }, 2, 100,
    );
    expect(flight.status).toBe(FlightStatus.ABORT);
    expect(flight.reason).toBe(AbortReason.WIND_LIMIT);
    const d = decideRendezvous(route(["A", "B", "D", "E"], true), flight);
    expect(d.mode).toBe(RendezvousMode.TRUCK_ONLY);
    expect(d.reason).toContain("WIND_LIMIT");
  });

  it("aborts the drone below the battery reserve floor", () => {
    const flight = planDroneLeg(
      { lat: 12.9, lon: 77.5 }, { lat: 13.0, lon: 77.6 },
      45, { speedKmh: 10, fromDeg: 90 }, 2, 30,
    );
    expect(flight.status).toBe(FlightStatus.ABORT);
    expect(flight.reason).toBe(AbortReason.RESERVE_FLOOR);
  });

  it("reports zero headway when crosswind beats cruise speed", () => {
    expect(groundSpeedKmh(45, 0, { speedKmh: 50, fromDeg: 90 })).toBe(0);
    expect(groundSpeedKmh(45, 0, { speedKmh: 10, fromDeg: 180 })).toBeGreaterThan(45);
  });
});
