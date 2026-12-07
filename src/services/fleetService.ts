// Fleet + dispatcher: nearest AVAILABLE vehicle wins, priority-first batch
// order, no double-assign, lifecycle IDLE -> EN_ROUTE -> ARRIVED -> IDLE,
// cancel releases the vehicle. Assignment is sequential (atomic in one tick)
// so concurrent requests cannot grab the same vehicle.

import {
  Coord,
  DispatchRecord,
  DispatchRequest,
  DispatchState,
  FUEL_MIN_PCT,
  SEVERITY_RANK,
  Vehicle,
  VehicleKind,
  VehicleStatus,
} from "../models/types.js";

export function haversineKm(a: Coord, b: Coord): number {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h =
    s1 * s1 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      s2 *
      s2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

export function isAssignable(v: Vehicle): boolean {
  if (v.status !== VehicleStatus.IDLE) return false;
  if (v.currentRequestId !== null) return false;
  if (v.fuelPct < FUEL_MIN_PCT) return false;
  return true;
}

export function estimateEtaMinutes(
  from: Coord,
  to: Coord,
  speedKmh: number,
): number {
  if (speedKmh <= 0) return Infinity;
  return (haversineKm(from, to) / speedKmh) * 60;
}

export function assignNearest(
  fleet: Vehicle[],
  request: DispatchRequest,
): { vehicle: Vehicle | null; etaMinutes: number } {
  let best: Vehicle | null = null;
  let bestEta = Infinity;
  for (const v of fleet) {
    if (!isAssignable(v)) continue;
    const eta = estimateEtaMinutes(v.location, request.destination, v.speedKmh);
    if (eta < bestEta) {
      bestEta = eta;
      best = v;
    }
  }
  if (best === null) return { vehicle: null, etaMinutes: Infinity };
  // Atomic claim: mark immediately so the next call in this tick skips it.
  best.status = VehicleStatus.EN_ROUTE;
  best.currentRequestId = request.id;
  return { vehicle: best, etaMinutes: bestEta };
}

export interface BatchOutcome {
  assigned: DispatchRecord[];
  queued: DispatchRequest[];
}

export function dispatchBatch(
  fleet: Vehicle[],
  requests: DispatchRequest[],
  distanceKmOf: (req: DispatchRequest) => number,
  tick = 0,
): BatchOutcome {
  const ordered = [...requests].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  const assigned: DispatchRecord[] = [];
  const queued: DispatchRequest[] = [];
  for (const req of ordered) {
    const { vehicle, etaMinutes } = assignNearest(fleet, req);
    if (vehicle === null) {
      queued.push(req);
      continue;
    }
    assigned.push({
      id: `dsp-${req.id}`,
      requestId: req.id,
      vehicleId: vehicle.id,
      routePath: [vehicle.id, req.id],
      distanceKm: distanceKmOf(req),
      etaMinutes,
      state: DispatchState.EN_ROUTE,
    });
  }
  void tick;
  return { assigned, queued };
}

export function advanceVehicle(v: Vehicle): VehicleStatus {
  if (v.status === VehicleStatus.EN_ROUTE) v.status = VehicleStatus.ARRIVED;
  else if (v.status === VehicleStatus.ARRIVED) {
    v.status = VehicleStatus.IDLE;
    v.currentRequestId = null;
  }
  return v.status;
}

export function cancelDispatch(
  fleet: Vehicle[],
  record: DispatchRecord,
): void {
  record.state = DispatchState.CANCELLED;
  const v = fleet.find((x) => x.id === record.vehicleId);
  if (v) {
    v.status = VehicleStatus.IDLE;
    v.currentRequestId = null;
  }
}

export function makeVehicle(
  id: string,
  kind: VehicleKind,
  location: Coord,
  speedKmh = 60,
  fuelPct = 100,
): Vehicle {
  return {
    id,
    kind,
    status: VehicleStatus.IDLE,
    location,
    speedKmh,
    fuelPct,
    depotId: null,
    currentRequestId: null,
  };
}
