import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  DispatchRequest,
  RoadEdge,
  RouteError,
  Severity,
  TraceMode,
  VehicleKind,
  VehicleStatus,
  WIND_CEILING_KMH,
  type TraceEntry,
  type Vehicle,
  type KitItem,
} from "./models/types.js";
import { TickCache } from "./services/cacheService.js";
import { findRoute } from "./services/routingService.js";
import { advanceVehicle, dispatchBatch, haversineKm, makeVehicle } from "./services/fleetService.js";
import { restock, triage } from "./services/kitService.js";
import { decideRendezvous, planDroneLeg, type FlightPlan, type RendezvousDecision } from "./services/rendezvousService.js";
import { selectKits } from "./services/allocationService.js";
import { CRISIS_PRESETS, loadPreset } from "./services/scenarioService.js";
import {
  buildManifest,
  estimateTokens,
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

// Named relief grid: 10 nodes, 12 roads. Shortest dry run
// NRD → WJN → RGJ → EEB → MJH totals 45 km.
const NODES = ["NRD", "WJN", "RGJ", "EEB", "RVC", "RMP", "BRC", "KSV", "SLV", "MJH"];
const NODE_LABEL: Record<string, string> = {
  NRD: "North Relief Depot",
  WJN: "West Junction",
  RGJ: "Ridge Junction",
  EEB: "East Embankment",
  RVC: "River Crossing",
  RMP: "Rampur Village",
  BRC: "Baro Clinic",
  KSV: "Kosi Village",
  SLV: "South Levee",
  MJH: "Majuli Health Post",
};
const COORDS: Record<string, { x: number; y: number }> = {
  NRD: { x: 80, y: 300 },
  WJN: { x: 180, y: 240 },
  RGJ: { x: 300, y: 250 },
  EEB: { x: 420, y: 200 },
  RVC: { x: 200, y: 330 },
  RMP: { x: 300, y: 350 },
  BRC: { x: 400, y: 320 },
  KSV: { x: 480, y: 280 },
  SLV: { x: 520, y: 230 },
  MJH: { x: 560, y: 150 },
};
const GEO: Record<string, { lat: number; lon: number }> = {
  NRD: { lat: 26.10, lon: 91.40 },
  WJN: { lat: 26.14, lon: 91.46 },
  RGJ: { lat: 26.16, lon: 91.52 },
  EEB: { lat: 26.20, lon: 91.58 },
  RVC: { lat: 26.08, lon: 91.48 },
  RMP: { lat: 26.06, lon: 91.54 },
  BRC: { lat: 26.09, lon: 91.60 },
  KSV: { lat: 26.13, lon: 91.64 },
  SLV: { lat: 26.17, lon: 91.68 },
  MJH: { lat: 26.22, lon: 91.72 },
};
const SOURCE = "NRD";
const DEST = "MJH";

const BASE_EDGES: RoadEdge[] = [
  { id: "NRD-WJN", from: "NRD", to: "WJN", distanceKm: 12, flooded: false },
  { id: "WJN-RGJ", from: "WJN", to: "RGJ", distanceKm: 10, flooded: false },
  { id: "RGJ-EEB", from: "RGJ", to: "EEB", distanceKm: 14, flooded: false },
  { id: "EEB-MJH", from: "EEB", to: "MJH", distanceKm: 9, flooded: false },
  { id: "NRD-RVC", from: "NRD", to: "RVC", distanceKm: 30, flooded: false },
  { id: "WJN-EEB", from: "WJN", to: "EEB", distanceKm: 28, flooded: false },
  { id: "RVC-RMP", from: "RVC", to: "RMP", distanceKm: 8, flooded: false },
  { id: "RMP-BRC", from: "RMP", to: "BRC", distanceKm: 11, flooded: false },
  { id: "BRC-KSV", from: "BRC", to: "KSV", distanceKm: 7, flooded: false },
  { id: "KSV-SLV", from: "KSV", to: "SLV", distanceKm: 6, flooded: false },
  { id: "SLV-MJH", from: "SLV", to: "MJH", distanceKm: 10, flooded: false },
  { id: "RVC-SLV", from: "RVC", to: "SLV", distanceKm: 22, flooded: false },
];

// Display titles for the demo rail; service ids stay canonical.
const SCENARIO_TITLE: Record<string, string> = {
  "levee-crossing": "Monsoon Surge",
  "squall-line": "High-Wind Abort",
  "twin-clinics": "Dual-Clinic Triage",
};
// Old-graph flood ids remapped onto the named grid.
const FLOOD_REMAP: Record<string, string[]> = {
  "B-C": ["WJN-RGJ"],
  "A-C": ["NRD-RVC"],
};

const KIT_KG: Record<string, number> = {
  "K-1": 2.0,
  "K-2": 1.5,
  "K-3": 0.5,
  "K-4": 2.5,
  "K-5": 1.0,
  "K-6": 0.5,
};
const KIT_DEST: Record<string, string> = {
  "K-1": "Baro Clinic",
  "K-2": "Majuli Health Post",
  "K-3": "Rampur Village",
  "K-4": "Majuli Health Post",
  "K-5": "Baro Clinic",
  "K-6": "Kosi Village",
};

function seedFleet(): Vehicle[] {
  return [
    { ...makeVehicle("V-1", VehicleKind.TRUCK, GEO.NRD, 55, 100), depotId: "DEP-1" },
    { ...makeVehicle("V-2", VehicleKind.AMBULANCE, GEO.RVC, 70, 80), depotId: "DEP-1" },
    { ...makeVehicle("V-3", VehicleKind.DRONE, GEO.WJN, 45, 60), depotId: "DEP-2" },
  ];
}

function seedKits(): KitItem[] {
  return [
    { id: "K-1", name: "Trauma kit", qty: 12, severity: Severity.CRITICAL, expiresIso: "2030-01-01", depotId: "DEP-1" },
    { id: "K-2", name: "IV fluids", qty: 8, severity: Severity.URGENT, expiresIso: "2030-06-01", depotId: "DEP-1" },
    { id: "K-3", name: "Bandages", qty: 40, severity: Severity.NORMAL, expiresIso: "2030-03-01", depotId: "DEP-2" },
    { id: "K-4", name: "Oxygen cylinder", qty: 4, severity: Severity.CRITICAL, expiresIso: "2030-02-01", depotId: "DEP-2" },
    { id: "K-5", name: "Antibiotics", qty: 20, severity: Severity.URGENT, expiresIso: "2030-04-01", depotId: "DEP-1" },
    { id: "K-6", name: "ORS sachets", qty: 60, severity: Severity.NORMAL, expiresIso: "2030-05-01", depotId: "DEP-2" },
  ];
}

function scenarioFromHash(): string {
  const m = /^#scenario=([\w-]+)$/.exec(window.location.hash);
  return m && loadPreset(m[1] ?? "") ? (m[1] as string) : "levee-crossing";
}

export default function App() {
  const [scenarioId, setScenarioId] = useState<string>(scenarioFromHash);
  const preset = loadPreset(scenarioId) ?? CRISIS_PRESETS[0]!;
  const [edges, setEdges] = useState<RoadEdge[]>(BASE_EDGES);
  const [fleet, setFleet] = useState<Vehicle[]>(seedFleet);
  const [stock, setStock] = useState<KitItem[]>(seedKits);
  const [windKmh, setWindKmh] = useState(18);
  const [capacityKg, setCapacityKg] = useState(5);
  const [offline, setOffline] = useState(false);
  const [execMode, setExecMode] = useState<"demo" | "live">("demo");
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [note, setNote] = useState("");
  const [tick, setTick] = useState(1);
  const [notice, setNotice] = useState("Ready. Pick a scenario, add a note, then dispatch the swarm.");
  const cache = useMemo(() => new TickCache(), []);

  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [manifestMd, setManifestMd] = useState("No dispatch yet — run Dispatch swarm.");
  const [manifestObj, setManifestObj] = useState<Manifest | null>(null);
  const [decision, setDecision] = useState<RendezvousDecision | null>(null);
  const [drone, setDrone] = useState<FlightPlan | null>(null);
  const [etaMinutes, setEtaMinutes] = useState(0);
  const [payloadKg, setPayloadKg] = useState(0);
  const [etaByVehicle, setEtaByVehicle] = useState<Record<string, number>>({});
  const [loadedIds, setLoadedIds] = useState<string[]>([]);
  const [deferredIds, setDeferredIds] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const [playbackMin, setPlaybackMin] = useState(0);
  const [showManifest, setShowManifest] = useState(false);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);

  const missionId = `M-${String(tick).padStart(4, "0")}`;
  const scenarioName = SCENARIO_TITLE[scenarioId] ?? preset.name;
  const totalMin = etaMinutes + (decision?.mode === "HYBRID" ? (drone?.minutes ?? 0) : 0);

  useEffect(() => {
    const onHash = (): void => setScenarioId(scenarioFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!playing) return;
    if (playbackMin >= totalMin || totalMin <= 0) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setPlaybackMin((p) => Math.min(totalMin, p + totalMin / 60)), 500);
    return () => window.clearTimeout(id);
  }, [playing, playbackMin, totalMin]);

  const route = findRoute(NODES, edges, SOURCE, DEST, GEO[SOURCE]!, GEO[DEST]!, { windKmh, offline, tick }, cache);
  const dronePath = decision?.mode === "HYBRID" && decision.handoffNode ? [decision.handoffNode, DEST] : [];

  const nodeName = (c: { lat: number; lon: number }): string => {
    let best = NODES[0]!;
    let bestD = Infinity;
    for (const n of NODES) {
      const d = haversineKm(c, GEO[n]!);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return NODE_LABEL[best] ?? best;
  };

  const runDispatch = (): void => {
    const requests: DispatchRequest[] = [
      { id: "R-1", severity: Severity.CRITICAL, destination: GEO[DEST]!, kitIds: ["K-1", "K-4"] },
      { id: "R-2", severity: Severity.NORMAL, destination: GEO.BRC!, kitIds: ["K-3", "K-6"] },
    ];
    const next = tick + 1;
    setTick(next);
    let log: TraceEntry[] = [];
    const stamp = (service: string, mode: TraceMode, ms: number): void => {
      log = recordTrace(log, service, mode, ms);
    };

    const before = cache.computations;
    const r0 = performance.now();
    const fresh = findRoute(NODES, edges, SOURCE, DEST, GEO[SOURCE]!, GEO[DEST]!, { windKmh, offline, tick: next }, cache);
    stamp("routing", offline ? TraceMode.OFFLINE : fresh.fallbackSvg ? TraceMode.FALLBACK : cache.computations === before ? TraceMode.CACHED : TraceMode.LIVE, performance.now() - r0);

    const f0 = performance.now();
    const { assigned, queued } = dispatchBatch([...fleet], requests, (req) => {
      const near = req.destination === GEO[DEST] ? DEST : "BRC";
      return findRoute(NODES, edges, SOURCE, near, GEO[SOURCE]!, req.destination, { windKmh, offline, tick: next }, cache).distanceKm;
    }, next);
    stamp("fleet", TraceMode.LIVE, performance.now() - f0);

    const k0 = performance.now();
    const alloc = selectKits(stock, capacityKg, (k) => KIT_KG[k.id] ?? 1, next, cache);
    stamp("kits", TraceMode.LIVE, performance.now() - k0);

    const w0 = performance.now();
    const kg = alloc.selected.reduce((s, k) => s + (KIT_KG[k.id] ?? 1), 0);
    const mid = fresh.path[Math.floor(fresh.path.length / 2)] ?? SOURCE;
    const leg = planDroneLeg(GEO[mid] ?? GEO[SOURCE]!, GEO[DEST]!, 45, { speedKmh: windKmh, fromDeg: 90 }, kg, 100);
    const choice = decideRendezvous(fresh, leg);
    stamp("rendezvous", TraceMode.LIVE, performance.now() - w0);

    const opNote = `${execMode === "live" ? "Live" : "Demo"} · ${scenarioName} · ${note.trim() || "no operator note"}`;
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
      note: opNote,
    });
    setTrace(log);
    setManifestObj(manifest);
    setManifestMd(manifestToMarkdown(manifest));
    setDecision(choice);
    setDrone(leg.status === "OK" ? leg : null);
    setEtaMinutes(assigned[0]?.etaMinutes ?? 0);
    setPayloadKg(kg);
    setLoadedIds(alloc.selected.map((k) => k.id));
    setDeferredIds(alloc.deferred.map((k) => k.id));
    setPlaybackMin(0);
    setPlaying(false);

    const etas: Record<string, number> = {};
    for (const a of assigned) etas[a.vehicleId] = a.etaMinutes;
    setEtaByVehicle(etas);

    const ids = new Set(assigned.map((a) => a.vehicleId));
    setFleet((f) =>
      f.map((v) => (ids.has(v.id) ? { ...v, status: VehicleStatus.EN_ROUTE, currentRequestId: assigned.find((a) => a.vehicleId === v.id)?.requestId ?? null } : v)),
    );
    setNotice(
      liveRegionMessage(
        "Dispatch complete",
        fresh.error === RouteError.NONE
          ? `${assigned.length} assigned, ${queued.length} queued. ${choice.reason}`
          : `Routing blocked (${fresh.error}); ${queued.length} queued safely.`,
      ),
    );
  };

  const applyPreset = (id: string): void => {
    const p = loadPreset(id);
    if (!p) return;
    const floods = p.floods.flatMap((f) => FLOOD_REMAP[f] ?? [f]);
    setScenarioId(id);
    window.location.hash = `scenario=${id}`;
    setEdges(BASE_EDGES.map((e) => ({ ...e, flooded: floods.includes(e.id) })));
    setWindKmh(p.windKmh);
    setCapacityKg(p.capacityKg);
    setPlaybackMin(0);
    setPlaying(false);
    setTick((t) => t + 1);
    setNotice(liveRegionMessage("Scenario loaded", `${SCENARIO_TITLE[id] ?? p.name} (${p.name}). ${p.blurb} Triage focus: ${p.focus}.`));
  };

  const toggleFlood = (id: string): void => {
    setEdges((es) => es.map((e) => (e.id === id ? { ...e, flooded: !e.flooded } : e)));
    setTick((t) => t + 1);
  };

  const stepWind = (delta: number): void => {
    const next = windKmh + delta;
    if (next > WIND_CEILING_KMH) {
      setNotice(liveRegionMessage("Wind ceiling", `Capped at ${WIND_CEILING_KMH} km/h — above it drones ground and routing holds.`));
      return;
    }
    setWindKmh(Math.max(0, next));
    setTick((t) => t + 1);
  };

  const resetWhatIf = (): void => {
    setEdges(BASE_EDGES.map((e) => ({ ...e, flooded: preset.floods.flatMap((f) => FLOOD_REMAP[f] ?? [f]).includes(e.id) })));
    setWindKmh(preset.windKmh);
    setTick((t) => t + 1);
    setNotice(liveRegionMessage("What-if reset", `Roads and wind restored to ${scenarioName} defaults.`));
  };

  const download = (text: string, name: string, type: string): void => {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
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
  const byId = new Map(stock.map((k) => [k.id, k]));
  const toRow = (id: string): { id: string; name: string; qty: number; severity: Severity; expiresIso: string; depotId: string | null; kg: number; destination: string } => {
    const k = byId.get(id);
    return {
      id,
      name: k?.name ?? id,
      qty: k?.qty ?? 0,
      severity: k?.severity ?? Severity.NORMAL,
      expiresIso: k?.expiresIso ?? "",
      depotId: k?.depotId ?? null,
      kg: KIT_KG[id] ?? 1,
      destination: KIT_DEST[id] ?? NODE_LABEL[DEST]!,
    };
  };
  const tokens = estimateTokens(manifestMd);
  const statsEta = totalMin > 0 && Number.isFinite(totalMin) ? `${totalMin.toFixed(1)} min` : "—";
  const statsMode = decision ? decision.mode.replace("_", " ") : "—";
  const statsHandoff = decision?.handoffNode ? (NODE_LABEL[decision.handoffNode] ?? decision.handoffNode) : "—";

  return (
    <div data-theme={theme}>
      <a className="skip-link" href="#main">Skip to main content</a>
      <header className="mp-header">
        <div>
          <div className="mp-brand">Medi<span>Path</span></div>
          <div className="mp-tag">Flood-safe medical dispatch · {scenarioName} · {missionId}</div>
        </div>
        <div className="mp-row">
          <span className={`mp-pill ${offline ? "warn" : "ok"}`} role="status">
            {offline ? "OFFLINE MODE" : "SERVER LIVE"}
          </span>
          <button
            className="mp-toggle mp-toggle-light"
            aria-pressed={theme === "dark"}
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          >
            {theme === "light" ? "Dark" : "Light"} theme
          </button>
          <button
            className="mp-toggle mp-toggle-light"
            aria-pressed={offline}
            aria-label="Toggle server connectivity simulation"
            onClick={() => { setOffline((o) => !o); setTick((t) => t + 1); }}
          >
            {offline ? "Offline" : "Online"}
          </button>
        </div>
      </header>
      <div className="mp-statband">
        <dl className="mp-stats" aria-label="Mission statistics">
          <div><dt>Total ETA</dt><dd>{statsEta}</dd></div>
          <div><dt>Delivery</dt><dd>{statsMode}</dd></div>
          <div><dt>Handoff</dt><dd>{statsHandoff}</dd></div>
          <div><dt>Payload</dt><dd>{payloadKg > 0 ? `${payloadKg.toFixed(1)}/${capacityKg}kg` : "—"}</dd></div>
        </dl>
      </div>
      <div className="mp-shell">
        <aside className="mp-rail" aria-label="Mission control">
          <section className="mp-card" aria-label="Crisis scenarios">
            <h2>Mission control</h2>
            <ul className="mp-scenarios">
              {CRISIS_PRESETS.map((p) => (
                <li key={p.id}>
                  <a
                    href={`#scenario=${p.id}`}
                    className={`mp-scenario${scenarioId === p.id ? " active" : ""}`}
                    aria-current={scenarioId === p.id ? "true" : undefined}
                    aria-label={`Load scenario ${SCENARIO_TITLE[p.id] ?? p.name}: ${p.blurb}`}
                    onClick={(ev) => { ev.preventDefault(); applyPreset(p.id); }}
                  >
                    <strong>{SCENARIO_TITLE[p.id] ?? p.name}</strong>
                    <span>{p.blurb}</span>
                    <span className="mp-sub">Focus {p.focus} · {p.capacityKg} kg · wind {p.windKmh} km/h</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
          <section className="mp-card" aria-label="Operator note">
            <h2>Operator note</h2>
            <label className="mp-label" htmlFor="opnote">Context for the manifest</label>
            <textarea
              id="opnote"
              className="mp-note"
              rows={3}
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
              placeholder="e.g. Baro Clinic reports 2 critical inbound…"
            />
          </section>
          <section className="mp-card" aria-label="Execution mode">
            <h2>Execution mode</h2>
            <div className="mp-row" role="group" aria-label="Demo versus live AI">
              {(["demo", "live"] as const).map((m) => (
                <button
                  key={m}
                  className="mp-toggle"
                  aria-pressed={execMode === m}
                  aria-label={m === "demo" ? "Demo mode, scripted scenario values" : "Live AI mode, on-device pipeline, no external model call"}
                  onClick={() => setExecMode(m)}
                >
                  {m === "demo" ? "Demo" : "Live AI"}
                </button>
              ))}
            </div>
            <p className="mp-sub">
              {execMode === "demo"
                ? "Demo runs scripted scenario values."
                : "Live AI runs the same on-device pipeline — no external model call."}
            </p>
            <button className="mp-btn mp-dispatch" onClick={runDispatch} aria-label="Dispatch swarm now">
              Dispatch swarm
            </button>
          </section>
        </aside>
        <main className="mp-main" id="main">
          <Suspense fallback={<p role="status">Loading panel…</p>}>
            <MapView
              nodes={NODES}
              labels={NODE_LABEL}
              edges={edges}
              path={route.path}
              dronePath={dronePath}
              handoff={decision?.handoffNode ?? null}
              offline={offline || route.fallbackSvg}
              error={route.error}
              coords={COORDS}
              windKmh={windKmh}
              missionId={missionId}
              scenarioName={scenarioName}
              playbackFrac={totalMin > 0 ? playbackMin / totalMin : 0}
              selectedNode={selectedNode}
              onToggleFlood={toggleFlood}
              onSelectNode={setSelectedNode}
            />
            <section className="mp-card" aria-label="Mission playback">
              <h2>Mission playback</h2>
              <div className="mp-row">
                <button
                  className="mp-btn secondary"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? "Pause mission playback" : "Play mission"}
                  disabled={totalMin <= 0}
                >
                  {playing ? "Pause" : "Play mission"}
                </button>
                <label className="mp-label" htmlFor="playback">
                  {playbackMin.toFixed(1)} of {totalMin > 0 ? totalMin.toFixed(1) : "0.0"} min
                </label>
                <input
                  id="playback"
                  type="range"
                  min={0}
                  max={totalMin > 0 ? totalMin : 1}
                  step={0.5}
                  value={Math.min(playbackMin, totalMin)}
                  onChange={(ev) => { setPlaybackMin(Number(ev.target.value)); setPlaying(false); }}
                  aria-label="Mission playback position in minutes"
                />
              </div>
            </section>
            <DispatchConsole
              edges={edges}
              labels={NODE_LABEL}
              windKmh={windKmh}
              notice={notice}
              onToggleFlood={toggleFlood}
              onWindStep={stepWind}
              onReset={resetWhatIf}
            />
            <MissionPanel
              execMode={execMode}
              decision={decision}
              trace={trace}
              manifest={manifestObj}
              manifestMd={manifestMd}
              etaMinutes={etaMinutes}
              drone={drone}
              payloadKg={payloadKg}
              capacityKg={capacityKg}
              loaded={loadedIds.map(toRow)}
              deferred={deferredIds.map(toRow)}
              tokens={tokens}
              onExportJson={() => { if (manifestObj) download(manifestToJson(manifestObj), `${manifestObj.requestId}-manifest.json`, "application/json"); }}
              onExportMarkdown={() => { if (manifestObj) download(manifestMd, `${manifestObj.requestId}-manifest.md`, "text/markdown"); }}
              onPrint={() => window.print()}
              onOpenManifest={() => setShowManifest(true)}
            />
            <FleetBoard fleet={fleet} nodeName={nodeName} etaByVehicle={etaByVehicle} onAdvance={advance} />
            <KitPanel stock={ordered} onRestock={doRestock} />
          </Suspense>
        </main>
      </div>
      {showManifest && manifestObj && (
        <div className="mp-modalback" onClick={() => setShowManifest(false)}>
          <div
            className="mp-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Full manifest for ${manifestObj.requestId}`}
            onClick={(ev) => ev.stopPropagation()}
          >
            <h2>Manifest {manifestObj.requestId}</h2>
            <pre style={{ whiteSpace: "pre-wrap" }}>{manifestMd}</pre>
            <div className="mp-row">
              <button className="mp-btn" onClick={() => setShowManifest(false)} aria-label="Close manifest dialog">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
