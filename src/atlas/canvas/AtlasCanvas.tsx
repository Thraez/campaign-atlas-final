/**
 * The shared canvas (R-31, ADR-0002): one Leaflet map over R-30's map tree,
 * showing either the ocean or one map. The viewer (R-33) and the new editor
 * (phase 4) both mount it and add their own layers as `children`.
 *
 * - Ocean view: the sea (`ocean.sea`, looked up in `seaStyle.ts`), every
 *   top-level map's images at its placement (position, scale, rotation about
 *   the centre) and its name. No pins, regions or routes. Opens fitted to the
 *   placed maps plus a margin of sea (`OCEAN_FIT_MARGIN`, R-37), not the
 *   whole ocean. The canvas is only as wide as the space the caller gives it,
 *   so the viewer's side panel (a sibling of the canvas) is already outside
 *   the fit. That fit is the one ocean view (Q-01): Reset, a "fit" camera
 *   (the viewer's Ocean crumb) and the zoom-out floor all end on it
 *   (`OceanZoomLimit`). A map view fits edge to edge.
 * - Map view: the map's images (as the viewer draws them) and each child's
 *   frame as a soft outline with its name.
 * - Clicking a map or a frame calls `onEnterMap`; hovering one calls
 *   `onFrameHover` (null when it leaves). The caller lands a click enter
 *   fitted (`camera: "fit"`).
 * - Zoom handoff (R-32): when a user zoom settles past a threshold
 *   (`src/atlas/ocean/zoomHandoff.ts`), `onViewChange` gets the new view and
 *   the camera showing the same ground; the caller renders them. No page
 *   load, no refetch: only the view swaps. Fractional zoom (`zoomSnap` 0)
 *   keeps that camera exact. The old view's pictures fade out over the new
 *   one's on the same ground (P-05, `HandoffCrossfade`); a plain cut with
 *   reduced motion.
 * - The entered map stays on screen (Q-02, `MapZoomSettle`): after a zoom in
 *   on a map, or a handoff into one, the camera slides, once left alone, the
 *   shortest way that shows no sea the map could fill. Vectors redraw every
 *   frame of a glide or pinch (`RedrawVectorsWhileMoving`).
 * - Feel (P-06): a wheel notch zooms about half a level on any platform
 *   (`canvasMotion.ts`), and hands off one level at most. Bumping `glide` in
 *   the same update as a camera or view change glides there (`CanvasGlide`):
 *   the viewer's breadcrumb and Reset. A jump with reduced motion.
 * - Arrival (Q-05): when such a glide lands, the frame it lands on pulses once
 *   (`ArrivalPulse`): the map's edge, or on the ocean every placed map. Never
 *   with reduced motion, never after a user zoom, pan or handoff.
 * - First visit (R-115): with `seenMaps`, a map not on that list reveals itself
 *   (`useMapReveal`): its paper fades slowly and its name shows, or after a zoom
 *   handoff only its name. Never with reduced motion.
 * - A view the tree can't show (a map id that isn't a tree node, the ocean of
 *   a v1 atlas) draws nothing, and no children.
 *
 * Coordinates: each view is its own pixel space, top-left origin (ocean
 * pixels, or the map's pixels). `camera` and `onCameraChange` use that space
 * and Leaflet's zoom (log2 of screen px per view px).
 *
 * PLAYER-SAFE and editor-ready: imports nothing from `src/pages/`, the editor,
 * or viewer-only modules (search, entity panel, sound). Pinned by
 * src/test/canvas/canvas-imports.test.ts.
 */
import { useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import { MapContainer } from "react-leaflet";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { FlatCRS } from "../map/flatCRS";
import { FitMapOnOpen } from "../map/FitMapOnOpen";
import { OceanBackground } from "../ocean/OceanBackground";
import type { SeaTint } from "../content/schema";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM, OceanZoomLimit } from "./OceanZoomLimit";
import {
  boxBounds,
  boxCentre,
  isBlended,
  oceanFitBox,
  placementCorners,
  toLatLng,
  type Box,
  type LatLngTuple,
} from "./canvasGeometry";
import { ArrivalPulse, ArrivalWatch } from "./ArrivalPulse";
import { CanvasCamera, type CanvasCameraState } from "./CanvasCamera";
import { SeaGrain } from "./SeaGrain";
import { KeepCanvasSized } from "./KeepCanvasSized";
import {
  CANVAS_IMAGE_PANE,
  ChildFrames,
  MapPictures,
  OceanMaps,
  SeaTintPicture,
  UNDER_ALL,
} from "./CanvasLayers";
import type { RevealRequest, SeenMaps } from "./useMapReveal";
import { seaStyle, type SeaStyle } from "./seaStyle";
import { ViewZoomCeiling } from "./ViewZoomCeiling";
import { ZoomHandoff } from "./ZoomHandoff";
import { HandoffCrossfade, type CrossfadeControl } from "./HandoffCrossfade";
import { GlideRequest } from "./CanvasGlide";
import { MapZoomSettle, newSettleControl, type SettleControl } from "./MapZoomSettle";
import { RedrawVectorsWhileMoving } from "./RedrawVectorsWhileMoving";
import { CANVAS_WHEEL_PX_PER_ZOOM_LEVEL, useCanvasWheelZoom } from "./canvasWheel";
import {
  GLIDE_SECONDS,
  newGlideControl,
  runGlide,
  takeGlide,
  type GlideControl,
} from "./canvasMotion";

export type { CanvasCameraState } from "./CanvasCamera";

export type CanvasView = TreeView;
export type CanvasCamera = "fit" | CanvasCameraState;

export interface AtlasCanvasProps {
  tree: MapTree;
  view: CanvasView;
  camera: CanvasCamera;
  onCameraChange?: (camera: CanvasCameraState) => void;
  onEnterMap?: (mapId: string) => void;
  onFrameHover?: (mapId: string | null, ev?: MouseEvent) => void;
  /** A zoom handoff: show `view` at `camera` (R-32). Without it the canvas never hands off. */
  onViewChange?: (view: CanvasView, camera: CanvasCameraState) => void;
  /**
   * P-06: bump in the same update as a camera or view change to glide there
   * (a breadcrumb, Reset) instead of jumping. A view change glides only up
   * the tree. Ignored under reduced motion.
   */
  glide?: number;
  /** R-115: the maps the player has seen; any other reveals itself. Without it none does. */
  seenMaps?: SeenMaps;
  /** Caller layers, drawn inside the map pane above the canvas's own. */
  children?: ReactNode;
  className?: string;
}

type Resolved = {
  key: string;
  height: number;
  fit: Box;
  water: SeaStyle;
  /** The sea's colours round the blended maps (R-122). */
  tint?: SeaTint;
  label: string;
} & ({ kind: "ocean" } | { kind: "map"; node: MapTreeNode });

function resolveView(tree: MapTree, view: CanvasView): Resolved | null {
  if (view.kind === "ocean") {
    if (!tree.ocean) return null;
    const { width, height } = tree.ocean;
    return {
      kind: "ocean",
      key: "ocean",
      height,
      fit: oceanFitBox(tree) ?? { minX: 0, minY: 0, maxX: width, maxY: height },
      water: seaStyle(tree.ocean.sea, tree.ocean.color),
      tint: tree.ocean.tint,
      label: "Ocean",
    };
  }
  const node = tree.byId.get(view.mapId);
  if (!node) return null;
  const { width, height } = node.map;
  return {
    kind: "map",
    key: `map:${node.map.id}`,
    height,
    fit: { minX: 0, minY: 0, maxX: width, maxY: height },
    water: { oceanColor: node.map.oceanColor, water: node.map.water },
    tint: node.map.tint,
    label: node.map.name,
    node,
  };
}

const DEFAULT_SEA = "#18313f";

