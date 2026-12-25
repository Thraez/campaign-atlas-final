/** The map's grid as players see it (`WrappedWorld.tsx`). */
import { useMemo } from "react";
import { Polyline } from "react-leaflet";
import type { MapDocument } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { gridLines } from "@/atlas/map/geometry";
import { DEFAULT_GRID_COLOR } from "../model/gridColor";

export function GridView({ map }: { map: MapV2 }) {
  const { grid, width, height } = map;
  const lines = useMemo(
    // It reads only the map's size.
    () => (grid ? gridLines({ width, height } as MapDocument, grid) : []),
    [grid, width, height],
  );
  if (!grid || grid.enabled === false) return null;
  return (
    <Polyline
      positions={lines as [number, number][][]}
      interactive={false}
      pathOptions={{ color: grid.color ?? DEFAULT_GRID_COLOR, weight: 1, opacity: 1 }}
    />
  );
}
