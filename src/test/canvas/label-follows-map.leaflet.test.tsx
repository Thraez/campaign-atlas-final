/** On the real Leaflet map: a map's name goes along when the map gets another place (Undo of a move). */
import { act, cleanup, render } from "@testing-library/react";
import L from "leaflet";
import { afterEach, expect, it, vi } from "vitest";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { makeMap, makeProject } from "../helpers/makeProject";
import { screenSpot } from "../helpers/pinSpots";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
vi.mock("@/hooks/use-reduce-motion", async (original) => ({
  ...(await original<object>()),
  useReduceMotion: () => true,
}));
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

// Leaflet takes a page without transforms (jsdom) for one that only has whole zoom levels.
(L.Browser as { any3d: boolean }).any3d = true;

const treeWithIsleAt = (x: number) =>
  buildMapTree({
    ...makeProject({
      maps: [
        makeMap({ id: "isle", name: "Isle", width: 800, height: 600 }),
        makeMap({ id: "far", name: "Far", width: 800, height: 600 }),
      ],
    }),
    schemaVersion: 2,
    ocean: {
      width: 4000,
      height: 3000,
      sea: "default",
      onOcean: [
        { map: "isle", x, y: 0, scale: 1, rotation: 0 },
        // So that the canvas can be zoomed out.
        { map: "far", x: 3200, y: 2400, scale: 1, rotation: 0 },
      ],
    },
  } as Parameters<typeof buildMapTree>[0]);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("moves a map's name with the map", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
  const canvas = (x: number) => (
    <AtlasCanvas
      tree={treeWithIsleAt(x)}
      view={{ kind: "ocean" }}
      camera={{ center: [1700, 300], zoom: -1 }}
      onViewChange={() => {}}
    />
  );
  const { rerender, getByText } = render(canvas(1300));
  await act(async () => {});
  // Half the size on screen.
  const at = () => screenSpot(getByText("Isle").parentElement!);
  const before = at();

  rerender(canvas(1600));
  await act(async () => {});
  expect(at()[0] - before[0]).toBeCloseTo(150);
  expect(at()[1]).toBeCloseTo(before[1]);
});
