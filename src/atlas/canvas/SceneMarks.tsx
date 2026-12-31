/**
 * The mark on every map one can go into (R-123): a thin outline, and with its name
 * (`PinLayer.tsx`) a small sign. The outline takes the click, the hover and the keyboard, also
 * once it can't be seen, and is a layer of Leaflet's in the current view's pixels. How visible
 * it is follows the map's size (`scene.ts`): `SceneLayer` sets it with `paintMark`, every frame.
 *
 * - The outline goes as the map's picture comes in. A map on the ocean always shows its
 *   picture: it has no outline but on hover, and its sign goes with its name.
 * - The current map and those round it have none: one is in them already.
 * - Feel (P-07): an outline eases into its hover look (`OUTLINE_EASE_MS`) and shows a pressed
 *   look from pointer-down to release. Both looks live in `src/index.css` ("Shared canvas"),
 *   keyed by the classes here: `is-hover`, `is-pressed`, and `atlas-canvas-eased` (the
 *   transitions), which is never set under reduced motion.
 * - Blended maps, into the sea (R-122) or into the land they lie on (R-125): nothing ever draws
 *   an edge round one. Its name shows the hover and the press, and a ring round the name the
 *   keyboard's focus (`onFocused`): `PinLayer` has the name stand for as long as that lasts.
 * - Any other map's name shows for the pointer and the focus as well (`onPointed`), also once the
 *   map is so near that the name has gone.
 * - A name that stands beside its map takes the pointer for its outline (`namePress.ts`).
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type L from "leaflet";
import type { PathOptions } from "leaflet";
import { Polygon, useMap } from "react-leaflet";
import { useReduceMotion } from "@/hooks/use-reduce-motion";
import { isPressKey, nameShape } from "../map/shapeKeys";
import { stackOverAreas } from "../map/stackBySize";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { isBlended, toLatLng } from "./canvasGeometry";
import { usePanToFocus, type PanToFocus } from "./focusPan";
import { apply } from "./matrix";
import { useNamePress } from "./namePress";
import { PIN_LABEL_CLASS } from "./PinLayer";
import { EASED_CLASS } from "./pictureReveal";
import { placeInView, type SceneMap } from "./scene";

/** Hover and press ease (see `src/index.css`). */
export const OUTLINE_EASE_MS = 150;
export const HOVER_CLASS = "is-hover";
export const PRESSED_CLASS = "is-pressed";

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
/** A blended map has no edge: its outline is there for the click and the keyboard, and never shows. */
const BLENDED: PathOptions = {
  ...OCEAN_IDLE,
  className: "atlas-canvas-frame atlas-canvas-frame--blended",
};
const FRAME_IDLE: PathOptions = {
  className: "atlas-canvas-frame atlas-canvas-frame--child",
  color: "#f4ead2",
  weight: 1.25,
  opacity: 0.75,
  fill: true,
  fillColor: "#f4ead2",
  fillOpacity: 0.04,
};
const FRAME_HOVER: PathOptions = {
  ...FRAME_IDLE,
  weight: 2.5,
  opacity: 1,
  fillOpacity: 0.14,
};

/** Room round the middle of a map that takes the focus, so that its name is on screen: x, y. */
const NAME_ROOM: [number, number] = [120, 40];

interface Handlers {
  onEnterMap?: (mapId: string) => void;
  /** `ev`: the pointer coming onto the map; none when it leaves. */
  onFrameHover?: (mapId: string | null, ev?: MouseEvent) => void;
}

/** The outlines on the map, by map id. */
type Marks = MutableRefObject<Map<string, L.Polygon>>;
/** The elements that hold the names, by map id: a map's own, or the pin that carries it. */
type Names = MutableRefObject<Map<string, HTMLElement>>;

/** The blended map that has the keyboard's focus. */
type SetFocused = Dispatch<SetStateAction<string | null>>;

type SetPointed = (id: string, on: boolean) => void;

/** Shows an outline as far as the scene has it; a map the scene doesn't have has none. */
export function paintMark(mark: L.Polygon, at: SceneMap | undefined): void {
  const outline = String(+(at?.outline ?? 0).toFixed(2));
  const path = mark.getElement() as SVGElement | undefined;
  if (path && path.style.getPropertyValue("--outline") !== outline) {
    path.style.setProperty("--outline", outline);
    // An outline that doesn't show has no dark edge to draw either.
    path.classList.toggle("is-unseen", outline === "0");
  }
}

