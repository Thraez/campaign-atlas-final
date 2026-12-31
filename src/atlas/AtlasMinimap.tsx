import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import type { MapDocument, MapLayer } from "@/atlas/content/schema";
import { smallMapSide } from "@/atlas/assets/imageEncoding";
import { isBlended } from "@/atlas/canvas/canvasGeometry";
import { normalizeAtlasAssetUrl } from "@/atlas/url";
import { useReduceMotion } from "@/hooks/use-reduce-motion";

interface Props {
  map: MapDocument;
  layers: MapLayer[];
  width?: number;
  /** Optional class to position the minimap (default: bottom-right). */
  className?: string;
  /** The view on screen is of another map (R-123): it stays as it is, and takes no press. */
  frozen?: boolean;
}

/**
 * Pure: the pixel height AtlasMinimap renders at for a given map's aspect
 * ratio and target width. Exported so callers positioning other overlays in
 * the same corner (e.g. the credit badge) can reserve its footprint without
 * duplicating the formula.
 */
export function minimapHeightFor(map: Pick<MapDocument, "width" | "height">, width = 180): number {
  return Math.max(40, Math.round(width * (map.height / map.width)));
}

/** Where a picture has gone over into what lies round it: the sea, or paper for the land of the map round it. */
export const minimapGround = (map: MapDocument): string =>
  map.parent !== undefined && isBlended(map)
    ? "var(--atlas-paper, #bfae86)"
    : (map.oceanColor ?? "#18313f");

/** The small copy of a picture where it has the pixels for this scale on this screen, else the whole. */
const pictureFor = (l: MapLayer, sx: number, sy: number) =>
  l.small &&
  Math.max(l.width * sx, l.height * sy) * (window.devicePixelRatio || 1) <= smallMapSide(l)
    ? l.small
    : l.src;

/**
 * Lightweight minimap for FlatCRS Leaflet maps. Renders a scaled rectangle of
 * the world with each base layer drawn as an <img>, plus a draggable viewport
 * rectangle synced to the parent map. Click/drag to pan the parent.
 *
 * MUST be rendered as a child of <MapContainer> so useMap() resolves.
 */
export function AtlasMinimap({ map, layers, width = 180, className, frozen = false }: Props) {
  const parent = useMap();
  const reduceMotion = useReduceMotion();
  const ref = useRef<HTMLDivElement>(null);
  const rect = useRef<HTMLDivElement>(null);
  const height = minimapHeightFor(map, width);
  const sx = width / map.width;
  const sy = height / map.height;

  // Written straight to the element: a zoom fires these every frame, and React would draw the
  // whole minimap again each time (R-123).
  useEffect(() => {
    if (frozen) return;
    const update = () => {
      const el = rect.current;
      if (!el) return;
      const b = parent.getBounds();
      // Bounds in flat CRS lat = height - y, lng = x.
      const sw = b.getSouthWest();
      const ne = b.getNorthEast();
      el.style.left = `${Math.max(0, sw.lng * sx)}px`;
      el.style.top = `${Math.max(0, (map.height - ne.lat) * sy)}px`;
      el.style.width = `${Math.min(width, (ne.lng - sw.lng) * sx)}px`;
      el.style.height = `${Math.min(height, (ne.lat - sw.lat) * sy)}px`;
    };
    update();
    parent.on("move moveend zoomend", update);
    return () => {
      parent.off("move moveend zoomend", update);
    };
  }, [parent, map.height, width, height, sx, sy, frozen]);

  const panFromEvent = (clientX: number, clientY: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * map.width;
    const py = ((clientY - r.top) / r.height) * map.height;
    parent.panTo([map.height - py, px], { animate: !reduceMotion });
  };

  return (
    <div
      ref={ref}
      onMouseDown={(e) => {
        panFromEvent(e.clientX, e.clientY);
        const onMove = (ev: MouseEvent) => panFromEvent(ev.clientX, ev.clientY);
        const onUp = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        };
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      }}
      onWheel={(e) => {
        e.preventDefault();
        const z = parent.getZoom();
        parent.setZoom(z + (e.deltaY < 0 ? 0.5 : -0.5));
      }}
      className={
        className ??
        "atlas-minimap absolute bottom-3 right-3 z-minimap rounded-md border border-border shadow-lg cursor-crosshair overflow-hidden bg-card/80 backdrop-blur-sm"
      }
      style={{
        width,
        height,
        background: minimapGround(map),
        pointerEvents: frozen ? "none" : undefined,
      }}
      role="img"
      aria-label="Minimap — click or drag to pan"
      title="Minimap — click or drag to pan, scroll to zoom"
    >
      {[...layers]
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((layer) => (
          <img
            key={layer.id}
            src={normalizeAtlasAssetUrl(pictureFor(layer, sx, sy))}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            style={{
              position: "absolute",
              left: layer.x * sx,
              top: layer.y * sy,
              width: layer.width * sx,
              height: layer.height * sy,
              opacity: layer.opacity,
              pointerEvents: "none",
              objectFit: "fill",
            }}
            onError={(e) => {
              const img = e.currentTarget;
              const whole = normalizeAtlasAssetUrl(layer.src);
              // The small copy failed: the whole picture once, before it is given up.
              if (img.getAttribute("src") !== whole) img.src = whole;
              else img.style.display = "none";
            }}
          />
        ))}
      <div
        ref={rect}
        style={{
          position: "absolute",
          border: "1.5px solid hsl(var(--primary))",
          background: "hsl(var(--primary) / 0.12)",
          pointerEvents: "none",
          boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
        }}
      />
    </div>
  );
}
