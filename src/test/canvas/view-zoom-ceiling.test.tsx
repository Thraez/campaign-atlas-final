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
const { enterZoom, nextView } = await import("@/atlas/ocean/zoomHandoff");
const { anchoredHandoff, viewZoomLimits } = await import("@/atlas/canvas/zoomAnchor");
const { ViewZoomCeiling } = await import("@/atlas/canvas/ViewZoomCeiling");

const at = (mapId: string) => ({ kind: "map" as const, mapId });
/** An isle (800 x 600, so it fits at zoom 0) with a cove inside it, on an ocean. */
const treeOf = (isle: Partial<MapDocument>, cove?: Partial<MapDocument>) =>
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
      onOcean: [{ map: "isle", x: 0, y: 0, scale: 1, rotation: 0 }],
    },
  } as Parameters<typeof buildMapTree>[0]);
const closest = (tree: ReturnType<typeof treeOf>, view: Parameters<typeof viewZoomLimits>[1]) =>
  viewZoomLimits(tree, view, fake.size, 4)[1];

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

  it("is 4 on the ocean and on a map without a range", () => {
    const tree = treeOf({ zoom: { min: -1, max: 1 } });
    expect(closest(tree, { kind: "ocean" })).toBe(4);
    expect(closest(treeOf({}), at("isle"))).toBe(4);
  });

  it("is never too low for the whole map to fit the screen", () => {
    expect(closest(treeOf({ zoom: { min: -9, max: -3 } }), at("isle"))).toBe(0);
  });

  it("is raised so a map inside it can still be entered by zooming", () => {
    const tree = treeOf({ zoom: { min: -1, max: 1 } }, { enterZoom: 3 });
    const max = closest(tree, at("isle"));
    expect(max).toBe(3);
    const vp = { width: 800, height: 600 };
    expect(enterZoom(tree, tree.byId.get("cove")!, vp, { maxZoom: 4 })).toBe(max);
    const r = nextView(tree, at("isle"), { center: [100, 75], zoom: max }, vp, { maxZoom: 4 });
    expect(r).toMatchObject({ kind: "handoff", view: at("cove") });
  });

  it("holds a handoff's camera to the new map's limit", () => {
    const tree = treeOf({}, { enterZoom: 2, zoom: { min: 0, max: 1 } });
    // Isle zoom 4 is cove zoom 3, past its 1.
    const anchor = { point: [100, 75] as [number, number], offset: [0, 0] as [number, number] };
    const r = anchoredHandoff(tree, at("isle"), anchor, 4, fake.size, { maxZoom: 4 });
    expect(r).toEqual({ view: at("cove"), camera: { center: [200, 150], zoom: 1 } });
  });
});

describe("ViewZoomCeiling", () => {
  const props = { viewKey: "map:isle", viewHeight: 600, armed: { current: true } };

  it("sets the shown map's limit and brings a closer zoom back to it", () => {
    fake.zoom = 3;
    const tree = treeOf({ zoom: { min: -1, max: 1.5 } });
    render(<ViewZoomCeiling tree={tree} view={at("isle")} {...props} />);
    expect(fake.options.maxZoom).toBe(1.5);
    expect(fake.setZoom).toHaveBeenCalledWith(1.5, { animate: false });
  });

  it("gives the ocean its 4 back, and follows a resize", () => {
    const tree = treeOf({ zoom: { min: -1, max: -0.5 } });
    const r = render(<ViewZoomCeiling tree={tree} view={at("isle")} {...props} />);
    expect(fake.options.maxZoom).toBe(0); // the fit
    fake.size = { x: 1600, y: 1200 };
    handlers.get("resize")!.forEach((h) => h());
    expect(fake.options.maxZoom).toBe(1);
    r.rerender(<ViewZoomCeiling tree={tree} view={{ kind: "ocean" }} {...props} viewKey="ocean" />);
    expect(fake.options.maxZoom).toBe(4);
    r.unmount();
    expect(handlers.get("resize")!.size).toBe(0);
  });
});
