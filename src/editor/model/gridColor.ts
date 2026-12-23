/** A grid line's colour and strength, which the file keeps as one CSS colour. */
export const DEFAULT_GRID_COLOR = "rgba(255,255,255,0.08)";

const hex2 = (n: number) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, "0");

/** Reads what this editor writes (`#rrggbbaa`) and what the old one wrote (`rgba()`). */
export function readGridColor(css: string = DEFAULT_GRID_COLOR): { hex: string; alpha: number } {
  const h = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(css.trim());
  if (h) return { hex: `#${h[1]}`, alpha: h[2] ? parseInt(h[2], 16) / 255 : 1 };
  const m = /^rgba?\(([^)]*)\)$/i.exec(css.trim());
  const [r, g, b, a = 1] = (m?.[1] ?? "").split(/[\s,/]+/).flatMap((x) => (x ? [Number(x)] : []));
  if ([r, g, b, a].every((n) => Number.isFinite(n))) {
    return { hex: `#${hex2(r)}${hex2(g)}${hex2(b)}`, alpha: a };
  }
  return { hex: "#ffffff", alpha: 1 };
}

export const gridColor = (hex: string, alpha: number): string => `${hex}${hex2(alpha * 255)}`;
