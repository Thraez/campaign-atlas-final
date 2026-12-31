/** R-79 (world-3): "Closest in" on the real Leaflet map: the zoom button stops, or enters. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import L from "leaflet";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapDocument } from "@/atlas/content/schema";
import type { AtlasCanvas as Canvas } from "@/atlas/canvas/AtlasCanvas";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { makeMap, makeProject } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
// Calm mode: a zoom lands at once.
vi.mock("@/hooks/use-reduce-motion", async (original) => ({
  ...(await original<object>()),
  useReduceMotion: () => true,
}));
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

let leaflet: L.Map;
L.Map.addInitHook(function (this: L.Map) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  leaflet = this;
});

type Props = Parameters<typeof Canvas>[0];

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
                frame: { x: 300, y: 225, width: 200, height: 150, rotation: 0 },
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

let shown: { view: Props["view"]; zoom: number };
function Host({
  tree,
  camera = { center: [400, 300], zoom: 0 },
}: {
  tree: Props["tree"];
  camera?: Exclude<Props["camera"], "fit" | null | undefined>;
}) {
  const [at, setAt] = useState<Pick<Props, "view" | "camera">>({
    view: { kind: "map", mapId: "isle" },
    camera,
  });
  return (
    <AtlasCanvas
      tree={tree}
      view={at.view}
      camera={at.camera}
      onViewChange={(view, camera) => {
        // Entering a map need not move its camera again.
        shown = { view, zoom: camera.zoom };
        setAt({ view, camera });
      }}
      onCameraChange={(camera) => {
        shown = { view: at.view, zoom: camera.zoom };
        setAt((s) => ({ ...s, camera }));
      }}
    />
  );
}
const zoomIn = async (times: number) => {
  for (let i = 0; i < times; i++) {
    const plus = screen.getByRole("button", { name: "Zoom in" });
    fireEvent.mouseDown(plus);
    fireEvent.click(plus);
    // As between real clicks: until then the canvas reports no camera after a handoff.
    await act(() => Promise.resolve());
  }
};

beforeEach(() => {
  // As in a browser; without it Leaflet rounds every zoom to a whole one.
  vi.spyOn(L.Browser as { any3d: boolean }, "any3d", "get").mockReturnValue(true);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("the zoom button stops at the map's closest zoom, and turns off there", async () => {
  render(<Host tree={treeOf({ zoom: { min: -1, max: 1.5 } })} />);
  await zoomIn(4);
  expect(shown).toEqual({ view: { kind: "map", mapId: "isle" }, zoom: 1.5 });
  expect(screen.getByRole("button", { name: "Zoom in" })).toHaveClass("leaflet-disabled");
});

it("a map inside is still entered past a low limit, and then has its own", async () => {
  const tree = treeOf(
    { zoom: { min: -1, max: 0.5 } },
    { enterZoom: 2.5, zoom: { min: -1, max: 1.75 } },
  );
  render(<Host tree={tree} />);
  await zoomIn(8);
  expect(shown).toEqual({ view: { kind: "map", mapId: "cove" }, zoom: 1.75 });
});

it("a small town opens past 4, and a zoom out of it goes on from there (R-125)", async () => {
  const tree = treeOf({}, { frame: { x: 390, y: 292.5, width: 20, height: 15, rotation: 0 } });
  render(<Host tree={tree} camera={{ center: [400, 300], zoom: 0.7 }} />);
  await zoomIn(4);
  expect(shown).toEqual({ view: { kind: "map", mapId: "isle" }, zoom: 4.7 });
  await zoomIn(1);
  expect(shown.view).toEqual({ kind: "map", mapId: "cove" });
  expect(shown.zoom).toBeCloseTo(5.7 + Math.log2(20 / 400), 9);
  const minus = screen.getByRole("button", { name: "Zoom out" });
  fireEvent.mouseDown(minus);
  fireEvent.click(minus);
  await act(() => Promise.resolve());
  expect(shown.view).toEqual({ kind: "map", mapId: "isle" });
  expect(shown.zoom).toBeCloseTo(4.7, 9);
});

describe("already at the limit, away from the map inside", () => {
  // The isle ends at 0.5; the cove in it (300 to 500, 225 to 375) is entered at 2.5.
  const tree = () => treeOf({ zoom: { min: -1, max: 0.5 } }, { enterZoom: 2.5 });
  const plus = () => screen.getByRole("button", { name: "Zoom in" });
  const wheelIn = async (clientX: number) => {
    const box = document.querySelector(".leaflet-container")!;
    fireEvent.wheel(box, { deltaY: -100, clientX, clientY: 300 });
    // Leaflet zooms on a wheel 40 ms later.
    await act(() => new Promise((r) => setTimeout(r, 80)));
  };

  it("the zoom button is off over the open map, and enters the map inside under the centre", async () => {
    render(<Host tree={tree()} camera={{ center: [100, 100], zoom: 2.5 }} />);
    expect(plus()).toHaveClass("leaflet-disabled");
    cleanup();
    render(<Host tree={tree()} camera={{ center: [400, 300], zoom: 2.5 }} />);
    expect(plus()).not.toHaveClass("leaflet-disabled");
    await zoomIn(1);
    expect(shown.view).toEqual({ kind: "map", mapId: "cove" });
  });

  /** Dragged from the cove, as close as one is there, to a spot on the isle. */
  const panned = async (x: number, y = 300) => {
    render(<Host tree={tree()} camera={{ center: [400, 300], zoom: 2.5 }} />);
    await act(async () => void leaflet.panTo([600 - y, x], { animate: false }));
    expect(shown).toEqual({ view: { kind: "map", mapId: "isle" }, zoom: 2.5 });
  };

  it("a pinch gets room to enter the map inside under the fingers, not beside it", async () => {
    await panned(270);
    const pinchAt = (x: number) =>
      fireEvent.touchStart(document.querySelector(".leaflet-container")!, {
        touches: [x - 20, x + 20].map((clientX) => ({ clientX, clientY: 300 })),
      });
    pinchAt(420);
    expect(plus()).toHaveClass("leaflet-disabled");
    pinchAt(600);
    expect(plus()).not.toHaveClass("leaflet-disabled");
    // Leaflet listens on the page for the end of it, also for a map that is gone.
    fireEvent.touchEnd(document, { touches: [] });
  });

  it("a pinch let go before its last bit is drawn ends where the fingers were (R-125)", async () => {
    await panned(270);
    const box = document.querySelector(".leaflet-container")!;
    // The spot under them lies at 600 - 400 px right of the middle: 305 on the isle, in the cove.
    const fingers = (half: number) => ({
      touches: [600 - half, 600 + half].map((clientX) => ({ clientX, clientY: 300 })),
    });
    fireEvent.touchStart(box, fingers(20));
    fireEvent.touchMove(document, fingers(24));
    fireEvent.touchEnd(box, { touches: [] });
    await act(() => new Promise((r) => setTimeout(r, 20)));
    const zoom = 2.5 + Math.log2(24 / 20);
    expect(shown).toEqual({ view: { kind: "map", mapId: "cove" }, zoom: expect.closeTo(zoom - 1, 6) }); // prettier-ignore
    // The cove's px are half the isle's, and it begins at 300.
    const under = leaflet.getCenter().lng + 200 / 2 ** (zoom - 1);
    expect(under).toBeCloseTo((270 + 200 / 2 ** 2.5 - 300) * 2, 0);
    // By the middle again, once the fingers are off.
    expect(leaflet.getMaxZoom()).toBeCloseTo(leaflet.getZoom(), 6);
  });

  it("shift and drag draws no box to zoom to (R-125)", async () => {
    await panned(270);
    expect(leaflet.boxZoom.enabled()).toBe(false);
  });

  it("a resize there leaves the zoom button on", async () => {
    render(<Host tree={tree()} camera={{ center: [400, 300], zoom: 2.5 }} />);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    fireEvent(window, new Event("resize"));
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(plus()).not.toHaveClass("leaflet-disabled");
  });

  it("the wheel enters the map inside under the pointer, and does nothing beside it", async () => {
    // The cove begins 170 px right of the middle: one pointer is 150 px from it, one on it.
    await panned(270);
    const before = shown;
    await wheelIn(420);
    expect(shown).toBe(before);
    await wheelIn(600);
    expect(shown.view).toEqual({ kind: "map", mapId: "cove" });
  });

  it("beside the map inside a double-click gets no closer, and a pan onto it can enter it", async () => {
    await panned(285);
    const box = document.querySelector<HTMLElement>(".leaflet-container")!;
    fireEvent.dblClick(box, { clientX: 200, clientY: 300 });
    await act(() => Promise.resolve());
    expect(shown.zoom).toBe(2.5);
    expect(leaflet.getCenter().lng).toBeCloseTo(285, 0);
    expect(plus()).toHaveClass("leaflet-disabled");

    fireEvent.focus(box);
    const beside = shown;
    // Shift pans three steps at once: 42 units, onto the cove.
    fireEvent.keyDown(box, { key: "ArrowRight", code: "ArrowRight", keyCode: 39, shiftKey: true });
    await waitFor(() => expect(shown).not.toBe(beside));
    expect(plus()).not.toHaveClass("leaflet-disabled");
    await zoomIn(1);
    expect(shown.view).toEqual({ kind: "map", mapId: "cove" });
  });
});
