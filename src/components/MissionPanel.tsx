import type { KitItem, TraceEntry } from "../models/types.js";
import { TraceMode } from "../models/types.js";
import type { FlightPlan, RendezvousDecision } from "../services/rendezvousService.js";

export interface ManifestView {
  requestId: string;
  mode: string;
  generatedAt: string;
}

interface KitRow extends KitItem {
  kg: number;
  destination: string;
}

interface Props {
  execMode: "demo" | "live";
  decision: RendezvousDecision | null;
  trace: TraceEntry[];
  manifest: ManifestView | null;
  manifestMd: string;
  etaMinutes: number;
  drone: FlightPlan | null;
  payloadKg: number;
  capacityKg: number;
  loaded: KitRow[];
  deferred: KitRow[];
  tokens: number;
  onExportJson: () => void;
  onExportMarkdown: () => void;
  onPrint: () => void;
  onOpenManifest: () => void;
}

function pillFor(mode: TraceMode): string {
  return mode === TraceMode.OFFLINE || mode === TraceMode.FALLBACK ? "warn" : "ok";
}

function Bar({ label, value, max, unit }: { label: string; value: number; max: number; unit: string }) {
  const frac = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const text = Number.isFinite(value) ? `${value.toFixed(1)}${unit}` : "n/a";
  return (
    <div className="mp-bar">
      <div className="mp-barhead">
        <span>{label}</span>
        <span aria-label={`${label} ${text} of ${max}${unit}`}>{text} / {max}{unit}</span>
      </div>
      <div className="mp-bartrack" role="img" aria-label={`${label} ${text}`}>
        <div className="mp-barfill" style={{ width: `${Math.round(frac * 100)}%` }} />
      </div>
    </div>
  );
}

function KitTable({ title, rows }: { title: string; rows: KitRow[] }) {
  return (
    <div>
      <h3>{title} ({rows.length})</h3>
      {rows.length === 0 ? (
        <p className="mp-sub">None.</p>
      ) : (
        <table className="mp-table">
          <thead>
            <tr>
              <th scope="col">SKU</th>
              <th scope="col">Item</th>
              <th scope="col">Kg</th>
              <th scope="col">Urgency</th>
              <th scope="col">Destination</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k.id}>
                <td>{k.id}</td>
                <td>{k.name}</td>
                <td>{k.kg.toFixed(1)}</td>
                <td>{k.severity}</td>
                <td>{k.destination}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function MissionPanel({
  execMode, decision, trace, manifest, manifestMd, etaMinutes, drone,
  payloadKg, capacityKg, loaded, deferred, tokens,
  onExportJson, onExportMarkdown, onPrint, onOpenManifest,
}: Props) {
  const battery = drone?.batteryRemainingPct ?? 0;
  return (
    <section className="mp-card" aria-label="Swarm trace and mission manifest">
      <h2>Multi-agent swarm trace</h2>
      {trace.length === 0 ? (
        <p className="mp-sub">No dispatches traced yet — run Dispatch swarm.</p>
      ) : (
        <ul className="mp-trace" aria-label="Swarm agent trace">
          {trace.map((t, i) => (
            <li key={`${t.service}-${i}`}>
              <span className="mp-agent">{t.service}</span>
              <span className={`mp-pill ${pillFor(t.mode)}`}>{t.mode === TraceMode.LIVE || t.mode === TraceMode.CACHED ? "ok" : "warning"}</span>
              <span className="mp-pill">{t.mode}</span>
              <span className="mp-pill">{execMode === "demo" ? "Demo" : "Live"}</span>
              <span className="mp-sub">{t.latencyMs} ms</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mp-sub">Tokens this manifest ≈ {tokens} (estimate from manifest text).</p>

      <h2>Mission manifest {manifest && <span className="mp-sub">{manifest.requestId} · {manifest.generatedAt}</span>}</h2>
      {decision && (
        <p className="mp-live" role="status">
          {decision.mode}{decision.handoffNode ? ` via ${decision.handoffNode}` : ""}: {decision.reason}
        </p>
      )}
      <div className="mp-bars">
        <Bar label="Truck ETA" value={etaMinutes} max={60} unit=" min" />
        <Bar label="Drone leg" value={drone?.minutes ?? 0} max={30} unit=" min" />
        <Bar label="Handoff" value={decision && decision.handoffNode ? 1 : 0} max={1} unit="" />
        <Bar label="Battery" value={battery} max={100} unit="%" />
        <Bar label="Payload" value={payloadKg} max={capacityKg} unit=" kg" />
      </div>
      <div className="mp-kittables">
        <KitTable title="Loaded kits" rows={loaded} />
        <KitTable title="Deferred kits" rows={deferred} />
      </div>
      <pre className="mp-manifest" aria-label="Mission manifest preview" style={{ whiteSpace: "pre-wrap" }}>
        {manifestMd}
      </pre>
      <div className="mp-row">
        <button className="mp-btn secondary" onClick={onExportJson} aria-label="Export manifest as JSON">
          Export JSON
        </button>
        <button className="mp-btn secondary" onClick={onExportMarkdown} aria-label="Export manifest as Markdown">
          Export Markdown
        </button>
        <button className="mp-btn secondary" onClick={onPrint} aria-label="Print handover sheet">
          Print handover
        </button>
        <button className="mp-btn" onClick={onOpenManifest} aria-label="Open full manifest in dialog" disabled={!manifest}>
          Open manifest
        </button>
      </div>
    </section>
  );
}
