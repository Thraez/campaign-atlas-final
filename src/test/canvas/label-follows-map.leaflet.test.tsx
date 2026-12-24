/** On the real Leaflet map: a map's name goes along when the map gets another place (Undo of a move). */
import { act, cleanup, render } from "@testing-library/react";
import L from "leaflet";
import { afterEach, expect, it, vi } from "vitest";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { makeMap, makeProject } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
vi.mock("@/hooks/use-reduce-motion", async (original) => ({
  ...(await original<object>()),
  useReduceMotion: () => true,
}));
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

const treeWithIsleAt = (x: number) =>
  buildMapTree({
    ...makeProject({ maps: [makeMap({ id: "isle", name: "Isle", width: 800, height: 600 })] }),
    schemaVersion: 2,
    ocean: {
      width: 4000,
      height: 3000,
      sea: "default",
      onOcean: [{ map: "isle", x, y: 0, scale: 1, rotation: 0 }],
    },
  } as Parameters<typeof buildMapTree>[0]);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("moves a map's name with the map", async () => {
  const opened: L.Tooltip[] = [];
  const add = L.Tooltip.prototype.onAdd;
  vi.spyOn(L.Tooltip.prototype, "onAdd").mockImplementation(function (this: L.Tooltip, map) {
    opened.push(this);
    return add.call(this, map);
  });
  const canvas = (x: number) => (
    <AtlasCanvas
      tree={treeWithIsleAt(x)}
      view={{ kind: "ocean" }}
      camera={{ center: [1500, 2000], zoom: 0 }}
      onViewChange={() => {}}
    />
  );
  const { rerender } = render(canvas(0));
  await act(async () => {});
  const middle = () => opened.at(-1)?.getLatLng()?.lng;
  expect(middle()).toBeCloseTo(400);

  rerender(canvas(2000));
  await act(async () => {});
  expect(middle()).toBeCloseTo(2400);
});
