import { Suspense, lazy, useMemo, useState } from "react";
import {
  DispatchRequest,
  RoadEdge,
  RouteError,
  Severity,
  TraceMode,
  VehicleKind,
  VehicleStatus,
  type TraceEntry,
  type Vehicle,
  type KitItem,
} from "./models/types.js";
import { TickCache } from "./services/cacheService.js";
import { findRoute } from "./services/routingService.js";
import { advanceVehicle, dispatchBatch, makeVehicle } from "./services/fleetService.js";
import { restock, triage } from "./services/kitService.js";
import { decideRendezvous, planDroneLeg } from "./services/rendezvousService.js";
import { selectKits } from "./services/allocationService.js";
import { CRISIS_PRESETS, loadPreset } from "./services/scenarioService.js";
import {
  buildManifest,
  manifestToJson,
  manifestToMarkdown,
  recordTrace,
  type Manifest,
} from "./services/manifestService.js";
import { liveRegionMessage } from "./services/a11y.js";

const MapView = lazy(() => import("./components/MapView.js"));
const FleetBoard = lazy(() => import("./components/FleetBoard.js"));
const KitPanel = lazy(() => import("./components/KitPanel.js"));
const DispatchConsole = lazy(() => import("./components/DispatchConsole.js"));
const MissionPanel = lazy(() => import("./components/MissionPanel.js"));

type Tab = "route" | "fleet" | "kits" | "mission" | "console";

const NODES = ["A", "B", "C", "D", "E"];
const COORDS: Record<string, { x: number; y: number }> = {
  A: { x: 24, y: 120 },
  B: { x: 96, y: 84 },
  C: { x: 168, y: 100 },
  D: { x: 236, y: 60 },
  E: { x: 296, y: 40 },
};
const GEO: Record<string, { lat: number; lon: number }> = {
  A: { lat: 12.9, lon: 77.5 },
  B: { lat: 13.0, lon: 77.6 },
  C: { lat: 13.1, lon: 77.7 },
  D: { lat: 13.2, lon: 77.8 },
  E: { lat: 13.3, lon: 77.9 },
};

const BASE_EDGES: RoadEdge[] = [
  { id: "A-B", from: "A", to: "B", distanceKm: 12, flooded: false },
  { id: "B-C", from: "B", to: "C", distanceKm: 10, flooded: false },
  { id: "C-D", from: "C", to: "D", distanceKm: 14, flooded: false },
  { id: "D-E", from: "D", to: "E", distanceKm: 9, flooded: false },
  { id: "A-C", from: "A", to: "C", distanceKm: 30, flooded: false },
  { id: "B-D", from: "B", to: "D", distanceKm: 28, flooded: false },
];

function seedFleet(): Vehicle[] {
  return [
    { ...makeVehicle("V-1", VehicleKind.TRUCK, GEO.A, 55), depotId: "DEP-1" },
    { ...makeVehicle("V-2", VehicleKind.AMBULANCE, GEO.C, 70), depotId: "DEP-1" },
    { ...makeVehicle("V-3", VehicleKind.DRONE, GEO.B, 45), depotId: "DEP-2" },
  ];
}

function seedKits(): KitItem[] {
  return [
    { id: "K-1", name: "Trauma kit", qty: 12, severity: Severity.CRITICAL, expiresIso: "2030-01-01", depotId: "DEP-1" },
    { id: "K-2", name: "IV fluids", qty: 0, severity: Severity.URGENT, expiresIso: "2030-06-01", depotId: "DEP-1" },
    { id: "K-3", name: "Bandages", qty: 40, severity: Severity.NORMAL, expiresIso: "2030-03-01", depotId: "DEP-2" },
  ];
}

