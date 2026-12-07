import type { CrisisPreset } from "../services/scenarioService.js";
import type { TraceEntry } from "../models/types.js";

interface Props {
  presets: CrisisPreset[];
  decision: string;
  trace: TraceEntry[];
  manifest: string;
  onApplyPreset: (id: string) => void;
  onExportJson: () => void;
}

export default function MissionPanel({
  presets, decision, trace, manifest, onApplyPreset, onExportJson,
}: Props) {
  return (
    <section className="mp-card" aria-label="Mission panel">
      <h2>Crisis scenarios</h2>
      <div className="mp-row" role="group" aria-label="Crisis presets">
        {presets.map((p) => (
          <button
            key={p.id}
            className="mp-toggle"
            aria-label={`Load scenario ${p.name}: ${p.blurb}`}
            onClick={() => onApplyPreset(p.id)}
          >
            {p.name}
          </button>
        ))}
      </div>
      <h2>Rendezvous decision</h2>
      <p className="mp-live" role="status">{decision}</p>
      <h2>Dispatch trace</h2>
      <ul aria-label="Service trace">
        {trace.length === 0 && <li>No dispatches traced yet.</li>}
        {trace.map((t, i) => (
          <li key={i}>
            {t.service}: {t.mode} ({t.latencyMs} ms)
          </li>
        ))}
      </ul>
      <h2>Mission manifest</h2>
      <pre aria-label="Mission manifest preview" style={{ whiteSpace: "pre-wrap" }}>
        {manifest}
      </pre>
      <div className="mp-row">
        <button className="mp-btn secondary" onClick={onExportJson} aria-label="Export manifest as JSON">
          Export JSON
        </button>
      </div>
    </section>
  );
}
