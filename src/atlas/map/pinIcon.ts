/**
 * The Leaflet icon for a player-map pin, cached by style and state.
 *
 * react-leaflet calls `marker.setIcon` (and rebuilds the pin's DOM) whenever a
 * Marker's `icon` prop is a different object than last render. Handing back the
 * same `L.DivIcon` for the same look means a re-render that doesn't change a
 * pin leaves its DOM alone. One icon object can serve many markers (the wrap
 * copies): Leaflet builds a fresh element per marker from its options.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import L from "leaflet";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import type { Entity } from "@/atlas/content/schema";
import { pinSvg, type PinPreset } from "@/atlas/pins/presets";

export interface PinIconState {
  /** Rumoured entity: the glyph renders faded. */
  dim?: boolean;
  /** Extra classes on the icon box (discovery state, active pin). */
  extraClass?: string;
  /** A small arrow on the pin: it opens another map. */
  opensMap?: boolean;
  /** Accessible name injected into the SVG. */
  ariaLabel?: string;
}

/** A disc at the pin's upper right with an arrow into it. Styled in index.css. */
const OPENS_MAP_BADGE =
  '<svg class="atlas-pin-opens" width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><circle r="7"/><path d="M-3.2,0 H3 M0.2,-2.9 L3.1,0 L0.2,2.9"/></svg>';

/** Past this many distinct icons the cache starts over (a safety valve, not an LRU). */
const MAX_CACHED = 5000;
const cache = new Map<string, L.DivIcon>();

/** What a pin is called for a screen reader and the pointer. `opens`: the map it opens. */
export function pinTitle(ent: Pick<Entity, "title" | "type">, opens?: string): string {
  const type = playerTypeLabel(ent.type);
  const what = type ? `${ent.title}, ${type}` : ent.title;
  if (!opens) return what;
  return `${what}, opens ${opens === ent.title ? "its map" : `the map ${opens}`}`;
}

/** What is in a pin's box: its mark, and the arrow of one that opens a map. */
export function pinHtml(
  style: Pick<PinPreset, "color" | "shape">,
  state: Omit<PinIconState, "extraClass"> = {},
): string {
  const svg = pinSvg({ color: style.color, shape: style.shape }, { dim: state.dim });
  // Inject role + aria-label into the SVG so screen readers announce the pin name.
  const named = state.ariaLabel
    ? svg.replace(
        "<svg ",
        `<svg role="img" aria-label="${state.ariaLabel.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" `,
      )
    : svg;
  return named + (state.opensMap ? OPENS_MAP_BADGE : "");
}

function buildIcon(style: Pick<PinPreset, "color" | "shape">, state: PinIconState): L.DivIcon {
  // iconSize defines the hit area Leaflet uses for click/touch dispatch. The
  // visual SVG is smaller (~22px) but we expose a 44x44 hit area so mobile
  // touch targets meet WCAG 2.5.5 (Target Size, Level AAA). The SVG centers
  // visually inside the box via the `atlas-viewer-pin` CSS rule.
  const cls = state.extraClass ? `atlas-viewer-pin ${state.extraClass}` : "atlas-viewer-pin";
  return L.divIcon({
    className: cls,
    html: pinHtml(style, state),
    iconSize: [44, 44],
    // The glyph (~20px, centred in the box) has its bottom edge on the
    // point, as the editor's pin icon does, so a DM's placement and the
    // player's view agree.
    iconAnchor: [22, 32],
  });
}

/** The pin's icon; the same object for the same style and state. */
export function pinIcon(
  style: Pick<PinPreset, "color" | "shape">,
  state: PinIconState = {},
): L.DivIcon {
  const key = JSON.stringify([
    style.color,
    style.shape,
    !!state.dim,
    state.extraClass ?? "",
    !!state.opensMap,
    state.ariaLabel ?? "",
  ]);
  let icon = cache.get(key);
  if (!icon) {
    if (cache.size >= MAX_CACHED) cache.clear();
    icon = buildIcon(style, state);
    cache.set(key, icon);
  }
  return icon;
}