const TABS: { id: Tab; label: string }[] = [
  { id: "route", label: "Route" },
  { id: "fleet", label: "Fleet" },
  { id: "kits", label: "Kits" },
  { id: "mission", label: "Mission" },
  { id: "console", label: "Console" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("route");
  const [edges, setEdges] = useState<RoadEdge[]>(BASE_EDGES);
  const [fleet, setFleet] = useState<Vehicle[]>(seedFleet);
  const [stock, setStock] = useState<KitItem[]>(seedKits);
  const [windKmh, setWindKmh] = useState(20);
  const [offline, setOffline] = useState(false);
  const [tick, setTick] = useState(1);
  const [notice, setNotice] = useState("Ready. Pick a tab, then dispatch.");
  const cache = useMemo(() => new TickCache(), []);

  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [manifestMd, setManifestMd] = useState("No dispatch yet.");
  const [manifestObj, setManifestObj] = useState<Manifest | null>(null);
  const [decision, setDecision] = useState("No rendezvous decided yet.");

  const route = findRoute(NODES, edges, "A", "E", GEO.A, GEO.E, { windKmh, offline, tick }, cache);

  const runDispatch = (): void => {
    const requests: DispatchRequest[] = [
      { id: "R-1", severity: Severity.CRITICAL, destination: GEO.E, kitIds: ["K-1"] },
      { id: "R-2", severity: Severity.NORMAL, destination: GEO.D, kitIds: ["K-3"] },
    ];
    const next = tick + 1;
    setTick(next);
    let log: TraceEntry[] = [];
    const stamp = (service: string, mode: TraceMode, ms: number): void => {
      log = recordTrace(log, service, mode, ms);
    };

    const before = cache.computations;
    const r0 = performance.now();
    const fresh = findRoute(NODES, edges, "A", "E", GEO.A, GEO.E, { windKmh, offline, tick: next }, cache);
    stamp("routing", offline ? TraceMode.OFFLINE : fresh.fallbackSvg ? TraceMode.FALLBACK : cache.computations === before ? TraceMode.CACHED : TraceMode.LIVE, performance.now() - r0);

    const f0 = performance.now();
    const { assigned, queued } = dispatchBatch([...fleet], requests, () => fresh.distanceKm, next);
    stamp("fleet", TraceMode.LIVE, performance.now() - f0);

    const k0 = performance.now();
    const alloc = selectKits(stock, 5, () => 1, next, cache);
    stamp("kits", TraceMode.LIVE, performance.now() - k0);

    const mid = fresh.path[Math.floor(fresh.path.length / 2)] ?? "A";
    const drone = planDroneLeg(GEO[mid] ?? GEO.A, GEO.E, 45, { speedKmh: windKmh, fromDeg: 90 }, 2, 100);
    const choice = decideRendezvous(fresh, drone);

    const manifest = buildManifest({
      requestId: "R-1",
      mode: choice.mode,
      path: fresh.path,
      distanceKm: fresh.distanceKm,
      etaMinutes: assigned[0]?.etaMinutes ?? Infinity,
      vehicleId: assigned[0]?.vehicleId ?? null,
      selectedKits: alloc.selected.map((k) => k.id),
      deferredKits: alloc.deferred.map((k) => k.id),
      trace: log,
    });
    setTrace(log);
    setManifestObj(manifest);
    setManifestMd(manifestToMarkdown(manifest));
    setDecision(`${choice.mode}: ${choice.reason}`);

    const ids = new Set(assigned.map((a) => a.vehicleId));
    setFleet((f) =>
      f.map((v) => (ids.has(v.id) ? { ...v, status: VehicleStatus.EN_ROUTE, currentRequestId: assigned.find((a) => a.vehicleId === v.id)?.requestId ?? null } : v)),
    );
    const msg =
      fresh.error === RouteError.NONE
        ? `${assigned.length} assigned, ${queued} queued. ${choice.reason}`
        : `Routing blocked (${fresh.error}); ${queued.length} queued safely.`;
    setNotice(liveRegionMessage("Dispatch complete", msg));
  };

  const applyPreset = (id: string): void => {
    const preset = loadPreset(id);
    if (!preset) return;
    setEdges((es) => es.map((e) => ({ ...e, flooded: preset.floods.includes(e.id) })));
    setWindKmh(preset.windKmh);
    setTick((t) => t + 1);
    setNotice(liveRegionMessage("Scenario loaded", `${preset.name}. ${preset.blurb}`));
  };

  const exportJson = (): void => {
    if (!manifestObj) return;
    const blob = new Blob([manifestToJson(manifestObj)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${manifestObj.requestId}-manifest.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const toggleFlood = (id: string): void => {
    setEdges((es) => es.map((e) => (e.id === id ? { ...e, flooded: !e.flooded } : e)));
    setTick((t) => t + 1);
  };

  const advance = (id: string): void => {
    setFleet((f) => f.map((v) => (v.id === id ? { ...v, status: advanceVehicle({ ...v }) } : v)));
  };

  const doRestock = (id: string, delta: number): void => {
    setStock((s) => {
      const copy = s.map((k) => ({ ...k }));
      restock(copy, id, delta);
      return copy;
    });
  };

  const ordered = triage(stock);

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <header className="mp-header">
        <div>
          <div className="mp-brand">Medi<span>Path</span></div>
          <div className="mp-tag">Flood-safe medical dispatch</div>
        </div>
        <div className="mp-pill ok" role="status">{offline ? "OFFLINE MODE" : "ONLINE"}</div>
      </header>
      <nav className="mp-tabs" aria-label="Primary">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            aria-label={`Show ${t.label} panel`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      <main className="mp-main" id="main">
        <Suspense fallback={<p role="status">Loading panel…</p>}>
          {(tab === "route" || tab === "console") && (
            <MapView nodes={NODES} edges={edges} path={route.path} offline={offline || route.fallbackSvg} coords={COORDS} />
          )}
          {(tab === "fleet" || tab === "console") && <FleetBoard fleet={fleet} onAdvance={advance} />}
          {(tab === "kits" || tab === "console") && <KitPanel stock={ordered} onRestock={doRestock} />}
          {(tab === "mission" || tab === "console") && (
            <MissionPanel
              presets={CRISIS_PRESETS}
              decision={decision}
              trace={trace}
              manifest={manifestMd}
              onApplyPreset={applyPreset}
              onExportJson={exportJson}
            />
          )}
          {(tab === "console" || tab === "route") && (
            <DispatchConsole
              edges={edges}
              windKmh={windKmh}
              offline={offline}
              notice={notice}
              onToggleFlood={toggleFlood}
              onWind={setWindKmh}
              onOffline={setOffline}
              onDispatch={runDispatch}
            />
          )}
        </Suspense>
      </main>
    </>
  );
}
