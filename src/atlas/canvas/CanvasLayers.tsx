/**
 * What the shared canvas draws itself (R-31): the top-level maps on the ocean,
 * and a map's child frames. Each map or frame is an outline polygon that takes
 * the click and the hover and carries the name label.
 *
 * Top-level maps render through one `SVGOverlay` each, not `ImageOverlay`:
 * Leaflet places and scales the `<svg>` like any image overlay, and inside it
 * a `viewBox` in ocean pixels plus a native SVG `rotate()` turns the map about
 * its centre. So a placement's rotation survives pan and zoom (and Leaflet's
 * zoom animation) with no per-frame code and no new dependency. Why not the
 * others: an `ImageOverlay` can't rotate, and a CSS transform on its `<img>`
 * fights the transform Leaflet itself sets on it; a rotated-image plugin is a
 * new dependency; a canvas layer redraws on every move.
 *
 * Feel (P-07): an outline eases into its hover look (`OUTLINE_EASE_MS`) and
 * shows a pressed look from pointer-down to release; its name is set in the
 * display font. Both looks live in `src/index.css` ("Shared canvas"), keyed
 * by the classes here: `is-hover`, `is-pressed`, and `atlas-canvas-eased`
 * (the transitions), which is never set under reduced motion. Each map
 * picture sits on a drawn chart paper until it has loaded, then fades in
 * (`pictureReveal.ts`, which also holds the rule with P-05's handoff fade).
 *
 * Small copies (R-91): a player build gives a big world picture a small copy
 * (`layer.small`). The ocean shows that one, and fetches the whole picture only
 * when the map is on screen larger than the copy. In the map view the copy
 * stands in until the whole picture is there.
 *
 * Blended maps (R-122): their pictures run over into the sea, so there is no
 * chart paper and no outline round them (`isBlended`). The outline is still
 * there to take the click and the hover, which the name shows. Under all the
 * pictures of a view lies one small picture of the sea's colour (`SeaTintPicture`).
 * All of it comes finished from the build: the browser only stacks pictures.
 *
 * PLAYER-SAFE: the player viewer will mount this (R-33). Import nothing
 * editor- or viewer-only.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImageOverlay, Polygon, SVGOverlay, Tooltip, useMap } from "react-leaflet";
import type L from "leaflet";
import type { PathOptions } from "leaflet";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import type { MapTreeNode } from "../ocean/mapTree";
import { MapImageLayers } from "../map/MapImageLayers";
import { isPressKey, nameShape } from "../map/shapeKeys";
import { normalizeAtlasAssetUrl } from "../url";
import type { MapLayer, Point, SeaTint } from "../content/schema";
import { SMALL_MAP_SIDE } from "../assets/imageEncoding";
import {
  boxBounds,
  childFrame,
  isBlended,
  oceanMapSvg,
  placementCorners,
  toLatLng,
  type OceanMapSvg,
} from "./canvasGeometry";
import { PICTURE_FADE_MS, PICTURE_START_CLASS, showLoadedPicture } from "./pictureReveal";
import { useMapReveal, type RevealRequest } from "./useMapReveal";

/** Leaflet pane for the canvas's own images: below every vector and marker a caller adds. */
export const CANVAS_IMAGE_PANE = "tilePane";

/** Hover and press ease (see `src/index.css`). */
export const OUTLINE_EASE_MS = 150;
/** On an outline, its label and a chart paper: animate state changes. Never under reduced motion. */
export const EASED_CLASS = "atlas-canvas-eased";
export const HOVER_CLASS = "is-hover";
export const PRESSED_CLASS = "is-pressed";
/** The label (Leaflet tooltip) class; its look is in `src/index.css`. */
export const LABEL_CLASS = "atlas-canvas-label";

