/** R-123 on the real Leaflet map: the areas and routes of every map in sight. */
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import L from "leaflet";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CanvasView, RenderMap } from "@/atlas/canvas/AtlasCanvas";
import { apply } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import type { MapDocument, Point } from "@/atlas/content/schema";
import { MapShapes } from "@/atlas/map/MapShapes";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { leaveZoom, nextView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import { deepTree } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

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

const VP = { width: 1000, height: 700 };
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VP.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VP.height);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const OCEAN: CanvasView = { kind: "ocean" };
const at = (mapId: string): CanvasView => ({ kind: "map", mapId });
/** `deepTree` with an area over the middle of every map, and a road across it. */
const shaped = (m: MapDocument): MapDocument => {
  const [w, h] = [m.width, m.height];
  const box = (k: number): Point[] => [
    [w * k, h * k],
    [w * (1 - k), h * k],
    [w * (1 - k), h * (1 - k)],
    [w * k, h * (1 - k)],
  ];
  return {
    ...m,
    regions: [
      { id: "r", mapId: m.id, name: `${m.id} wood`, visibility: "player", points: box(0.3) },
      { id: "s", mapId: m.id, name: `${m.id} land`, visibility: "player", points: box(0.1) },
    ],
    routes: [
      { id: "p", mapId: m.id, name: `${m.id} road`, visibility: "player", waypoints: [], resolvedPoints: [[w * 0.2, h * 0.2], [w * 0.8, h * 0.7]] }, // prettier-ignore
    ] as unknown as MapDocument["routes"],
  };
};
const tree = buildMapTree({
  ...makeProject({ maps: [...deepTree.byId.values()].map((n) => shaped(n.map)) }),
  ocean: {
    width: 10000,
    height: 6000,
    sea: "default",
    onOcean: [
      { map: "isle", x: 1000, y: 1000, scale: 1, rotation: 15 },
      { map: "reef", x: 7000, y: 2000, scale: 1, rotation: 0 },
    ],
  },
});
const none = new Map();
const noop = () => {};
const renderMap: RenderMap = (node, place) => (
  <MapShapes map={node.map} at={place} entityById={none} showGrid={null} onOpenRegion={noop} />
);
const canvas = (view: CanvasView, camera: ViewCamera, more: object = {}) => (
  <AtlasCanvas
    tree={tree}
    view={view}
    camera={camera}
    onViewChange={noop}
    onEnterMap={noop}
    renderMap={renderMap}
    {...more}
  />
);
const settle = () => act(async () => {});
const shapes = (c: HTMLElement) => [...c.querySelectorAll<SVGPathElement>("path[data-shape-of]")];
const shape = (c: HTMLElement, label: string) =>
  c.querySelector<SVGPathElement>(`path[aria-label^="${label}"]`)!;
const seen = (el: SVGElement) =>
  el.style.visibility === "hidden" ? 0 : Number(el.style.opacity || 1);
