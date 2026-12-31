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

const hasSpot = ({ map, place, by }: DmView, atlas: TableAtlas) =>
  by === null || atlas.spots.has(spotKey(map, place, by));

export function whatTableGets(view: DmView, atlas: TableAtlas): WhatTableGets {
  const { map, place, by } = view;
  if (map === null ? !atlas.ocean : !atlas.maps.has(map)) {
    return { send: null, blocked: { kind: "map", id: map } };
  }
  // A pin that is hidden is no place for players, also when they have its note.
  if (by && !hasSpot(view, atlas)) return { send: null, blocked: { kind: by.kind, id: place } };
  const hidden = place !== null && !atlas.notes.has(place);
  return {
    send: hidden ? { ...view, place: null, by: null } : view,
    blocked: hidden ? { kind: "note", id: place } : null,
  };
}

/** What of the view a table has stays with another version: its ground, and its card if that may. */
export const stillThere = (view: DmView, atlas: TableAtlas): DmView | null =>
  whatTableGets(hasSpot(view, atlas) ? view : { ...view, place: null, by: null }, atlas).send;
