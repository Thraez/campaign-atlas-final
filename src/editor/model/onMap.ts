/** What is on a map, as one list to search and filter (R-71). */
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import type { Selection } from "../canvas/MapItems";
import { allMaps } from "./commands";
import { corners } from "./rect";
import { routePoints } from "./routePoints";
import { soundName, soundPoints } from "./sound";
import type { Verdicts } from "./verdicts";

export type ItemKind = "pin" | "region" | "route" | "sound" | "map";

export interface MapItem {
  key: string;
  kind: ItemKind;
  name: string;
  /** Its note, if it has one. */
  note?: EditorNote;
  /** Where it is, on the map in view. */
  points: Point[];
  selection: Selection;
  /** Ids of the campaigns whose players don't get it. */
  hiddenFrom: string[];
}

export interface ItemFilter {
  query: string;
  kind: ItemKind | "";
  /** "seen main", "hidden main", or "" for all. */
  sees: string;
  type: string;
  tag: string;
}

export const NO_FILTER: ItemFilter = { query: "", kind: "", sees: "", type: "", tag: "" };

export function itemsOnMap(
  set: SourceSet,
  notes: ReadonlyMap<string, EditorNote>,
  map: MapV2,
  verdictsFor: (campaign: string) => Verdicts,
): MapItem[] {
  const judges = set.atlas.campaigns.map((id) => [id, verdictsFor(id)] as const);
  const hidden = (why: (v: Verdicts) => string | null) =>
    judges.flatMap(([id, v]) => (why(v) === null ? [] : [id]));
  const mapId = map.id;
  const items: MapItem[] = [
    ...(map.pins ?? []).map((p, index): MapItem => {
      const note = notes.get(p.note);
      return {
        key: `pin ${index}`,
        kind: "pin",
        name: p.label ?? note?.title ?? p.note,
        note,
        points: [[p.x, p.y]],
        selection: { kind: "pin", mapId, index },
        hiddenFrom: hidden((v) => v.pin(mapId, index)),
      };
    }),
    ...(map.regions ?? []).map((r): MapItem => ({
      key: `region ${r.id}`,
      kind: "region",
      name: r.name,
      note: r.entityId === undefined ? undefined : notes.get(r.entityId),
      points: r.points,
      selection: { kind: "region", mapId, regionId: r.id },
      hiddenFrom: hidden((v) => v.region(mapId, r.id)),
    })),
    ...(map.routes ?? []).map((r): MapItem => ({
      key: `route ${r.id}`,
      kind: "route",
      name: r.name,
      points: routePoints(map, r),
      selection: { kind: "route", mapId, routeId: r.id },
      hiddenFrom: hidden((v) => v.route(mapId, r.id)),
    })),
    ...(map.sound ?? []).map((s): MapItem => ({
      key: `sound ${s.id}`,
      kind: "sound",
      // One that goes by its area's name stands beside that area here.
      name: (map.regions ?? []).some((r) => r.name === soundName(map, s))
        ? `Sound of ${soundName(map, s)}`
        : soundName(map, s),
      points: soundPoints(map, s),
      selection: { kind: "sound", mapId, soundId: s.id },
      hiddenFrom: hidden((v) => v.sound(mapId, s.id)),
    })),
    ...allMaps(set).flatMap(({ map: m }): MapItem[] =>
      m.parent === mapId && m.frame
        ? [
            {
              key: `map ${m.id}`,
              kind: "map",
              name: m.name,
              points: corners(m.frame),
              selection: { kind: "map", mapId: m.id },
              hiddenFrom: hidden((v) => v.map(m.id)),
            },
          ]
        : [],
    ),
  ];
  return items.sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether something with this name and note, hidden from these campaigns, is asked for. */
export function matches(
  x: Pick<MapItem, "name" | "note" | "hiddenFrom"> & { kind?: ItemKind },
  f: ItemFilter,
): boolean {
  const q = f.query.trim().toLowerCase();
  const names = [x.name, x.note?.title ?? "", ...(x.note?.aliases ?? [])];
  if (q && !names.some((n) => n.toLowerCase().includes(q))) return false;
  if (f.kind && x.kind !== f.kind) return false;
  if (f.type && x.note?.type !== f.type) return false;
  if (f.tag && !x.note?.tags.includes(f.tag)) return false;
  if (!f.sees) return true;
  const hides = x.hiddenFrom.includes(f.sees.slice(f.sees.indexOf(" ") + 1));
  return f.sees.startsWith("hidden ") ? hides : !hides;
}