// The attributes Leaflet sets; the stylesheet's frame rules (P-07) draw over
// them with eased transitions, and these stay as the look without it.
const OCEAN_IDLE: PathOptions = {
  className: "atlas-canvas-frame atlas-canvas-frame--ocean",
  color: "#f4ead2",
  weight: 1,
  opacity: 0,
  fill: true,
  fillColor: "#f4ead2",
  fillOpacity: 0,
};
const OCEAN_HOVER: PathOptions = { ...OCEAN_IDLE, opacity: 0.85, weight: 2, fillOpacity: 0.06 };
/** A blended map has no edge: its outline is there for the click, and shows for the keyboard only. */
const BLENDED: PathOptions = {
  ...OCEAN_IDLE,
  className: "atlas-canvas-frame atlas-canvas-frame--blended",
};
const FRAME_IDLE: PathOptions = {
  className: "atlas-canvas-frame atlas-canvas-frame--child",
  color: "#f4ead2",
  weight: 1.5,
  opacity: 0.6,
  dashArray: "6 6",
  fill: true,
  fillColor: "#f4ead2",
  fillOpacity: 0.04,
};
const FRAME_HOVER: PathOptions = {
  ...FRAME_IDLE,
  weight: 2.5,
  opacity: 1,
  dashArray: undefined,
  fillOpacity: 0.14,
};

export interface FrameHandlers {
  onEnterMap?: (mapId: string) => void;
  /** `ev`: the pointer coming onto the map; none when it leaves. */
  onFrameHover?: (mapId: string | null, ev?: MouseEvent) => void;
}

/** Hover state for one view's outlines; tells the caller, and clears on unmount. */
function useHover(onFrameHover: FrameHandlers["onFrameHover"]) {
  const [hovered, setHovered] = useState<string | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const cbRef = useRef(onFrameHover);
  useEffect(() => {
    cbRef.current = onFrameHover;
  });
  useEffect(
    () => () => {
      // Entering a map unmounts the outline under the pointer with no mouseout.
      if (hoveredRef.current !== null) cbRef.current?.(null);
    },
    [],
  );
  const set = (id: string | null, ev?: MouseEvent) => {
    hoveredRef.current = id;
    setHovered(id);
    cbRef.current?.(id, ev);
  };
  return [hovered, set] as const;
}

/** The outline's path and its label: what the state classes go on. */
function outlineElements(layer: L.Polygon | null): HTMLElement[] {
  if (!layer) return [];
  const els = [layer.getElement(), layer.getTooltip()?.getElement()];
  return els.filter((e): e is HTMLElement => e instanceof Element);
}

function Outline({
  id,
  name,
  positions,
  idle,
  hover,
  hovered,
  setHovered,
  onEnterMap,
  motion,
}: {
  id: string;
  name: string;
  positions: [number, number][];
  idle: PathOptions;
  hover: PathOptions;
  hovered: boolean;
  setHovered: (id: string | null, ev?: MouseEvent) => void;
  onEnterMap?: (mapId: string) => void;
  motion: boolean;
}) {
  const map = useMap();
  // The Leaflet layer, from its `add` event (no ref: the test mocks of Polygon take none).
  const layer = useRef<L.Polygon | null>(null);
  const [pressed, setPressed] = useState(false);

  // Hover, press and the ease, as classes on the outline and its label.
  useEffect(() => {
    for (const el of outlineElements(layer.current)) {
      el.classList.toggle(HOVER_CLASS, hovered);
      el.classList.toggle(PRESSED_CLASS, pressed);
      el.classList.toggle(EASED_CLASS, motion);
    }
  }, [hovered, pressed, motion]);

  // Pressed: from a pointer-down on the outline until it is released anywhere,
  // or the press turns into a map drag.
  useEffect(() => {
    const el = layer.current?.getElement();
    if (!el) return;
    const release = () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      setPressed(false);
    };
    const down = () => {
      setPressed(true);
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", release);
    };
    el.addEventListener("pointerdown", down);
    map.on("dragstart", release);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      map.off("dragstart", release);
    };
  }, [map]);

  // Leaflet centres a label by its width when it opens; the display font may
  // land after that, so centre it again once the page's fonts are in.
  useEffect(() => {
    let alive = true;
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    fonts?.ready.then(() => {
      if (alive) layer.current?.getTooltip()?.update();
    });
    return () => {
      alive = false;
    };
  }, []);

  // Leaflet places a label only when it opens: when the outline gets another
  // place (a move, or its undo), take the label along.
  const place = JSON.stringify(positions);
  const labelledAt = useRef(place);
  useEffect(() => {
    if (labelledAt.current === place) return;
    labelledAt.current = place;
    const outline = layer.current;
    if (outline) outline.getTooltip()?.setLatLng(outline.getCenter());
  }, [place]);

  return (
    <Polygon
      positions={positions}
      pathOptions={hovered ? hover : idle}
      // A creation option: Leaflet sets a path's class once and `pathOptions`
      // (setStyle) never touches it.
      className={idle.className}
      eventHandlers={{
        add: (e) => {
          layer.current = e.target as L.Polygon;
          nameShape(layer.current, `Open the map ${name}`);
        },
        click: () => onEnterMap?.(id),
        keydown: (e) => {
          if (!onEnterMap || !isPressKey(e)) return;
          // The outline goes with this view: keep the focus on the map.
          map.getContainer().focus({ preventScroll: true });
          onEnterMap(id);
        },
        mouseover: (e) => setHovered(id, e.originalEvent),
        mouseout: () => setHovered(null),
      }}
    >
      <Tooltip
        permanent
        direction="center"
        className={idle === BLENDED ? `${LABEL_CLASS} ${LABEL_CLASS}--blended` : LABEL_CLASS}
        opacity={1}
      >
        {name}
      </Tooltip>
    </Polygon>
  );
}

