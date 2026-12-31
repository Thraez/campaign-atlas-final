/** R-123 on the real Leaflet map: what the canvas has in the page round a zoom handoff. */
import { act, cleanup, render } from "@testing-library/react";
import L from "leaflet";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { apply } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import { buildMapTree, type MapTree } from "@/atlas/ocean/mapTree";
import { nextView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import { deepTree, deepWorldMap } from "../helpers/deepWorld";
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

let map: L.Map;
L.Map.addInitHook(function (this: L.Map) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  map = this;
});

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
const canvas = (tree: MapTree, view: CanvasView, camera: ViewCamera) => (
  <AtlasCanvas tree={tree} view={view} camera={camera} onViewChange={() => {}} />
);
const boxes = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("[data-canvas-map]")];
const ids = (c: HTMLElement) => boxes(c).map((b) => b.dataset.canvasMap);
const pictures = (c: HTMLElement) =>
  [...c.querySelectorAll("img")].map((i) => i.getAttribute("src")?.split("/").pop());
/** Every number a box is placed, sized, turned and faded with. */
const numbers = (b: HTMLElement) =>
  [b.style.transform, b.style.width, b.style.height, b.style.opacity].flatMap((s) =>
    (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number),
  );
const CELLAR = apply(placeInView(deepTree, OCEAN, "cellar")!, [400, 400]);

it("a handoff keeps every picture: the same elements at the same place, all the way down", async () => {
  let view = OCEAN as CanvasView;
  let camera: ViewCamera = { center: CELLAR, zoom: -3 };
  const { container, rerender } = render(canvas(deepTree, view, camera));
  const passed: string[] = [];
  for (let i = 0; i < 300 && passed.length < 4; i++) {
    camera = { ...camera, zoom: camera.zoom + 0.1 };
    const r = nextView(deepTree, view, camera, VP, { direction: "in" });
    if (r.kind === "stay") continue;
    rerender(canvas(deepTree, view, camera));
    await act(async () => {});
    const before = boxes(container);
    const placed = before.map(numbers);
    const images = [...container.querySelectorAll("[data-canvas-map] img")];

    ({ view, camera } = r);
    rerender(canvas(deepTree, view, camera));
    await act(async () => {});
    const after = boxes(container);
    expect(after.length).toBe(before.length);
    after.forEach((b, n) => {
      expect(b, `${passed.length}: ${b.dataset.canvasMap}`).toBe(before[n]);
      const now = numbers(b);
      expect(now).toHaveLength(placed[n].length);
      // Half a pixel at most, for the rounding of a box's whole size.
      now.forEach((v, k) => expect(Math.abs(v - placed[n][k])).toBeLessThan(0.5));
    });
    expect([...container.querySelectorAll("[data-canvas-map] img")]).toEqual(images);
    passed.push(view.kind === "map" ? view.mapId : "ocean");
  }
  expect(passed).toEqual(["isle", "town", "inn", "cellar"]);
});

it("far out only small copies are asked for, and nothing of what is too small or beside the screen", async () => {
  const { container, rerender } = render(canvas(deepTree, OCEAN, { center: [5000, 3000], zoom: -3.3 })); // prettier-ignore
  await act(async () => {});
  expect(ids(container)).toEqual(expect.arrayContaining(["isle", "reef"]));
  expect(ids(container)).not.toContain("inn");
  expect(pictures(container).filter((p) => !p?.endsWith(".small.webp"))).toEqual([]);

  rerender(canvas(deepTree, { kind: "map", mapId: "cellar" }, { center: [400, 400], zoom: 0 }));
  await act(async () => {});
  expect(ids(container)).toContain("cellar");
  expect(ids(container)).not.toContain("reef");
});

it("while one zooms in, the whole picture is asked for before the copy is too small", async () => {
  const at = async (zoom: number) => {
    const r = render(canvas(deepTree, OCEAN, { center: [3000, 2500], zoom }));
    await act(async () => {});
    return r.container;
  };
  // 4000 wide, so some 1600 px on screen: less than its copy has.
  expect(pictures(await at(-1.3))).not.toContain("isle.webp");
  cleanup();
  const container = await at(-2.2);
  expect(pictures(container)).toContain("isle.small.webp");
  expect(pictures(container)).not.toContain("isle.webp");
  // A frame of a pinch or a glide.
  const step = map as unknown as { _move: (center: L.LatLng, zoom: number) => void };
  act(() => step._move(map.getCenter(), -1.3));
  expect(pictures(container)).toEqual(expect.arrayContaining(["isle.small.webp", "isle.webp"]));
});

it("a map whose surroundings this player doesn't get leaves no trace", async () => {
  const isle = deepWorldMap("isle", 4000, 3000);
  const tree = (more: ReturnType<typeof deepWorldMap>[]) =>
    buildMapTree({
      ...makeProject({ maps: [isle, ...more] }),
      ocean: {
        width: 10000,
        height: 6000,
        sea: "default",
        onOcean: [{ map: "isle", x: 1000, y: 1000, scale: 1, rotation: 0 }],
      },
    });
  const page = async (t: MapTree) => {
    const { container } = render(canvas(t, OCEAN, { center: [3000, 2500], zoom: -2 }));
    await act(async () => {});
    return { html: container.innerHTML, size: container.querySelectorAll("*").length };
  };
  const alone = await page(tree([]));
  cleanup();
  const frame = { x: 1500, y: 1100, width: 300, height: 200, rotation: 0 };
  const orphans = await page(
    tree([
      deepWorldMap("secret-keep", 900, 600, { parent: "not-in-this-file", frame }),
      deepWorldMap("nowhere", 900, 600),
    ]),
  );
  expect(orphans.html).not.toMatch(/secret-keep|nowhere|not-in-this-file/);
  expect(orphans.size).toBe(alone.size);
});

it("a map that a jump brings in is there before the browser paints", async () => {
  // As a browser runs it: `act` would do the later work too.
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const was = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
  const holder = document.body.appendChild(document.createElement("div"));
  const root = createRoot(holder);
  try {
    root.render(
      canvas(deepTree, { kind: "map", mapId: "cellar" }, { center: [400, 400], zoom: 0 }),
    );
    await vi.waitFor(() => expect(ids(holder)).toContain("cellar"));
    expect(ids(holder)).not.toContain("reef");
    flushSync(() => root.render(canvas(deepTree, OCEAN, { center: [5000, 3000], zoom: -3.3 })));
    await Promise.resolve(); // the browser paints no sooner than after this
    expect(ids(holder)).toEqual(expect.arrayContaining(["isle", "reef"]));
  } finally {
    root.unmount();
    holder.remove();
    env.IS_REACT_ACT_ENVIRONMENT = was;
  }
});
