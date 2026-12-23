import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { Selection } from "../canvas/MapItems";
import { allMaps, findMap } from "../model/commands";
import type { Target } from "./types";

/** What to select for a finding; null when it isn't on any map. */
export function selectionFor(set: SourceSet, t: Target): Selection | null {
  if (t.kind === "note") {
    for (const { map } of allMaps(set)) {
      const index = (map.pins ?? []).findIndex((p) => p.note === t.note);
      if (index >= 0) return { kind: "pin", mapId: map.id, index };
    }
    return null;
  }
  const map = findMap(set, t.mapId)?.map;
  if (!map) return null;
  if (t.kind === "region" && !map.regions?.some((r) => r.id === t.regionId)) return null;
  if (t.kind === "route" && !map.routes?.some((r) => r.id === t.routeId)) return null;
  return t;
}
