import { describe, expect, it } from "vitest";
import {
  assignNearest,
  advanceVehicle,
  cancelDispatch,
  dispatchBatch,
  estimateEtaMinutes,
  haversineKm,
  makeVehicle,
} from "../src/services/fleetService.js";
import {
  DispatchState,
  Severity,
  VehicleKind,
  VehicleStatus,
  type DispatchRequest,
  type Vehicle,
} from "../src/models/types.js";

const near = { lat: 13.0, lon: 77.6 };
const far = { lat: 14.0, lon: 78.6 };
const dest = { lat: 13.3, lon: 77.9 };

function req(id: string, severity: Severity = Severity.NORMAL): DispatchRequest {
  return { id, severity, destination: dest, kitIds: [] };
}

describe("fleet + dispatcher", () => {
  it("assigns the nearest available vehicle", () => {
    const fleet = [
      makeVehicle("V-far", VehicleKind.TRUCK, far),
      makeVehicle("V-near", VehicleKind.TRUCK, near),
    ];
    const { vehicle } = assignNearest(fleet, req("R-1"));
    expect(vehicle?.id).toBe("V-near");
  });

  it("queues the request when no vehicle is free", () => {
    const busy = makeVehicle("V-1", VehicleKind.TRUCK, near);
    busy.status = VehicleStatus.EN_ROUTE;
    busy.currentRequestId = "R-0";
    const out = dispatchBatch([busy], [req("R-1")], () => 10);
    expect(out.assigned).toHaveLength(0);
    expect(out.queued.map((r) => r.id)).toEqual(["R-1"]);
  });

  it("never double-assigns one vehicle", () => {
    const fleet = [makeVehicle("V-1", VehicleKind.TRUCK, near)];
    const out = dispatchBatch(fleet, [req("R-1"), req("R-2")], () => 10);
    expect(out.assigned).toHaveLength(1);
    expect(out.queued).toHaveLength(1);
    expect(fleet[0].currentRequestId).toBe(out.assigned[0].requestId);
  });

  it("walks IDLE -> EN_ROUTE -> ARRIVED -> IDLE", () => {
    const v = makeVehicle("V-1", VehicleKind.TRUCK, near);
    expect(v.status).toBe(VehicleStatus.IDLE);
    assignNearest([v], req("R-1"));
    expect(v.status).toBe(VehicleStatus.EN_ROUTE);
    expect(advanceVehicle(v)).toBe(VehicleStatus.ARRIVED);
    expect(advanceVehicle(v)).toBe(VehicleStatus.IDLE);
    expect(v.currentRequestId).toBeNull();
  });

  it("serves critical requests before normal ones", () => {
    const fleet = [makeVehicle("V-1", VehicleKind.TRUCK, near)];
    const out = dispatchBatch(
      fleet,
      [req("R-n", Severity.NORMAL), req("R-c", Severity.CRITICAL)],
      () => 10,
    );
    expect(out.assigned[0].requestId).toBe("R-c");
    expect(out.queued[0].id).toBe("R-n");
  });

  it("stays consistent under back-to-back racing claims", () => {
    const fleet = [
      makeVehicle("V-1", VehicleKind.TRUCK, near),
      makeVehicle("V-2", VehicleKind.TRUCK, near),
    ];
    const seen = new Set<string>();
    for (let i = 0; i < 5; i += 1) {
      const { vehicle } = assignNearest(fleet, req(`R-${i}`));
      if (vehicle) {
        expect(seen.has(vehicle.id)).toBe(false);
        seen.add(vehicle.id);
      }
    }
    expect(seen.size).toBe(2);
  });

  it("skips offline and low-fuel vehicles", () => {
    const flat: Vehicle = { ...makeVehicle("V-flat", VehicleKind.TRUCK, near), fuelPct: 5 };
    const off: Vehicle = { ...makeVehicle("V-off", VehicleKind.TRUCK, near), status: VehicleStatus.OFFLINE };
    const good = makeVehicle("V-good", VehicleKind.TRUCK, far);
    const { vehicle } = assignNearest([flat, off, good], req("R-1"));
    expect(vehicle?.id).toBe("V-good");
  });

  it("cancel frees the vehicle for the next request", () => {
    const fleet = [makeVehicle("V-1", VehicleKind.TRUCK, near)];
    const out = dispatchBatch(fleet, [req("R-1")], () => 10);
    cancelDispatch(fleet, out.assigned[0]);
    expect(out.assigned[0].state).toBe(DispatchState.CANCELLED);
    expect(fleet[0].status).toBe(VehicleStatus.IDLE);
    const retry = dispatchBatch(fleet, [req("R-2")], () => 10);
    expect(retry.assigned).toHaveLength(1);
  });

  it("handles 100 requests without crashing", () => {
    const fleet = [
      makeVehicle("V-1", VehicleKind.TRUCK, near),
      makeVehicle("V-2", VehicleKind.TRUCK, near),
      makeVehicle("V-3", VehicleKind.TRUCK, near),
    ];
    const many = Array.from({ length: 100 }, (_, i) => req(`R-${i}`));
    const out = dispatchBatch(fleet, many, () => 10);
    expect(out.assigned).toHaveLength(3);
    expect(out.queued).toHaveLength(97);
  });

  it("computes ETA from distance over speed", () => {
    const d = haversineKm(near, dest);
    const eta = estimateEtaMinutes(near, dest, 60);
    expect(eta).toBeCloseTo(d, 6);
    expect(estimateEtaMinutes(near, dest, 0)).toBe(Infinity);
  });
});
