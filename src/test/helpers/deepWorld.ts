/**
 * An invented world four levels deep (R-123). `isle` lies turned on the ocean, `town` turned in it,
 * `inn` is a floor plan in the town and `cellar` lies in the inn.
 */
import { buildMapTree } from "@/atlas/ocean/mapTree";
import type { MapDocument } from "@/atlas/content/schema";
import { makeLayer, makeMap, makeProject } from "./makeProject";

export const deepWorldMap = (
  id: string,
  width: number,
  height: number,
  over: Partial<MapDocument> = {},
) =>
  makeMap({
    id,
    name: id,
    width,
    height,
    layers: [makeLayer({ id, src: `${id}.webp`, small: `${id}.small.webp`, width, height })],
    ...over,
  });
/** The same world; `blended` says which maps blend into what they lie on. */
export const deepTreeWith = (...blended: string[]) =>
  buildMapTree({
    ...makeProject({
      maps: maps.map((m) =>
        blended.includes(m.id)
          ? { ...m, layers: m.layers.map((l) => ({ ...l, blended: true })) }
          : m,
      ),
    }),
    ocean,
  });
const maps = [
  deepWorldMap("isle", 4000, 3000),
  deepWorldMap("reef", 1000, 1000),
  deepWorldMap("town", 3000, 2001, {
    parent: "isle",
    frame: { x: 1500, y: 1100, width: 300, height: 200, rotation: 25 },
  }),
  deepWorldMap("port", 1500, 1000, {
    parent: "isle",
    frame: { x: 1900, y: 1100, width: 300, height: 200, rotation: 0 },
  }),
  deepWorldMap("inn", 900, 1400, {
    parent: "town",
    frame: { x: 1400, y: 900, width: 90, height: 140, rotation: -10 },
  }),
  deepWorldMap("cellar", 800, 800, {
    parent: "inn",
    frame: { x: 400, y: 600, width: 80, height: 80, rotation: 0 },
  }),
];
const ocean = {
  width: 10000,
  height: 6000,
  sea: "default" as const,
  onOcean: [
    { map: "isle", x: 1000, y: 1000, scale: 1, rotation: 15 },
    { map: "reef", x: 7000, y: 2000, scale: 1, rotation: 0 },
  ],
};
export const deepTree = deepTreeWith();
