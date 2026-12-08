import type { Vehicle } from "../models/types.js";
import { ariaLabelForVehicle } from "../services/a11y.js";

interface Props {
  fleet: Vehicle[];
  nodeName: (coord: { lat: number; lon: number }) => string;
  etaByVehicle: Record<string, number>;
  onAdvance: (id: string) => void;
}

export default function FleetBoard({ fleet, nodeName, etaByVehicle, onAdvance }: Props) {
  return (
    <section className="mp-card" aria-label="Fleet board">
      <h2>Fleet board</h2>
      <table className="mp-table">
        <thead>
          <tr>
            <th scope="col">Vehicle</th>
            <th scope="col">Kind</th>
            <th scope="col">Depot</th>
            <th scope="col">Location</th>
            <th scope="col">Status</th>
            <th scope="col">Fuel</th>
            <th scope="col">Request</th>
            <th scope="col">ETA</th>
            <th scope="col">Action</th>
          </tr>
        </thead>
        <tbody>
          {fleet.map((v) => {
            const eta = etaByVehicle[v.id];
            return (
              <tr key={v.id}>
                <td>{v.id}</td>
                <td>{v.kind}</td>
                <td>{v.depotId ?? "—"}</td>
                <td>{nodeName(v.location)}</td>
                <td>
                  <span className="mp-pill" aria-label={ariaLabelForVehicle(v.id, v.status)}>
                    {v.status}
                  </span>
                </td>
                <td>{Math.round(v.fuelPct)}%</td>
                <td>{v.currentRequestId ?? "—"}</td>
                <td>{eta === undefined ? "—" : eta === Infinity ? "n/a" : `${eta.toFixed(1)} min`}</td>
                <td>
                  <button
                    className="mp-btn secondary mp-small"
                    aria-label={`Advance ${v.id} to next status`}
                    onClick={() => onAdvance(v.id)}
                  >
                    Advance
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
