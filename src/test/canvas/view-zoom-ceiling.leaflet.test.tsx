/** R-79 (world-3): "Closest in" on the real Leaflet map: the zoom button stops, or enters. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import L from "leaflet";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
function Host({ tree }: { tree: Props["tree"] }) {
  const [at, setAt] = useState<Pick<Props, "view" | "camera">>({
    view: { kind: "map", mapId: "isle" },
    camera: { center: [400, 300], zoom: 0 },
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
const zoomIn = (times: number) => {
  for (let i = 0; i < times; i++) {
    const plus = screen.getByRole("button", { name: "Zoom in" });
    fireEvent.mouseDown(plus);
    fireEvent.click(plus);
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

it("the zoom button stops at the map's closest zoom, and turns off there", () => {
  render(<Host tree={treeOf({ zoom: { min: -1, max: 1.5 } })} />);
  zoomIn(4);
  expect(shown).toEqual({ view: { kind: "map", mapId: "isle" }, zoom: 1.5 });
  expect(screen.getByRole("button", { name: "Zoom in" })).toHaveClass("leaflet-disabled");
});

// Open fault (R-79, world-3): the map is entered at 1.5, but "Zoom in" stays off there, short of its
// own limit of 1.75, as if it still followed the outer map. Make this a plain `it` once fixed.
it.fails("a map inside is still entered past a low limit, and then has its own", () => {
  const tree = treeOf(
    { zoom: { min: -1, max: 0.5 } },
    { enterZoom: 2.5, zoom: { min: -1, max: 1.75 } },
  );
  render(<Host tree={tree} />);
  zoomIn(8);
  expect(shown).toEqual({ view: { kind: "map", mapId: "cove" }, zoom: 1.75 });
});
