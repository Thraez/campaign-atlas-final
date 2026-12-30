/** Several new maps in one step, laid out side by side so each can be picked up (R-71). */
import type { MapScale, Point } from "@/atlas/content/schema";
import type { FrameV2, MapV2, PinV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import {
  addMap,
  CommandError,
  defaultFrame,
  findMap,
  freeId,
  needMap,
  setFrame,
  setPinOpens,
  setPlacement,
  type Command,
  type NewMap,
} from "./commands";

export interface NewMapImage {
  id: string;
  name: string;
  image: NewMap["image"];
  scale: MapScale;
}

/** Ids for new maps, none taken and no two the same. */
export function newMapIds(set: SourceSet, names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const id = freeId(name, (x) => taken.has(x) || findMap(set, x) !== undefined, "map");
    taken.add(id);
    return id;
  });
}

/** How much of what they go on a group of new maps may cover, along each side. */
const SPREAD = 0.6;
/** How much of its cell a map fills. */
const FILL = 0.85;

/** Cells in rows round `at`, all inside `on`. */
function cells(on: { width: number; height: number }, at: Point, n: number) {
  const across = Math.ceil(Math.sqrt(n));
  const down = Math.ceil(n / across);
  const [w, h] = [on.width * SPREAD, on.height * SPREAD];
  const from = (c: number, size: number, all: number) =>
    Math.min(Math.max(c - size / 2, 0), all - size);
  const [x0, y0] = [from(at[0], w, on.width), from(at[1], h, on.height)];
  return Array.from({ length: n }, (_, i) => ({
    x: x0 + ((i % across) + 0.5) * (w / across),
    y: y0 + (Math.floor(i / across) + 0.5) * (h / down),
    width: w / across,
    height: h / down,
  }));
}

export const addMaps =
  (maps: readonly NewMapImage[], where: NewMap["where"]): Command =>
  (set) => {
    if (maps.length === 1) return addMap({ ...maps[0], where })(set);
    const on = where.kind === "inside" ? needMap(set, where.parent).map : set.atlas.ocean;
    const spots = cells(on, where.at ?? [on.width / 2, on.height / 2], maps.length);
    return maps.reduce((s, m, i) => {
      // The first makes the new world, the rest go in it.
      const there =
        where.kind === "ocean" && i > 0
          ? { kind: "ocean" as const, world: { id: where.world.id } }
          : where;
      const next = addMap({ ...m, where: there })(s);
      const spot = spots[i];
      const k = FILL * Math.min(spot.width / m.image.width, spot.height / m.image.height);
      const scale = where.kind === "ocean" ? Math.min(1, k) : k;
      const [width, height] = [m.image.width * scale, m.image.height * scale];
      const at = { x: spot.x - width / 2, y: spot.y - height / 2, rotation: 0 };
      return where.kind === "inside"
        ? setFrame(m.id, { ...at, width, height })(next)
        : setPlacement({ ...at, map: m.id, scale })(next);
    }, set);
  };

/** A pin that a new map starts from, and the pins of its map at that moment. */
export interface PinPlace {
  pin: PinV2;
  was: readonly PinV2[];
}

/** The shorter side of a place's map on the map round it: zoomed in all the way, it fills the screen. */
const PLACE_SIDE = 90;

/** The frame a map of the place at `at` starts with: `PLACE_SIDE`, but at most a third of the parent. */
export function placeFrame(
  child: { width: number; height: number },
  parent: { width: number; height: number },
  at: Point,
): FrameV2 {
  const third = defaultFrame(child, parent, at);
  const k = Math.min(1, PLACE_SIDE / Math.min(third.width, third.height));
  const [width, height] = [third.width * k, third.height * k];
  return { ...third, x: at[0] - width / 2, y: at[1] - height / 2, width, height };
}

/**
 * Where a pin is now. It has no id, and since `was` it may have been moved or named, or another
 * deleted before it: the pin itself, or else the only one of its note that has changed. With two
 * of them missing nothing says which this one became.
 */
function pinNow(map: MapV2, pin: PinV2, was: readonly PinV2[]): number {
  const pins = map.pins ?? [];
  const same = pins.indexOf(pin);
  if (same >= 0) return same;
  const missing = was.filter((p) => p.note === pin.note && !pins.includes(p));
  const changed = pins.flatMap((p, i) => (p.note === pin.note && !was.includes(p) ? [i] : []));
  return missing.length === 1 && changed.length === 1 ? changed[0] : -1;
}

/**
 * A new map of the place a pin marks: it lies at the pin, and the pin opens it. `was`: the pins of
 * that map when this was asked, as the DM fills in a panel and the picture takes a while to upload.
 */
export const addMapAtPin =
  (map: NewMapImage, parentId: string, { pin, was }: PinPlace): Command =>
  (set) => {
    const { map: parent } = needMap(set, parentId);
    const index = pinNow(parent, pin, was);
    if (index < 0) throw new CommandError("The pin is gone, so no map was added.");
    const { x, y, opensMap } = parent.pins![index];
    if (opensMap !== undefined) throw new CommandError("The pin opens another map now.");
    const added = addMap({ ...map, where: { kind: "inside", parent: parentId, at: [x, y] } })(set);
    const placed = setFrame(map.id, placeFrame(map.image, parent, [x, y]))(added);
    return setPinOpens(parentId, index, map.id)(placed);
  };
