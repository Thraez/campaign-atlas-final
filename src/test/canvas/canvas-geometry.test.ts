// R-31: the canvas's pure helpers: sea style lookup and ocean geometry.
import { describe, expect, it } from "vitest";
import { seaStyle, seaStyleName } from "@/atlas/canvas/seaStyle";
import {
  boxBounds,
  boxOf,
  fromLatLng,
  placementCorners,
  toLatLng,
} from "@/atlas/canvas/canvasGeometry";
import { apply } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import { mapToOcean, type MapTree, type MapTreeNode } from "@/atlas/ocean/mapTree";
import type { MapDocument, OceanPlacement } from "@/atlas/content/schema";

describe("sea style", () => {
  it.each([
    ["default", "default"],
    [undefined, "default"],
    ["stormy", "default"],
    ["__proto__", "default"],
    ["constructor", "default"],
    ["toString", "default"],
    [42, "default"],
    ['x" onload="y', "default"],
  ])("%s → %s", (sea, name) => {
    expect(seaStyleName(sea)).toBe(name);
    expect(seaStyle(sea)).toEqual({});
  });
});

const MAP = {
  id: "m",
  name: "M",
  width: 600,
  height: 400,
  layers: [
    { id: "top", src: "atlas/b.png", x: 0, y: 0, width: 600, height: 400, zIndex: 2, opacity: 0.5 },
    { id: "base", src: "atlas/a.png", x: 10, y: 20, width: 300, height: 200, zIndex: 1 },
  ],
} as unknown as MapDocument;

describe("ocean geometry", () => {
  const place: OceanPlacement = { map: "m", x: 200, y: 300, scale: 2, rotation: 15 };

  it("corners are mapToOcean's, clockwise from top-left", () => {
    const corners = placementCorners(place, MAP);
    const want = [
      [0, 0],
      [600, 0],
      [600, 400],
      [0, 400],
    ].map((p) => mapToOcean(place, MAP, p as [number, number]));
    expect(corners).toEqual(want);
  });

  it("the scene puts a turned map and its pictures where mapToOcean does", () => {
    const node = {
      map: MAP,
      parentId: null,
      placement: place,
      children: [],
    } as unknown as MapTreeNode;
    const tree = { ocean: {}, roots: [node], byId: new Map([["m", node]]) } as unknown as MapTree;
    const m = placeInView(tree, { kind: "ocean" }, "m")!;
    // The corners of the map, and of a picture that doesn't cover it.
    for (const p of [
      [0, 0],
      [600, 0],
      [0, 400],
      [600, 400],
      [10, 20],
      [310, 220],
    ] as [number, number][]) {
      const [x, y] = apply(m, p);
      const [wantX, wantY] = mapToOcean(place, MAP, p);
      expect(x).toBeCloseTo(wantX, 6);
      expect(y).toBeCloseTo(wantY, 6);
    }
  });

  it("lat/lng round-trips and boxes become Leaflet bounds", () => {
    expect(fromLatLng(2000, { lat: 1700, lng: 50 })).toEqual([50, 300]);
    expect(toLatLng(2000, [50, 300])).toEqual([1700, 50]);
    expect(boxBounds(2000, { minX: 10, minY: 20, maxX: 110, maxY: 220 })).toEqual([
      [1780, 10],
      [1980, 110],
    ]);
  });
});
