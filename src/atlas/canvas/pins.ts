/**
 * What `PinLayer` draws (R-123): every pin of the atlas at its place on the ground, which of
 * them should be in the page for a scene, and the names as `names.ts` wants them. Pure: no
 * React, no Leaflet, no page.
 *
 * "The ground" is the ocean's pixels, or without one the outermost map's. It is the same
 * whichever map one is in, so nothing here changes at a zoom handoff.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only. Pins come from the loaded atlas only.
 */
import type { Entity, MapPlacement, NameSide, Point } from "../content/schema";
import type { MapTree, MapTreeNode } from "../ocean/mapTree";
import { leaveZoom, type Viewport } from "../ocean/zoomHandoff";
import { LABEL_RISE_PX, opensLine, type LabelSize } from "../pins/labelLayout";
import type { LabelText } from "../pins/measureLabels";
import { resolvePinStyle, type PinOverride, type PinPreset } from "../pins/presets";
import { pinPriority, rankOf, type Rank } from "../pins/rank";
import type { Box } from "./canvasGeometry";
import { apply, invert, scaleOf, type Matrix } from "./matrix";
import { boxBetween, nameSteps, PIN_BEFORE, type NameSpot } from "./names";
import {
  copiesFrom,
  MARGIN,
  MARKS_BEFORE,
  nameFades,
  nameGrows,
  pictureBox,
  placeInView,
  toParent,
  WHOLE_BEFORE,
  type Scene,
  type SceneMap,
} from "./scene";

/** A pin comes into the page this many levels before it begins to show, and leaves it this many after. */
const COMES_BEFORE = 0.5;
const LEAVES_AFTER = 1.5;
/** The most pins in the page, copies beside a map included. */
export const MAX_PINS = 300;

export interface PinSource {
  placements: readonly MapPlacement[];
  entityById: ReadonlyMap<string, Entity>;
  /** Whether a pin leads to another map: it counts for more (`pinsToMaps`). */
  leads?: (pin: MapPlacement) => boolean;
  /** The name of the map a pin opens; undefined for one that opens none, now. */
  opens?: (mapId: string) => string | undefined;
}

export interface ScenePin {
  /** Its own in the whole atlas. */
  id: string;
  p: MapPlacement;
  ent: Entity;
  style: PinPreset;
  priority: number;
  rank: Rank;
  at: Point;
  /** The maps in its own that lie over it. */
  under: string[];
  text: string;
  /** The name of the map it opens. */
  opens?: string;
  /** It opens this map, and lies in it: the two are one place (R-125, D10). */
  within?: string;
  /** The map whose name isn't drawn, as this pin has its own there: `within`, for one pin of it. */
  carries?: string;
}

export interface PinMap {
  node: MapTreeNode;
  /** Its pixels to the ground's. */
  ground: Matrix;
  /** The most important first. */
  pins: ScenePin[];
  /** The way to its next copy, on a map that wraps. */
  wrap?: Point;
}

export type PinModel = ReadonlyMap<string, PinMap>;

export function pinModel(tree: MapTree, source: PinSource | undefined): PinModel {
  const placed = new Map<string, MapPlacement[]>();
  for (const p of source?.placements ?? []) {
    const list = placed.get(p.mapId);
    if (list) list.push(p);
    else placed.set(p.mapId, [p]);
  }
  const model = new Map<string, PinMap>();
  for (const [mapId, node] of tree.byId) {
    const ground = placeInView(tree, { kind: "ocean" }, mapId);
    if (!ground) continue;
    const inside = node.children.map((c) => ({ map: c.map, to: invert(toParent(c)) }));
    const seen = new Map<string, number>();
    const pins = (placed.get(mapId) ?? []).flatMap((p): ScenePin[] => {
      const ent = source!.entityById.get(p.entityId);
      if (!ent) return [];
      // A note's pins on one map share a placement id.
      const nth = (seen.get(p.id) ?? 0) + 1;
      seen.set(p.id, nth);
      const override = p.pin as PinOverride | undefined;
      const priority = pinPriority(ent.type, override, source!.leads?.(p) ?? false);
      const at: Point = [p.x, p.y];
      const under = inside
        .filter(({ map, to }) => {
          const [x, y] = apply(to, at);
          return x >= 0 && y >= 0 && x <= map.width && y <= map.height;
        })
        .map(({ map }) => map.id);
      const opens = p.opensMapId ? source!.opens?.(p.opensMapId) : undefined;
      return [
        {
          id: nth === 1 ? `${mapId}/${p.id}` : `${mapId}/${p.id}#${nth}`,
          p,
          ent,
          style: resolvePinStyle(ent.type, override),
          priority,
          rank: rankOf(priority),
          at: apply(ground, at),
          under,
          text: p.label || ent.title,
          opens,
          within: opens && under.find((id) => id === p.opensMapId),
        },
      ];
    });
    pins.sort((a, b) => b.priority - a.priority);
    const carried = new Set<string>();
    for (const pin of pins.filter(isNamed)) {
      if (!pin.within || carried.has(pin.within)) continue;
      carried.add((pin.carries = pin.within));
    }
    const w = node.map.width;
    const wrap: Point | undefined = node.map.wrapX ? [ground[0] * w, ground[1] * w] : undefined;
    model.set(mapId, { node, ground, pins, wrap });
  }
  return model;
}

