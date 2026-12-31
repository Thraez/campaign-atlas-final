/** The viewer's first view on a phone, on the real canvas: clear of the welcome card at every size of the screen. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import L from "leaflet";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromLatLng, oceanFitBox, oceanPlacedBox } from "@/atlas/canvas/canvasGeometry";
import { oceanMinZoom } from "@/atlas/canvas/OceanZoomLimit";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { deepWorldMap } from "../helpers/deepWorld";
import { makePlacement, makeProject, makeSearchIndex } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
vi.mock("@/atlas/AtlasMinimap", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/atlas/AtlasMinimap")>()),
  AtlasMinimap: () => null,
}));
const { default: AtlasViewer } = await import("@/pages/AtlasViewer");

// Leaflet takes a page without transforms (jsdom) for one that only has whole zoom levels.
(L.Browser as { any3d: boolean }).any3d = true;
let map: L.Map;
L.Map.addInitHook(function (this: L.Map) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  map = this;
});

const SEA = 20000;
const project = makeProject({
  maps: [deepWorldMap("isle", 1448, 1086), deepWorldMap("reef", 1448, 1086)],
  placements: [makePlacement({ mapId: "isle" })],
  schemaVersion: 2,
  ocean: {
    width: 20000,
    height: SEA,
    sea: "default",
    onOcean: [
      { map: "isle", x: 3000, y: 5500, scale: 3, rotation: 0 },
      { map: "reef", x: 12000, y: 11000, scale: 3, rotation: 0 },
    ],
  },
});
const tree = buildMapTree(project);
const LANDS = oceanPlacedBox(tree)!;
const FIT = oceanFitBox(tree)!;

let [width, height] = [390, 560];
const resized = new Set<() => void>();
const box = (left: number, top: number, w: number, h: number) =>
  ({
    left,
    top,
    right: left + w,
    bottom: top + h,
    x: left,
    y: top,
    width: w,
    height: h,
  }) as DOMRect;
/** As the stylesheet has it: along the bottom, or in the left corner of a low, wide screen. */
const card = () =>
  width >= 640 && height <= 500
    ? box(64, 12, 224, 230)
    : box(12, height - 180, Math.min(width - 24, 384), 150);

const innerWidth = window.innerWidth;
beforeEach(() => {
  localStorage.clear();
  resized.clear();
  [width, height] = [390, 560];
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return this.getAttribute("aria-label") === "Welcome" ? card() : box(0, 0, width, height);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private told: () => void) {}
      observe(el: Element) {
        if (el.classList.contains("leaflet-container")) resized.add(this.told);
      }
      unobserve() {}
      disconnect() {
        resized.delete(this.told);
      }
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string) => ({
      ok: true,
      json: async () => (String(u).includes("search-index") ? makeSearchIndex() : project),
    })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: innerWidth });
  window.history.replaceState(null, "", "/");
});

const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 400)));
async function open(w: number, h: number, url = "/") {
  [width, height] = [w, h];
  window.history.replaceState(null, "", url);
  render(
    <MemoryRouter>
      <AtlasViewer />
    </MemoryRouter>,
  );
  await waitFor(() => expect(document.querySelector(".leaflet-container")).not.toBeNull());
  // The welcome stands on the ocean only.
  if (!url.includes("map="))
    await waitFor(() => expect(document.querySelector(".atlas-welcome")).not.toBeNull());
  await settled();
}
let moves = 0;
async function resize(w: number, h: number) {
  [width, height] = [w, h];
  const spots = new Set<string>();
  const note = () => spots.add(JSON.stringify([map.getCenter(), map.getZoom()]));
  map.on("moveend", note);
  await act(async () => [...resized].forEach((told) => told()));
  await settled();
  map.off("moveend", note);
  moves = spots.size;
}
/** Where the lands lie on the screen. */
const lands = () => {
  const { x: w, y: h } = map.getSize();
  const [cx, cy] = fromLatLng(SEA, map.getCenter());
  const k = 2 ** map.getZoom();
  return {
    left: w / 2 + (LANDS.minX - cx) * k,
    right: w / 2 + (LANDS.maxX - cx) * k,
    top: h / 2 + (LANDS.minY - cy) * k,
    bottom: h / 2 + (LANDS.maxY - cy) * k,
  };
};
const floor = () => oceanMinZoom(map.getSize(), FIT.maxX - FIT.minX, FIT.maxY - FIT.minY)!;
const expectClear = () => {
  const [l, c] = [lands(), card()];
  expect(map.getZoom()).toBeCloseTo(floor(), 6);
  expect(Math.min(l.left, l.top, width - l.right, height - l.bottom)).toBeGreaterThan(0);
  if (c.right < width / 2) expect(l.left).toBeGreaterThan(c.right);
  else expect(l.bottom).toBeLessThan(c.top);
};

