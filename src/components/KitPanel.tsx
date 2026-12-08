import type { KitItem } from "../models/types.js";
import { flagKit } from "../services/kitService.js";
import { ariaLabelForKit } from "../services/a11y.js";

interface Props {
  stock: KitItem[];
  onRestock: (id: string, delta: number) => void;
}

export default function KitPanel({ stock, onRestock }: Props) {
  return (
    <section className="mp-card" aria-label="Kit triage panel">
      <h2>Kit triage</h2>
      <table className="mp-table">
        <thead>
          <tr>
            <th scope="col">Kit</th>
            <th scope="col">Severity</th>
            <th scope="col">Qty</th>
            <th scope="col">State</th>
            <th scope="col">Depot</th>
            <th scope="col">Expires</th>
            <th scope="col">Restock</th>
          </tr>
        </thead>
        <tbody>
          {stock.map((k) => {
            const flag = flagKit(k);
            const tone = flag === "OK" ? "ok" : "bad";
            return (
              <tr key={k.id}>
                <td aria-label={ariaLabelForKit(k.id, k.name, flag)}>{k.name || "(unnamed)"}</td>
                <td>{k.severity}</td>
                <td>{k.qty}</td>
                <td><span className={`mp-pill ${tone}`}>{flag}</span></td>
                <td>{k.depotId ?? "—"}</td>
                <td>{k.expiresIso.slice(0, 10)}</td>
                <td>
                  <button
                    className="mp-btn secondary mp-small"
                    aria-label={`Restock ${k.name} by 10 units`}
                    onClick={() => onRestock(k.id, 10)}
                  >
                    +10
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