/**
 * Q-05: the frames a crumb or Reset lands on: the map's edge, or on the ocean every placed map.
 * A map blended into the sea has no edge to show (R-122).
 */
function arrivalOutlines(tree: MapTree, r: Resolved): LatLngTuple[][] {
  if (r.kind === "map") {
    if (isBlended(r.node.map)) return [];
    const { width: w, height: h } = r.node.map;
    const corners: [number, number][] = [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ];
    return [corners.map((pt) => toLatLng(r.height, pt))];
  }
  return tree.roots.flatMap((n) =>
    n.placement && !isBlended(n.map)
      ? [placementCorners(n.placement, n.map).map((pt) => toLatLng(r.height, pt))]
      : [],
  );
}

/** The canvas's wheel zoom (P-06, `canvasWheel.ts`) in place of Leaflet's. */
function CanvasWheelZoom() {
  useCanvasWheelZoom();
  return null;
}

export function AtlasCanvas({
  tree,
  view,
  camera,
  onCameraChange,
  onEnterMap,
  onFrameHover,
  onViewChange,
  glide = 0,
  seenMaps,
  children,
  className,
}: AtlasCanvasProps) {
  const reduceMotion = useReduceMotion();
  // Shapes are drawn half a screen past each edge (Leaflet's own is a tenth), so
  // a wheel zoom out doesn't show where they were cut off (R-69).
  const [renderer] = useState(() => L.svg({ padding: 0.5 }));
  const resolved = resolveView(tree, view);

  // A new "fit" request (camera turning to "fit") re-fits the same view.
  const isFit = camera === "fit";
  const [fit, setFit] = useState({ gen: 0, on: isFit });
  if (fit.on !== isFit) setFit({ gen: fit.gen + (isFit ? 1 : 0), on: isFit });
  // Q-05: the arrival pulse on screen (ArrivalPulse), for the view it landed in.
  // Calm mode clears it, so turning calm off later never replays an old one.
  const [pulse, setPulse] = useState<{ key: string; n: number } | null>(null);
  if (pulse && (reduceMotion || pulse.key !== resolved?.key)) setPulse(null);

  // R-115: the view a zoom handoff leads to, for as long as it is on screen.
  const [zoomedTo, setZoomedTo] = useState<string | null>(null);
  if (zoomedTo !== null && zoomedTo !== resolved?.key) setZoomedTo(null);

  // A handoff is decided on zoomend, and Leaflet fires that move's moveend
  // right after, in the same dispatch and still in the old view's pixels.
  // Drop camera reports until the dispatch ends, so the caller keeps the
  // handed-over camera.
  const handingOff = useRef(false);
  // User input waiting for its zoom (ZoomHandoff); cleared by the canvas's own moves.
  const armed = useRef(false);
  // The soft handoff's copy of the old view (HandoffCrossfade).
  const crossfade = useRef<CrossfadeControl | null>(null);
  // This commit's glide request (P-06).
  const glideControl = useRef<GlideControl>(newGlideControl());
  // Q-02: the settle after a zoom in or a handoff into a map (MapZoomSettle).
  const settle = useRef<SettleControl>(newSettleControl());
  // Whether map `id` lies below `here` (a map id, or null for the ocean).
  const below = (id: string, here: string | null) => {
    if (id === here) return false;
    const seen = new Set<string>();
    let at = tree.byId.get(id)?.parentId ?? null;
    while (at !== null && at !== here && !seen.has(at)) {
      seen.add(at);
      at = tree.byId.get(at)?.parentId ?? null;
    }
    return at === here;
  };
  const reportView =
    onViewChange &&
    ((v: CanvasView, c: CanvasCameraState) => {
      handingOff.current = true;
      queueMicrotask(() => {
        handingOff.current = false;
      });
      // Entering a map below this view (a child, or deeper when one pinch,
      // key or double-click passes several enter zooms): once it is shown,
      // keep it on screen (Q-02). A hand-back up clears the mark.
      const here = resolved?.kind === "map" ? resolved.node.map.id : null;
      settle.current.entered =
        v.kind === "map" && below(v.mapId, here)
          ? { key: `map:${v.mapId}`, at: performance.now() }
          : null;
      // P-05: copy the old view's pictures to fade out over the new one. The
      // copy is only a nicety: if it fails, the handoff is a plain cut and
      // still reaches the caller (R-32).
      try {
        const to = resolveView(tree, v);
        if (to) crossfade.current?.capture(to.key, to.height, c);
      } catch {
        // A plain cut.
      }
      // In one update with the caller's own, which shows that view.
      setZoomedTo(v.kind === "map" ? `map:${v.mapId}` : null);
      onViewChange(v, c);
    });
  const reportCamera =
    onCameraChange &&
    ((c: CanvasCameraState) => {
      if (!handingOff.current) onCameraChange(c);
    });

  const showPulse = !reduceMotion && !!resolved && pulse?.key === resolved.key;
  // Water with its own grain has no drawn waves: they would end where its picture does.
  const water: SeaStyle = resolved?.tint?.grain
    ? { ...resolved.water, water: { ...resolved.water.water, enabled: false } }
    : (resolved?.water ?? {});
  const waterOff = water.water?.enabled === false;

  return (
    <div
      className={`atlas-canvas ${className ?? ""}`}
      style={{ position: "relative", width: "100%", height: "100%" }}
      data-canvas-view={resolved ? resolved.key : "none"}
      data-arrival-pulse={showPulse ? "" : undefined}
      role="region"
      aria-label={resolved ? `Map canvas: ${resolved.label}` : "Map canvas"}
    >
      <OceanBackground map={water} reduceMotion={reduceMotion} />
      <MapContainer
        crs={FlatCRS}
        center={[0, 0]}
        zoom={-2}
        minZoom={CANVAS_MIN_ZOOM}
        maxZoom={CANVAS_MAX_ZOOM}
        zoomSnap={0}
        scrollWheelZoom={false}
        wheelPxPerZoomLevel={CANVAS_WHEEL_PX_PER_ZOOM_LEVEL}
        zoomAnimation={!reduceMotion}
        zoomControl
        keyboard
        keyboardPanDelta={80}
        renderer={renderer}
        attributionControl={false}
        style={{
          width: "100%",
          height: "100%",
          background: waterOff ? (water.oceanColor ?? DEFAULT_SEA) : "transparent",
        }}
      >
        <KeepCanvasSized />
        <CanvasWheelZoom />
        {resolved && (
          <>
            {/* First: reads the camera still on screen before any other effect moves it. */}
            <GlideRequest
              tree={tree}
              view={view}
              viewKey={resolved.key}
              viewHeight={resolved.height}
              glide={glide}
              reduceMotion={reduceMotion}
              control={glideControl}
            />
            {/* Q-05. Before ZoomHandoff: its zoomstart listener clears `flying`, so this
                one, attached once at mount, must hear each zoomstart first. */}
            <ArrivalWatch
              glide={glideControl}
              onArrive={() => {
                if (!reduceMotion) setPulse((p) => ({ key: resolved.key, n: (p?.n ?? 0) + 1 }));
              }}
            />
            {/* CanvasCamera before FitMapOnOpen: sibling effects run in order (after
                every cleanup), so its moveend listener for this view is attached
                before the fit's synchronous fitBounds fires moveend, and the
                caller hears the fitted camera. */}
            {/* ZoomHandoff first: its zoomend listener for the new view is attached
                before CanvasCamera applies the handed-over camera. */}
            <ZoomHandoff
              tree={tree}
              view={view}
              viewKey={resolved.key}
              viewHeight={resolved.height}
              fitKey={`${resolved.key}#${fit.gen}`}
              armed={armed}
              glide={glideControl}
              settle={settle}
              onViewChange={reportView}
            />
            <OceanZoomLimit
              ocean={resolved.kind === "ocean"}
              fitWidth={resolved.fit.maxX - resolved.fit.minX}
              fitHeight={resolved.fit.maxY - resolved.fit.minY}
              fitCenter={boxCentre(resolved.fit)}
              viewHeight={resolved.height}
              viewKey={resolved.key}
              reduceMotion={reduceMotion}
              armed={armed}
            />
            <ViewZoomCeiling
              tree={tree}
              view={view}
              viewKey={resolved.key}
              viewHeight={resolved.height}
              armed={armed}
            />
            <CanvasCamera
              viewKey={resolved.key}
              viewHeight={resolved.height}
              camera={isFit ? null : camera}
              onCameraChange={reportCamera}
              onApply={() => {
                armed.current = false;
              }}
              reduceMotion={reduceMotion}
              glide={glideControl}
            />
            <FitMapOnOpen
              mapId={`${resolved.key}#${fit.gen}`}
              mapWidth={resolved.fit.maxX - resolved.fit.minX}
              mapHeight={resolved.fit.maxY - resolved.fit.minY}
              bounds={boxBounds(resolved.height, resolved.fit)}
              skip={!isFit}
              fit={(map, b) => {
                const g = takeGlide(glideControl);
                if (!g) map.fitBounds(b, { animate: false });
                else
                  runGlide(map, glideControl, resolved.height, g, () =>
                    map.flyToBounds(b, { duration: GLIDE_SECONDS }),
                  );
              }}
            />
            {/* After CanvasCamera: a handoff's settle starts once its camera is applied. */}
            <MapZoomSettle
              node={resolved.kind === "map" ? resolved.node : null}
              viewKey={resolved.key}
              viewHeight={resolved.height}
              reduceMotion={reduceMotion}
              armed={armed}
              control={settle}
            />
            <RedrawVectorsWhileMoving />
            {showPulse && pulse && (
              <ArrivalPulse
                key={pulse.n}
                outlines={arrivalOutlines(tree, resolved)}
                onDone={() => setPulse((p) => (p?.n === pulse.n ? null : p))}
              />
            )}
            {/* After CanvasCamera: the ghost goes on once the handed-over camera is applied. */}
            <HandoffCrossfade
              viewKey={resolved.key}
              reduceMotion={reduceMotion}
              control={crossfade}
            />
            {resolved.tint && (
              <SeaTintPicture
                key={`tint ${resolved.key}`}
                tint={resolved.tint}
                viewHeight={resolved.height}
              />
            )}
            {resolved.tint?.grain && (
              <SeaGrain
                key={`grain ${resolved.key}`}
                tint={resolved.tint}
                around={resolved.fit}
                viewHeight={resolved.height}
                pane={CANVAS_IMAGE_PANE}
                zIndex={UNDER_ALL}
              />
            )}
            {resolved.kind === "ocean" ? (
              <OceanMaps
                key={resolved.key}
                roots={tree.roots}
                oceanHeight={resolved.height}
                onEnterMap={onEnterMap}
                onFrameHover={onFrameHover}
              />
            ) : (
              <MapView
                key={resolved.key}
                node={resolved.node}
                reveal={{ seen: seenMaps, byZoom: zoomedTo === resolved.key }}
                onEnterMap={onEnterMap}
                onFrameHover={onFrameHover}
              />
            )}
            {children}
          </>
        )}
      </MapContainer>
    </div>
  );
}

function MapView({
  node,
  reveal,
  onEnterMap,
  onFrameHover,
}: {
  node: MapTreeNode;
  reveal: RevealRequest;
  onEnterMap?: (mapId: string) => void;
  onFrameHover?: (mapId: string | null, ev?: MouseEvent) => void;
}) {
  return (
    <>
      <MapPictures node={node} reveal={reveal} />
      <ChildFrames node={node} onEnterMap={onEnterMap} onFrameHover={onFrameHover} />
    </>
  );
}
