/** Several new maps in one step, laid out side by side so each can be picked up (R-71). */
import type { MapScale, Point } from "@/atlas/content/schema";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import {
  addMap,
  findMap,
  freeId,
  needMap,
  setFrame,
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