it.each([
  [
    [390, 560],
    [390, 480],
  ],
  [
    [390, 560],
    [844, 330],
  ],
  [
    [844, 330],
    [390, 700],
  ],
])("from %j to %j and back it is the whole ocean, clear of the card", async (from, to) => {
  // prettier-ignore
  await open(from[0], from[1]);
  expectClear();
  for (const [w, h] of [to, from, to]) {
    await resize(w, h);
    expectClear();
    // The new size, the fit, and one move clear of the card.
    expect(moves).toBeLessThanOrEqual(3);
  }
});

it("closing the welcome, or a tap, moves nothing: the ocean is still fitted anew", async () => {
  await open(844, 330);
  fireEvent.pointerDown(map.getContainer());
  await resize(390, 700);
  expectClear();
  await resize(844, 330);
  expectClear();
  const close = screen.getByRole("button", { name: "Look around" });
  fireEvent.pointerDown(close);
  fireEvent.click(close);
  expect(document.querySelector(".atlas-welcome")).toBeNull();
  for (const [w, h] of [
    [390, 700],
    [844, 330],
    [390, 700],
  ]) {
    // prettier-ignore
    await resize(w, h);
    expect(map.getZoom()).toBeCloseTo(floor(), 6);
    const l = lands();
    expect(l.left).toBeCloseTo(w - l.right, 0);
    expect(l.top).toBeCloseTo(h - l.bottom, 0);
  }
});

it("a view one has dragged keeps its middle", async () => {
  await open(390, 700);
  act(() => {
    // What a drag ends in: Leaflet's own drag needs a real pointer.
    map.fire("dragstart");
    map.panBy([60, 40], { animate: false });
  });
  await settled();
  const middle = map.getCenter();
  await resize(390, 640);
  expect(map.project(middle).distanceTo(map.project(map.getCenter()))).toBeLessThan(2);
});

describe("a dragged ocean, turned from portrait to landscape", () => {
  const drag = async (by: [number, number]) => {
    act(() => {
      map.fire("dragstart");
      map.panBy(by, { animate: false });
    });
    await settled();
  };
  const camera = () => ({ zoom: map.getZoom(), middle: fromLatLng(SEA, map.getCenter()) });
  /** Within two pixels on screen. */
  const expectAt = (was: ReturnType<typeof camera>) => {
    const now = camera();
    expect(now.zoom).toBeCloseTo(was.zoom, 6);
    const off = Math.hypot(now.middle[0] - was.middle[0], now.middle[1] - was.middle[1]);
    expect(off * 2 ** now.zoom).toBeLessThan(2);
  };

  it("and back is the view one had, also over sizes in between", async () => {
    await open(390, 700);
    await drag([60, 40]);
    const was = camera();
    for (let turn = 0; turn < 2; turn++) {
      await resize(844, 330);
      expect(map.getZoom()).toBeCloseTo(floor(), 6);
      expect(map.getZoom()).toBeGreaterThan(was.zoom + 0.1);
      await resize(600, 600);
      await resize(390, 700);
      expectAt(was);
    }
  });

  it("stays where one moved to in between", async () => {
    await open(390, 700);
    await drag([60, 40]);
    await resize(844, 330);
    await drag([30, 0]);
    const now = camera();
    await resize(390, 700);
    expectAt(now);
  });
});

it("the ocean one has zoomed out to from a map stays where it is", async () => {
  await open(390, 844, "/?map=reef");
  act(() => {
    map.fire("dragstart");
    map.panBy([5, 5], { animate: false });
  });
  await settled();
  act(() => {
    fireEvent.pointerDown(map.getContainer());
    map.setZoom(map.getMinZoom(), { animate: false });
  });
  await waitFor(() => expect(document.querySelector(".atlas-welcome")).not.toBeNull());
  await settled();
  await resize(390, 480);
  const l = lands();
  expect(map.getZoom()).toBeCloseTo(floor(), 6);
  expect(Math.abs(l.top - (height - l.bottom))).toBeLessThan(4);
});

it("a shared view stays where it was shared, though it is the fit", async () => {
  const [x, y] = [(LANDS.minX + LANDS.maxX) / 2, (LANDS.minY + LANDS.maxY) / 2];
  await open(390, 700, `/?cx=${x}&cy=${y}&cz=-5.5`);
  const middle = map.getCenter();
  expect(fromLatLng(SEA, middle).map(Math.round)).toEqual([x, y].map(Math.round));
  for (const [w, h] of [[390, 640], [844, 390], [390, 700]]) await resize(w, h); // prettier-ignore
  expect(map.project(middle).distanceTo(map.project(map.getCenter()))).toBeLessThan(2);
});
