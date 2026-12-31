/**
 * What of the DM's view goes to the table (R-123, part 5): only what the version on the table holds.
 * Anything else counts as hidden, known or not, and no reason goes along. Pure.
 */
import { readTableView } from "../../../src/atlas/table/messages";
import type { Blocked, DmView } from "../../../src/editor/table/types";

/** What a build's own `atlas.json` holds. */
export interface TableAtlas {
  ocean: boolean;
  maps: ReadonlySet<string>;
  notes: ReadonlySet<string>;
  /** Pins and areas, by `spotKey`. */
  spots: ReadonlySet<string>;
}

/** Of a note, each pin and area it has on any map, by `spotKey`; null for one players don't get. */
export type Marks = ReadonlyMap<string, readonly (string | null)[]>;

export const spotKey = (map: string | null, note: string | null, by: NonNullable<DmView["by"]>) =>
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
    maps?: Of<{ id: string; regions: Of<{ id: string }> }>;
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
  for (const m of atlas.maps!) {
    for (const { id = "" } of m.regions ?? []) {
      spots.add(spotKey(m.id!, null, { kind: "area", id }));
    }
  }
  return { ocean: !!atlas.ocean, maps, notes: ids(atlas.entities), spots };
}

export interface WhatTableGets {
  /** Null: the table stays where it is. */
  send: DmView | null;
  /** For the DM only. */
  blocked: Blocked | null;
}

/**
 * Why its card stays off the table, or null. Without word of what was picked, as when a pin is let go
 * while its text is open, one hidden pin or area of the note is enough, on whatever map.
 */
function noCard({ map, place, by }: DmView, atlas: TableAtlas, marks: Marks): Blocked | null {
  if (by && !atlas.spots.has(spotKey(map, place, by))) {
    const noNote = place !== null && !atlas.notes.has(place);
    return { kind: by.kind, id: place, ...(noNote && { noNote }) };
  }
  if (place === null) return null;
  if (!atlas.notes.has(place)) return { kind: "note", id: place };
  const all = by ? [] : (marks.get(place) ?? []);
  return all.every((m) => m !== null && atlas.spots.has(m)) ? null : { kind: "card", id: place };
}

const bare = (view: DmView): DmView => ({ ...view, place: null, by: null });

/** `marks`: of the content as it is now, for a pin newer than the version. */
export function whatTableGets(view: DmView, atlas: TableAtlas, marks: Marks): WhatTableGets {
  const { map } = view;
  if (map === null ? !atlas.ocean : !atlas.maps.has(map)) {
    return { send: null, blocked: { kind: "map", id: map } };
  }
  const blocked = noCard(view, atlas, marks);
  if (!blocked) return { send: view, blocked };
  // A hidden pin is no place for players, also when they have its note. A note alone is no place at all.
  return { send: blocked.kind === "note" ? bare(view) : null, blocked };
}

/**
 * The view a table has, once the content changed under it: a card nothing was picked for closes when
 * its note has a hidden pin or area now. One that players get, new or moved, leaves it open.
 */
export function afterChange(view: DmView, marks: Marks): DmView {
  const { place, by } = view;
  return place !== null && !by && marks.get(place)?.includes(null) ? bare(view) : view;
}

/** What of the view a table has stays with another version: its ground, and its card if that may. */
export function stillThere(view: DmView, atlas: TableAtlas, marks: Marks): DmView | null {
  const { blocked } = whatTableGets(view, atlas, marks);
  if (!blocked) return view;
  return blocked.kind === "map" ? null : bare(view);
}
