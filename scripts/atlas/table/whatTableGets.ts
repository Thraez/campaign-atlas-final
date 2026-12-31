/**
 * What of the DM's view goes to the table (R-123, part 5): only what the version on the table holds.
 * Anything else counts as hidden, known or not, and no reason goes along. Pure.
 */
import type { TableView } from "../../../src/atlas/table/messages";
import type { Blocked } from "../../../src/editor/table/types";

/** What a build's own `atlas.json` holds. */
export interface TableAtlas {
  ocean: boolean;
  maps: ReadonlySet<string>;
  notes: ReadonlySet<string>;
}

/** Throws when it isn't an atlas: then nothing is known, so nothing is shown. */
export function readTableAtlas(json: string): TableAtlas {
  const atlas = JSON.parse(json) as { ocean?: unknown; maps?: unknown; entities?: unknown };
  const ids = (v: unknown): Set<string> => {
    if (!Array.isArray(v)) throw new Error("the atlas has no list where one should be");
    return new Set(
      v.map((x: { id?: unknown } | null) => {
        if (typeof x?.id !== "string") throw new Error("the atlas holds something without an id");
        return x.id;
      }),
    );
  };
  return { ocean: !!atlas.ocean, maps: ids(atlas.maps), notes: ids(atlas.entities) };
}

export interface WhatTableGets {
  /** Null: the table stays where it is. */
  send: TableView | null;
  /** For the DM only. */
  blocked: Blocked | null;
}

export function whatTableGets(view: TableView, atlas: TableAtlas): WhatTableGets {
  const { map, center, span, place } = view;
  if (map === null ? !atlas.ocean : !atlas.maps.has(map)) {
    return { send: null, blocked: { kind: "map", id: map } };
  }
  const hidden = place !== null && !atlas.notes.has(place);
  return {
    send: { map, center, span, place: hidden ? null : place },
    blocked: hidden ? { kind: "note", id: place } : null,
  };
}