/** Its name can stand on the map, and not only show for the pointer. */
const isNamed = ({ style }: ScenePin) => style.labelMode === "always" || style.labelMode === "auto";

/** The maps whose name a pin carries: with the pin not in the model (not shipped, filtered out) a map has its own. */
export const carriedMaps = (model: PinModel): ReadonlySet<string> =>
  new Set([...model.values()].flatMap((m) => m.pins.flatMap((p) => p.carries ?? [])));

/** A pin in the page: `copy` is -1 or 1 for one beside a map that wraps. */
export interface PinHere {
  id: string;
  mapId: string;
  copy: -1 | 0 | 1;
  /** On the ground. */
  at: Point;
  pin: ScenePin;
}

const heres = new WeakMap<ScenePin, Partial<Record<PinHere["copy"], PinHere>>>();
/** Always the same object for the same pin and copy. */
export function pinHere(map: PinMap, pin: ScenePin, copy: PinHere["copy"]): PinHere {
  const known = heres.get(pin) ?? {};
  heres.set(pin, known);
  return (known[copy] ??= {
    id: copy ? `${pin.id}@${copy}` : pin.id,
    mapId: map.node.map.id,
    copy,
    at:
      copy && map.wrap ? [pin.at[0] + copy * map.wrap[0], pin.at[1] + copy * map.wrap[1]] : pin.at,
    pin,
  });
}

/** Tells apart the scenes that want other pins in the page. */
export function pinsKey(scene: Scene): string {
  return scene.maps
    .filter((m) => m.drawn)
    .map((m) => {
      const ranks = Object.values(PIN_BEFORE).filter((b) => m.zoom - m.leave >= -b - COMES_BEFORE);
      return `${m.id}:${ranks.length}:${m.copies > 0}`;
    })
    .join(" ");
}

/** How much of the screen shows a map itself, and not the maps in it. */
function shareOf(m: SceneMap, vp: Viewport): number {
  const b = pictureBox(m.node);
  const corners = [
    apply(m.screen, [b.minX, b.minY]),
    apply(m.screen, [b.maxX, b.minY]),
    apply(m.screen, [b.maxX, b.maxY]),
    apply(m.screen, [b.minX, b.maxY]),
  ];
  const along = (i: 0 | 1, size: number) => {
    const ends = corners.map((c) => c[i]);
    return Math.max(0, Math.min(size, Math.max(...ends)) - Math.max(0, Math.min(...ends)));
  };
  return along(0, vp.width) * along(1, vp.height) * m.picture * (1 - m.covered);
}

/**
 * The pins that should be in the page for a scene: the map that takes most of the screen
 * first, then by importance. When there are too many, `first` go first (the open story's, the one
 * with the focus), then those on or near the screen.
 * `kept`: those in the page already, which may stay a little longer.
 */
export function pinsWanted(
  model: PinModel,
  scene: Scene,
  toScreen: Matrix,
  vp: Viewport,
  kept?: ReadonlySet<string>,
  first?: (here: PinHere) => boolean,
): PinHere[] {
  const maps = scene.maps
    .filter((m) => m.drawn && model.get(m.id)?.pins.length)
    .map((m) => ({ m, share: shareOf(m, vp) }))
    .sort((a, b) => b.share - a.share);
  const all: PinHere[] = [];
  for (const { m } of maps) {
    const over = m.zoom - m.leave;
    for (const copy of m.copies > 0 ? ([0, -1, 1] as const) : ([0] as const)) {
      const map = model.get(m.id)!;
      for (const pin of map.pins) {
        const here = pinHere(map, pin, copy);
        const room = kept?.has(here.id) ? LEAVES_AFTER : COMES_BEFORE;
        if (over >= -PIN_BEFORE[pin.rank] - room) all.push(here);
      }
    }
  }
  if (all.length <= MAX_PINS) return all;
  const near = ({ at }: PinHere) => {
    const [x, y] = apply(toScreen, at);
    const [mx, my] = [vp.width * MARGIN, vp.height * MARGIN];
    return x > -mx && y > -my && x < vp.width + mx && y < vp.height + my;
  };
  const [now, close, far] = [[] as PinHere[], [] as PinHere[], [] as PinHere[]];
  for (const h of all) (first?.(h) ? now : near(h) ? close : far).push(h);
  return [...now, ...close, ...far].slice(0, MAX_PINS);
}