/** Hover state for one view's outlines; tells the caller, and clears on unmount. */
function useHover(onFrameHover: Handlers["onFrameHover"]) {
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

/** The outline's path and the map's name: what the state classes go on. */
function outlineElements(layer: L.Polygon | null, name: HTMLElement | undefined): HTMLElement[] {
  const els = [layer?.getElement(), name?.lastElementChild];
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
  main,
  inner,
  marks,
  names,
  onFocused,
  onPointed,
  panToFocus,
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
  /** It lies right in the current map: it is in the tab order, and a screen reader hears of it. */
  main: boolean;
  /** It lies in another map: its name can have gone, and comes back for the focus as well. */
  inner: boolean;
  marks: Marks;
  names: Names;
  /** Only for a map whose outline doesn't show the focus itself. */
  onFocused?: SetFocused;
  onPointed?: SetPointed;
  panToFocus: PanToFocus;
}) {
  const map = useMap();
  // The Leaflet layer, from its `add` event (no ref: the test mocks of Polygon take none).
  const layer = useRef<L.Polygon | null>(null);
  const [pressed, setPressed] = useState(false);
  /** It has the keyboard's focus, and shows that itself. */
  const [held, setHeld] = useState(false);
  const pointed = hovered || (inner && held && !onFocused);

  // Leaflet sets a path's class once, and a map can come to blend, or no longer, while its
  // outline is there. The element stays: it has its place among the others, and maybe the focus.
  const look = idle.className!;
  useEffect(() => {
    const el = layer.current?.getElement();
    if (!el) return;
    const own = look.split(" ");
    el.classList.add(...own);
    return () => el.classList.remove(...own);
  }, [look]);

  // Hover, press and the ease, as classes on the outline and its label. A pin's label has its
  // own ease, which this one would take the place of.
  useEffect(() => {
    for (const el of outlineElements(layer.current, names.current.get(id))) {
      el.classList.toggle(HOVER_CLASS, el instanceof SVGElement ? hovered : pointed);
      el.classList.toggle(PRESSED_CLASS, pressed);
      el.classList.toggle(EASED_CLASS, motion && !el.classList.contains(PIN_LABEL_CLASS));
    }
  }, [hovered, pointed, pressed, motion, names, id]);
  useEffect(() => {
    if (!pointed || !onPointed) return;
    onPointed(id, true);
    return () => onPointed(id, false);
  }, [pointed, onPointed, id]);
  useEffect(() => {
    const el = layer.current?.getElement();
    if (!el) return;
    const focus = () => setHeld(el.matches(":focus-visible"));
    const blur = () => setHeld(false);
    el.addEventListener("focus", focus);
    el.addEventListener("blur", blur);
    return () => {
      el.removeEventListener("focus", focus);
      el.removeEventListener("blur", blur);
    };
  }, []);
  // The name stays when one goes into its map, and the outline doesn't.
  useEffect(() => {
    const all = names.current;
    return () => {
      all.get(id)?.lastElementChild?.classList.remove(HOVER_CLASS, PRESSED_CLASS);
    };
  }, [names, id]);

  useEffect(() => {
    const all = marks.current;
    if (layer.current) all.set(id, layer.current);
    return () => {
      all.delete(id);
    };
  }, [id, marks]);

  // A map deeper down, or beside the current one, is for the pointer only: the same names
  // twice over in the tab order would be in the way.
  useEffect(() => {
    const el = layer.current?.getElement();
    if (!el) return;
    el.setAttribute("tabindex", main ? "0" : "-1");
    if (main) el.removeAttribute("aria-hidden");
    else el.setAttribute("aria-hidden", "true");
  }, [main]);

  useEffect(() => {
    const el = layer.current?.getElement();
    if (!el || !onFocused) return;
    const focus = () => {
      if (!el.matches(":focus-visible")) return; // a click
      onFocused(id);
      panToFocus(el, () => layer.current!.getBounds().getCenter(), {
        padding: NAME_ROOM,
        animate: motion ? undefined : false,
      });
    };
    const blur = () => onFocused((now) => (now === id ? null : now));
    // It had the focus before it was blended.
    if (document.activeElement === el && el.matches(":focus-visible")) onFocused(id);
    el.addEventListener("focus", focus);
    el.addEventListener("blur", blur);
    return () => {
      el.removeEventListener("focus", focus);
      el.removeEventListener("blur", blur);
    };
  }, [id, motion, onFocused, panToFocus]);
  // An outline that goes sends no blur.
  useEffect(() => () => onFocused?.((now) => (now === id ? null : now)), [id, onFocused]);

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

  return (
    <Polygon
      positions={positions}
      pathOptions={hovered ? hover : idle}
      // A creation option: `pathOptions` (setStyle) never touches the class (`look`, above).
      className={look}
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
    />
  );
}

