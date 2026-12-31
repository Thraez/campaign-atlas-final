/**
 * The pins and the names on the canvas (R-123): those of every map in the scene, not only of
 * the current one. They keep their size on screen while the maps grow, so they are elements of
 * our own over the pictures, each at its spot, and `SceneLayer` says where the camera is.
 *
 * - One element holds them all. A pin's place in it is worked out from the ground, for a zoom
 *   and a turn: a pan moves only that one element, and a zoom handoff, which keeps the
 *   ground, writes nothing. With a wheel step or a button they go along in Leaflet's own zoom
 *   transition (`leaflet-zoom-animated`).
 * - While the map moves only the pins one sees go along (`wake`); the rest are taken out of the
 *   drawing, and are back once it has stood still for a moment.
 * - While it zooms, the marks and names of many pins are painted on one canvas, and their
 *   elements stay out of the drawing (`pinSurface.ts`, `pickPainted`). One that has the pointer, the
 *   focus or its story open, or opens a map, stays an element.
 * - No pin hears of the view, the camera or the zoom through React. How visible each is, and
 *   whether its name stands, is written on its element.
 * - A pin comes into the page before it shows, a few at a time while the browser is free, and
 *   leaves it only when the map stands still (`pinsWanted`). So the zoom that brings a map near
 *   does no work for its pins in one go.
 * - Which names stand is worked out ahead for all zooms, in slices (`standingNames`): until
 *   the first answer there are pins and no names, and later the old answer stays until the
 *   new one is there. A name that doesn't stand shows while its pin has the pointer or the focus,
 *   and for as long as its story is open.
 * - The name of a map in another grows with that map and goes once its picture says enough
 *   (`nameLook` in `scene.ts`). From then on it shows only for the pointer or the keyboard: the
 *   map's own name, also where a pin carries it (`pointed`).
 * - A blended map shows the keyboard's focus with its name (`focused`), wherever else the name
 *   would give way or has faded. It is the map's own name also where a pin carries it: that pin,
 *   which goes as one comes near, steps aside meanwhile.
 * - The name of a map, its own or its pin's, that would be cut off at the edge of the screen moves
 *   over until it is whole, once the map stands still (`keepWhole`).
 * - Only the pins of the current map are stops for the Tab key and a screen reader. One that opens
 *   the map it lies in is none while that map's outline is there (`SceneMarks.tsx`): it is one place.
 * - A map can have its name at one side of it instead of over its middle (`nameSide`).
 * - Such a pin has the name of that map too (`carries` in `pins.ts`), and the map draws none.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { useNearestPin } from "../map/nearestPin";
import { pinHtml, pinTitle } from "../map/pinIcon";
import type { Point } from "../content/schema";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import type { Viewport } from "../ocean/zoomHandoff";
import type { LabelSize } from "../pins/labelLayout";
import type { PinSpot } from "../pins/pinName";
import { guessSize, measureLabels, type LabelText } from "../pins/measureLabels";
import { isBlended, nearestInView, shiftOntoScreen, type Box } from "./canvasGeometry";
import { usePanToFocus } from "./focusPan";
import { apply, invert, scaleOf, type Matrix } from "./matrix";
import { pinSeen } from "./names";
import {
  carriedMaps,
  inSlices,
  mapNameKey,
  nameBoxOf,
  nameSpotOf,
  type NameSize,
  MAX_PINS,
  pinHere,
  pinModel,
  pinsKey,
  pinsWanted,
  standingNames,
  textOf,
  whenIdle,
  type PinHere,
  type PinMap,
  type PinSource,
  type ScenePin,
} from "./pins";
import { pinSurface, type PaintedName, type PaintedPin, type PinSurface } from "./pinSurface";
import { EASED_CLASS } from "./pictureReveal";
import { nameLook, type Scene, type SceneMap } from "./scene";

/** A pin with its map: what the caller hears of. */
export type PressedPin = PinSpot;

/** The pins of the atlas and what they do. Keep it the same object while nothing in it changes. */
export interface CanvasPins extends PinSource {
  /** Classes for a pin's look by its note: discovered or not. */
  lookOf?: (entityId: string) => string;
  /** The note whose story is open: its pins stand out, and always have their name. */
  openId?: string | null;
  onOpen: (pin: PressedPin) => void;
  /** A pin that opens a map: `opens` gave it a name. */
  onEnter?: (mapId: string, entityId: string, pin: PressedPin) => void;
  onPeek?: (pin: PressedPin, ev: MouseEvent) => void;
  onPeekLeave?: () => void;
}

/** The camera, as `SceneLayer` has it. */
export interface PinShot {
  scene: Scene;
  /** The ground's pixels to the screen's, from its top left. */
  toScreen: Matrix;
  screen: Viewport;
  /** Where Leaflet has moved its pane to. */
  pane: { x: number; y: number };
  reduceMotion: boolean;
  /** The ground's zoom a zoom transition starts from. */
  from?: number;
  /** The map stands still. */
  rest: boolean;
  /** How far a map's picture is there (`SceneOptions`). */
  loaded?: (mapId: string) => number;
}

export interface PinDriver {
  show(shot: PinShot): void;
}

/** Pins that come into the page in one go, and those that come at once on an empty page. */
const BATCH = 20;
const FIRST = 40;
/** So far beside the screen a pin's mark or name can still reach into it. */
const REACH = 120;
/** The map stands still from this long after its last move: the notches of a wheel are one. */
const STILL_MS = 200;
/** From here on the holding element is so far off that its pins get places nearer to it. */
const FAR_PX = 20000;
/** From this many pins on they are painted while the map zooms. */
const MANY = 12;
/** How long a name takes to come or go, and a pin that comes late: as in `src/index.css`. */
const FADE_MS = 150;
/** A pin that had the pointer or the focus stays an element so long: its name's fade ends first. */
const FADED_MS = 200;
export const PIN_LABEL_CLASS = "atlas-pin-label";
const OPENS_CLASS = "atlas-pin-label__opens";
/** A map's name; its look is in `src/index.css`. */
export const MAP_LABEL_CLASS = "atlas-canvas-label";
const PIN = ".atlas-viewer-pin";
/** What the editor puts after the name of a map players don't see: quieter than the name. */
const NOTE = / \(hidden\)$/;
/** At its least size (`src/index.css`): only to measure it. */
const LEAST_CLASS = "is-least";
const SHIFTED = "is-shifted";
/** Its spot is off the screen: the arrow of a pin's name would point nowhere. */
const APART = "is-apart";
/** Its name is on its way to another shift: only while the map stands still. */
const SHIFTING = "is-shifting";