/**
 * Where a map's name is, on the ground: the middle of the map, or of the side it stands at. The sides
 * are those of the parent, also where the map lies turned on it.
 */
export function nameSpotOf({ ground, node }: PinMap): Point {
  const { width: w, height: h, nameSide } = node.map;
  if (!nameSide) return apply(ground, [w / 2, h / 2]);
  const place = toParent(node);
  const corners = [[0, 0], [w, 0], [w, h], [0, h]].map((c) => apply(place, c as Point)); // prettier-ignore
  const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
  const [x, y] = apply(place, [w / 2, h / 2]);
  const at: Record<NameSide, Point> = {
    above: [x, Math.min(...ys)],
    below: [x, Math.max(...ys)],
    left: [Math.min(...xs), y],
    right: [Math.max(...xs), y],
  };
  return apply(ground, apply(invert(place), at[nameSide]));
}

export const mapNameKey = (mapId: string) => `~map/${mapId}`;

/** Half the air between two names, and the mark of a pin. */
const AIR = 2;
const MARK: Box = { minX: -11 - AIR, minY: -20 - AIR, maxX: 11 + AIR, maxY: AIR };
/** Before any pin's. */
const MAP_PRIORITY = 100;
/** A name as large as it gets, and, for one that grows with its map, at its least. */
export interface NameSize extends LabelSize {
  least?: LabelSize;
}
/** The room a name takes round its spot on screen, with half the air to the next. */
export function nameBoxOf(
  kind: "pin" | "map",
  size: NameSize,
  sign: boolean,
  grown = 1,
  side?: NameSide,
): Box {
  // At the left the sign's room is kept also without the sign, or the name would jump as that goes.
  const room = sign || side === "left";
  const full = beside(boxOf(kind, size, room), side);
  if (!size.least || grown === 1) return full;
  return boxBetween(beside(boxOf(kind, size.least, room), side), full, grown);
}
/** A name that stands at a side of its map only touches its spot there: `data-side` in `src/index.css`. */
function beside(b: Box, side: NameSide | undefined): Box {
  const x = side === "left" ? -b.maxX : side === "right" ? -b.minX : 0;
  const y = side === "above" ? -b.maxY : side === "below" ? -b.minY : 0;
  return { minX: b.minX + x, maxX: b.maxX + x, minY: b.minY + y, maxY: b.maxY + y };
}
function boxOf(kind: "pin" | "map", { width, height }: LabelSize, sign: boolean): Box {
  const w = width / 2 + AIR;
  if (kind === "pin")
    return { minX: -w, minY: -LABEL_RISE_PX - height - AIR, maxX: w, maxY: -LABEL_RISE_PX + AIR };
  const h = height / 2 + AIR;
  // The sign beside it (`src/index.css`) is 1.45em with its gap, about as much as the name is high.
  return { minX: -w, minY: -h, maxX: w + (sign ? height : 0), maxY: h };
}

/** Names measured in one go. */
const BATCH = 25;

/**
 * From which zoom of the ground each name of the atlas stands (`nameStarts`), by a pin's id or
 * `mapNameKey`. In steps of a millisecond or so, for `inSlices`. `measure`: `least`
 * asks for the names' least size. `failed`: the maps whose picture could not be loaded. They keep
 * their names, and the pins under them, for longer.
 */
