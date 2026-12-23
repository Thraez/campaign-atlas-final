/** Edits of routes and areas that need more than one command (R-71). */
import { useMemo } from "react";
import { toast } from "sonner";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { Selection } from "./canvas/MapItems";
import type { RouteEdits } from "./canvas/RouteItem";
import { findMap, newRegionId, newRouteId, type Command } from "./model/commands";
import {
  copyRegion,
  copyRoute,
  insertWaypoint,
  keepingHidden,
  removeWaypoint,
  setWaypoint,
} from "./model/mapEdits";
import type { EditorStore } from "./store";

export interface MapEdits {
  route: (mapId: string) => RouteEdits;
  copyArea: (mapId: string, regionId: string) => void;
  copyRoute: (mapId: string, routeId: string) => void;
}

const routeOf = (set: SourceSet, mapId: string, routeId: string) =>
  findMap(set, mapId)?.map.routes?.find((r) => r.id === routeId);

/** `run` and `select` must stay the same from render to render. */
export function useMapEdits(
  store: EditorStore,
  run: (label: string, c: Command) => boolean,
  select: (s: Selection) => void,
): MapEdits {
  return useMemo(() => {
    const change = (label: string, mapId: string, routeId: string, command: Command) => {
      const before = store.getState();
      if (before.status !== "ready") return;
      if (!run(label, keepingHidden(before.notes, mapId, routeId, command))) return;
      const now = store.getState();
      if (now.status !== "ready") return;
      const [old, route] = [before.set, now.set].map((s) => routeOf(s, mapId, routeId));
      if (route && old?.visibility !== route.visibility) {
        toast(
          `${route.name} stopped at a pin players can't see, and that hid it. It is DM only now, so it stays hidden. You can change that under "Who sees it".`,
          { duration: 10000 },
        );
      }
    };
    return {
      route: (mapId) => ({
        set: (id, i, w) =>
          change(
            Array.isArray(w) ? "Move route point" : "Stop at a pin",
            mapId,
            id,
            setWaypoint(mapId, id, i, w),
          ),
        insert: (id, i, w) =>
          change("Add a route point", mapId, id, insertWaypoint(mapId, id, i, w)),
        remove: (id, i) => change("Remove a route point", mapId, id, removeWaypoint(mapId, id, i)),
      }),
      copyArea: (mapId, regionId) => {
        const now = store.getState();
        if (now.status !== "ready") return;
        const id = newRegionId(now.set);
        if (!run("Copy area", copyRegion(mapId, regionId, id))) return;
        select({ kind: "region", mapId, regionId: id });
        toast("The copy is DM only, and hides what is inside it, until you say who sees it.");
      },
      copyRoute: (mapId, routeId) => {
        const now = store.getState();
        if (now.status !== "ready") return;
        const id = newRouteId(now.set);
        if (!run("Copy route", copyRoute(mapId, routeId, id))) return;
        select({ kind: "route", mapId, routeId: id });
        toast("The copy is DM only until you say who sees it.");
      },
    };
  }, [store, run, select]);
}
