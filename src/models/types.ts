// MediPath domain models. Logic lives ONLY in services/ — this file holds
// enums + shapes, never behaviour. Mirrors schema.sql table by table.

export enum VehicleKind {
  TRUCK = "TRUCK",
  DRONE = "DRONE",
  AMBULANCE = "AMBULANCE",
}

export enum VehicleStatus {
  IDLE = "IDLE",
  EN_ROUTE = "EN_ROUTE",
  ARRIVED = "ARRIVED",
  OFFLINE = "OFFLINE",
}

export enum Severity {
  CRITICAL = "CRITICAL",
  URGENT = "URGENT",
  NORMAL = "NORMAL",
}

export enum RequestState {
  QUEUED = "QUEUED",
  ASSIGNED = "ASSIGNED",
  DELIVERED = "DELIVERED",
  CANCELLED = "CANCELLED",
}

export enum DispatchState {
  EN_ROUTE = "EN_ROUTE",
  ARRIVED = "ARRIVED",
  CANCELLED = "CANCELLED",
}

export enum RouteError {
  NONE = "NONE",
  NO_SAFE_ROUTE = "NO_SAFE_ROUTE",
  WIND_EXCEEDED = "WIND_EXCEEDED",
  INVALID_COORDS = "INVALID_COORDS",
  OFFLINE_FALLBACK = "OFFLINE_FALLBACK",
}

export enum ApiStatus {
  OK = 200,
  BAD_REQUEST = 400,
  UNAUTHORIZED = 401,
  FORBIDDEN = 403,
  TOO_MANY_REQUESTS = 429,
  PAYLOAD_TOO_LARGE = 413,
}

export interface Coord {
  lat: number;
  lon: number;
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  distanceKm: number;
  flooded: boolean;
}

export interface Vehicle {
  id: string;
  kind: VehicleKind;
  status: VehicleStatus;
  location: Coord;
  speedKmh: number;
  fuelPct: number;
  depotId: string | null;
  currentRequestId: string | null;
}

export interface KitItem {
  id: string;
  name: string;
  qty: number;
  severity: Severity;
  expiresIso: string;
  depotId: string | null;
}

export enum KitFlag {
  OK = "OK",
  MISSING = "MISSING",
  EXPIRED = "EXPIRED",
  ZERO_QTY = "ZERO_QTY",
}

export interface DispatchRequest {
  id: string;
  severity: Severity;
  destination: Coord;
  kitIds: string[];
}

export interface DispatchRecord {
  id: string;
  requestId: string;
  vehicleId: string;
  routePath: string[];
  distanceKm: number;
  etaMinutes: number;
  state: DispatchState;
}

export interface RouteResult {
  path: string[];
  distanceKm: number;
  rerouted: boolean;
  error: RouteError;
  fallbackSvg: boolean;
}

export const SEVERITY_RANK: Record<Severity, number> = {
  [Severity.CRITICAL]: 0,
  [Severity.URGENT]: 1,
  [Severity.NORMAL]: 2,
};

export enum RendezvousMode {
  HYBRID = "HYBRID",
  TRUCK_ONLY = "TRUCK_ONLY",
  HOLD = "HOLD",
}

export enum FlightStatus {
  OK = "OK",
  ABORT = "ABORT",
}

export enum AbortReason {
  NONE = "NONE",
  WIND_LIMIT = "WIND_LIMIT",
  NO_HEADWAY = "NO_HEADWAY",
  OVERWEIGHT = "OVERWEIGHT",
  RESERVE_FLOOR = "RESERVE_FLOOR",
}

export enum TraceMode {
  LIVE = "LIVE",
  CACHED = "CACHED",
  FALLBACK = "FALLBACK",
  OFFLINE = "OFFLINE",
}

export interface TraceEntry {
  service: string;
  mode: TraceMode;
  latencyMs: number;
}

export const WIND_CEILING_KMH = 45;
export const FUEL_MIN_PCT = 15;
export const MAX_PAYLOAD_BYTES = 4096;
export const CACHE_TTL_MS = 60_000;
export const BATTERY_RESERVE_PCT = 20;
export const DRONE_MAX_PAYLOAD_KG = 5;
