/** R-79 (world-3): a map's "Closest in" (`zoom.max`) limits how close players zoom. */
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapDocument } from "@/atlas/content/schema";
import { makeMap, makeProject } from "../helpers/makeProject";

const handlers = new Map<string, Set<() => void>>();
const fake = {
  size: { x: 800, y: 600 },
  zoom: 0,
  options: { maxZoom: 4 },
  getSize: () => fake.size,
  getZoom: () => fake.zoom,
  getCenter: () => ({ lat: 300, lng: 400 }),
  setZoom: vi.fn(),
  fire: vi.fn(),
  on: (ev: string, h: () => void) => {
    handlers.set(ev, (handlers.get(ev) ?? new Set()).add(h));
  },
  off: (ev: string, h: () => void) => {
    handlers.get(ev)?.delete(h);
  },
  invalidateSize: vi.fn(),
  getContainer: () => document.createElement("div"),
};
vi.mock("react-leaflet", () => ({ useMap: () => fake }));

const { buildMapTree } = await import("@/atlas/ocean/mapTree");
const { enterZoom, leaveZoom, nextView } = await import("@/atlas/ocean/zoomHandoff");
const { anchoredHandoff } = await import("@/atlas/canvas/zoomAnchor");
const { depthAt } = await import("@/atlas/canvas/zoomDepth");
const { ViewZoomCeiling } = await import("@/atlas/canvas/ViewZoomCeiling");

const at = (mapId: string) => ({ kind: "map" as const, mapId });
/** An isle (800 x 600, so it fits at zoom 0) with a cove inside it, on an ocean. */
const treeOf = (isle: Partial<MapDocument>, cove?: Partial<MapDocument>, scale = 1) =>
  buildMapTree({
    ...makeProject({
      maps: [
        makeMap({ id: "isle", name: "Isle", width: 800, height: 600, ...isle }),
        ...(cove
          ? [
              makeMap({
                id: "cove",
                name: "Cove",
                width: 400,
                height: 300,
                parent: "isle",
                frame: { x: 0, y: 0, width: 200, height: 150, rotation: 0 },
                ...cove,
              }),
            ]
          : []),
      ],
    }),
    schemaVersion: 2,
    ocean: {
      width: 4000,
      height: 3000,
      sea: "default",
      onOcean: [{ map: "isle", x: 0, y: 0, scale, rotation: 0 }],
    },
  } as Parameters<typeof buildMapTree>[0]);
/** On the isle's far corner, away from the cove. */
const closest = (tree: ReturnType<typeof treeOf>, view: Parameters<typeof depthAt>[1]) =>
  depthAt(tree, view, [700, 500], fake.size);

beforeEach(() => {
  fake.size = { x: 800, y: 600 };
  fake.zoom = 0;
  fake.options.maxZoom = 4;
  fake.setZoom.mockClear();
  handlers.clear();
});
afterEach(cleanup);

describe("how close a view can be zoomed", () => {
  it("is the map's own zoom.max, also past 4", () => {
    expect(closest(treeOf({ zoom: { min: -1, max: 1.5 } }), at("isle"))).toBe(1.5);
    expect(closest(treeOf({ zoom: { min: -1, max: 6 } }), at("isle"))).toBe(6);
  });

  it("goes by the picture on a map without a range, and the ocean ends with its lands", () => {
    expect(closest(treeOf({}), at("isle"))).toBe(2);
    const tree = treeOf({ zoom: { min: -1, max: 1 } });
    expect(depthAt(tree, { kind: "ocean" }, [3000, 2000], fake.size)).toBe(1);
  });

  it("is never too low for the whole map to fit the screen", () => {
    expect(closest(treeOf({ zoom: { min: -9, max: -3 } }), at("isle"))).toBeCloseTo(0, 6);
  });

  it("over a map inside it is that map's, so it can be entered; beside it the map's own", () => {
    const tree = treeOf({ zoom: { min: -1, max: 1 } }, { enterZoom: 3 });
    const vp = { width: 800, height: 600 };
    const max = depthAt(tree, at("isle"), [100, 75], fake.size);
    expect(max).toBeGreaterThanOrEqual(enterZoom(tree, tree.byId.get("cove")!, vp)!);
    const r = nextView(tree, at("isle"), { center: [100, 75], zoom: max }, vp);
    expect(r).toMatchObject({ kind: "handoff", view: at("cove") });
    expect(closest(tree, at("isle"))).toBe(1);
  });
});

describe("a small town, entered closer than one may zoom beside it (R-125)", () => {
  // 20 px wide: entered at 5.32, where 15 px high fills the 600 of the screen.
  const small = () => treeOf({}, { frame: { x: 100, y: 100, width: 20, height: 15, rotation: 0 } });

  it("over open ground the limit stays the land's, and over the town it is the town's own", () => {
    const tree = small();
    const enter = Math.log2(600 / 15);
    expect(enterZoom(tree, tree.byId.get("cove")!, { width: 800, height: 600 })).toBeCloseTo(enter);
    expect(depthAt(tree, at("isle"), [600, 400], fake.size)).toBe(2);
    expect(depthAt(tree, at("isle"), [110, 107], fake.size)).toBeGreaterThan(enter);
  });

  it("a zoom out of it keeps its size: the map round it is not thrown back to 4", () => {
    const tree = small();
    const off = Math.log2(20 / 400);
    const leave = leaveZoom(tree, tree.byId.get("cove")!, { width: 800, height: 600 }) - 0.05;
    const anchor = { point: [200, 150] as [number, number], offset: [0, 0] as [number, number] };
    const r = anchoredHandoff(tree, at("cove"), anchor, leave, fake.size, { direction: "out" })!;
    expect(r.view).toEqual(at("isle"));
    expect(r.camera.zoom).toBeCloseTo(leave - off, 9);
    expect(r.camera.zoom).toBeGreaterThan(4.5);
  });
});

describe("ViewZoomCeiling", () => {
  const props = {
    viewKey: "map:isle",
    viewHeight: 600,
    armed: { current: true },
  };

  it("sets the shown map's limit and brings a closer zoom back to it", () => {
    fake.zoom = 3;
    const tree = treeOf({ zoom: { min: -1, max: 1.5 } });
    render(<ViewZoomCeiling tree={tree} view={at("isle")} {...props} />);
    expect(fake.options.maxZoom).toBe(1.5);
    expect(fake.setZoom).toHaveBeenCalledWith(1.5, { animate: false });
  });

  it("follows a resize, and goes by the ocean's lands on the ocean", () => {
    const tree = treeOf({ zoom: { min: -1, max: -0.5 } });
    const r = render(<ViewZoomCeiling tree={tree} view={at("isle")} {...props} />);
    expect(fake.options.maxZoom).toBeCloseTo(0, 6); // the fit
    fake.size = { x: 1600, y: 1200 };
    handlers.get("resize")!.forEach((h) => h());
    expect(fake.options.maxZoom).toBeCloseTo(1, 6);
    r.rerender(<ViewZoomCeiling tree={tree} view={{ kind: "ocean" }} {...props} viewKey="ocean" />);
    expect(fake.options.maxZoom).toBeCloseTo(1, 6);
    r.unmount();
    expect(handlers.get("resize")!.size).toBe(0);
  });
});