/** What `keepWhole` wrote on a pin's or name's element. */
const shiftOn = (el: HTMLElement) =>
  el.classList.contains(SHIFTED)
    ? ["--shift-x", "--shift-y"].map((k) => el.style.getPropertyValue(k)).join(" ")
    : "";

interface Placed {
  el: HTMLElement;
  at: Point;
  here?: PinHere;
  /** What was written last. */
  place?: string;
  seen?: string;
  /** It is on screen and visible, or was at the last step: then it goes along with the map. */
  awake?: boolean;
  was?: boolean;
  /** How far its name has moved to be whole on the screen, as written. */
  shift?: string;
  /** It is on the canvas of the painted ones, and its element is not drawn. */
  painted?: boolean;
  mark?: CanvasImageSource;
  /** The picture of its name, how far that is in (0 to 1), and whether it stands. */
  name?: PaintedName | null;
  shown?: number;
  stands?: boolean;
  /** It stays an element until then. */
  keep?: number;
  /** When it came late, to fade in. */
  born?: number;
}
type Register = (key: string, el: HTMLElement | null, at: Point, here?: PinHere) => void;
type Names = MutableRefObject<Map<string, HTMLElement>>;

const PinMark = memo(function PinMark({
  here,
  look,
  open,
  aside,
  register,
}: {
  here: PinHere;
  look: string;
  open: boolean;
  aside: boolean;
  register: Register;
}) {
  const { pin, id } = here;
  const { ent, opens } = pin;
  const ref = useCallback(
    (el: HTMLElement | null) => register(id, el, here.at, here),
    [register, id, here],
  );
  const title = pinTitle({ title: pin.text, type: ent.type }, opens);
  const html = useMemo(
    () => ({
      __html: pinHtml(pin.style, {
        dim: ent.visibility === "rumor",
        opensMap: !!opens,
        ariaLabel: title,
      }),
    }),
    [pin, ent, opens, title],
  );
  return (
    <div
      ref={ref}
      className="atlas-pins__pin leaflet-zoom-animated"
      data-open={open || undefined}
      data-carries={pin.carries}
      data-aside={aside || undefined}
    >
      <div
        className={`leaflet-marker-icon leaflet-interactive atlas-viewer-pin ${look} ${open ? "atlas-viewer-pin--active" : ""}`}
        role="button"
        title={title}
        data-pin={id}
        dangerouslySetInnerHTML={html}
      />
      {(open || pin.style.labelMode !== "never") && (
        <div
          className={`leaflet-tooltip leaflet-tooltip-top ${PIN_LABEL_CLASS} ${PIN_LABEL_CLASS}--${ent.visibility}`}
          aria-hidden="true"
        >
          {pin.text}
          {opens && <span className={OPENS_CLASS}>{textOf(pin).opens}</span>}
        </div>
      )}
    </div>
  );
});

/** The pins of one map (or of its copy) that are in the page, the most important first. */
const PinGroup = memo(function PinGroup({
  map,
  pins,
  lookOf,
  openId,
  focused,
  register,
}: GroupProps) {
  const { mapId, copy } = pins[0];
  return (
    <div role="group" aria-label={map.node.map.name} data-pins={mapId} data-copy={copy}>
      {pins.map((here) => (
        <PinMark
          key={here.id}
          here={here}
          look={lookOf?.(here.pin.p.entityId) ?? ""}
          open={here.pin.p.entityId === openId}
          aside={focused !== null && here.pin.carries === focused}
          register={register}
        />
      ))}
    </div>
  );
}, sameGroup);

type GroupProps = {
  map: PinMap;
  pins: PinHere[];
  lookOf: CanvasPins["lookOf"];
  openId: CanvasPins["openId"];
  focused: string | null;
  register: Register;
};
function sameGroup(a: GroupProps, b: GroupProps): boolean {
  return (
    a.map === b.map &&
    a.lookOf === b.lookOf &&
    a.openId === b.openId &&
    a.focused === b.focused &&
    a.register === b.register &&
    a.pins.length === b.pins.length &&
    a.pins.every((p, i) => p === b.pins[i])
  );
}

/** A press where pins overlap goes to the nearest one. */
function NearestPin() {
  useNearestPin(useMap());
  return null;
}

const MapName = memo(function MapName({
  map,
  motion,
  focused,
  pointed,
  register,
  names,
}: {
  map: PinMap;
  motion: boolean;
  focused: boolean;
  /** Its pin has the name, until that has gone: then this one stands. */
  pointed: boolean;
  register: Register;
  /** None where a pin has the name else. */
  names?: Names;
}) {
  const { id, name } = map.node.map;
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (el) names?.current.set(id, el);
      else names?.current.delete(id);
      register(mapNameKey(id), el, nameSpotOf(map));
    },
    [register, names, id, map],
  );
  const look = [
    MAP_LABEL_CLASS,
    isBlended(map.node.map) && `${MAP_LABEL_CLASS}--blended`,
    map.node.parentId !== null && `${MAP_LABEL_CLASS}--inner`,
  ]
    .filter(Boolean)
    .join(" ");
  const note = NOTE.exec(name)?.[0];
  return (
    // The outline it belongs to says the name to a screen reader.
    <div
      ref={ref}
      className="atlas-pins__name leaflet-zoom-animated"
      data-focused={focused || undefined}
      data-pointed={pointed || undefined}
      data-side={map.node.map.nameSide}
      aria-hidden="true"
    >
      <div className={motion ? `${look} ${EASED_CLASS}` : look}>
        {note ? name.slice(0, -note.length) : name}
        {note && <span className={`${MAP_LABEL_CLASS}__note`}>{note}</span>}
      </div>
    </div>
  );
});

