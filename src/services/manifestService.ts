// Mission manifest: every dispatch leaves a signed paper trail — the route,
// the vehicle, the kits that flew and the ones deferred, plus a trace of
// which service decided what, how fast, and in which mode. Exports to JSON
// for machines and Markdown for humans.

import type { TraceEntry } from "../models/types.js";
import { TraceMode } from "../models/types.js";

export interface ManifestInput {
  requestId: string;
  mode: string;
  path: string[];
  distanceKm: number;
  etaMinutes: number;
  vehicleId: string | null;
  selectedKits: string[];
  deferredKits: string[];
  trace: TraceEntry[];
  note?: string;
}

export interface Manifest extends ManifestInput {
  generatedAt: string;
}

export function recordTrace(
  log: TraceEntry[],
  service: string,
  mode: TraceMode,
  latencyMs: number,
): TraceEntry[] {
  return [...log, { service, mode, latencyMs: Math.max(0, Math.round(latencyMs)) }];
}

export function buildManifest(input: ManifestInput, nowIso?: string): Manifest {
  return { ...input, generatedAt: nowIso ?? new Date().toISOString() };
}

export function manifestToJson(manifest: Manifest): string {
  return JSON.stringify(manifest, null, 2);
}

/** Rough token estimate for a text payload (word count × 1.3, min 1). */
export function estimateTokens(text: string): number {
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0).length;
  return Math.max(1, Math.ceil(words * 1.3));
}

export function manifestToMarkdown(manifest: Manifest): string {
  const lines = [
    `# MediPath manifest — ${manifest.requestId}`,
    ``,
    `- Mode: ${manifest.mode}`,
    `- Route: ${manifest.path.join(" → ") || "none"} (${manifest.distanceKm} km)`,
    `- Vehicle: ${manifest.vehicleId ?? "none"} — ETA ${manifest.etaMinutes} min`,
    ...(manifest.note ? [`- Operator note: ${manifest.note}`] : []),
    `- Loaded kits: ${manifest.selectedKits.join(", ") || "none"}`,
    `- Deferred kits: ${manifest.deferredKits.join(", ") || "none"}`,
    `- Generated: ${manifest.generatedAt}`,
    ``,
    `## Trace`,
    ...manifest.trace.map((t) => `- ${t.service}: ${t.mode} (${t.latencyMs} ms)`),
  ];
  return lines.join("\n");
}
