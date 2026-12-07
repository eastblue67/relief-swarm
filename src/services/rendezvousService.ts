// Ground-air handoff: a truck carries kits as far as dry roads allow, then a
// drone flies the last leg. Hybrid only when the road needs a flood detour
// (or is cut) AND the drone sortie passes every safety gate; otherwise the
// truck finishes alone, or everything holds when nothing is safe.

import {
  AbortReason,
  BATTERY_RESERVE_PCT,
  Coord,
  DRONE_MAX_PAYLOAD_KG,
  FlightStatus,
  RendezvousMode,
  RouteError,
  RouteResult,
  WIND_CEILING_KMH,
} from "../models/types.js";
import { haversineKm } from "./fleetService.js";

export interface Wind {
  speedKmh: number;
  fromDeg: number;
}

export interface FlightPlan {
  status: FlightStatus;
  reason: AbortReason;
  minutes: number;
  batteryRemainingPct: number;
}

export interface RendezvousDecision {
  mode: RendezvousMode;
  handoffNode: string | null;
  reason: string;
}

const DRAIN_PCT_PER_MIN = 1.6;
const PAYLOAD_DRAIN_PER_KG = 0.35;

function bearingDeg(from: Coord, to: Coord): number {
  const dLon = ((to.lon - from.lon) * Math.PI) / 180;
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Crabbed groundspeed along a track; 0 when the wind makes headway impossible. */
export function groundSpeedKmh(cruiseKmh: number, trackDeg: number, wind: Wind): number {
  const rel = (((wind.fromDeg + 180) % 360) - trackDeg) * (Math.PI / 180);
  const along = wind.speedKmh * Math.cos(rel);
  const cross = wind.speedKmh * Math.sin(rel);
  if (Math.abs(cross) >= cruiseKmh) return 0;
  return Math.max(0, Math.sqrt(cruiseKmh * cruiseKmh - cross * cross) + along);
}

export function planDroneLeg(
  from: Coord,
  to: Coord,
  cruiseKmh: number,
  wind: Wind,
  payloadKg: number,
  batteryPct: number,
): FlightPlan {
  const fail = (reason: AbortReason): FlightPlan => ({
    status: FlightStatus.ABORT,
    reason,
    minutes: 0,
    batteryRemainingPct: batteryPct,
  });
  if (wind.speedKmh > WIND_CEILING_KMH) return fail(AbortReason.WIND_LIMIT);
  if (payloadKg > DRONE_MAX_PAYLOAD_KG) return fail(AbortReason.OVERWEIGHT);
  const km = haversineKm(from, to);
  const gs = groundSpeedKmh(cruiseKmh, bearingDeg(from, to), wind);
  if (gs <= 0) return fail(AbortReason.NO_HEADWAY);
  const minutes = (km / gs) * 60;
  const remaining = batteryPct - minutes * (DRAIN_PCT_PER_MIN + PAYLOAD_DRAIN_PER_KG * payloadKg);
  if (remaining < BATTERY_RESERVE_PCT) return fail(AbortReason.RESERVE_FLOOR);
  return { status: FlightStatus.OK, reason: AbortReason.NONE, minutes, batteryRemainingPct: remaining };
}

export function decideRendezvous(
  route: RouteResult,
  drone: FlightPlan | null,
): RendezvousDecision {
  if (route.error === RouteError.NO_SAFE_ROUTE || route.path.length === 0) {
    return { mode: RendezvousMode.HOLD, handoffNode: null, reason: "No safe road. Holding." };
  }
  if (route.error === RouteError.WIND_EXCEEDED) {
    return { mode: RendezvousMode.HOLD, handoffNode: null, reason: "Wind over ceiling. Holding." };
  }
  if (!route.rerouted) {
    return { mode: RendezvousMode.TRUCK_ONLY, handoffNode: null, reason: "Road is clear. Truck runs it." };
  }
  if (drone !== null && drone.status === FlightStatus.OK) {
    const mid = route.path[Math.floor(route.path.length / 2)] ?? null;
    return { mode: RendezvousMode.HYBRID, handoffNode: mid, reason: "Flood detour. Drone flies the last leg." };
  }
  const why = drone?.reason ?? AbortReason.NONE;
  return {
    mode: RendezvousMode.TRUCK_ONLY,
    handoffNode: null,
    reason: `Drone grounded (${why}). Truck takes the detour.`,
  };
}