/** The current map and every map round it. */
function roundAbout(tree: MapTree, view: TreeView): Set<string> {
  const ids = new Set<string>();
  let node = view.kind === "map" ? tree.byId.get(view.mapId) : undefined;
  while (node) {
    ids.add(node.map.id);
    node = node.parentId === null ? undefined : tree.byId.get(node.parentId);
  }
  return ids;
}

/** One map's mark, at its corners in the view's pixels. */
function MapMark({
  tree,
  view,
  viewHeight,
  node,
  onFocused,
  onPointed,
  ...rest
}: {
  tree: MapTree;
  view: TreeView;
  viewHeight: number;
  node: MapTreeNode;
  hovered: boolean;
  setHovered: (id: string | null, ev?: MouseEvent) => void;
  onEnterMap?: (mapId: string) => void;
  motion: boolean;
  marks: Marks;
  names: Names;
  onFocused?: SetFocused;
  onPointed?: SetPointed;
  panToFocus: PanToFocus;
}) {
  const { id, name, width: w, height: h } = node.map;
  const kind = view.kind;
  const at = view.kind === "map" ? view.mapId : null;
  const positions = useMemo(() => {
    const place = placeInView(
      tree,
      at === null ? { kind: "ocean" } : { kind: "map", mapId: at },
      id,
    );
    const corners: [number, number][] = [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ];
    return place ? corners.map((c) => toLatLng(viewHeight, apply(place, c))) : null;
  }, [tree, at, id, w, h, viewHeight]);
  if (!positions) return null;
  const blended = isBlended(node.map);
  const top = node.parentId === null;
  return (
    <Outline
      {...rest}
      id={id}
      name={name}
      positions={positions}
      idle={blended ? BLENDED : top ? OCEAN_IDLE : FRAME_IDLE}
      hover={blended ? BLENDED : top ? OCEAN_HOVER : FRAME_HOVER}
      onFocused={blended ? onFocused : undefined}
      onPointed={top ? undefined : onPointed}
      inner={!top}
      main={kind === "ocean" ? top : node.parentId === at}
    />
  );
}

export function SceneMarks({
  tree,
  view,
  viewHeight,
  maps,
  marks,
  names,
  onFocused,
  onPointed,
  onEnterMap,
  onFrameHover,
}: {
  tree: MapTree;
  view: TreeView;
  viewHeight: number;
  /** From the bottom to the top. */
  maps: MapTreeNode[];
  marks: Marks;
  names: Names;
  onFocused?: SetFocused;
  onPointed?: SetPointed;
} & Handlers) {
  const [hovered, setHovered] = useHover(onFrameHover);
  const motion = !useReduceMotion();
  const panToFocus = usePanToFocus();
  useNamePress(useMap(), names, marks);
  const inside = roundAbout(tree, view);
  const shown = maps.filter((n) => !inside.has(n.map.id));
  // An outline that goes from under the pointer sends no mouseout.
  const gone = hovered !== null && !shown.some((n) => n.map.id === hovered);
  useEffect(() => {
    if (gone) setHovered(null);
  });
  // Leaflet draws outlines in the order they were added: the last map lies on top for a click
  // too. All of them lie under what the caller draws (a route, an editor's handles) but the
  // areas, which would take the clicks of every map in them (R-79).
  const order = shown.map((n) => n.map.id).join(" ");
  const drawnOrder = useRef("");
  useEffect(() => {
    if (drawnOrder.current === order) return;
    drawnOrder.current = order;
    const paths = order.split(" ").map((id) => marks.current.get(id)?.getElement?.());
    stackOverAreas(paths.filter((p) => p instanceof Element));
  }, [order, marks]);
  return (
    <>
      {shown.map((node) => (
        <MapMark
          key={node.map.id}
          tree={tree}
          view={view}
          viewHeight={viewHeight}
          node={node}
          hovered={hovered === node.map.id}
          setHovered={setHovered}
          onEnterMap={onEnterMap}
          motion={motion}
          marks={marks}
          names={names}
          onFocused={onFocused}
          onPointed={onPointed}
          panToFocus={panToFocus}
        />
      ))}
    </>
  );
}
