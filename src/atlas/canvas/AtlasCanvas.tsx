/**
 * The shared canvas (R-31, ADR-0002, ADR-0010): one Leaflet map over R-30's map tree. The
 * viewer (R-33) and the new editor (phase 4) both mount it and add their own layers as
 * `children`.
 *
 * - One canvas (R-123, `SceneLayer`): the maps round the current one, beside it and inside
 *   it are all drawn, each at its own place, scale and rotation, and grow as one zooms.
 *   The view (the ocean or one map) is only the ruler: it says whose pixels `camera`,
 *   `onCameraChange` and `children` are in.
 * - Zoom handoff (R-32): when a user zoom settles past a threshold
 *   (`src/atlas/ocean/zoomHandoff.ts`), `onViewChange` gets the new view and the camera
 *   showing the same ground; the caller renders them. Nothing on screen moves: the swap is
 *   done in one go, before the browser draws again. A pan hands off the same way once it rests
 *   off the current map (`viewAfterPan.ts`).
 * - A map that lies turned in the world lies turned on screen, whichever way one came to it
 *   (`viewTurn.ts`). `upright` turns the canvas instead, so that the current map stands
 *   straight: for the editor.
 * - Ocean view: opens fitted to the placed maps plus a margin of sea (`OCEAN_FIT_MARGIN`,
 *   R-37), not the whole ocean. The canvas is only as wide as the space the caller gives it,
 *   so the viewer's side panel (a sibling of the canvas) is already outside the fit. That
 *   fit is the one ocean view (Q-01): Reset, a "fit" camera (the viewer's Ocean crumb) and
 *   the zoom-out floor, from every map, all end on it (`OceanZoomLimit`). A map view fits
 *   edge to edge.
 * - Clicking a map calls `onEnterMap`; hovering one calls `onFrameHover` (null when it
 *   leaves). The caller lands a click enter fitted (`camera: "fit"`).
 * - Feel (P-06): the wheel zooms as one movement (`canvasWheel.ts`), about half a level a
 *   notch on any platform. Bumping `glide` in the same update as a camera or view change
 *   glides there (`CanvasGlide`): the viewer's breadcrumb and Reset. A jump with reduced
 *   motion. Vectors redraw every frame of a glide or pinch (`RedrawVectorsWhileMoving`).
 * - Arrival (Q-05): when such a glide lands, the frame it lands on pulses once
 *   (`ArrivalPulse`): the map's edge, or on the ocean every placed map. Never with reduced
 *   motion, never after a user zoom, pan or handoff.
 * - First visit (R-115): with `seenMaps`, a map not on that list reveals itself
 *   (`useMapReveal`): its paper fades slowly and its name shows, or after a zoom handoff
 *   only its name. Never with reduced motion.
 * - A view the tree can't show (a map id that isn't a tree node, the ocean of a v1 atlas)
 *   draws nothing, and no children.
 *
 * Coordinates: each view is its own pixel space, top-left origin (ocean pixels, or the
 * map's pixels). `camera` and `onCameraChange` use that space and Leaflet's zoom (log2 of
 * screen px per view px).
 *
 * PLAYER-SAFE and editor-ready: imports nothing from `src/pages/`, the editor, or viewer-only
 * modules (search, entity panel, sound). Pinned by src/test/canvas/canvas-imports.test.ts.
 */
import { useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { flushSync } from "react-dom";
import L from "leaflet";
import { MapContainer } from "react-leaflet";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { FlatCRS } from "../map/flatCRS";
import { FitMapOnOpen } from "../map/FitMapOnOpen";
import { QuietWhileMoving } from "./QuietWhileMoving";
import { OceanBackground } from "../ocean/OceanBackground";
import { worldTurn, type MapTree, type MapTreeNode } from "../ocean/mapTree";
import { mapFitZoom, type TreeView } from "../ocean/zoomHandoff";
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
import { KeepCanvasSized } from "./KeepCanvasSized";
import { KeepInReach } from "./KeepInReach";
import type { CanvasPins } from "./PinLayer";
import { SceneLayer } from "./SceneLayer";
import type { RenderMap } from "./SceneShapes";
import type { SeenMaps } from "./useMapReveal";
import { seaStyle, type SeaStyle } from "./seaStyle";
import { ViewTurn } from "./ViewTurn";
import { ViewZoomCeiling } from "./ViewZoomCeiling";
import { mapFloor, openCeiling } from "./zoomAnchor";
import { ZoomHandoff, type Crossed } from "./ZoomHandoff";
import { GlideRequest } from "./CanvasGlide";
import { useQuickPinch } from "./quickPinch";
import { RedrawVectorsWhileMoving } from "./RedrawVectorsWhileMoving";
import { CANVAS_WHEEL_PX_PER_ZOOM_LEVEL, useCanvasWheelZoom } from "./canvasWheel";
import {
  GLIDE_SECONDS,
  RUN_ON_SPEED,
  newGlideControl,
  runGlide,
  takeGlide,
  type GlideControl,
} from "./canvasMotion";

export type { CanvasCameraState } from "./CanvasCamera";
export type { CanvasPins, PressedPin } from "./PinLayer";
export type { RenderMap } from "./SceneShapes";

export type CanvasView = TreeView;
export type CanvasCamera = "fit" | CanvasCameraState;

export interface AtlasCanvasProps {
  tree: MapTree;
  view: CanvasView;
  /** Hand back the very object `onCameraChange` gave, at any later time; a request is a new one. */
  camera: CanvasCamera;
  onCameraChange?: (camera: CanvasCameraState) => void;
  /** Someone moves the map by hand, in any view. Told before the camera is. */
  onMovedByHand?: () => void;
  onEnterMap?: (mapId: string) => void;
  onFrameHover?: (mapId: string | null, ev?: MouseEvent) => void;
  /**
   * A handoff: show `view` at `camera` (R-32). Without it the canvas never hands off. `byPan`: one
   * has dragged there (R-123), so the last camera of the view one leaves shows other ground.
   */
  onViewChange?: (view: CanvasView, camera: CanvasCameraState, byPan?: boolean) => void;
  /**
   * P-06: bump in the same update as a camera or view change to glide there
   * (a breadcrumb, Reset) instead of jumping. A view change glides only up
   * the tree. Ignored under reduced motion.
   */
  glide?: number;
  /** R-115: the maps the player has seen; any other reveals itself. Without it none does. */
  seenMaps?: SeenMaps;
  /** Stand the current map straight, and turn everything round it. For the editor. */
  upright?: boolean;
  /** Let the user stay out at sea, with no map in sight. For the editor. */
  roam?: boolean;
  /** A pan past the map's edge leads to no other view: something is being drawn on this one. */
  keepView?: boolean;
  /** The pins of the whole atlas: those of every map on screen show (R-123). Without it only names do. */
  pins?: CanvasPins;
  /**
   * What lies on a map (`MapShapes`): asked for each map one sees from near enough (R-123).
   * Keep it the same function while nothing in it changes.
   */
  renderMap?: RenderMap;
  /** Caller layers, drawn inside the map pane above the canvas's own. */
  children?: ReactNode;
  className?: string;
}

type Resolved = {
  key: string;
  height: number;
  fit: Box;
  water: SeaStyle;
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
    // One sea under all maps (R-123); a map without an ocean has its own.
    water: tree.ocean
      ? seaStyle(tree.ocean.sea, tree.ocean.color)
      : { oceanColor: node.map.oceanColor, water: node.map.water },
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

/** The canvas's wheel zoom (P-06, `canvasWheel.ts`) and pinch in place of Leaflet's. */
function CanvasZoom({
  crossed,
  armed,
}: {
  crossed: MutableRefObject<Crossed | null>;
  armed: MutableRefObject<boolean>;
}) {
  useQuickPinch();
  useCanvasWheelZoom({
    crossed: (at, direction) => crossed.current?.(at, direction) ?? false,
    resumed: () => {
      armed.current = true;
    },
  });
  return null;
}

export function AtlasCanvas({
  tree,
  view,
  camera,
  onCameraChange,
  onMovedByHand,
  onEnterMap,
  onFrameHover,
  onViewChange,
  glide = 0,
  seenMaps,
  upright = false,
  roam = false,
  keepView = false,
  pins,
  renderMap,
  children,
  className,
}: AtlasCanvasProps) {
  const reduceMotion = useReduceMotion();
  // Shapes are drawn half a screen past each edge (Leaflet's own is a tenth), so
  // a wheel zoom out doesn't show where they were cut off (R-69).
  const [renderer] = useState(() => L.svg({ padding: 0.5 }));
  const resolved = resolveView(tree, view);
  const turnOf = (v: CanvasView) => {
    const node = !upright && v.kind === "map" ? tree.byId.get(v.mapId) : undefined;
    return node ? worldTurn(tree, node) : 0;
  };
  const turn = turnOf(view);

  const currentNode = resolved?.kind === "map" ? resolved.node : null;
  const outermost = useMemo(
    () =>
      currentNode && tree.ocean
        ? (size: { x: number; y: number }) => mapFloor(tree, currentNode, size)
        : undefined,
    [tree, currentNode],
  );

  // A new "fit" request re-fits the same view: the camera turning to "fit", or a glide asked
  // for while it still is, from a caller that has not heard of the last move yet (R-123).
  const isFit = camera === "fit";
  const [fit, setFit] = useState({ gen: 0, on: isFit, glide });
  if (fit.on !== isFit || fit.glide !== glide) {
    setFit({ gen: fit.gen + (isFit ? 1 : 0), on: isFit, glide });
  }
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
  // The camera of the last handoff: it keeps its zoom, as a pan does, whatever lies in the middle.
  const handed = useRef<CanvasCameraState | null>(null);
  // The camera the page has asked for, until the map is there (OceanZoomLimit).
  const asked = useRef<CanvasCameraState | null>(null);
  // Whether a running wheel zoom has come to another view (ZoomHandoff).
  const crossed = useRef<Crossed | null>(null);
  // This commit's glide request (P-06).
  const glideControl = useRef<GlideControl>(newGlideControl());
  const reportView =
    onViewChange &&
    ((v: CanvasView, c: CanvasCameraState, byPan?: boolean) => {
      handingOff.current = true;
      handed.current = c;
      queueMicrotask(() => {
        handingOff.current = false;
      });
      // The new view, its layers and its camera, all before the browser draws again.
      flushSync(() => {
        setZoomedTo(v.kind === "map" ? `map:${v.mapId}` : null);
        onViewChange(v, c, byPan);
      });
    });
  const reportCamera =
    onCameraChange &&
    ((c: CanvasCameraState) => {
      if (!handingOff.current) onCameraChange(c);
    });

  const showPulse = !reduceMotion && !!resolved && pulse?.key === resolved.key;
  const sea = tree.ocean
    ? tree.ocean.tint
    : resolved?.kind === "map"
      ? resolved.node.map.tint
      : undefined;
  // Water with its own grain has no drawn waves: they would end where its picture does.
  const water: SeaStyle =
    sea?.grain && resolved
      ? { ...resolved.water, water: { ...resolved.water.water, enabled: false } }
      : (resolved?.water ?? {});
  const waterOff = water.water?.enabled === false;

  return (
    <div
      className={`atlas-canvas ${className ?? ""}`}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        // Not on the map's own element, which keeps the style it began with: in the editor the
        // sea's colour comes later.
        background: waterOff ? (water.oceanColor ?? DEFAULT_SEA) : undefined,
      }}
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
        // KeepCanvasSized does it, also when only the canvas's own size changes.
        trackResize={typeof ResizeObserver === "undefined"}
        scrollWheelZoom={false}
        wheelDebounceTime={10}
        wheelPxPerZoomLevel={CANVAS_WHEEL_PX_PER_ZOOM_LEVEL}
        zoomAnimation={!reduceMotion}
        zoomControl
        // A pinch stops at the limit, and does not spring back to it.
        bounceAtZoomLimits={false}
        inertiaMaxSpeed={RUN_ON_SPEED}
        // No box to zoom to (shift and drag): it would go by the limit of the screen's middle.
        boxZoom={false}
        keyboard
        keyboardPanDelta={80}
        renderer={renderer}
        attributionControl={false}
        style={{
          width: "100%",
          height: "100%",
          background: "transparent",
        }}
      >
        <KeepCanvasSized />
        <QuietWhileMoving />
        <CanvasZoom crossed={crossed} armed={armed} />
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
            {/* Before everything else that asks where something is on screen. */}
            <ViewTurn turn={turn} viewHeight={resolved.height} />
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
              turnOf={turnOf}
              crossed={crossed}
              onViewChange={reportView}
            />
            <OceanZoomLimit
              ocean={resolved.kind === "ocean"}
              fitWidth={resolved.fit.maxX - resolved.fit.minX}
              fitHeight={resolved.fit.maxY - resolved.fit.minY}
              fitCenter={boxCentre(resolved.fit)}
              outermost={outermost}
              viewHeight={resolved.height}
              viewKey={resolved.key}
              reduceMotion={reduceMotion}
              armed={armed}
              asked={asked}
              onMoved={onMovedByHand}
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
              onApply={(map, to, viewChanged) => {
                armed.current = false;
                const [h, now] = [handed.current, viewChanged ? -Infinity : map.getZoom()];
                handed.current = null;
                const own = h?.zoom === to.zoom && h.center.every((v, i) => v === to.center[i]);
                asked.current = own ? null : to;
                if (own) openCeiling(map, tree, view);
                else openCeiling(map, tree, view, { spot: to.center, now });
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
                asked.current = null;
                openCeiling(map, tree, view);
                const g = takeGlide(glideControl);
                if (turn && resolved.kind === "map") {
                  // Leaflet fits a box that stands straight on screen.
                  const { x: width, y: height } = map.getSize();
                  const zoom = mapFitZoom(tree, resolved.node, { width, height });
                  const at = toLatLng(resolved.height, boxCentre(resolved.fit));
                  if (!g) map.setView(at, zoom, { animate: false });
                  else
                    runGlide(map, glideControl, resolved.height, g, () =>
                      map.flyTo(at, zoom, { duration: GLIDE_SECONDS }),
                    );
                } else if (!g) map.fitBounds(b, { animate: false });
                else
                  runGlide(map, glideControl, resolved.height, g, () =>
                    map.flyToBounds(b, { duration: GLIDE_SECONDS }),
                  );
              }}
            />
            {!roam && (
              <KeepInReach
                tree={tree}
                view={view}
                viewHeight={resolved.height}
                turn={turn}
                reduceMotion={reduceMotion}
                armed={armed}
                keepView={keepView}
                onViewChange={reportView}
              />
            )}
            <RedrawVectorsWhileMoving />
            {showPulse && pulse && (
              <ArrivalPulse
                key={pulse.n}
                outlines={arrivalOutlines(tree, resolved)}
                onDone={() => setPulse((p) => (p?.n === pulse.n ? null : p))}
              />
            )}
            {/* After CanvasCamera and FitMapOnOpen: a new view is drawn with its own camera. */}
            <SceneLayer
              tree={tree}
              view={view}
              viewKey={resolved.key}
              viewHeight={resolved.height}
              turn={turn}
              reduceMotion={reduceMotion}
              reveal={{ seen: seenMaps, byZoom: zoomedTo === resolved.key }}
              pins={pins}
              renderMap={renderMap}
              onEnterMap={onEnterMap}
              onFrameHover={onFrameHover}
            />
            {children}
          </>
        )}
      </MapContainer>
    </div>
  );
}
