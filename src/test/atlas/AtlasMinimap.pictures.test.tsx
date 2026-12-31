/** The minimap loads the small copy of a map's picture where that is sharp enough (R-91). */
import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MapLayer } from "@/atlas/content/schema";
import { makeMap } from "../helpers/makeProject";

vi.mock("react-leaflet", async () =>
  (await import("../helpers/reactLeafletMock")).makeReactLeafletModule(),
);
const { AtlasMinimap } = await import("@/atlas/AtlasMinimap");

afterEach(() => vi.unstubAllGlobals());

const layer = (over: Partial<MapLayer>): MapLayer => ({
  id: "a",
  src: "whole.webp",
  small: "small.webp",
  x: 0,
  y: 0,
  width: 4000,
  height: 3000,
  opacity: 1,
  zIndex: 0,
  ...over,
});
const shown = (l: MapLayer) => {
  const map = makeMap({ width: 4000, height: 3000, layers: [l] });
  const { container } = render(<AtlasMinimap map={map} layers={map.layers} />);
  return container.querySelector("img")!.getAttribute("src");
};

it("loads the small copy, also on a sharp screen", () => {
  vi.stubGlobal("devicePixelRatio", 3);
  expect(shown(layer({}))).toMatch(/small\.webp$/);
});

it("loads the whole picture where there is no copy, or the copy is too small", () => {
  expect(shown(layer({ small: undefined }))).toMatch(/whole\.webp$/);
  vi.stubGlobal("devicePixelRatio", 2);
  // A picture that lies far past the map's edges.
  expect(shown(layer({ width: 40000, height: 30000 }))).toMatch(/whole\.webp$/);
});