type PictureElement = Element | null | undefined;

/**
 * Pictures that show once loaded (P-07): `onLoad` takes each loaded picture's
 * element, `onError` each one that failed, both with the picture's id. `shown` is
 * called when the loaded picture shows, which is after it has decoded. The paper
 * is `done` once every picture has settled and at least one has loaded: a failed
 * layer among loaded ones lets the paper go (no tan box around transparent art),
 * a map whose pictures all failed keeps it. A picture and its small copy have one
 * id: the first to load counts, and a copy that fails is not told. A new
 * `resetKey` (another set of pictures) counts again those that are still on the
 * map: a picture that stays has loaded already and won't say so twice (R-67).
 * `covered`: the paper lies over the pictures (R-115), so they show under it at once.
 */
function usePictureReveal(total: number, resetKey: string, covered = false) {
  const motion = !useReduceMotion();
  // Read when a picture loads, outside React's render.
  const motionRef = useRef(motion);
  useLayoutEffect(() => {
    motionRef.current = motion && !covered;
  }, [motion, covered]);
  const seen = useRef(new WeakSet<Element>());
  /** Each settled picture element: its picture's id, and whether it loaded. */
  const settled = useRef(new Map<Element, { id: string; ok: boolean }>());
  const [{ loaded, count }, setCount] = useState({ loaded: 0, count: 0 });
  const recount = useCallback(() => {
    for (const el of settled.current.keys()) if (!el.isConnected) settled.current.delete(el);
    const all = [...settled.current.values()];
    const ids = (of: typeof all) => new Set(of.map((p) => p.id)).size;
    setCount({ loaded: ids(all.filter((p) => p.ok)), count: ids(all) });
  }, []);
  // After the effects that take the old pictures off the map.
  useEffect(recount, [recount, resetKey]);
  const settle = useCallback(
    (el: Element, id: string, ok: boolean) => {
      settled.current.set(el, { id, ok });
      recount();
    },
    [recount],
  );
  const onLoad = useCallback(
    (el: PictureElement, id: string, shown?: () => void) => {
      if (!el || seen.current.has(el)) return;
      seen.current.add(el);
      showLoadedPicture(
        el,
        () => motionRef.current,
        () => {
          settle(el, id, true);
          shown?.();
        },
      );
    },
    [settle],
  );
  const onError = useCallback(
    (el: PictureElement, id: string) => {
      if (!el || seen.current.has(el)) return;
      seen.current.add(el);
      settle(el, id, false);
    },
    [settle],
  );
  const done = total === 0 || (count >= total && loaded > 0);
  return { motion, done, onLoad, onError };
}

