/**
 * What of the DM's view goes to the table (R-123, part 5): only what the version on the table holds.
 * Anything else counts as hidden, known or not, and no reason goes along. Pure.
 */
import { readTableView } from "../../../src/atlas/table/messages";
import type { Blocked, DmView } from "../../../src/editor/table/types";
import { markKey, type Marks } from "./hidSomething";

/** What a build's own `atlas.json` holds. */
export interface TableAtlas {
  ocean: boolean;
  maps: ReadonlySet<string>;
  notes: ReadonlySet<string>;
  /** Pins and areas, by `spotKey`. */
  spots: ReadonlySet<string>;
  /** The notes that have one of them on a map, by `markKey`. */
  marks: ReadonlySet<string>;
}

const spotKey = (map: string | null, note: string | null, by: NonNullable<DmView["by"]>) =>
  JSON.stringify(by.kind === "pin" ? ["pin", map, note, by.x, by.y] : ["area", map, by.id]);

/** A view from the editor, or null when it isn't one. */
export function readDmView(v: unknown): DmView | null {
  const view = readTableView(v);
  const by = view && (v as { by?: unknown }).by;
  if (!view || by === undefined) return null;
  if (by === null) return { ...view, by };
  const { kind, x, y, id } = by as Record<string, unknown>;
  if (kind === "pin" && typeof x === "number" && typeof y === "number") {
    return { ...view, by: { kind, x, y } };
  }
  return kind === "area" && typeof id === "string" ? { ...view, by: { kind, id } } : null;
}

/** Throws when it isn't an atlas: then nothing is known, so nothing is shown. */
export function readTableAtlas(json: string): TableAtlas {
  type Of<T> = Partial<T>[];
  const atlas = JSON.parse(json) as {
    ocean?: unknown;
    maps?: Of<{ id: string; regions: Of<{ id: string; entityId: string }> }>;
    entities?: unknown;
    placements?: Of<{ mapId: string; entityId: string; x: number; y: number }>;
  };
  const ids = (v: unknown): Set<string> => {
    if (!Array.isArray(v)) throw new Error("the atlas has no list where one should be");
    return new Set(
      v.map((x: { id?: unknown } | null) => {
        if (typeof x?.id !== "string") throw new Error("the atlas holds something without an id");
        return x.id;
      }),
    );
  };
  const maps = ids(atlas.maps);
  const spots = new Set(
    atlas.placements!.map(({ mapId = null, entityId = null, x = NaN, y = NaN }) =>
      spotKey(mapId, entityId, { kind: "pin", x, y }),
    ),
  );
  const marks = new Set(
    atlas.placements!.map(({ mapId = null, entityId = null }) => markKey(mapId, entityId)),
  );
  for (const m of atlas.maps!) {
    for (const { id = "", entityId = null } of m.regions ?? []) {
      spots.add(spotKey(m.id!, null, { kind: "area", id }));
      marks.add(markKey(m.id!, entityId));
    }
  }
  return { ocean: !!atlas.ocean, maps, notes: ids(atlas.entities), spots, marks };
}

export interface WhatTableGets {
  /** Null: the table stays where it is. */
  send: DmView | null;
  /** For the DM only. */
  blocked: Blocked | null;
}

/**
 * The pin or area its card belongs to, when players don't have that. Without word of what was picked, as
 * when a pin is let go while its text is open, any it has on the map in view counts.
 */
function hiddenSpot({ map, place, by }: DmView, atlas: TableAtlas, marks: Marks) {
  if (by) return atlas.spots.has(spotKey(map, place, by)) ? null : by.kind;
  const key = markKey(map, place);
  return place === null || atlas.marks.has(key) ? null : (marks.get(key) ?? null);
}

/** `marks`: of the content as it is now, for a pin newer than the version. */
export function whatTableGets(view: DmView, atlas: TableAtlas, marks: Marks): WhatTableGets {
  const { map, place } = view;
  if (map === null ? !atlas.ocean : !atlas.maps.has(map)) {
    return { send: null, blocked: { kind: "map", id: map } };
  }
  // A pin that is hidden is no place for players, also when they have its note.
  const kind = hiddenSpot(view, atlas, marks);
  if (kind) return { send: null, blocked: { kind, id: place } };
  const hidden = place !== null && !atlas.notes.has(place);
  return {
    send: hidden ? { ...view, place: null, by: null } : view,
    blocked: hidden ? { kind: "note", id: place } : null,
  };
}

/** What of the view a table has stays with another version: its ground, and its card if that may. */
export const stillThere = (view: DmView, atlas: TableAtlas, marks: Marks): DmView | null =>
  whatTableGets(
    hiddenSpot(view, atlas, marks) ? { ...view, place: null, by: null } : view,
    atlas,
    marks,
  ).send;
