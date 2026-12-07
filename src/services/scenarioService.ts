// One-click crisis presets. Each scenario is pure data: which roads flood,
// how hard the wind blows, and how much the drone can lift. The UI applies
// a preset by setting floods + wind, then re-running dispatch.

import { Severity } from "../models/types.js";

export interface CrisisPreset {
  id: string;
  name: string;
  blurb: string;
  floods: string[];
  windKmh: number;
  capacityKg: number;
  focus: Severity;
}

export const CRISIS_PRESETS: CrisisPreset[] = [
  {
    id: "levee-crossing",
    name: "Levee crossing",
    blurb: "River road floods. Truck hands off to the drone mid-route.",
    floods: ["B-C"],
    windKmh: 20,
    capacityKg: 5,
    focus: Severity.CRITICAL,
  },
  {
    id: "squall-line",
    name: "Squall line",
    blurb: "55 km/h squall grounds drones. Truck takes the long detour.",
    floods: [],
    windKmh: 55,
    capacityKg: 5,
    focus: Severity.URGENT,
  },
  {
    id: "twin-clinics",
    name: "Twin clinics",
    blurb: "Two clinics compete for one 5 kg sortie. Triage decides.",
    floods: ["A-C"],
    windKmh: 15,
    capacityKg: 5,
    focus: Severity.CRITICAL,
  },
];

export function loadPreset(id: string): CrisisPreset | null {
  return CRISIS_PRESETS.find((p) => p.id === id) ?? null;
}