export function* standingNames(
  tree: MapTree,
  model: PinModel,
  vp: Viewport,
  turn: number,
  measure: (labels: LabelText[], kind: "pin" | "map", least?: boolean) => LabelSize[],
  failed?: ReadonlySet<string>,
): Generator<void, Map<string, number>, void> {
  const spots: NameSpot[] = [];
  const zooms = new Map<string, { leave: number; up: number }>();
  for (const [id, { node, ground }] of model) {
    // `up`: from a map's own zoom to the ground's.
    zooms.set(id, { leave: leaveZoom(tree, node, vp), up: Math.log2(scaleOf(ground)) });
  }
  yield;
  /** How the name of a map in another grows, in the ground's zooms. */
  const growing = (mapId: string, kind: "pin" | "map", size: NameSize): NameSpot["grows"] => {
    const own = nameGrows(tree.byId.get(mapId)!, vp);
    if (!own || !size.least) return undefined;
    const { up } = zooms.get(mapId)!;
    const least = nameBoxOf(kind, size, kind === "map", 0);
    return { least, from: own[0] - up, to: own[1] - up };
  };
  const goneBy = (mapId: string) =>
    nameFades(tree, tree.byId.get(mapId)!, vp, !failed?.has(mapId))[1] - zooms.get(mapId)!.up;
  const carried = carriedMaps(model);
  const depthOf = (node: MapTreeNode | undefined): number =>
    node?.parentId == null ? 0 : 1 + depthOf(tree.byId.get(node.parentId));
  for (const [mapId, map] of model) {
    const { node, pins, wrap } = map;
    const { leave, up } = zooms.get(mapId)!;
    const depth = depthOf(node);
    if (!carried.has(mapId)) {
      const text = [{ text: node.map.name }];
      const size: NameSize = { ...measure(text, "map")[0] };
      if (node.parentId !== null) size.least = measure(text, "map", true)[0];
      const parent = node.parentId === null ? undefined : zooms.get(node.parentId);
      spots.push({
        key: mapNameKey(mapId),
        mapId,
        depth,
        at: nameSpotOf(map),
        box: nameBoxOf("map", size, true, 1, node.map.nameSide),
        grows: growing(mapId, "map", size),
        priority: MAP_PRIORITY,
        mode: "always",
        from: parent ? parent.leave - MARKS_BEFORE - parent.up : -Infinity,
        to: goneBy(mapId),
      });
    }
    yield;
    const copies = wrap && { wrap, wrapFrom: copiesFrom(tree, node, vp) - up };
    const named = pins.filter(isNamed);
    for (let i = 0; i < named.length; i += BATCH) {
      const some = named.slice(i, i + BATCH);
      const sizes: NameSize[] = measure(some.map(textOf), "pin");
      const growers = [...some.keys()].filter((n) => some[n].carries);
      const least = growers.length
        ? measure(
            growers.map((n) => textOf(some[n])),
            "pin",
            true,
          )
        : [];
      growers.forEach((n, i) => (sizes[n] = { ...sizes[n], least: least[i] }));
      some.forEach((pin, n) => {
        // Under a map without a picture they go as its name does.
        const covered = pin.under.map((id) => {
          const under = tree.byId.get(id)!;
          const bare = !!failed?.has(id) || !under.map.layers.length;
          const { leave, up } = zooms.get(id)!;
          return (bare ? nameFades(tree, under, vp, false)[1] : leave - WHOLE_BEFORE) - up;
        });
        spots.push({
          key: pin.id,
          mapId,
          depth,
          at: pin.at,
          box: nameBoxOf("pin", sizes[n], false),
          grows: pin.carries ? growing(pin.carries, "pin", sizes[n]) : undefined,
          mark: MARK,
          // The name of a map is never lost to that of a place in the same land.
          priority: pin.carries ? MAP_PRIORITY : pin.priority,
          mode: pin.carries ? "always" : pin.style.labelMode,
          from: leave - PIN_BEFORE[pin.rank] - up,
          to: Math.min(pin.carries ? goneBy(pin.carries) : Infinity, ...covered),
          ...copies,
        });
      });
      yield;
    }
  }
  return yield* nameSteps(spots, turn);
}

export const textOf = (pin: ScenePin): LabelText => ({
  text: pin.text,
  opens: pin.opens && opensLine(pin.text, pin.opens),
});

/** The longest one slice of background work may hold up the page. */
const SLICE_MS = 6;

/** Runs `steps` in the page's free time, a slice at a time, then hands over the result. Returns how to stop it. */
export function inSlices<T>(steps: Generator<void, T, void>, done: (result: T) => void) {
  let stop = whenIdle(function go(left) {
    const end = performance.now() + Math.min(SLICE_MS, Math.max(1, left));
    let r = steps.next();
    while (!r.done && performance.now() < end) r = steps.next();
    if (r.done) done(r.value);
    else stop = whenIdle(go);
  });
  return () => stop();
}

/** Calls back when the browser has nothing to do, with the ms it has left; soon in any case. */
export function whenIdle(fn: (left: number) => void): () => void {
  if (typeof requestIdleCallback !== "function") {
    const timer = setTimeout(() => fn(SLICE_MS), 0);
    return () => clearTimeout(timer);
  }
  const id = requestIdleCallback((d) => fn(d.didTimeout ? SLICE_MS : d.timeRemaining()), {
    timeout: 100,
  });
  return () => cancelIdleCallback(id);
}
