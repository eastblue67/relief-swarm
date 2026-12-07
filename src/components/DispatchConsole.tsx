import type { RoadEdge } from "../models/types.js";

interface Props {
  edges: RoadEdge[];
  windKmh: number;
  offline: boolean;
  notice: string;
  onToggleFlood: (id: string) => void;
  onWind: (v: number) => void;
  onOffline: (v: boolean) => void;
  onDispatch: () => void;
}

export default function DispatchConsole({
  edges, windKmh, offline, notice, onToggleFlood, onWind, onOffline, onDispatch,
}: Props) {
  return (
    <section className="mp-card" aria-label="Dispatch console">
      <h2>Dispatch console</h2>
      <div className="mp-row" role="group" aria-label="Flood toggles">
        {edges.map((e) => (
          <button
            key={e.id}
            className="mp-toggle"
            aria-pressed={e.flooded}
            aria-label={`Toggle flood on road ${e.id}`}
            onClick={() => onToggleFlood(e.id)}
          >
            {e.id} {e.flooded ? "flooded" : "open"}
          </button>
        ))}
      </div>
      <div className="mp-row" style={{ marginTop: "0.75rem" }}>
        <label className="mp-label" htmlFor="wind">
          Wind {windKmh} km/h
        </label>
        <input
          id="wind"
          type="range"
          min={0}
          max={60}
          step={5}
          value={windKmh}
          onChange={(ev) => onWind(Number(ev.target.value))}
          aria-label="Wind speed in kilometres per hour"
        />
        <button
          className="mp-toggle"
          aria-pressed={offline}
          aria-label="Toggle offline mode"
          onClick={() => onOffline(!offline)}
        >
          {offline ? "Offline" : "Online"}
        </button>
        <button className="mp-btn" onClick={onDispatch} aria-label="Run dispatch now">
          Dispatch now
        </button>
      </div>
      <p className="mp-live" role="status" aria-live="polite">{notice}</p>
    </section>
  );
}
