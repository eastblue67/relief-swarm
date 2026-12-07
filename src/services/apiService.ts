// API boundary: auth on every route, input validation, sanitization,
// payload caps, and rate limits for expensive endpoints.

import { ApiStatus, MAX_PAYLOAD_BYTES, Severity } from "../models/types.js";

export enum Role {
  DISPATCHER = "DISPATCHER",
  VIEWER = "VIEWER",
}

export interface ApiRequest {
  headers: Record<string, string>;
  bodyRaw: string;
  path: string;
}

export interface ApiOptions {
  allowedOrigins?: string[];
}

export interface ApiReply {
  status: number;
  body: Record<string, unknown>;
}

const SQLI = /(\bselect\b|\bunion\b|\bdrop\b|--|;|\/\*|\*\/|\b or \b|\b and \b)/i;
const PATH_TRAVERSAL = /(\.\.\/|\\|\%2e\%2e)/i;
const rateBuckets = new Map<string, { count: number; windowStart: number }>();

const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;

export function resetRateLimits(): void {
  rateBuckets.clear();
}

function checkRateLimit(key: string, now: number): boolean {
  const hit = rateBuckets.get(key);
  if (!hit || now - hit.windowStart > RATE_WINDOW_MS) {
    rateBuckets.set(key, { count: 1, windowStart: now });
    return true;
  }
  hit.count += 1;
  return hit.count <= RATE_LIMIT;
}

export function sanitizeText(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function looksMalicious(value: string): boolean {
  return SQLI.test(value) || PATH_TRAVERSAL.test(value);
}

export function handleDispatchApi(req: ApiRequest, now = Date.now(), opts: ApiOptions = {}): ApiReply {
  const auth = req.headers["authorization"] ?? req.headers["Authorization"] ?? "";
  if (!auth.startsWith("Bearer ") || auth.slice(7).trim().length === 0) {
    return { status: ApiStatus.UNAUTHORIZED, body: { error: "UNAUTHORIZED" } };
  }
  const origin = req.headers["origin"] ?? req.headers["Origin"] ?? "";
  if (opts.allowedOrigins && origin.length > 0 && !opts.allowedOrigins.includes(origin)) {
    return { status: ApiStatus.FORBIDDEN, body: { error: "CROSS_ORIGIN" } };
  }
  const role = auth.slice(7).trim();
  if (role !== Role.DISPATCHER) {
    return { status: ApiStatus.FORBIDDEN, body: { error: "FORBIDDEN" } };
  }
  if (req.bodyRaw.length > MAX_PAYLOAD_BYTES) {
    return { status: ApiStatus.PAYLOAD_TOO_LARGE, body: { error: "PAYLOAD_TOO_LARGE" } };
  }
  if (!checkRateLimit(`dispatch:${role}`, now)) {
    return { status: ApiStatus.TOO_MANY_REQUESTS, body: { error: "RATE_LIMITED" } };
  }
  let body: unknown;
  try {
    body = JSON.parse(req.bodyRaw);
  } catch {
    return { status: ApiStatus.BAD_REQUEST, body: { error: "INVALID_JSON" } };
  }
  if (typeof body !== "object" || body === null) {
    return { status: ApiStatus.BAD_REQUEST, body: { error: "INVALID_JSON" } };
  }
  const b = body as Record<string, unknown>;
  if (typeof b["requestId"] !== "string" || typeof b["destination"] !== "string") {
    return { status: ApiStatus.BAD_REQUEST, body: { error: "MISSING_FIELD" } };
  }
  if (typeof b["severity"] !== "string" || !Object.values(Severity).includes(b["severity"] as Severity)) {
    return { status: ApiStatus.BAD_REQUEST, body: { error: "INVALID_SEVERITY" } };
  }
  for (const key of ["requestId", "destination"] as const) {
    const v = b[key] as string;
    if (looksMalicious(v)) {
      return { status: ApiStatus.BAD_REQUEST, body: { error: "REJECTED_INPUT" } };
    }
  }
  return {
    status: ApiStatus.OK,
    body: {
      ok: true,
      requestId: sanitizeText(b["requestId"] as string),
      destination: sanitizeText(b["destination"] as string),
      severity: b["severity"],
    },
  };
}
