import type { RoadEdge } from "../models/types.js";
import { RouteError } from "../models/types.js";

interface Props {
  nodes: string[];
  labels: Record<string, string>;
  edges: RoadEdge[];
  path: string[];
  dronePath: string[];
  handoff: string | null;
  offline: boolean;
  error: RouteError;
  coords: Record<string, { x: number; y: number }>;
  windKmh: number;
  missionId: string;
  scenarioName: string;
  playbackFrac: number;
  selectedNode: string | null;
  onToggleFlood: (id: string) => void;
  onSelectNode: (id: string | null) => void;
}

function midpoint(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export default function MapView({
  nodes, labels, edges, path, dronePath, handoff, offline, error,
  coords, windKmh, missionId, scenarioName, playbackFrac,
  selectedNode, onToggleFlood, onSelectNode,
}: Props) {
  const inTruckPath = (id: string): boolean => {
    const e = edges.find((x) => x.id === id);
    if (!e) return false;
    const i = path.indexOf(e.from);
    return i >= 0 && path[i + 1] === e.to;
  };
  const blocked = error === RouteError.NO_SAFE_ROUTE || error === RouteError.WIND_EXCEEDED;
  const closedCount = edges.filter((e) => e.flooded).length;

  const routePts = path
    .map((n) => coords[n])
    .filter((c): c is { x: number; y: number } => Boolean(c))
    .map((c) => `${c.x},${c.y}`)
    .join(" ");
  const dronePts = dronePath
    .map((n) => coords[n])
    .filter((c): c is { x: number; y: number } => Boolean(c))
    .map((c) => `${c.x},${c.y}`)
    .join(" ");

  // Playback marker: interpolate along the truck polyline by fraction.
  const marker = (() => {
    const pts = path.map((n) => coords[n]).filter((c): c is { x: number; y: number } => Boolean(c));
    if (pts.length === 0) return null;
    if (pts.length === 1) return pts[0];
    const segs: number[] = [];
    let total = 0;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const dx = (pts[i + 1]?.x ?? 0) - (pts[i]?.x ?? 0);
      const dy = (pts[i + 1]?.y ?? 0) - (pts[i]?.y ?? 0);
      const len = Math.hypot(dx, dy);
      segs.push(len);
      total += len;
    }
    let target = Math.min(1, Math.max(0, playbackFrac)) * total;
    for (let i = 0; i < segs.length; i += 1) {
      const len = segs[i] ?? 0;
      if (target <= len || i === segs.length - 1) {
        const t = len === 0 ? 0 : target / len;
        return {
          x: (pts[i]?.x ?? 0) + ((pts[i + 1]?.x ?? 0) - (pts[i]?.x ?? 0)) * t,
          y: (pts[i]?.y ?? 0) + ((pts[i + 1]?.y ?? 0) - (pts[i]?.y ?? 0)) * t,
        };
      }
      target -= len;
    }
    return pts[pts.length - 1] ?? null;
  })();

  const handoffCoord = handoff ? coords[handoff] : undefined;
  const selected = selectedNode ? { id: selectedNode, c: coords[selectedNode] } : null;

  return (
    <section className="mp-card mp-mapcard" aria-label="Regional operations map">
      <div className="mp-maphead">
        <div>
          <h2>Regional operations map</h2>
          <p className="mp-sub">
            {scenarioName} · Mission {missionId}
            {offline && <span className="mp-pill warn"> offline SVG</span>}
          </p>
        </div>
        <div className="mp-compass" role="img" aria-label={`Compass north, wind ${windKmh} kilometres per hour`}>
          <span className="mp-north" aria-hidden="true">N ↑</span>
          <span>Wind {windKmh} km/h</span>
        </div>
      </div>
      <svg
        className="mp-map"
        viewBox="0 0 640 400"
        role="img"
        aria-label={offline ? "Offline route map" : `Live route map, path ${path.join(" to ") || "none"}`}
      >
        {/* Flood-risk polygons */}
        <g aria-hidden="true">
          <ellipse cx="240" cy="245" rx="90" ry="46" className="mp-floodpoly" />
          <text x="240" y="248" textAnchor="middle" className="mp-depth">1.1m</text>
          <ellipse cx="400" cy="330" rx="110" ry="40" className="mp-floodpoly" />
          <text x="400" y="333" textAnchor="middle" className="mp-depth">0.9m</text>
        </g>
        {/* Roads (click to close / reopen) */}
        {edges.map((e) => {
          const a = coords[e.from];
          const b = coords[e.to];
          if (!a || !b) return null;
          const hot = inTruckPath(e.id);
          const mid = midpoint(a, b);
          return (
            <g key={e.id}>
              <line
                x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke="transparent" strokeWidth={18}
                className="mp-roadhit"
                tabIndex={0} role="button"
                aria-label={`${e.flooded ? "Reopen" : "Close"} road ${e.id}, ${labels[e.from] ?? e.from} to ${labels[e.to] ?? e.to}`}
                onClick={() => onToggleFlood(e.id)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onToggleFlood(e.id);
                  }
                }}
              >
                <title>{`${e.id}: ${e.flooded ? "flooded — activate to reopen" : "open — activate to close"}`}</title>
              </line>
              <line
                x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                className={e.flooded ? "mp-road-flood" : hot ? "mp-road-hot" : "mp-road"}
              />
              {e.flooded && (
                <text x={mid.x} y={mid.y + 6} textAnchor="middle" className="mp-cross" aria-hidden="true">✕</text>
              )}
            </g>
          );
        })}
        {/* Truck route overlay */}
        {routePts && !offline && (
          <polyline points={routePts} className="mp-truckroute" aria-hidden="true" />
        )}
        {/* Drone corridor */}
        {dronePts && (
          <polyline points={dronePts} className="mp-droneroute" aria-hidden="true" />
        )}
        {/* Handoff ring */}
        {handoffCoord && (
          <circle cx={handoffCoord.x} cy={handoffCoord.y} r={16} className="mp-handoff" aria-hidden="true" />
        )}
        {/* Playback marker */}
        {marker && (
          <circle cx={marker.x} cy={marker.y} r={6} className="mp-marker" aria-hidden="true" />
        )}
        {/* Nodes */}
        {nodes.map((n) => {
          const c = coords[n];
          if (!c) return null;
          const isHandoff = handoff === n;
          return (
            <g key={n}>
              <circle
                cx={c.x} cy={c.y} r={selectedNode === n ? 13 : 10}
                className={isHandoff ? "mp-node-handoff" : "mp-node"}
                tabIndex={0} role="button"
                aria-label={`${labels[n] ?? n}. Activate for details.`}
                onClick={() => onSelectNode(selectedNode === n ? null : n)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelectNode(selectedNode === n ? null : n);
                  }
                }}
              >
                <title>{labels[n] ?? n}</title>
              </circle>
              <text x={c.x} y={c.y - 16} textAnchor="middle" className="mp-nodelabel">
                {labels[n] ?? n}
              </text>
            </g>
          );
        })}
      </svg>
      {selected && selected.c && (
        <div className="mp-popup" role="status">
          <strong>{labels[selected.id] ?? selected.id}</strong>
          {selected.id === "RGJ" && <span> — Ridge Junction River Crossing: ferry ramp on the north bank, drone pad south.</span>}
          {selected.id !== "RGJ" && <span> — grid reference locked for this mission.</span>}
          <button className="mp-btn secondary mp-small" onClick={() => onSelectNode(null)} aria-label="Close node details">
            Close
          </button>
        </div>
      )}
      {blocked || path.length === 0 ? (
        <div className="mp-safestate" role="alert">
          <strong>No safe route — holding.</strong>
          <span>
            {error === RouteError.WIND_EXCEEDED
              ? ` Wind ${windKmh} km/h is over the 45 km/h ceiling; drones grounded and roads unsafe.`
              : ` ${closedCount} of ${edges.length} roads closed. Reopen a road or reset the what-if to recover.`}
          </span>
        </div>
      ) : (
        <p className="mp-live" role="status">
          Active path: {path.map((n) => labels[n] ?? n).join(" → ")}.
          {handoff && ` Handoff at ${labels[handoff] ?? handoff}.`}
        </p>
      )}
      <ul className="mp-legend" aria-label="Map legend">
        <li><span className="mp-key mp-key-truck" aria-hidden="true" /> Truck route</li>
        <li><span className="mp-key mp-key-drone" aria-hidden="true" /> Drone corridor</li>
        <li><span className="mp-key mp-key-flood" aria-hidden="true" /> Flooded road</li>
        <li><span className="mp-key mp-key-cross" aria-hidden="true">✕</span> Closed crossing</li>
        <li><span className="mp-key mp-key-ring" aria-hidden="true" /> Handoff ring</li>
        <li><span className="mp-key mp-key-poly" aria-hidden="true" /> Flood polygon (depth)</li>
      </ul>
    </section>
  );
}
