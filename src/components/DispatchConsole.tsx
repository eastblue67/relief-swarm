import type { RoadEdge } from "../models/types.js";
import { WIND_CEILING_KMH } from "../models/types.js";

interface Props {
  edges: RoadEdge[];
  labels: Record<string, string>;
  windKmh: number;
  notice: string;
  onToggleFlood: (id: string) => void;
  onWindStep: (delta: number) => void;
  onReset: () => void;
}

export default function DispatchConsole({
  edges, labels, windKmh, notice, onToggleFlood, onWindStep, onReset,
}: Props) {
  const closed = edges.filter((e) => e.flooded).length;
  return (
    <section className="mp-card" aria-label="Road blockages panel">
      <h2>Road blockages</h2>
      <p className="mp-sub" aria-live="polite">
        {closed === 0 ? "All" : `${edges.length - closed} of ${edges.length}`} roads open
        {closed > 0 && ` · ${closed} closed`}
      </p>
      <ul className="mp-roadlist">
        {edges.map((e) => (
          <li key={e.id}>
            <button
              className="mp-toggle"
              aria-pressed={e.flooded}
              aria-label={`${e.flooded ? "Reopen" : "Close"} road ${e.id}, ${labels[e.from] ?? e.from} to ${labels[e.to] ?? e.to}, ${e.distanceKm} kilometres`}
              onClick={() => onToggleFlood(e.id)}
            >
              <span aria-hidden="true">{e.flooded ? "✕" : "○"}</span>
              {" "}{e.id} · {e.distanceKm} km · {e.flooded ? "closed" : "open"}
            </button>
          </li>
        ))}
      </ul>
      <div className="mp-row mp-windrow">
        <span className="mp-label" id="wind-label">Wind what-if</span>
        <div className="mp-stepper" role="group" aria-labelledby="wind-label">
          <button className="mp-btn secondary mp-small" onClick={() => onWindStep(-5)} aria-label="Decrease wind by 5 kilometres per hour">
            −5
          </button>
          <strong aria-live="polite" aria-label={`Wind ${windKmh} kilometres per hour, ceiling ${WIND_CEILING_KMH}`}>
            {windKmh} km/h
          </strong>
          <button className="mp-btn secondary mp-small" onClick={() => onWindStep(5)} aria-label="Increase wind by 5 kilometres per hour">
            +5
          </button>
        </div>
        <span className="mp-sub">Ceiling {WIND_CEILING_KMH} km/h — above it, drones ground and routing holds.</span>
        <button className="mp-btn secondary" onClick={onReset} aria-label="Reset what-if roads and wind to scenario defaults">
          Reset what-if
        </button>
      </div>
      <p className="mp-live" role="status" aria-live="polite">{notice}</p>
    </section>
  );
}