/** Turns true a little after the whole picture shows, when it has faded in over its small copy. */
function useWholeIn(): [whole: boolean, shown: () => void] {
  const [whole, setWhole] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setWhole(true), PICTURE_FADE_MS + 50);
  }, []);
  return [whole, shown];
}

/**
 * A blank chart sheet under a map's pictures while they load: a flat tone, a
 * faint grid and a neat line, drawn in SVG and coloured by `src/index.css`.
 * Never a stand-in image. In `x y w h` of the SVG it sits in.
 */
function PaperSheet({
  x,
  y,
  w,
  h,
  done,
  motion,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  done: boolean;
  motion: boolean;
}) {
  const step = Math.max(w, h) / 12;
  const lines: string[] = [];
  for (let gx = x + step; gx < x + w - step / 4; gx += step) lines.push(`M${gx} ${y}V${y + h}`);
  for (let gy = y + step; gy < y + h - step / 4; gy += step) lines.push(`M${x} ${gy}H${x + w}`);
  const inset = step / 4;
  return (
    <g
      className={`atlas-chart-paper${done ? " is-done" : ""}${motion ? ` ${EASED_CLASS}` : ""}`}
      aria-hidden="true"
    >
      <rect className="atlas-chart-paper__sheet" x={x} y={y} width={w} height={h} />
      <path
        className="atlas-chart-paper__grid"
        d={lines.join("")}
        vectorEffect="non-scaling-stroke"
      />
      <rect
        className="atlas-chart-paper__border"
        x={x + inset}
        y={y + inset}
        width={Math.max(0, w - 2 * inset)}
        height={Math.max(0, h - 2 * inset)}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
}

/**
 * Leaflet draws outlines in the order they were added, whatever order React
 * has them in: with this in their keys, all are added again when it changes,
 * so the last map lies on top for a click too.
 */
const orderOf = (nodes: MapTreeNode[]) => nodes.map((n) => n.map.id).join(" ");

/** The level Leaflet's own styles give every overlay of this kind. */
const LOWEST = 200;
/** Under a map's chart paper, which lies at 0. */
export const UNDER_ALL = -1;

/**
 * True once the map is in view and larger on screen than its small copies have
 * pixels for. It stays true: what is loaded is kept.
 */
function useNeedsWhole(svg: OceanMapSvg | null, oceanHeight: number): boolean {
  const map = useMap();
  const [needs, setNeeds] = useState(false);
  const longest = Math.max(
    0,
    ...(svg?.layers ?? []).flatMap((l) => (l.small ? [Math.max(l.w, l.h)] : [])),
  );
  const box = svg?.box;
  useEffect(() => {
    if (needs || longest === 0 || !box) return;
    const look = () => {
      const pixels = longest * 2 ** map.getZoom() * (window.devicePixelRatio || 1);
      if (pixels > SMALL_MAP_SIDE && map.getBounds().intersects(boxBounds(oceanHeight, box))) {
        setNeeds(true);
      }
    };
    look();
    map.on("moveend", look);
    return () => {
      map.off("moveend", look);
    };
  }, [map, needs, longest, box, oceanHeight]);
  return needs;
}

/** One layer of a map on the ocean: its small copy, the whole picture, or while that comes in both. */
function OceanPicture({
  layer: l,
  whole,
  onLoad,
  onError,
}: {
  layer: OceanMapSvg["layers"][number];
  /** The map is shown too large for the small copy. */
  whole: boolean;
  onLoad: (el: PictureElement, id: string, shown?: () => void) => void;
  onError: (el: PictureElement, id: string) => void;
}) {
  const [noCopy, setNoCopy] = useState(false);
  const [wholeIn, wholeShown] = useWholeIn();
  const small = noCopy ? undefined : l.small;
  const shared = {
    // Set once; pictureReveal changes the classes on the element.
    className: PICTURE_START_CLASS,
    x: l.x,
    y: l.y,
    width: l.w,
    height: l.h,
    opacity: l.opacity,
    preserveAspectRatio: "none",
  };
  return (
    <>
      {small && !wholeIn && (
        <image
          {...shared}
          onLoad={(e) => onLoad(e.currentTarget, l.id)}
          onError={() => setNoCopy(true)}
          href={normalizeAtlasAssetUrl(small)}
        />
      )}
      {(whole || !small) && (
        <image
          {...shared}
          onLoad={(e) => onLoad(e.currentTarget, l.id, small ? wholeShown : undefined)}
          onError={(e) => onError(e.currentTarget, l.id)}
          href={normalizeAtlasAssetUrl(l.src)}
        />
      )}
    </>
  );
}

/**
 * The sea's colour round the blended maps of a view, under everything else on
 * the canvas. It fades in like any picture; without it the sea is its base colour.
 */
export function SeaTintPicture({ tint, viewHeight }: { tint: SeaTint; viewHeight: number }) {
  const motion = useRef(true);
  const reduceMotion = useReduceMotion();
  useLayoutEffect(() => {
    motion.current = !reduceMotion;
  }, [reduceMotion]);
  const { src, x, y, width, height, grain } = tint;
  const box = { minX: x, minY: y, maxX: x + width, maxY: y + height };
  const handlers = useMemo<L.LeafletEventHandlerFnMap>(
    () => ({
      load: (e) => {
        const el = (e.target as L.ImageOverlay).getElement();
        if (el) showLoadedPicture(el, () => motion.current);
      },
    }),
    [],
  );
  return (
    <ImageOverlay
      url={normalizeAtlasAssetUrl(src)}
      bounds={boxBounds(viewHeight, box)}
      pane={CANVAS_IMAGE_PANE}
      zIndex={grain ? UNDER_ALL - 1 : UNDER_ALL}
      className={PICTURE_START_CLASS}
      eventHandlers={handlers}
    />
  );
}

/** One top-level map on the ocean: its paper, pictures and outline. */
function OceanMap({
  node,
  level,
  order,
  oceanHeight,
  hovered,
  setHovered,
  onEnterMap,
}: {
  node: MapTreeNode;
  /** Its place from the bottom, where maps overlap. */
  level: number;
  order: string;
  oceanHeight: number;
  hovered: boolean;
  setHovered: (id: string | null, ev?: MouseEvent) => void;
  onEnterMap?: (mapId: string) => void;
}) {
  const svg = useMemo(() => oceanMapSvg(node), [node]);
  const whole = useNeedsWhole(svg, oceanHeight);
  const box = svg?.box;
  // The overlay remounts on a new box (below), with new picture elements.
  const boxKey = box ? `${box.minX},${box.minY},${box.maxX},${box.maxY}` : "";
  const { motion, done, onLoad, onError } = usePictureReveal(svg?.layers.length ?? 0, boxKey);
  if (!svg || !box || !node.placement) return null;
  const p = node.placement;
  const corners = placementCorners(p, node.map);
  const id = node.map.id;
  const blended = isBlended(node.map);
  return (
    <>
      <SVGOverlay
        // viewBox is set once, when Leaflet creates the <svg>: remount on a new box.
        key={boxKey}
        bounds={boxBounds(oceanHeight, box)}
        attributes={{
          viewBox: `${box.minX} ${box.minY} ${box.maxX - box.minX} ${box.maxY - box.minY}`,
          tabindex: "-1", // a picture, not a tab stop
          preserveAspectRatio: "none",
          "data-canvas-map": id,
          // `zIndex` below only takes effect when it changes.
          style: `z-index: ${LOWEST + level}`,
        }}
        interactive={false}
        pane={CANVAS_IMAGE_PANE}
        zIndex={LOWEST + level}
      >
        <g
          transform={
            svg.rotation ? `rotate(${svg.rotation} ${svg.centre[0]} ${svg.centre[1]})` : undefined
          }
        >
          {!blended && (
            <PaperSheet
              x={p.x}
              y={p.y}
              w={node.map.width * p.scale}
              h={node.map.height * p.scale}
              done={done}
              motion={motion}
            />
          )}
          {svg.layers.map((l) => (
            <OceanPicture key={l.id} layer={l} whole={whole} onLoad={onLoad} onError={onError} />
          ))}
        </g>
      </SVGOverlay>
      <Outline
        key={order}
        id={id}
        name={node.map.name}
        positions={corners.map((pt) => toLatLng(oceanHeight, pt))}
        idle={blended ? BLENDED : OCEAN_IDLE}
        hover={blended ? BLENDED : OCEAN_HOVER}
        hovered={hovered}
        setHovered={setHovered}
        onEnterMap={onEnterMap}
        motion={motion}
      />
    </>
  );
}

/** Every top-level map at its ocean placement, with its name. No pins, regions or routes. */
export function OceanMaps({
  roots,
  oceanHeight,
  onEnterMap,
  onFrameHover,
}: { roots: MapTreeNode[]; oceanHeight: number } & FrameHandlers) {
  const [hovered, setHovered] = useHover(onFrameHover);
  const order = orderOf(roots);
  return (
    <>
      {roots.map((node, i) => (
        <OceanMap
          key={node.map.id}
          node={node}
          level={i + 1}
          order={order}
          oceanHeight={oceanHeight}
          hovered={hovered === node.map.id}
          setHovered={setHovered}
          onEnterMap={onEnterMap}
        />
      ))}
    </>
  );
}

const NO_REVEAL: RevealRequest = { byZoom: false };

/**
 * A map's own pictures in the map view, drawn as the viewer draws them
 * (`MapImageLayers`), each copy (`wrapX`) on its chart paper until loaded. The
 * first time a player enters the map, the paper lies over the pictures instead
 * and fades once they are in, and the map's name shows (`useMapReveal`). A blended
 * map has no paper: then its pictures fade in, together with the colour of its sea.
 */
export function MapPictures({
  node,
  reveal = NO_REVEAL,
}: {
  node: MapTreeNode;
  reveal?: RevealRequest;
}) {
  const { map } = node;
  const leaflet = useMap();
  const { phase, picturesIn } = useMapReveal(map.id, reveal);
  const running = phase === "running";
  const covered = !reveal.byZoom && (running || phase === "waiting");
  const offsets = map.wrapX ? [-map.width, 0, map.width] : [0];
  const blended = isBlended(map);
  const pictureKey = `${map.id}|${offsets.join()}|${map.layers.map((l) => l.id).join()}`;
  const { motion, done, onLoad, onError } = usePictureReveal(
    map.layers.length * offsets.length,
    pictureKey,
    covered,
  );
  useEffect(() => {
    if (done) picturesIn();
  }, [done, picturesIn]);
  const layers = useMemo(() => [...map.layers].sort((a, b) => a.zIndex - b.zIndex), [map.layers]);
  const papers = useRef(new Set<Element>());
  const paperHandlers = useMemo<L.LeafletEventHandlerFnMap>(
    () => ({
      add: (e) => {
        const paper = e.target as L.SVGOverlay;
        // Under the pictures, whatever order Leaflet added them in.
        paper.bringToBack();
        const el = paper.getElement();
        if (el) papers.current.add(el);
      },
    }),
    [],
  );
  // On the elements, as Leaflet sets an overlay's class once. After the papers' own
  // effects, which add them to the map.
  useEffect(() => {
    for (const el of papers.current) {
      el.classList.toggle("is-cover", covered);
      el.classList.toggle("is-lifting", covered && running);
    }
  }, [covered, running]);
  // A blended map has no paper: it rises out of the sea, all its pictures as one.
  useEffect(() => {
    if (!blended || !covered) return;
    const el = leaflet.getContainer();
    const name = running ? "is-map-rising" : "is-map-waiting";
    el.classList.add(name);
    return () => el.classList.remove(name);
  }, [blended, covered, running, leaflet]);
  return (
    <>
      {(blended ? [] : offsets).map((dx) => (
        <SVGOverlay
          key={`paper-${dx}`}
          bounds={boxBounds(map.height, {
            minX: dx,
            minY: 0,
            maxX: dx + map.width,
            maxY: map.height,
          })}
          attributes={{
            viewBox: `0 0 ${map.width} ${map.height}`,
            tabindex: "-1",
            preserveAspectRatio: "none",
            // Leaflet's styles put an <svg> over the pictures, whatever their order.
            style: "z-index: 0",
          }}
          interactive={false}
          pane={CANVAS_IMAGE_PANE}
          eventHandlers={paperHandlers}
        >
          <PaperSheet
            x={0}
            y={0}
            w={map.width}
            h={map.height}
            done={done && !covered}
            // Gone at once after a reveal: eased, it would come back for a moment.
            motion={motion && phase !== "over"}
          />
        </SVGOverlay>
      ))}
      {running &&
        createPortal(
          // The canvas's label already names the map for a screen reader.
          <div className="atlas-reveal-name" aria-hidden="true">
            {map.name}
          </div>,
          leaflet.getContainer(),
        )}
      {offsets.map((dx) =>
        layers.map((l) => (
          <MapPicture
            key={`${l.id} ${dx}`}
            layer={l}
            height={map.height}
            dx={dx}
            onLoad={onLoad}
            onError={onError}
          />
        )),
      )}
    </>
  );
}

/** One layer in the map view: the whole picture, and until it has come in its small copy, if it has one. */
function MapPicture({
  layer,
  height,
  dx,
  onLoad,
  onError,
}: {
  layer: MapLayer;
  height: number;
  dx: number;
  onLoad: (el: PictureElement, id: string, shown?: () => void) => void;
  onError: (el: PictureElement, id: string) => void;
}) {
  const id = `${layer.id} ${dx}`;
  const [wholeIn, wholeShown] = useWholeIn();
  const { copy, picture } = useMemo(
    () => ({
      copy: layer.small ? { height, layers: [{ ...layer, src: layer.small }] } : null,
      picture: { height, layers: [layer] },
    }),
    [height, layer],
  );
  const handlers = useMemo(() => {
    const el = (e: L.LeafletEvent) => (e.target as L.ImageOverlay).getElement();
    return {
      copy: { load: (e) => onLoad(el(e), id) } as L.LeafletEventHandlerFnMap,
      picture: {
        load: (e) => onLoad(el(e), id, copy ? wholeShown : undefined),
        error: (e) => onError(el(e), id),
      } as L.LeafletEventHandlerFnMap,
    };
  }, [onLoad, onError, id, copy, wholeShown]);
  const shared = { dx, pane: CANVAS_IMAGE_PANE, className: PICTURE_START_CLASS };
  return (
    <>
      {copy && !wholeIn && <MapImageLayers {...shared} map={copy} eventHandlers={handlers.copy} />}
      <MapImageLayers {...shared} map={picture} eventHandlers={handlers.picture} />
    </>
  );
}

/** Each child's frame on its parent, as a soft outline with the child's name. */
export function ChildFrames({
  node,
  onEnterMap,
  onFrameHover,
}: { node: MapTreeNode } & FrameHandlers) {
  const [hovered, setHovered] = useHover(onFrameHover);
  const motion = !useReduceMotion();
  const H = node.map.height;
  const order = orderOf(node.children);
  return (
    <>
      {node.children.map((child) => {
        const outline: Point[] | null = childFrame(child);
        if (!outline) return null;
        const id = child.map.id;
        return (
          <Outline
            key={`${id} of ${order}`}
            id={id}
            name={child.map.name}
            positions={outline.map((p) => toLatLng(H, p))}
            idle={FRAME_IDLE}
            hover={FRAME_HOVER}
            hovered={hovered === id}
            setHovered={setHovered}
            onEnterMap={onEnterMap}
            motion={motion}
          />
        );
      })}
    </>
  );
}
