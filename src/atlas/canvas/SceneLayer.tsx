/**
 * Draws the scene (R-123, ADR-0010): `scene.ts` says which maps are on screen, where and how
 * visible; this puts their pictures and marks there and keeps them there while the map moves.
 *
 * - One element holds all pictures (`atlas-scene`, in Leaflet's tile pane). In it each map is
 *   a box at its place on screen, turned by CSS, with its pictures in percentages of it. The
 *   ocean's colours (R-122) lie under them all.
 * - Between two layouts only the one element moves, so all pictures go together: with a wheel
 *   step or a button through Leaflet's own zoom transition, in a pinch or a glide every
 *   frame. When a move ends, or has gone past `LAYOUT_LEVELS`, every box gets its new size,
 *   which draws the pictures sharp again.
 * - The pins and names of all these maps (`PinLayer`), and their areas and routes
 *   (`SceneShapes`), are told the same scene and camera.
 * - Places are measured from the corner of the screen, not in the view's pixels. A zoom
 *   handoff gives the same numbers, so it writes nothing to the page: the same elements stay,
 *   and only the ruler changes.
 * - How visible a map is follows the zoom, frame by frame. React only hears of a map that
 *   comes or goes, or that needs its whole picture. Maps that come in with a wheel step are
 *   added as it starts, so they are loading and moving before it ends.
 *
 * Must come after `CanvasCamera` and `FitMapOnOpen`: on a new view it waits for the camera
 * they set, and draws nothing with the old one.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import L from "leaflet";
import { useMap } from "react-leaflet";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import type { TreeView } from "../ocean/zoomHandoff";
import { CANVAS_IMAGE_PANE, fromLatLng, isBlended } from "./canvasGeometry";
import { placeInView, sceneFor, viewToScreen, WHOLE_AHEAD, worldToView } from "./scene";
import type { Scene, SceneCamera, SceneMap } from "./scene";
import { invert, multiply, scaleOf, type Matrix } from "./matrix";
import { CurrentReveal, type Cover } from "./CurrentReveal";
import { SceneMarks, paintMark } from "./SceneMarks";
import { PinLayer, type CanvasPins, type PinDriver } from "./PinLayer";
import { PaperSheet } from "./PaperSheet";
import { isKnown, PICTURE_FADE_MS } from "./pictureReveal";
import { ScenePicture, SeaPicture } from "./ScenePicture";
import { showGrain } from "./seaGrain";
import { SceneShapes, type RenderMap, type ShapeDriver } from "./SceneShapes";
import type { RevealRequest } from "./useMapReveal";

/** A pinch or glide this many levels from the last layout gets a new one. */
const LAYOUT_LEVELS = 1;
/** A map's areas and routes are in the page from this far below its leave zoom: half a level early. */
const SHAPES_BEFORE = 1.5;
/** Leaflet's zoom transition, which the pictures' visibility keeps pace with. */
const WITH_ZOOM = "opacity 0.25s linear";
const SEA = "~sea";
const COVER = "~cover";
/** On the map: a picture came in the middle of a zoom of Leaflet's (`ease`). */
const COMING = "is-coming";

