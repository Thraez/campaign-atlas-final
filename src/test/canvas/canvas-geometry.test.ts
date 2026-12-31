// R-31: the canvas's pure helpers: sea style lookup and ocean geometry.
import { describe, expect, it } from "vitest";
import { seaStyle, seaStyleName } from "@/atlas/canvas/seaStyle";
import {
  boxBounds,
  boxOf,
  fromLatLng,
  placementCorners,
  nearestInView,
  shiftOntoScreen,
  softEdgeStyle,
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

describe("a soft edge", () => {
  it("is a mask over both ways, clear at the edge and whole in the middle", () => {
    const having = (over: object) => ({ ...MAP, layers: [{ ...MAP.layers[0], ...over }] });
    expect(softEdgeStyle(having({}))).toBeUndefined();
    const softEdge = { x: [0.1, 0.2], y: [0, 0.4] };
    const { maskImage, maskComposite } = softEdgeStyle(having({ softEdge }))!;
    expect(maskComposite).toBe("intersect");
    const [across, down] = String(maskImage).split(/, (?=linear)/);
    expect(across).toMatch(/^linear-gradient\(to right, rgb\(0 0 0 \/ 0\) 10%, .*\/ 1\) 20%, .*\/ 1\) 80%, .*\/ 0\) 90%\)$/); // prettier-ignore
    expect(down).toMatch(/^linear-gradient\(to bottom, .*\/ 0\) 0%, .*\/ 1\) 40%, .*\/ 1\) 60%, .*\/ 0\) 100%\)$/); // prettier-ignore
    // A picture on a part of its map: the mask is where the picture is.
    const part = String(softEdgeStyle(having({ softEdge, x: 60, width: 300 }))!.maskImage);
    expect(part).toMatch(/^linear-gradient\(to right, rgb\(0 0 0 \/ 0\) 15%, .*\/ 0\) 55%\), /);
    // The box would cut these off.
    for (const past of [{ x: -10 }, { y: 20 }, { width: 700 }])
      expect(softEdgeStyle(having({ softEdge, ...past }))).toBeUndefined();
    expect(softEdgeStyle({ ...having({ softEdge }), wrapX: true })).toBeUndefined();
  });
});

describe("a name at the edge of the screen", () => {
  const screen = { width: 400, height: 300 };
  const shift = (x: number, y: number, w = 100) =>
    shiftOntoScreen({ minX: x - w / 2, maxX: x + w / 2, minY: y - 10, maxY: y + 10 }, [x, y], screen); // prettier-ignore

  it("moves just far enough, and only one whose spot is on screen and that fits", () => {
    expect(shift(200, 150)).toEqual([0, 0]);
    expect(shift(20, 150)).toEqual([36, 0]);
    expect(shift(390, 295)).toEqual([-46, -11]);
    expect(shift(-1, 150)).toEqual([0, 0]);
    expect(shift(20, 150, 395)).toEqual([0, 0]);
  });

  it("comes from the part of its map that one sees", () => {
    const box = (x: number, y: number) =>
      nearestInView([x, y], [[x - 90, y - 60], [x + 90, y - 60], [x + 90, y + 60], [x - 90, y + 60]], screen); // prettier-ignore
    expect(box(200, 150)).toEqual([200, 150]);
    expect(box(-40, 150)).toEqual([0, 150]);
    expect(box(430, 320)).toEqual([400, 300]);
    expect(box(-91, 150)).toBeNull();
  });
});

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
