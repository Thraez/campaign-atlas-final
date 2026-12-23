/** What on one map a campaign's players get now and didn't before, by name. */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { allMaps } from "./commands";
import type { Verdicts } from "./verdicts";

/** For a change that kept the map's pins in their order. */
export function newlyShown(
  set: SourceSet,
  notes: ReadonlyMap<string, EditorNote>,
  mapId: string,
  before: Verdicts,
  now: Verdicts,
): string[] {
  const maps = allMaps(set).map((m) => m.map);
  const map = maps.find((m) => m.id === mapId);
  if (!map) return [];
  const is = (get: (v: Verdicts) => string | null) => get(before) !== null && get(now) === null;
  return [
    ...(map.pins ?? [])
      .filter((_, i) => is((v) => v.pin(mapId, i)))
      .map((p) => p.label ?? notes.get(p.note)?.title ?? p.note),
    ...maps.filter((m) => m.parent === mapId && is((v) => v.map(m.id))).map((m) => m.name),
    ...(map.routes ?? []).filter((r) => is((v) => v.route(mapId, r.id))).map((r) => r.name),
    ...(map.regions ?? []).filter((r) => is((v) => v.region(mapId, r.id))).map((r) => r.name),
  ];
}