/** `set` with `id` in it or not: the same one if it was so. */
function withOrWithout(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
  if (set.has(id) === on) return set;
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/** A map in the page. */
interface Cast {
  id: string;
  drawn: boolean;
  marked: boolean;
  /** Its whole picture is there, or asked for. */
  whole: boolean;
  /** It is shown too large for its small copy. */
  near: boolean;
  copies: boolean;
  /** Its areas and routes are there, or nearly. */
  detail: boolean;
}

/** Every map under its parent and over the maps before it: the order they are drawn in. */
function drawOrder(tree: MapTree): Map<string, number> {
  const order = new Map<string, number>();
  const walk = (n: MapTreeNode) => {
    order.set(n.map.id, order.size);
    n.children.forEach(walk);
  };
  tree.roots.forEach(walk);
  return order;
}

const castOf = (m: SceneMap): Cast => ({
  id: m.id,
  drawn: m.drawn,
  marked: m.marked,
  whole: !m.small,
  near: !m.small,
  copies: m.copies > 0,
  detail: m.drawn && m.zoom >= m.leave - SHAPES_BEFORE && (m.detail > 0 || m.zoom < m.leave),
});

/** Both casts together: a map in either is in it, with the most either needs. */
function joined(a: Cast[], b: Cast[]): Cast[] {
  const all = new Map(a.map((c) => [c.id, c]));
  for (const c of b) {
    const o = all.get(c.id);
    all.set(
      c.id,
      o
        ? {
            id: c.id,
            drawn: o.drawn || c.drawn,
            marked: o.marked || c.marked,
            whole: o.whole || c.whole,
            near: o.near || c.near,
            copies: o.copies || c.copies,
            detail: o.detail || c.detail,
          }
        : c,
    );
  }
  return [...all.values()];
}

const keyOf = (cast: Cast[]) =>
  cast
    .map((c) => `${c.id}:${+c.drawn}${+c.marked}${+c.whole}${+c.near}${+c.copies}${+c.detail}`)
    .join(" ");

/** Writes a style only when it changes. */
function setStyle(
  el: HTMLElement,
  name: "width" | "height" | "transform" | "opacity" | "transition",
  value: string,
) {
  if (el.style[name] !== value) el.style[name] = value;
}

const px = (n: number) => `${+n.toFixed(3)}px`;

/**
 * Puts a box of `w` x `h` map pixels where `m` has it, at its size on screen. The browser draws
 * a picture on whole pixels of its box, which moves its far edge by up to one: so the box has a
 * whole size, and a scale of almost nothing makes up the rest.
 */
function putBox(el: HTMLElement, m: Matrix, w: number, h: number) {
  const s = scaleOf(m);
  const [cos, sin] = [m[0] / s, m[1] / s];
  const [bw, bh] = [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
  const [sx, sy] = [(w * s) / bw, (h * s) / bh];
  setStyle(el, "width", px(bw));
  setStyle(el, "height", px(bh));
  const by = [cos * sx, sin * sx, -sin * sy, cos * sy].map((n) => +n.toFixed(9));
  const at = `translate(${px(m[4])}, ${px(m[5])})`;
  const plain = by[0] === 1 && !by[1] && !by[2] && by[3] === 1;
  setStyle(el, "transform", plain ? at : `${at} matrix(${by.join(", ")}, 0, 0)`);
}

const useNow = <T,>(value: T) => {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
};

export function SceneLayer({
  tree,
  view,
  viewKey,
  viewHeight,
  turn,
  reduceMotion,
  reveal,
  pins,
  renderMap,
  onEnterMap,
  onFrameHover,
}: {
  tree: MapTree;
  view: TreeView;
  /** Changes whenever the view (and so the coordinate space) changes. */
  viewKey: string;
  viewHeight: number;
  /** How far the view lies turned on screen, in degrees. */
  turn: number;
  reduceMotion: boolean;
  reveal: RevealRequest;
  /** Keep it the same object while nothing in it changes. */
  pins?: CanvasPins;
  renderMap?: RenderMap;
  onEnterMap?: (mapId: string) => void;
  onFrameHover?: (mapId: string | null, ev?: MouseEvent) => void;
}) {
  const map = useMap();
  // A stand-in for the map (tests) has no camera to follow: everything at the view shows.
  const live = map instanceof L.Map;
  const [root] = useState(() => {
    const el = document.createElement("div");
    el.className = "atlas-scene leaflet-zoom-animated";
    el.setAttribute("aria-hidden", "true");
    return el;
  });
  useLayoutEffect(() => {
    map.getPane(CANVAS_IMAGE_PANE)?.appendChild(root);
    return () => root.remove();
  }, [map, root]);

  const order = useMemo(() => drawOrder(tree), [tree]);
  const [cast, setCast] = useState<{ key: string; maps: Cast[] }>(() => {
    if (live) return { key: "", maps: [] };
    const all = sceneFor(tree, view, { center: [0, 0], zoom: 0, turn }, { width: 0, height: 0 });
    return { key: "stand-in", maps: all.maps.map(castOf) };
  });
  const standIn = useMemo(
    () => (live ? undefined : cast.maps.filter((c) => c.drawn).map((c) => c.id)),
    [live, cast],
  );

  const now = useNow({ tree, view, viewHeight, turn, reduceMotion, order });
  /** The boxes in the page, by map id (and the sea, and the paper over a map). */
  const boxes = useRef(new Map<string, HTMLElement>());
  const marks = useRef(new Map<string, L.Polygon>());
  /** The maps' names in the page, by map id. */
  const names = useRef(new Map<string, HTMLElement>());
  /** The blended map that has the keyboard's focus: its name shows it. */
  const [focused, setFocused] = useState<string | null>(null);
  /** The maps whose outline has the pointer, or the focus: their names show, however near one is. */
  const [pointed, setPointed] = useState<ReadonlySet<string>>(new Set());
  const onPointed = useCallback(
    (id: string, on: boolean) => setPointed((p) => withOrWithout(p, id, on)),
    [],
  );
  /** The maps whose pictures are in the page and there, and since when: the others keep their name. */
  const pictured = useRef(new Map<string, number>());
  /** The pictures this canvas has shown: one that comes back is there at once. */
  const known = useRef(new Set<string>());
  /** How far a map's picture is there: it comes in for a moment, unless it was shown before. */
  const loaded = useCallback(
    (id: string) => {
      const came = pictured.current.get(id);
      if (came !== undefined) return Math.min(1, (performance.now() - came) / PICTURE_FADE_MS);
      const node = boxes.current.has(id) ? undefined : now.current.tree.byId.get(id);
      return node && isKnown(node.map, known.current) ? 1 : 0;
    },
    [now],
  );
  /** Those that have come count as all there: the browser fades the rest. */
  const allThere = useCallback(() => {
    for (const id of pictured.current.keys()) pictured.current.set(id, -Infinity);
  }, []);
  const pinDriver = useRef<PinDriver>(null);
  const shapeDriver = useRef<ShapeDriver>(null);
  /** The camera of the last layout. */
  const base = useRef<SceneCamera | null>(null);
  /** The scene on screen, or the one a zoom transition is on its way to. */
  const shown = useRef<Scene | null>(null);
  /** How visible each map was as the running zoom transition began. */
  const began = useRef(new Map<string, number>());
  /** A new view is rendered, but its camera is not set yet. */
  const waiting = useRef(true);
  /** Maps whose whole picture has been asked for keep it. */
  const wholes = useRef(new Set<string>());

  const camera = useCallback((): SceneCamera => {
    const n = now.current;
    return { center: fromLatLng(n.viewHeight, map.getCenter()), zoom: map.getZoom(), turn: n.turn };
  }, [map, now]);
  const screen = useCallback(() => {
    const { x, y } = map.getSize();
    return { width: x, height: y };
  }, [map]);
  const sceneAt = useCallback(
    (cam: SceneCamera, zoomingIn = false) =>
      sceneFor(now.current.tree, now.current.view, cam, screen(), {
        reduceMotion: now.current.reduceMotion,
        pixelRatio: window.devicePixelRatio || 1,
        ahead: zoomingIn ? WHOLE_AHEAD : 0,
        loaded,
      }),
    [now, screen, loaded],
  );

  const setMaps = useCallback(
    (maps: Cast[]) => {
      for (const m of maps) if (m.drawn && m.whole) wholes.current.add(m.id);
      const at = now.current.order;
      const sorted = maps
        .map((m) => (wholes.current.has(m.id) ? { ...m, whole: true } : m))
        .sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
      const key = keyOf(sorted);
      setCast((c) => (c.key === key ? c : { key, maps: sorted }));
    },
    [now],
  );

  /** Moves the whole scene: from where it was laid out to where `cam` has it. */
  const moveTo = useCallback(
    (cam: SceneCamera) => {
      if (!base.current) return;
      const size = screen();
      const m = multiply(viewToScreen(cam, size), invert(viewToScreen(base.current, size)));
      const pane = L.DomUtil.getPosition(map.getPanes().mapPane) ?? new L.Point(0, 0);
      const s = 2 ** (cam.zoom - base.current.zoom);
      const scale = Math.abs(s - 1) < 1e-9 ? "" : ` scale(${s})`;
      setStyle(
        root,
        "transform",
        `translate3d(${px(m[4] - pane.x)}, ${px(m[5] - pane.y)}, 0)${scale}`,
      );
    },
    [map, root, screen],
  );

  /** How visible each picture and mark is. A box that has only just come fades in from nothing. */
  const paint = useCallback(
    (scene: Scene, withZoom: boolean, fresh?: Set<string>) => {
      const by = new Map(scene.maps.map((m) => [m.id, m]));
      const seen = (id: string) =>
        id === COVER ? 1 : id === SEA ? scene.sea : (by.get(id)?.picture ?? 0);
      const fades = withZoom && !now.current.reduceMotion;
      for (const [id, el] of boxes.current) {
        const to = String(+seen(id).toFixed(4));
        if (fades && fresh?.has(id)) {
          setStyle(el, "transition", "");
          setStyle(el, "opacity", String(began.current.get(id) ?? 0));
          void el.offsetWidth; // so that the browser fades from there
        }
        setStyle(el, "transition", fades ? WITH_ZOOM : "");
        setStyle(el, "opacity", to);
        const copies = el.querySelector<HTMLElement>(":scope > .atlas-scene__copies");
        if (copies) setStyle(copies, "opacity", String(+(by.get(id)?.copies ?? 0).toFixed(4)));
      }
      for (const [id, mark] of marks.current) paintMark(mark, by.get(id));
      showGrain(root, scene.groundZoom, fades ? WITH_ZOOM : "");
    },
    [now, root],
  );

  /** Tells the pins and names where the camera is, or is going (`from`: a zoom transition). */
  const told = useRef<{ cam: SceneCamera; how: { rest: boolean; from?: number } } | null>(null);
  const showPins = useCallback(
    (scene: Scene, cam: SceneCamera, how: { rest: boolean; from?: number }) => {
      told.current = { cam, how };
      const world = worldToView(now.current.tree, now.current.view);
      if (!world) return;
      const size = screen();
      pinDriver.current?.show({
        scene,
        toScreen: multiply(viewToScreen(cam, size), world),
        screen: size,
        pane: L.DomUtil.getPosition(map.getPanes().mapPane) ?? new L.Point(0, 0),
        reduceMotion: now.current.reduceMotion,
        loaded,
        ...how,
      });
    },
    [map, now, screen, loaded],
  );

  /** Gives every box its place and size for the camera of the last layout. */
  const putAll = useCallback(() => {
    const cam = base.current;
    if (!cam) return;
    const { tree: t, view: v } = now.current;
    const toScreen = viewToScreen(cam, screen());
    for (const [key, el] of boxes.current) {
      if (key === SEA) {
        if (!t.ocean?.tint) continue;
        const world = worldToView(t, v);
        if (!world || !shown.current?.ocean) continue;
        const { x, y, width, height } = t.ocean.tint;
        putBox(el, multiply(multiply(toScreen, world), [1, 0, 0, 1, x, y]), width, height);
        continue;
      }
      const id = key === COVER ? (v.kind === "map" ? v.mapId : "") : key;
      const node = t.byId.get(id);
      const place = placeInView(t, v, id);
      if (node && place) putBox(el, multiply(toScreen, place), node.map.width, node.map.height);
    }
  }, [now, screen]);

  const layout = useCallback(() => {
    if (waiting.current) return;
    const cam = camera();
    if (!Number.isFinite(cam.zoom) || !Number.isFinite(cam.center[0])) return;
    const scene = sceneAt(cam);
    base.current = cam;
    shown.current = scene;
    setMaps(scene.maps.map(castOf));
    moveTo(cam);
    putAll();
    paint(scene, false);
    shapeDriver.current?.show(scene);
    showPins(scene, cam, { rest: true });
  }, [camera, sceneAt, setMaps, moveTo, putAll, paint, showPins]);

  useEffect(() => {
    if (!live) return;
    const animating = () => !!(map as unknown as { _animatingZoom?: boolean })._animatingZoom;
    /** A wheel step, a button or a key: Leaflet moves everything to this camera in one go. */
    const onZoomAnim = (e: L.ZoomAnimEvent) => {
      if (waiting.current || !base.current) return;
      allThere();
      const from = camera();
      const to = { ...from, center: fromLatLng(now.current.viewHeight, e.center), zoom: e.zoom };
      const scene = sceneAt(to, to.zoom > from.zoom);
      const before = sceneAt(from);
      began.current = new Map(before.maps.map((m) => [m.id, m.picture]));
      shown.current = scene;
      moveTo(to);
      paint(scene, true);
      shapeDriver.current?.show(scene, now.current.reduceMotion ? undefined : before);
      showPins(scene, to, { rest: false, from: before.groundZoom });
      setMaps(joined(before.maps.map(castOf), scene.maps.map(castOf)));
    };
    /** A frame of a pinch, a glide or a drag. */
    const onMove = () => {
      if (waiting.current || animating() || !base.current) return;
      const cam = camera();
      if (Math.abs(cam.zoom - base.current.zoom) > LAYOUT_LEVELS) return layout();
      const scene = sceneAt(cam, cam.zoom > base.current.zoom);
      const old = shown.current;
      shown.current = scene;
      moveTo(cam);
      paint(scene, false);
      shapeDriver.current?.show(scene);
      showPins(scene, cam, { rest: false });
      setMaps(joined((old ?? scene).maps.map(castOf), scene.maps.map(castOf)));
    };
    const onEnd = () => {
      if (!animating()) layout();
    };
    map.on("zoomanim", onZoomAnim);
    map.on("move", onMove);
    map.on("moveend resize", onEnd);
    return () => {
      map.off("zoomanim", onZoomAnim);
      map.off("move", onMove);
      map.off("moveend resize", onEnd);
    };
  }, [live, map, now, camera, sceneAt, setMaps, moveTo, paint, layout, showPins, allThere]);
  // The elements stay where they are until the new view's camera is set, which the effects of
  // the canvas's other parts do before this component's own.
  useLayoutEffect(() => {
    waiting.current = true;
  }, [viewKey, turn]);
  useEffect(() => {
    waiting.current = false;
    if (!live) return;
    if (!(map as unknown as { _loaded?: boolean })._loaded) return;
    layout();
    // A jump (Back, a link) can bring in maps that aren't in the page. They come before the
    // browser paints, or for one frame there is only sea. A handoff has none.
    queueMicrotask(() => {
      const maps = shown.current?.maps ?? [];
      if (!maps.some((m) => m.drawn && !boxes.current.has(m.id))) return;
      flushSync(() => setMaps(maps.map(castOf)));
    });
  }, [live, map, tree, viewKey, turn, reduceMotion, layout, setMaps]);

  // Boxes that have just come into the page.
  const placed = useRef(new Set<string>());
  const [cover, setCover] = useState<Cover | null>(null);
  useLayoutEffect(() => {
    const fresh = new Set([...boxes.current.keys()].filter((k) => !placed.current.has(k)));
    placed.current = new Set(boxes.current.keys());
    if (!live || waiting.current || !shown.current) return;
    if (fresh.size) putAll();
    const animating = !!(map as unknown as { _animatingZoom?: boolean })._animatingZoom;
    paint(shown.current, animating, fresh);
  }, [live, map, cast, cover, putAll, paint]);
  // Marks are layers of Leaflet's, which are there after the effects of their own.
  useEffect(() => {
    if (!live || !shown.current) return;
    const by = new Map(shown.current.maps.map((m) => [m.id, m]));
    for (const [id, mark] of marks.current) paintMark(mark, by.get(id));
  });

  const box = useCallback((key: string, el: HTMLElement | null) => {
    if (el) boxes.current.set(key, el);
    else boxes.current.delete(key);
  }, []);

  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  /** The maps whose picture could not be loaded. */
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  /**
   * A picture that has come takes the place of its map's name and of the pins under it, as it
   * fades in: a few frames of the pins alone, whether the map moves or not. In Leaflet's own zoom
   * they are told once, and the browser fades them (`is-coming` in `src/index.css`).
   */
  const easing = useRef(0);
  const coming = useRef(0);
  const ease = useCallback(() => {
    easing.current = 0;
    const last = told.current;
    if ((map as unknown as { _animatingZoom?: boolean })._animatingZoom) {
      const { classList } = map.getContainer();
      classList.add(COMING);
      window.clearTimeout(coming.current);
      coming.current = window.setTimeout(() => classList.remove(COMING), PICTURE_FADE_MS + 50);
      allThere();
    }
    const more = [...pictured.current.keys()].some((id) => loaded(id) < 1);
    if (last && !waiting.current) showPins(sceneAt(last.cam), last.cam, last.how);
    if (more) easing.current = requestAnimationFrame(ease);
  }, [map, allThere, loaded, sceneAt, showPins]);
  const easeRef = useRef(ease);
  useEffect(() => {
    easeRef.current = ease;
  }, [ease]);
  useEffect(
    () => () => {
      cancelAnimationFrame(easing.current);
      easing.current = 0;
      window.clearTimeout(coming.current);
    },
    [],
  );
  const onDone = useCallback(
    (
      id: string,
      isDone: boolean,
      { failed = false, back = false }: { failed?: boolean; back?: boolean },
    ) => {
      if (!isDone) pictured.current.delete(id);
      else if (!pictured.current.has(id)) {
        pictured.current.set(id, back || now.current.reduceMotion ? -Infinity : performance.now());
      }
      setDone((d) => withOrWithout(d, id, isDone));
      setFailed((f) => withOrWithout(f, id, failed));
      if (live) easing.current ||= requestAnimationFrame(() => easeRef.current());
    },
    [live, now],
  );

  const currentId = view.kind === "map" ? view.mapId : null;
  const current = currentId === null ? undefined : tree.byId.get(currentId);
  const covering = cover && cover.id === currentId ? cover : null;
  const nodes = cast.maps.flatMap((c) => {
    const node = tree.byId.get(c.id);
    return node ? [{ ...c, node }] : [];
  });
  const tint = tree.ocean?.tint;
  const paper = covering && !covering.over && current && !isBlended(current.map);
  return (
    <>
      {createPortal(
        <>
          {tint && <SeaPicture tint={tint} box={box} boxKey={SEA} />}
          {nodes
            .filter((n) => n.drawn)
            .map((n) => (
              <ScenePicture
                key={n.id}
                node={n.node}
                whole={n.whole}
                near={n.near}
                copies={n.copies}
                // Only a map that would leave a hole has a paper; another comes in over its parent.
                paper={n.node.parentId === null || (n.id === currentId && !reveal.byZoom)}
                tint={!tree.ocean}
                cover={covering?.id === n.id ? covering : null}
                box={box}
                known={known}
                onDone={onDone}
              />
            ))}
          {paper && (
            <div
              ref={(el) => box(COVER, el)}
              className={`atlas-scene__map is-cover${covering.phase === "running" ? " is-lifting" : ""}`}
            >
              <PaperSheet w={current.map.width} h={current.map.height} done={false} motion />
            </div>
          )}
        </>,
        root,
      )}
      {current && (
        <CurrentReveal
          key={viewKey}
          node={current}
          reveal={reveal}
          done={done.has(current.map.id)}
          onCover={setCover}
        />
      )}
      <PinLayer
        tree={tree}
        pins={pins}
        named={nodes.filter((n) => n.marked).map((n) => n.node)}
        names={names}
        focused={focused}
        pointed={pointed}
        failed={failed}
        currentId={currentId}
        standIn={standIn}
        reduceMotion={reduceMotion}
        driver={pinDriver}
      />
      <SceneMarks
        tree={tree}
        view={view}
        viewHeight={viewHeight}
        maps={nodes.filter((n) => n.marked).map((n) => n.node)}
        marks={marks}
        names={names}
        onFocused={setFocused}
        onPointed={onPointed}
        onEnterMap={onEnterMap}
        onFrameHover={onFrameHover}
      />
      <SceneShapes
        tree={tree}
        currentId={currentId}
        viewHeight={viewHeight}
        maps={nodes.filter((n) => n.detail)}
        render={renderMap}
        driver={shapeDriver}
      />
    </>
  );
}