const numbers = (el: SVGElement) =>
  (el.getAttribute("d")!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
const CELLAR = apply(placeInView(tree, OCEAN, "cellar")!, [400, 400]);

it("a handoff keeps every shape: the same elements, at the same place and as visible", async () => {
  let view = OCEAN as CanvasView;
  let camera: ViewCamera = { center: CELLAR, zoom: -3 };
  const { container, rerender } = render(canvas(view, camera));
  const passed: string[] = [];
  for (let i = 0; i < 300 && passed.length < 4; i++) {
    camera = { ...camera, zoom: camera.zoom + 0.1 };
    const r = nextView(tree, view, camera, VP, { direction: "in", maxZoom: 4 });
    if (r.kind === "stay") continue;
    rerender(canvas(view, camera));
    await settle();
    const before = shapes(container);
    const drawn = before.map((el) => ({ at: numbers(el), seen: seen(el) }));
    ({ view, camera } = r);
    rerender(canvas(view, camera));
    await settle();
    const where = view.kind === "map" ? view.mapId : "ocean";
    const after = shapes(container);
    expect(after).toHaveLength(before.length);
    after.forEach((el, n) => expect(el, where).toBe(before[n]));
    before.forEach((el, n) => {
      expect(seen(el)).toBeCloseTo(drawn[n].seen, 2);
      const now = numbers(el);
      expect(now, where).toHaveLength(drawn[n].at.length);
      // Leaflet draws on whole pixels.
      now.forEach((v, k) => expect(Math.abs(v - drawn[n].at[k])).toBeLessThanOrEqual(1));
    });
    // The map one comes into has shown its own for a while.
    expect(seen(shape(container, `${where} wood`))).toBe(1);
    passed.push(where);
  }
  expect(passed).toEqual(["isle", "town", "inn", "cellar"]);
});

it("an area shows, and can be pressed, on a map one is not in yet; the far ones are not in the page", async () => {
  const town = tree.byId.get("town")!;
  const place = placeInView(tree, at("isle"), "town")!;
  const near =
    leaveZoom(tree, town, VP, { maxZoom: 4 }) - Math.log2(Math.hypot(place[0], place[1]));
  const spot = apply(place, [1500, 1000]);
  const peek = vi.fn();
  const note = new Map([["n", { id: "n", type: "place" }]]) as never;
  const open = vi.fn();
  const linked: RenderMap = (node, placeOf) => (
    <MapShapes
      map={{ ...node.map, regions: node.map.regions!.map((r) => ({ ...r, entityId: "n" })) }}
      at={placeOf}
      entityById={note}
      showGrid={null}
      onOpenRegion={(id, map) => open(id, map.id)}
      onPeek={(id, _ev, mapId) => peek(id, mapId)}
      peekEnabled
    />
  );
  const { container, rerender } = render(
    canvas(at("isle"), { center: spot, zoom: near - 0.3 }, { renderMap: linked }),
  );
  await settle();
  const wood = shape(container, "town wood");
  expect(seen(wood)).toBeGreaterThan(0.5);
  expect(wood.style.pointerEvents).toBe("");
  fireEvent.click(wood);
  expect(open).toHaveBeenLastCalledWith("n", "town");
  // For the pointer only: the Tab key goes through the map one is in.
  expect(wood).toHaveAttribute("tabindex", "-1");
  expect(wood).toHaveAttribute("aria-hidden", "true");
  expect(shape(container, "isle wood")).toHaveAttribute("tabindex", "0");
  expect(shape(container, "cellar")).toBeNull();

  rerender(canvas(at("isle"), { center: spot, zoom: near - 0.8 }, { renderMap: linked }));
  await settle();
  expect(seen(wood)).toBeLessThan(0.5);
  expect(wood.style.pointerEvents).toBe("none");
  rerender(canvas(at("isle"), { center: spot, zoom: near - 3 }, { renderMap: linked }));
  await settle();
  expect(shape(container, "town wood")).toBeNull();
});

it("after a handoff the Tab key goes to the shapes of the new map", async () => {
  const place = placeInView(tree, at("isle"), "town")!;
  const zoom = 1;
  const inIsle: ViewCamera = {
    center: apply(place, [1500, 1000]),
    zoom: zoom + 3.3,
  };
  const { container, rerender } = render(canvas(at("isle"), inIsle));
  await settle();
  rerender(canvas(at("town"), { center: [1500, 1000], zoom: 0 }));
  await waitFor(() => expect(shape(container, "town wood")).toHaveAttribute("tabindex", "0"));
  expect(shape(container, "town wood")).not.toHaveAttribute("aria-hidden");
});

it("the areas of all maps lie under the maps one can enter, the largest on the ground lowest, and routes over all", async () => {
  const place = placeInView(tree, at("isle"), "town")!;
  const near = leaveZoom(tree, tree.byId.get("town")!, VP, { maxZoom: 4 });
  const { container } = render(
    canvas(at("isle"), {
      center: apply(place, [1500, 1000]),
      zoom: near - Math.log2(Math.hypot(place[0], place[1])) - 0.2,
    }),
  );
  await settle();
  const names = [...container.querySelectorAll("path[aria-label]")].map((p) =>
    p.getAttribute("aria-label")!,
  );
  const kind = (n: string) => (n.endsWith("area") ? 0 : n.startsWith("Open") ? 1 : 2);
  const kinds = names.map(kind);
  expect(kinds).toEqual([...kinds].sort());
  expect(new Set(kinds)).toEqual(new Set([0, 1, 2]));
  // An area of the town is far smaller on the ground, though it has as many pixels of its own.
  expect(names.filter((n) => kind(n) === 0 && /isle|town/.test(n))).toEqual([
    "isle land, area",
    "isle wood, area",
    "town land, area",
    "town wood, area",
  ]);
});