/** Whether the press now ending has moved the map. Leaflet's own check, which its types leave out. */
const moved = (handler: L.Handler | undefined) =>
  !!(handler as (L.Handler & { moved?: () => boolean }) | undefined)?.moved?.();
/** A map's corners on screen. */
const cornersOf = ({ node: { map: m }, screen }: SceneMap): Point[] =>
  [[0, 0], [m.width, 0], [m.width, m.height], [0, m.height]].map((c) => apply(screen, c as Point)); // prettier-ignore
const byId = (scene: Scene) => new Map(scene.maps.map((m) => [m.id, m]));
const sizeKey = (kind: "pin" | "map", t: LabelText, least = false) =>
  `${kind}${least ? "-" : ""}|${t.text}|${t.opens ?? ""}`;
const num = (n: number) => String(+n.toFixed(3));
const toGrown = (n: number) => String(+n.toFixed(2));

export function PinLayer({
  tree,
  pins,
  named,
  names,
  focused,
  pointed,
  failed,
  currentId,
  standIn,
  reduceMotion,
  driver,
}: {
  tree: MapTree;
  pins?: CanvasPins;
  /** The maps with their outline in the page, and their name when no pin has it. */
  named: MapTreeNode[];
  /** Their names' elements, by map id: the maps' own, and the pins that carry one. */
  names: Names;
  /** The blended map that has the keyboard's focus. */
  focused: string | null;
  /** The maps whose outline has the pointer, or the keyboard's focus and shows it itself. */
  pointed: ReadonlySet<string>;
  /** The maps whose picture could not be loaded: they keep their names. */
  failed?: ReadonlySet<string>;
  currentId: string | null;
  /** Without a real map (tests): the maps whose pins are all there. */
  standIn?: string[];
  reduceMotion: boolean;
  driver: Ref<PinDriver>;
}) {
  const map = useMap();
  const panToFocus = usePanToFocus();
  const [root] = useState(() => {
    const el = document.createElement("div");
    el.className = "atlas-pins leaflet-zoom-animated";
    return el;
  });
  useLayoutEffect(() => {
    map.getPane("markerPane")?.appendChild(root);
    return () => root.remove();
  }, [map, root]);
  useLayoutEffect(() => {
    root.classList.toggle("is-still", reduceMotion);
  }, [root, reduceMotion]);

  const { placements, entityById, leads, opens } = pins ?? {};
  const model = useMemo(
    () => pinModel(tree, placements && entityById && { placements, entityById, leads, opens }),
    [tree, placements, entityById, leads, opens],
  );

  /** The pins in the page. */
  const [here, setHere] = useState<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }));
  const hereRef = useRef(here.ids);
  const groups = useMemo(() => {
    const ids = here.ids;
    const out: { key: string; map: PinMap; pins: PinHere[] }[] = [];
    for (const [mapId, m] of model) {
      for (const copy of [0, -1, 1] as const) {
        const list = m.pins.flatMap((pin): PinHere[] => {
          const one = pinHere(m, pin, copy);
          return (standIn ? !copy && standIn.includes(mapId) : ids.has(one.id)) ? [one] : [];
        });
        if (list.length) out.push({ key: `${mapId}@${copy}`, map: m, pins: list });
      }
    }
    return out;
  }, [model, here, standIn]);

  const placed = useRef(new Map<string, Placed>());
  const fresh = useRef(new Set<string>());
  /** The pins that carry a map's name, by that map. */
  const carriers = useRef(new Map<string, Placed>());
  const register = useCallback<Register>(
    (key, el, at, pin) => {
      const carries = pin && !pin.copy && pin.pin.carries;
      if (carries && !el) {
        names.current.delete(carries);
        carriers.current.delete(carries);
      }
      if (el) {
        // The same element can come back for a changed pin or map, with its name where it was.
        const p: Placed = { el, at, here: pin, shift: shiftOn(el) };
        placed.current.set(key, p);
        if (carries) {
          names.current.set(carries, el);
          carriers.current.set(carries, p);
        }
        el.classList.remove("is-painted");
        fresh.current.add(key);
      } else {
        placed.current.delete(key);
        fresh.current.delete(key);
      }
    },
    [names],
  );

  const shot = useRef<PinShot | null>(null);
  /** The zoom and turn the pins have their places for, and the spot these are measured from. */
  const base = useRef<{ m: Matrix; from: Point } | null>(null);
  const starts = useRef<ReadonlyMap<string, number>>(new Map());
  /** The maps with an outline to press. */
  const outlined = named.map((n) => n.map.id).join(" ");
  const current = useRef({ tree, model, currentId, pins, outlined, pointed, focused });
  useLayoutEffect(() => {
    current.current = { tree, model, currentId, pins, outlined, pointed, focused };
  });

  const place = useCallback((p: Placed, by = base.current!) => {
    const { m, from } = by;
    const [x, y] = apply([m[0], m[1], m[2], m[3], 0, 0], [p.at[0] - from[0], p.at[1] - from[1]]);
    const to = `translate3d(${num(x)}px, ${num(y)}px, 0)`;
    if (p.place === to) return;
    p.el.style.transform = p.place = to;
  }, []);

  const seenOf = useCallback((p: Placed, maps: Map<string, SceneMap>, step: boolean): number => {
    if (!p.here) return 1;
    const { pin, mapId, copy } = p.here;
    const m = maps.get(mapId);
    let seen = m?.drawn ? m.picture * pinSeen(pin.rank, m.zoom, m.leave, step) : 0;
    if (copy) seen *= m?.copies ?? 0;
    for (const id of pin.under) seen *= 1 - (maps.get(id)?.covers ?? 0);
    return +num(seen);
  }, []);

  /**
   * Which pins go along. The others are taken out of the drawing, so that a zoom moves the few
   * dozen one sees and not the hundreds there are. Where the map stands still every pin one could
   * reach with the Tab key is there again. Gives those that have just come in.
   */
  const wake = useCallback(
    (all: Iterable<Placed>, s: PinShot, maps: Map<string, SceneMap>): Placed[] => {
      const come: Placed[] = [];
      const { width, height } = s.screen;
      for (const p of all) {
        if (!p.here) continue;
        let on = seenOf(p, maps, s.reduceMotion) > 0;
        if (on && !s.rest) {
          const [x, y] = apply(s.toScreen, p.at);
          on = x > -REACH && x < width + REACH && y > -REACH && y < height + REACH;
        }
        const awake = on || (!s.rest && !!p.was) || p.el.contains(document.activeElement);
        p.was = on;
        if (awake === p.awake) continue;
        p.awake = awake;
        p.el.classList.toggle("is-away", !awake);
        p.el.classList.remove("is-late"); // its fade would run again
        p.seen = undefined; // what it wears is of the last time it was seen
        if (awake) come.push(p);
      }
      return come;
    },
    [seenOf],
  );

  // --- The pins that are painted while the map zooms ---
  const surface = useRef<PinSurface | null>(null);
  const painting = useRef(false);
  const looks = useRef(new Map<string, number>());
  /** How big the names are on screen. */
  const sizes = useRef(new Map<string, LabelSize>());
  const hovered = useRef<Element | null>(null);
  /** When the last picture with a name still coming or going was painted, and what is to follow. */
  const drawn = useRef(0);
  const fades = useRef(0);
  const backs = useRef(0);
  const drawAgain = useRef<((s: PinShot, maps: Map<string, SceneMap>) => void) | null>(null);
  useLayoutEffect(() => {
    surface.current = pinSurface(root);
    return () => {
      window.clearTimeout(fades.current);
      window.clearTimeout(backs.current);
      surface.current?.remove();
      surface.current = null;
    };
  }, [root]);
  const pictureOf = useCallback((p: Placed) => {
    const label = p.el.querySelector<HTMLElement>(`.${PIN_LABEL_CLASS}`);
    const { pin } = p.here!;
    if (!label || !surface.current) return null;
    return surface.current.nameOf(label, pin.text, sizes.current.get(sizeKey("pin", pin)));
  }, []);
  /**
   * Chooses the pins that are painted in this frame (`zooms`: it changes their distances). Gives
   * those that are elements again.
   */
  const pickPainted = useCallback(
    (s: PinShot, stands: number, zooms: boolean): Placed[] => {
      const on = surface.current;
      if (!on || (!painting.current && !zooms)) return [];
      const go = !s.rest && s.from === undefined;
      const now = performance.now();
      const focused = document.activeElement?.closest(".atlas-pins__pin");
      const pointed = hovered.current?.getAttribute("data-pin");
      const { pins: given } = current.current;
      const picked = new Set<Placed>();
      for (const [id, p] of go ? placed.current : []) {
        if (!p.here || !p.awake) continue;
        const { pin } = p.here;
        const named = pin.style.labelMode !== "never"; // it has one
        const stand = named && (starts.current.get(pin.id) ?? Infinity) <= stands;
        const held = p.el === focused || id === pointed || pin.p.entityId === given?.openId;
        if (held) p.keep = now + FADED_MS;
        if (now < (p.keep ?? 0) || pin.opens) continue;
        p.mark ??= on.markOf(pin.style, pin.ent.visibility === "rumor");
        if (!p.painted) {
          p.shown = +(p.seen ? named && p.el.classList.contains("is-named") : stand);
          if (p.shown && p.name === undefined) p.name = pictureOf(p);
        }
        p.stands = stand;
        // A name that is there needs its picture first; one still to come can wait for it.
        if (p.mark && p.name !== null && (p.name || !p.shown)) picked.add(p);
      }
      if (!painting.current) {
        if (picked.size < MANY) picked.clear();
        looks.current.clear();
      }
      painting.current = picked.size > 0;
      const back: Placed[] = [];
      for (const p of placed.current.values()) {
        const paints = picked.has(p);
        // Held only while painted: by the next zoom the screen can have another pixel ratio.
        if (!paints) p.mark = p.name = undefined;
        if (paints === !!p.painted) continue;
        p.painted = paints;
        p.el.classList.toggle("is-painted", paints);
        p.el.classList.toggle("is-back", !paints);
        p.el.classList.remove("is-late"); // painted it goes on from `born`
        if (!paints && p.awake) back.push(p);
      }
      if (back.length) {
        window.clearTimeout(backs.current);
        backs.current = window.setTimeout(() => {
          for (const el of root.querySelectorAll(".is-back")) el.classList.remove("is-back");
        }, FADED_MS);
      }
      if (!painting.current) {
        on.clear();
        window.clearTimeout(fades.current);
        drawn.current = 0;
      }
      return back;
    },
    [root, pictureOf],
  );
  const drawPainted = useCallback(
    (s: PinShot, maps: Map<string, SceneMap>) => {
      window.clearTimeout(fades.current);
      if (!painting.current || !base.current) return;
      const now = performance.now();
      const step = s.reduceMotion ? 1 : (now - (drawn.current || now)) / FADE_MS;
      let fading = false;
      const list: (PaintedPin & { named: boolean; over: number })[] = [];
      for (const p of placed.current.values()) {
        if (!p.painted || !p.here || !p.mark) continue;
        const [x, y] = apply(s.toScreen, p.at);
        const box = p.el.firstElementChild!;
        let look = looks.current.get(box.className);
        if (look === undefined) {
          looks.current.set(box.className, (look = Number(getComputedStyle(box).opacity || 1)));
        }
        const come = p.born === undefined ? 1 : Math.min(1, (now - p.born) / FADE_MS);
        const opacity = seenOf(p, maps, s.reduceMotion) * come;
        const { mark, stands } = p;
        if (stands && p.name === undefined) p.name = pictureOf(p);
        const goal = stands && p.name !== null ? 1 : 0;
        const was = p.shown ?? 0;
        const shown = goal ? Math.min(1, was + (p.name ? step : 0)) : Math.max(0, was - step);
        p.shown = shown;
        fading ||= shown !== goal || come < 1;
        if (!stands && !shown) p.name = undefined;
        const name = shown > 0 ? p.name : null;
        const over = stands ? p.here.pin.priority : y;
        if (opacity > 0)
          list.push({ mark, look, name, shown, x, y, opacity, named: !!stands, over });
      }
      // As their elements lie (`stack`).
      list.sort((a, b) => +a.named - +b.named || a.over - b.over);
      const [x, y] = apply(s.toScreen, base.current.from);
      surface.current?.paint(list, s.screen, { x, y });
      drawn.current = fading ? now : 0;
      // The last ones are in or out before the map counts as still.
      if (fading) fades.current = window.setTimeout(() => drawAgain.current?.(s, maps), 16);
    },
    [seenOf, pictureOf],
  );

  useLayoutEffect(() => {
    drawAgain.current = drawPainted;
  }, [drawPainted]);

  /** How the name of the map a pin carries looks. Not from the scene, which leaves out small maps. */
  const lookOfCarried = useCallback((mapId: string) => {
    const s = shot.current;
    const m = current.current.model.get(mapId);
    if (!s || !m) return { seen: 1, grown: 1 };
    const zoom = s.scene.groundZoom + Math.log2(scaleOf(m.ground));
    return nameLook(current.current.tree, m.node, zoom, s.screen, s.reduceMotion, s.loaded);
  }, []);

  const paint = useCallback(
    (key: string, p: Placed, maps: Map<string, SceneMap>, stands: number, step: boolean) => {
      if (p.painted) return;
      const stand = (starts.current.get(p.here?.pin.id ?? key) ?? Infinity) <= stands;
      if (!p.here) {
        const id = key.slice(mapNameKey("").length);
        const m = maps.get(id);
        const name = num(m?.name ?? 0);
        const sign = num(m?.sign ?? 0);
        const grown = toGrown(m?.grown ?? 1);
        // Of the two names of a map with a pin, this one is what the pin's leaves.
        const pin = carriers.current.get(id);
        const stays = pin?.el.dataset.open ? 1 : lookOfCarried(id).seen;
        const late = num(pin ? 1 - seenOf(pin, maps, step) * stays : 1);
        const now = `${name} ${stand} ${sign} ${grown} ${late}`;
        if (p.seen === now) return;
        p.seen = now;
        // The name of a map in another is there for the pointer also once it has gone.
        p.el.style.setProperty("--able", m && m.node.parentId !== null ? "1" : name);
        p.el.style.setProperty("--late", late);
        p.el.style.setProperty("--name", stand ? name : "0");
        p.el.style.setProperty("--sign", sign);
        p.el.style.setProperty("--grown", grown);
        return;
      }
      const seen = seenOf(p, maps, step);
      const look = p.here.pin.carries && lookOfCarried(p.here.pin.carries);
      const [name, grown] = look ? [num(look.seen), toGrown(look.grown)] : ["", ""];
      const now = `${seen} ${stand} ${name} ${grown}`;
      if (p.seen === now) return;
      p.seen = now;
      if (look) {
        p.el.style.setProperty("--name", name);
        p.el.style.setProperty("--grown", grown);
        // The map under it takes the pointer now, and shows its own name.
        p.el.classList.toggle("is-nameless", look.seen === 0);
      }
      const unseen = seen === 0;
      if (unseen && p.el.contains(document.activeElement)) {
        map.getContainer().focus({ preventScroll: true });
      }
      p.el.style.opacity = String(seen);
      p.el.classList.toggle("is-unseen", unseen);
      p.el.classList.toggle("is-named", stand);
    },
    [map, seenOf, lookOfCarried],
  );

  /** A name lies over the marks beside it; else the pin nearer to one lies over the one behind. */
  const stack = useCallback((p: Placed) => {
    if (!p.here || !base.current) return;
    const { m, from } = base.current;
    const y = Math.round(m[1] * (p.at[0] - from[0]) + m[3] * (p.at[1] - from[1]));
    const named = p.el.classList.contains("is-named");
    const z = String(
      named ? 100000 + p.here.pin.priority : Math.min(90000, Math.max(0, 45000 + y)),
    );
    if (p.el.style.zIndex !== z) p.el.style.zIndex = z;
  }, []);

  /** The sizes of names on screen, `least` at their least. Each is measured once. */
  const measure = useCallback(
    (labels: LabelText[], kind: "pin" | "map", least = false) => {
      const of = (t: LabelText) => sizeKey(kind, t, least);
      const look = kind === "pin" ? PIN_LABEL_CLASS : MAP_LABEL_CLASS;
      const unknown = labels.filter((t) => !sizes.current.has(of(t)));
      const found =
        unknown.length > 0 &&
        measureLabels(
          unknown,
          least ? `${look} ${LEAST_CLASS}` : look,
          OPENS_CLASS,
          map.getContainer(),
        );
      if (found) unknown.forEach((t, i) => sizes.current.set(of(t), found[i]));
      return labels.map((t) => sizes.current.get(of(t)) ?? guessSize(t));
    },
    [map],
  );

  /**
   * The names of maps that the edge of the screen would cut off move over, for as long as the map
   * stands still: a move takes them along as they are. Not onto another name: then it stays cut.
   * That of the map one points at, or that has the focus, comes also from off the screen, onto
   * what one sees of its map, and whatever stands there.
   */
  const keepWhole = useCallback(
    (s: PinShot, maps: Map<string, SceneMap>) => {
      const { pointed, focused } = current.current;
      const names: { p: Placed; box: Box; at: Point; stands: boolean; from?: Point }[] = [];
      for (const [key, p] of placed.current) {
        const mapId = p.here ? null : key.slice(mapNameKey("").length);
        const named = mapId !== null && current.current.model.get(mapId)?.node.map.name;
        const text = p.here ? textOf(p.here.pin) : named ? { text: named } : null;
        const kind = p.here ? "pin" : "map";
        const of = p.here ? !p.here.copy && p.here.pin.carries : mapId;
        const lookedAt = !!of && (pointed.has(of) || of === focused) ? maps.get(of) : undefined;
        // The name a map shows only now, as a pin carries it else, has no size yet.
        if (text && lookedAt && !p.here)
          for (const least of [false, true]) measure([text], kind, least);
        const full = text && sizes.current.get(sizeKey(kind, text));
        const m = mapId === null ? undefined : maps.get(mapId);
        const from = apply(s.toScreen, p.at);
        const at = (lookedAt && nearestInView(from, cornersOf(lookedAt), s.screen)) || from;
        const inner = m ? m.node.parentId !== null : !!p.here?.pin.carries;
        const shows = p.here ? Number(p.el.style.opacity) > 0 : !!m && (inner || !!m.name);
        if (!full || !shows) continue;
        const size: NameSize = { ...full, least: sizes.current.get(sizeKey(kind, text, true)) };
        const grown = inner ? Number(p.el.style.getPropertyValue("--grown")) : 1;
        const box = nameBoxOf(kind, size, !!m?.sign, grown, m?.node.map.nameSide);
        const [x, y] = at;
        const on = { minX: x + box.minX, maxX: x + box.maxX, minY: y + box.minY, maxY: y + box.maxY }; // prettier-ignore
        const gone = inner && p.el.style.getPropertyValue("--name") === "0";
        const stands = p.here
          ? !gone && p.el.classList.contains("is-named")
          : p.el.style.getPropertyValue("--name") !== "0";
        const comes = at[0] !== from[0] || at[1] !== from[1];
        names.push({ p, box: on, at, stands, from: comes ? from : undefined });
      }
      const moved = new Map<Placed, string>();
      const apart = new Set<Placed>();
      for (const n of names) {
        // Other pins' names are painted while the map zooms, right over their pins.
        if (n.p.here && !n.p.here.pin.opens) continue;
        const [dx, up] = shiftOntoScreen(n.box, n.at, s.screen);
        const dy = n.p.here && !n.from ? 0 : up; // a pin's stays over its mark
        if (!dx && !dy && !n.from) continue;
        const { minX, maxX, minY, maxY } = n.box;
        const to = { minX: minX + dx, maxX: maxX + dx, minY: minY + dy, maxY: maxY + dy };
        const lies = ({ box }: (typeof names)[number]) =>
          box.minX < to.maxX && to.minX < box.maxX && box.minY < to.maxY && to.minY < box.maxY;
        if (n.stands && !n.from && names.some((o) => o !== n && o.stands && lies(o))) continue;
        n.box = to;
        if (n.from) apart.add(n.p);
        const [x, y] = n.from ? [n.at[0] - n.from[0], n.at[1] - n.from[1]] : [0, 0];
        moved.set(n.p, `${num(x + dx)}px ${num(y + dy)}px`);
      }
      for (const p of placed.current.values()) {
        const shift = moved.get(p) ?? "";
        p.el.classList.toggle(APART, apart.has(p));
        if ((p.shift ?? "") === shift) continue;
        p.shift = shift;
        p.el.classList.toggle(SHIFTING, !s.reduceMotion);
        p.el.classList.toggle(SHIFTED, shift !== "");
        const [x, y] = shift.split(" ");
        p.el.style.setProperty("--shift-x", x || null);
        p.el.style.setProperty("--shift-y", y || null);
      }
    },
    [measure],
  );

  const attend = useCallback((group: HTMLElement) => {
    const main = group.dataset.pins === current.current.currentId && group.dataset.copy === "0";
    const held = !main && group.contains(document.activeElement);
    if (main) group.removeAttribute("aria-hidden");
    else if (!held) group.setAttribute("aria-hidden", "true");
    const outlines = current.current.outlined.split(" ");
    for (const pin of group.querySelectorAll<HTMLElement>(PIN)) {
      if (held && pin.hasAttribute("tabindex")) continue;
      const within = placed.current.get(pin.dataset.pin!)?.here?.pin.within;
      const twice = !!within && outlines.includes(within) && pin !== document.activeElement;
      pin.tabIndex = main && !twice ? 0 : -1;
      if (twice) pin.setAttribute("aria-hidden", "true");
      else pin.removeAttribute("aria-hidden");
    }
  }, []);
  const groupEls = useCallback(
    () => [...root.querySelectorAll<HTMLElement>(":scope > [data-pins]")],
    [root],
  );

  const paintAll = useCallback(() => {
    const s = shot.current;
    if (!s || !base.current) return;
    const maps = byId(s.scene);
    const stands = Math.min(s.from ?? Infinity, s.scene.groundZoom) + 1e-6;
    for (const [key, p] of placed.current)
      if (!p.here || p.awake || s.rest) paint(key, p, maps, stands, s.reduceMotion);
    if (!s.rest) return;
    for (const p of placed.current.values()) stack(p);
    keepWhole(s, maps);
  }, [paint, stack, keepWhole]);

  // --- Which pins are in the page ---
  const key = useRef("");
  const stopGrowing = useRef<(() => void) | null>(null);
  const grow = useCallback((most: number) => {
    const s = shot.current;
    stopGrowing.current?.();
    stopGrowing.current = null;
    if (!s) return;
    const now = hereRef.current;
    const { model: all, pins: given } = current.current;
    const held = document.activeElement?.closest<HTMLElement>(PIN)?.dataset.pin;
    const first = (h: PinHere) => h.id === held || h.pin.p.entityId === given?.openId;
    const wanted = pinsWanted(all, s.scene, s.toScreen, s.screen, s.rest ? now : undefined, first);
    const ids = new Set(wanted.map((w) => w.id));
    const next = new Set(now);
    // While it moves only what isn't drawn goes, and only to make room.
    const free = [...now].filter(
      (id) => !ids.has(id) && (s.rest || !placed.current.get(id)?.awake),
    );
    const missing = wanted.filter((w) => !now.has(w.id)).slice(0, most);
    const gone = free.slice(0, s.rest ? most : Math.max(0, now.size + missing.length - MAX_PINS));
    const come = missing.slice(0, MAX_PINS - now.size + gone.length);
    if (!gone.length && !come.length) return;
    gone.forEach((id) => next.delete(id));
    come.forEach((w) => next.add(w.id));
    hereRef.current = next;
    setHere({ ids: next });
  }, []);
  const growSoon = useCallback(() => {
    stopGrowing.current ??= whenIdle(() => grow(BATCH));
  }, [grow]);
  // Each batch asks for the next, and so does a story that opens.
  const openId = pins?.openId;
  useEffect(() => {
    if (here.ids.size || model) growSoon();
  }, [here, model, openId, growSoon]);
  useEffect(
    () => () => {
      stopGrowing.current?.();
      stopGrowing.current = null;
    },
    [],
  );

  // --- Which names stand ---
  const worked = useRef("");
  const stopWork = useRef<(() => void) | null>(null);
  const [fonts, setFonts] = useState(() => (document.fonts ? 0 : 1));
  useEffect(() => {
    const set = document.fonts;
    if (!set) return;
    let alive = true;
    const again = () => {
      if (!alive) return;
      sizes.current.clear();
      setFonts((n) => n + 1);
    };
    set.ready.then(again);
    set.addEventListener?.("loadingdone", again);
    return () => {
      alive = false;
      set.removeEventListener?.("loadingdone", again);
    };
  }, []);
  const workNames = useCallback(() => {
    const s = shot.current;
    if (!s || !fonts) return;
    // Rounded: in a turned view it is off by almost nothing, and the names stand as they stood.
    const turn = Math.round((Math.atan2(s.toScreen[1], s.toScreen[0]) * 18000) / Math.PI) / 100;
    const now = `${s.screen.width} ${s.screen.height} ${turn}`;
    if (worked.current === now) return;
    worked.current = now;
    stopWork.current?.();
    const work = standingNames(tree, model, s.screen, turn, measure, failed);
    stopWork.current = inSlices(work, (found) => {
      stopWork.current = null;
      starts.current = found;
      paintAll();
    });
  }, [measure, tree, model, failed, fonts, paintAll]);
  useEffect(() => {
    worked.current = "";
    workNames();
    return () => {
      stopWork.current?.();
      stopWork.current = null;
    };
  }, [workNames]);

  /** A move is going on, or was a moment ago. */
  const still = useRef<number | null>(null);
  /** When the zoom last changed. */
  const zoomed = useRef(-Infinity);
  useEffect(() => () => window.clearTimeout(still.current ?? 0), []);
  const driven = useRef<PinDriver | null>(null);
  useImperativeHandle(
    driver,
    () =>
      (driven.current = {
        show(given) {
          let s = given;
          window.clearTimeout(still.current ?? 0);
          if (still.current !== null || !s.rest) {
            // What a map at rest asks for takes hundreds of pins: not between two notches.
            s = { ...given, rest: false };
            still.current = window.setTimeout(() => {
              still.current = null;
              if (given.rest) driven.current?.show(given);
            }, STILL_MS);
          }
          shot.current = s;
          if (!s.rest) for (const p of placed.current.values()) p.el.classList.remove(SHIFTING);
          const m = s.toScreen;
          const maps = byId(s.scene);
          const b = base.current;
          const come = b ? wake(placed.current.values(), s, maps) : [];
          const stands = Math.min(s.from ?? Infinity, s.scene.groundZoom) + 1e-6;
          const off = b && apply(m, b.from);
          const same = b && [0, 1, 2, 3].every((i) => Math.abs(m[i] - b.m[i]) <= 1e-7 * scaleOf(m));
          const zooms = !!b && !same;
          // Without motion one step is over at once: painted, its pins would only miss the Tab key.
          const now = performance.now();
          const goesOn = !s.reduceMotion || now - zoomed.current < STILL_MS;
          if (zooms) zoomed.current = now;
          const back = pickPainted(s, stands, zooms && goesOn);
          for (const p of back) if (!come.includes(p)) come.push(p);
          if (!same || Math.max(Math.abs(off![0]), Math.abs(off![1])) > FAR_PX) {
            const middle: Point = [s.screen.width / 2, s.screen.height / 2];
            base.current = { m, from: apply(invert(m), middle) };
            if (b && s.from !== undefined && !s.reduceMotion && come.length) {
              // One that comes in with a zoom step starts where the step does.
              for (const p of come) place(p, b);
              void root.offsetWidth;
            }
            for (const p of placed.current.values())
              if (!p.here || ((p.awake || s.rest) && !p.painted)) place(p);
          } else for (const p of come) if (!p.painted) place(p);
          come.forEach(stack);
          const [x, y] = apply(m, base.current!.from);
          const to = `translate3d(${num(x - s.pane.x)}px, ${num(y - s.pane.y)}px, 0)`;
          if (root.style.transform !== to) root.style.transform = to;
          drawPainted(s, maps);
          paintAll();
          const k = pinsKey(s.scene);
          if (k !== key.current || s.rest) {
            key.current = k;
            if (hereRef.current.size === 0) grow(FIRST);
            else growSoon();
          }
          workNames();
        },
      }),
    [root, wake, pickPainted, drawPainted, place, stack, paintAll, grow, growSoon, workNames],
  );

  // What has just come into the page gets its place and look before the browser draws it.
  useLayoutEffect(() => {
    if (!fresh.current.size) return;
    const come = [...fresh.current];
    fresh.current.clear();
    const s = shot.current;
    const touched = new Set(
      come.map((k) => placed.current.get(k)!.el.closest<HTMLElement>("[data-pins]")),
    );
    if (s && base.current) {
      const maps = byId(s.scene);
      const stands = Math.min(s.from ?? Infinity, s.scene.groundZoom) + 1e-6;
      const marks = come.map((k) => placed.current.get(k)!);
      wake(marks, s, maps);
      for (const [i, p] of marks.entries()) {
        const k = come[i];
        place(p);
        paint(k, p, maps, stands, s.reduceMotion);
        stack(p);
        const own = p.here?.pin.carries && mapNameKey(p.here.pin.carries);
        const other = own ? placed.current.get(own) : undefined;
        if (own && other) paint(own, other, maps, stands, s.reduceMotion);
        // One that comes late, where it should be seen already, comes in softly.
        if (p.here && !s.reduceMotion && +p.el.style.opacity > 0) {
          p.el.classList.add("is-late");
          p.born = performance.now();
        }
      }
      if (s.rest) keepWhole(s, maps);
    }
    for (const g of touched) if (g) attend(g);
  });

  // The name of the map one points at comes onto the screen.
  useLayoutEffect(() => {
    const s = shot.current;
    if (s?.rest && base.current) keepWhole(s, byId(s.scene));
  }, [pointed, focused, keepWhole]);

  // Pins that change or go in the middle of a zoom (a filter, another campaign) go from the painting.
  useLayoutEffect(() => {
    const s = shot.current;
    if (!painting.current || !s || !base.current) return;
    const stands = Math.min(s.from ?? Infinity, s.scene.groundZoom) + 1e-6;
    const back = pickPainted(s, stands, false);
    drawPainted(s, byId(s.scene));
    for (const p of back) place(p);
    paintAll();
    back.forEach(stack);
  }, [groups, pins, pickPainted, drawPainted, place, paintAll, stack]);

  // After a handoff the Tab key goes to the pins of the new map. Not in the handoff itself, and
  // not while one of the old ones has the focus. The same when an outline comes or goes.
  useEffect(() => {
    return whenIdle(() => groupEls().forEach(attend));
  }, [currentId, outlined, attend, groupEls]);

  // --- Pointer and keys, as Leaflet's own markers have them ---
  useEffect(() => {
    const pinOf = (e: Event) => {
      const el = (e.target as Element).closest?.<HTMLElement>(PIN);
      const p = el && placed.current.get(el.dataset.pin!)?.here;
      return p ? { el, pin: p.pin } : null;
    };
    const press = (pin: ScenePin) => {
      const { pins: now } = current.current;
      if (pin.opens && now?.onEnter) now.onEnter(pin.p.opensMapId!, pin.p.entityId, pin.p);
      else now?.onOpen(pin.p);
    };
    const click = (e: MouseEvent) => {
      const hit = pinOf(e);
      if (!hit) return;
      // Not the map's, which would take it for a press beside the pin.
      e.stopPropagation();
      // (A screen reader's press has no button going down first, which would end the last drag.)
      if (e.detail !== 0 && (moved(map.dragging) || moved(map.boxZoom))) return;
      if (e.type === "click") press(hit.pin);
    };
    const keydown = (e: KeyboardEvent) => {
      const hit = pinOf(e);
      if (!hit || e.repeat || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      // The pin goes with this view: keep the focus on the map.
      if (hit.pin.opens) map.getContainer().focus({ preventScroll: true });
      press(hit.pin);
    };
    const over = (e: MouseEvent) => {
      const hit = pinOf(e);
      if (!hit || hit.el.contains(e.relatedTarget as Node | null)) return;
      hovered.current = e.type === "mouseover" ? hit.el : null;
      if (e.type === "mouseover") current.current.pins?.onPeek?.(hit.pin.p, e);
      else current.current.pins?.onPeekLeave?.();
    };
    const focus = (e: FocusEvent) => {
      const hit = pinOf(e);
      const s = shot.current;
      const p = hit && placed.current.get(hit.el.dataset.pin!);
      if (!p || !s) return;
      // A click puts the focus on a pin of another map too: then it is there for a screen reader.
      hit.el.closest("[data-pins]")!.removeAttribute("aria-hidden");
      hit.el.removeAttribute("aria-hidden");
      const at = () =>
        map.containerPointToLatLng(L.point(apply((shot.current ?? s).toScreen, p.at)));
      panToFocus(e.target as Element, at, {
        paddingTopLeft: [22, 32],
        paddingBottomRight: [22, 12],
        animate: s.reduceMotion ? false : undefined,
      });
    };
    const blur = (e: FocusEvent) => {
      const group = (e.target as Element).closest<HTMLElement>("[data-pins]");
      if (group) whenIdle(() => attend(group));
    };
    // A press on a painted pin is one on the pin.
    const box = map.getContainer();
    let pressed = false;
    const down = () => {
      const s = shot.current;
      pressed = painting.current && !!s;
      if (!pressed) return;
      const back = pickPainted({ ...s!, rest: true }, 0, false);
      back.forEach((p) => place(p));
      paintAll();
      back.forEach(stack);
    };
    const up = (e: MouseEvent) => {
      if (!pressed) return;
      pressed = false;
      if ((e.target as Element).closest?.(PIN)) return;
      const pin = document.elementFromPoint(e.clientX, e.clientY)?.closest(PIN);
      if (!pin || !root.contains(pin)) return;
      e.stopImmediatePropagation();
      pin.dispatchEvent(new MouseEvent("click", e));
    };
    box.addEventListener("pointerdown", down, true);
    box.addEventListener("click", up, true);
    root.addEventListener("click", click);
    root.addEventListener("dblclick", click);
    root.addEventListener("keydown", keydown);
    root.addEventListener("mouseover", over);
    root.addEventListener("mouseout", over);
    root.addEventListener("focusin", focus);
    root.addEventListener("focusout", blur);
    return () => {
      box.removeEventListener("pointerdown", down, true);
      box.removeEventListener("click", up, true);
      root.removeEventListener("click", click);
      root.removeEventListener("dblclick", click);
      root.removeEventListener("keydown", keydown);
      root.removeEventListener("mouseover", over);
      root.removeEventListener("mouseout", over);
      root.removeEventListener("focusin", focus);
      root.removeEventListener("focusout", blur);
    };
  }, [map, root, attend, pickPainted, place, paintAll, stack, panToFocus]);

  const carried = useMemo(() => carriedMaps(model), [model]);
  return createPortal(
    <>
      {pins && <NearestPin />}
      {groups.map((g) => (
        <PinGroup
          key={g.key}
          map={g.map}
          pins={g.pins}
          lookOf={pins?.lookOf}
          openId={openId}
          focused={focused}
          register={register}
        />
      ))}
      {named.map((n) => {
        const own = !carried.has(n.map.id);
        const late = !own && pointed.has(n.map.id) && focused !== n.map.id;
        const m = own || late || focused === n.map.id ? model.get(n.map.id) : undefined;
        return (
          m && (
            <MapName
              key={n.map.id}
              map={m}
              motion={!reduceMotion}
              focused={focused === n.map.id}
              pointed={late}
              register={register}
              names={own ? names : undefined}
            />
          )
        );
      })}
    </>,
    root,
  );
}
