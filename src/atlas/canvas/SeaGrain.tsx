/**
 * The grain of the water (R-122, engine 2): one small picture, repeated over the
 * whole view, above the sea's colours and below every map. It is a plain element
 * with a repeating background that Leaflet moves and scales as it does a picture,
 * so nothing is worked out while the map moves.
 */
import { useEffect } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import type { SeaTint } from "../content/schema";
import { normalizeAtlasAssetUrl } from "../url";
import { boxBounds, type Box } from "./canvasGeometry";

export function SeaGrain({
  tint,
  around,
  viewHeight,
  pane,
  zIndex,
}: {
  tint: SeaTint;
  /** What the view shows at first. */
  around: Box;
  viewHeight: number;
  pane: string;
  zIndex: number;
}) {
  const map = useMap();
  const { x, y, width, height, grain } = tint;
  const { minX, minY, maxX, maxY } = around;
  const src = grain?.src;
  const size = grain?.size;
  useEffect(() => {
    if (!src || !size) return;
    // Far past all a player can bring on screen, so that its end is never seen.
    const x0 = Math.min(x, minX);
    const y0 = Math.min(y, minY);
    const w = Math.max(x + width, maxX) - x0;
    const h = Math.max(y + height, maxY) - y0;
    const more = Math.max(w, h);
    const box = { minX: x0 - more, minY: y0 - more, maxX: x0 + w + more, maxY: y0 + h + more };
    const el = document.createElement("div");
    el.className = "atlas-sea-grain";
    el.setAttribute("aria-hidden", "true");
    el.style.pointerEvents = "none";
    el.style.backgroundImage = `url(${JSON.stringify(normalizeAtlasAssetUrl(src))})`;
    const share = (of: number) => `${(size / of) * 100}%`;
    // In parts of the element, so it grows and shrinks with it.
    el.style.backgroundSize = `${share(w + 2 * more)} ${share(h + 2 * more)}`;
    // Leaflet gives this kind of overlay no height of its own.
    el.style.zIndex = String(zIndex);
    // Leaflet's overlay for a given element: it takes any, whatever its type says.
    const overlay = L.svgOverlay(el as unknown as SVGElement, boxBounds(viewHeight, box), {
      pane,
      interactive: false,
    }).addTo(map);
    return () => {
      overlay.remove();
    };
  }, [map, src, size, x, y, width, height, minX, minY, maxX, maxY, viewHeight, pane, zIndex]);
  return null;
}
