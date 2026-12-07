import type { RoadEdge } from "../models/types.js";

interface Props {
  nodes: string[];
  edges: RoadEdge[];
  path: string[];
  offline: boolean;
  coords: Record<string, { x: number; y: number }>;
}

export default function MapView({ nodes, edges, path, offline, coords }: Props) {
  const inPath = (id: string): boolean => {
    const a = edges.find((e) => e.id === id);
    if (!a) return false;
    const i = path.indexOf(a.from);
    return i >= 0 && path[i + 1] === a.to;
  };
  return (
    <section className="mp-card" aria-label="Operations map">
      <h2>Operations map {offline && <span className="mp-pill warn">offline SVG</span>}</h2>
      <svg
        className="mp-map"
        viewBox="0 0 320 160"
        role="img"
        aria-label={offline ? "Offline route map" : `Live route map, path ${path.join(" to ") || "none"}`}
      >
        {edges.map((e) => {
          const a = coords[e.from];
          const b = coords[e.to];
          if (!a || !b) return null;
          const hot = inPath(e.id);
          return (
            <line
              key={e.id}
              x1={a.x} y1={a.y} x2={b.x} y2={b.y}
              stroke={e.flooded ? "#1d7dc4" : hot ? "#f2a541" : "#9db3ad"}
              strokeWidth={hot ? 5 : 3}
              strokeDasharray={e.flooded ? "7 4" : undefined}
            >
              <title>{`${e.id}: ${e.flooded ? "flooded" : "open"}`}</title>
            </line>
          );
        })}
        {nodes.map((n) => {
          const c = coords[n];
          if (!c) return null;
          return (
            <g key={n}>
              <circle cx={c.x} cy={c.y} r={9} fill="#0b3b39">
                <title>{n}</title>
              </circle>
              <text x={c.x} y={c.y + 4} textAnchor="middle" fontSize="9" fill="#fff">{n}</text>
            </g>
          );
        })}
      </svg>
      <p className="mp-live" role="status">
        {offline
          ? "Offline — showing saved SVG fallback."
          : path.length > 0
            ? `Active path: ${path.join(" → ")}.`
            : "No safe path — all roads flooded."}
      </p>
    </section>
  );
}
