/** With the real Leaflet: an area drawn over a city must leave the city's outline on top to click. */
import { render, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { AtlasCanvas } from "@/atlas/canvas/AtlasCanvas";
import type { AtlasProject, MapDocument, Region } from "@/atlas/content/schema";
import { WrappedWorld } from "@/atlas/map/WrappedWorld";
import { buildMapTree } from "@/atlas/ocean/mapTree";

// jsdom has neither. Leaflet asks for the first while it loads; without them it draws no SVG
// and the map has no size.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
beforeAll(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterAll(() => {
  vi.restoreAllMocks();
});

const area = (id: string, n: number) =>
  ({
    id,
    mapId: "land",
    name: id,
    visibility: "player",
    points: [
      [0, 0],
      [n, 0],
      [n, n],
      [0, n],
    ],
  }) as Region;

it("keeps a city and the smaller area above the area drawn over them", async () => {
  const size = { worldId: "w", width: 600, height: 400, layers: [], routes: [] };
  const land = {
    ...size,
    id: "land",
    name: "Land",
    regions: [area("small", 150), area("big", 390)],
  } as unknown as MapDocument;
  const city = {
    ...size,
    id: "city",
    name: "City",
    parent: "land",
    frame: { x: 50, y: 50, width: 90, height: 60, rotation: 0 },
  } as unknown as MapDocument;
  const project = {
    ocean: {
      width: 1000,
      height: 1000,
      sea: "default",
      onOcean: [{ map: "land", x: 0, y: 0, scale: 1 }],
    },
    maps: [land, city],
    entities: [],
    placements: [],
    worlds: [],
  } as unknown as AtlasProject;
  const { container } = render(
    <AtlasCanvas
      tree={buildMapTree(project)}
      view={{ kind: "map", mapId: "land" }}
      camera="fit"
      onEnterMap={() => {}}
    >
      <WrappedWorld
        dx={0}
        map={land}
        placements={[]}
        entityById={new Map()}
        showGrid={null}
        onOpenEntity={() => {}}
        visited={new Set()}
        openId={null}
        showImageLayers={false}
      />
    </AtlasCanvas>,
  );
  const names = () =>
    [...container.querySelectorAll("path[aria-label]")].map((p) => p.getAttribute("aria-label"));
  await waitFor(() => expect(names()).toHaveLength(3));
  expect(names().slice(0, 2)).toEqual(["big, area", "small, area"]);
  expect(names()[2]).toMatch(/City/);
});
