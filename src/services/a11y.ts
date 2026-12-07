// Accessibility helpers: pure, testable building blocks behind the UI's
// keyboard nav, focus, labels, contrast, zoom, and screen-reader support.

export function contrastRatio(lumA: number, lumB: number): number {
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return (hi + 0.05) / (lo + 0.05);
}

export function meetsContrast(lumA: number, lumB: number, largeText = false): boolean {
  return contrastRatio(lumA, lumB) >= (largeText ? 3 : 4.5);
}

/** Relative luminance of an sRGB hex colour, e.g. "#0b3b39". */
export function luminanceOf(hex: string): number {
  const m = hex.replace("#", "");
  const ch = (i: number): number => {
    const v = parseInt(m.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}

export function ariaLabelForVehicle(id: string, status: string): string {
  return `Vehicle ${id}, status ${status}`;
}

export function ariaLabelForKit(id: string, name: string, flag: string): string {
  return `Kit ${name} (${id}), state ${flag}`;
}

/** Tab order for the command deck: every id reachable exactly once. */
export function tabOrder(ids: string[]): string[] {
  return [...new Set(ids)];
}

/** Layout scale factor for 200% zoom: widths halve, everything stays visible. */
export function zoomScale(zoomPct: number): number {
  return 100 / zoomPct;
}

export function liveRegionMessage(state: string, detail: string): string {
  return `${state}. ${detail}`;
}
