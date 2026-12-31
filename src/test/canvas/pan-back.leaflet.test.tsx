/** R-123 on the real Leaflet map: dragged or panned off the ocean, the canvas slides back to its edge. */
import { act, cleanup, render } from "@testing-library/react";
import L from "leaflet";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasCamera, CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { fromLatLng } from "@/atlas/canvas/canvasGeometry";
import { KEEP_PX } from "@/atlas/canvas/panBack";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { deepWorldMap } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method. It also keeps the
// clock it finds then, so the one this file turns by hand has to be there first, and stay.
vi.hoisted(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"], // prettier-ignore
  });
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

// Leaflet takes a page without transforms (jsdom) for one that only has whole zoom levels.
(L.Browser as { any3d: boolean }).any3d = true;

let map: L.Map;
L.Map.addInitHook(function (this: L.Map) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  map = this;
});
let calm = false;
/** How often the way back was asked of a whole new scene; the canvas's own scenes have options. */
let scenes = 0;
vi.mock("@/atlas/canvas/scene", async (importActual) => {
  const real = await importActual<typeof import("@/atlas/canvas/scene")>();
  const sceneFor: typeof real.sceneFor = (...args) => {
    if (args.length === 4) scenes++;
    return real.sceneFor(...args);
  };
  return { ...real, sceneFor };
});
vi.mock("@/hooks/use-reduce-motion", () => ({ useReduceMotion: () => calm }));

const SEA = 6000;
const tree = buildMapTree({
  ...makeProject({ maps: [deepWorldMap("isle", 1000, 1000), deepWorldMap("reef", 1000, 1000)] }),
  ocean: {
    width: 10000,
    height: SEA,
    sea: "default",
    onOcean: [
      { map: "isle", x: 1000, y: 1000, scale: 1, rotation: 0 },
      { map: "reef", x: 7000, y: 4000, scale: 1, rotation: 0 },
    ],
  },
});
/** The isle in an atlas without an ocean. */
const alone = buildMapTree(makeProject({ maps: [deepWorldMap("isle", 1000, 1000)] }));
const OCEAN: CanvasView = { kind: "ocean" };
let handoffs: number;
/** What the canvas said of the last one. */
let panned: boolean | undefined;
/** The view on screen. */
let now: CanvasView;
/** Every place the map came to rest at. */
let rests: number[];

/** Zoom 0, so an ocean px is one on screen; `screen` 1440 x 700, `isle` 1000..2000. */
async function show(
  center: [number, number] | "fit",
  view = OCEAN,
  roam = false,
  keepView = false,
  world = tree,
  zoom = 0,
) {
  function Page() {
    const [at, setAt] = useState<{ view: CanvasView; camera: CanvasCamera }>({
      view,
      camera: center === "fit" ? center : { center, zoom },
    });
    now = at.view;
    return (
      <AtlasCanvas
        tree={world}
        view={at.view}
        camera={at.camera}
        roam={roam}
        keepView={keepView}
        onCameraChange={(camera) => setAt((o) => ({ ...o, camera }))}
        onViewChange={(v, camera, byPan) => {
          handoffs++;
          panned = byPan;
          setAt({ view: v, camera });
        }}
      />
    );
  }
  render(<Page />);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  map.on("moveend", () => rests.push(Math.round(map.getCenter().lng)));
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const x = () => Math.round(fromLatLng(SEA, map.getCenter())[0]);
/** Fired inside act: a pan ends in new state. */
const fire = (on: Element, e: Event) => act(() => void on.dispatchEvent(e));
const mouse = (type: string, clientX: number) =>
  fire(
    map.getPanes().mapPane,
    new MouseEvent(type, { clientX, clientY: 300, bubbles: true, which: 1 }),
  );

/** Drags the ground `by` px along the screen, and lets go when it lies still. */
async function drag(by: number) {
  mouse("mousedown", 700);
  mouse("mousemove", 700 + by / 2);
  mouse("mousemove", 700 + by);
  await pass(400); // no run-on
  mouse("mouseup", 700 + by);
}
const key = (type: string) => {
  const e = new KeyboardEvent(type, { key: "ArrowRight", bubbles: true });
  // Leaflet goes by the old number.
  Object.defineProperty(e, "keyCode", { value: 39 });
  fire(map.getContainer(), e);
};
const wheel = (clientX = 0, clientY = 0) =>
  fire(
    map.getContainer(),
    new WheelEvent("wheel", { deltaY: -40, bubbles: true, clientX, clientY }),
  );

beforeEach(() => {
  calm = false;
  handoffs = 0;
  rests = [];
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the screen changes size", () => {
  const resized: (() => void)[] = [];
  beforeEach(() => {
    resized.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(told: () => void) {
          resized.push(told);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          resized.length = 0;
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  const resize = async (width: number, height: number, rest = 1000) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
    await act(async () => resized.forEach((told) => told()));
    await pass(rest);
  };
  /** Px on screen from the middle of the screen to a spot. */
  const off = (from: L.LatLng) => map.project(from).distanceTo(map.project(map.getCenter()));
  const SIZES = [
    [1440, 640],
    [1440, 700],
    [1440, 780],
    [390, 700],
  ];

  it("the ocean, dragged at its outermost zoom, keeps the place in the middle", async () => {
    await show("fit");
    await drag(96);
    await pass(1000);
    const middle = map.getCenter();
    for (const [w, h] of SIZES) {
      await resize(w, h);
      expect(off(middle)).toBeLessThan(2);
      expect(map.getZoom()).toBeGreaterThanOrEqual(map.getMinZoom());
    }
    expect(handoffs).toBe(0);
  });

  it("the ocean no one has touched is fitted anew", async () => {
    await show("fit");
    const middle = map.getCenter();
    for (const [w, h] of SIZES) {
      await resize(w, h);
      expect(off(middle)).toBeLessThan(2);
      expect(map.getZoom()).toBeCloseTo(map.getMinZoom(), 6);
    }
  });

  it("the ocean on its fit is fitted anew from any size to any other", async () => {
    await show("fit");
    let seed = 7;
    const odd = (from: number, to: number) => {
      seed = (seed * 16807) % 2147483647;
      return from + (seed % (to - from));
    };
    const middle = map.getCenter();
    const missed: string[] = [];
    let last = "1440x700";
    for (let i = 0; i < 300; i++) {
      const [w, h] = [odd(320, 1500), odd(300, 900)];
      await resize(w, h, 0);
      if (off(middle) >= 1 || Math.abs(map.getZoom() - map.getMinZoom()) > 1e-6)
        missed.push(`${last} to ${w}x${h}`);
      last = `${w}x${h}`;
    }
    expect(missed).toEqual([]);
  });

  it("a camera one asked for keeps its middle, though it is the fit", async () => {
    await show("fit");
    const middle = map.getCenter();
    const at = { center: fromLatLng(SEA, middle), zoom: map.getZoom() };
    cleanup();
    await show(at.center, OCEAN, false, false, tree, at.zoom);
    for (const [w, h] of [[1440, 640], [900, 600]]) await resize(w, h); // prettier-ignore
    expect(off(middle)).toBeLessThan(2);
    // The smaller screen's fit is further out.
    expect(map.getZoom()).toBe(at.zoom);
  });

  it("while a hand holds the ground, it stays under the hand", async () => {
    await show([1300, 3000]);
    mouse("mousedown", 700);
    mouse("mousemove", 650);
    mouse("mousemove", 600);
    const under = map.containerPointToLatLng([600, 300]);
    await resize(1440, 560);
    expect(map.latLngToContainerPoint(under).distanceTo([600, 300])).toBeLessThan(1);
    mouse("mousemove", 500);
    expect(map.latLngToContainerPoint(under).distanceTo([500, 300])).toBeLessThan(1);
    mouse("mouseup", 500);
  });

  it("closer in, and in a map, the middle stays too", async () => {
    for (const view of [OCEAN, { kind: "map", mapId: "isle" } as const]) {
      await show([400, 300], view);
      const middle = map.getCenter();
      await resize(1000, 500);
      expect(off(middle)).toBeLessThan(2);
      expect(map.getZoom()).toBe(0);
      cleanup();
      await resize(1440, 700);
    }
  });
});

describe("lost at sea", () => {
  it("the open sea is a place to be: no slide, and one is on the ocean there (R-125)", async () => {
    await show([1300, 500], { kind: "map", mapId: "isle" });
    await drag(-2700);
    await pass(2000);
    // The isle is 2280 px off the screen's left edge, the reef 1280 off its right one.
    expect(x()).toBe(5000);
    expect(rests[0]).toBe(4000);
    expect(now).toEqual(OCEAN);
  });

  it("past the ocean's edge the canvas slides back to it, once", async () => {
    await show([300, 1500]);
    await drag(900);
    expect(x()).toBe(-600);
    await pass(2000);
    expect(x()).toBe(0);
    expect(rests).toEqual([-600, 0]);
    // The next move of the page's own is no zoom of the user's.
    await act(async () => map.setZoom(1, { animate: false }));
    expect(handoffs).toBe(0);
  });

  it("slow drags over a wide sea, with rests, reach the next land (R-125)", async () => {
    await show([1300, 3000]);
    for (let i = 0; i < 7; i++) {
      await drag(-900);
      await pass(2000);
      expect(x()).toBe(1300 + 900 * (i + 1));
    }
  });

  it("the hand gets no further past the edge than half a screen", async () => {
    await show([300, 1500]);
    await drag(1300);
    expect(x()).toBe(-720);
    await pass(2000);
    expect(x()).toBe(0);
  });

  /** Quick drags of `by` px, `rest` ms apart: each runs on by itself as the hand lets go. */
  async function flicks(times: number, by: number, rest: number) {
    const far: number[] = [];
    const note = () => far.push(Math.round(map.getCenter().lng));
    map.on("move", note);
    for (let i = 0; i < times; i++) {
      mouse("mousedown", 700);
      for (const part of [0.25, 0.5, 0.75, 1]) {
        await pass(10);
        mouse("mousemove", 700 + by * part);
      }
      mouse("mouseup", 700 + by);
      await pass(rest);
    }
    const left = far.length;
    await pass(8000);
    map.off("move", note);
    return { far, after: far.slice(left) };
  }

  it.each([
    [150, 750],
    [1000, 750],
    [150, -750],
  ])("quick drags, %i ms apart, never leave the ocean behind (%i px)", async (rest, by) => {
    await show([5000, 3000]);
    const { far } = await flicks(8, by, rest);
    // No further than the ocean's edge at the edge of the screen, and at rest in the middle of it.
    expect(Math.min(...far)).toBeGreaterThanOrEqual(-720);
    expect(Math.max(...far)).toBeLessThanOrEqual(10720);
    expect(x()).toBe(by > 0 ? 0 : 10000);
    expect(handoffs).toBe(0);
  });

  it("the run-on of a drag ends at the ocean's edge, not past it and back", async () => {
    await show([1000, 500]);
    const { far } = await flicks(1, 750, 0);
    expect(x()).toBe(0);
    expect(Math.min(...far)).toBe(0);
    // It slows down to the edge: always on, and in small steps at the end.
    const steps = far.slice(1).map((v, i) => far[i] - v);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(steps.at(-1)).toBeLessThan(5);
  });

  it("without an ocean a quick drag ends where the map still shows", async () => {
    await show([500, 500], { kind: "map", mapId: "isle" }, false, false, alone);
    await flicks(6, -750, 150);
    expect(map.getCenter().lng).toBeCloseTo(1000 - KEEP_PX + 720, -1);
  });

  it("without an ocean a drag looks for its maps once", async () => {
    await show([500, 500], { kind: "map", mapId: "isle" }, false, false, alone);
    scenes = 0;
    mouse("mousedown", 700);
    for (let i = 1; i <= 30; i++) mouse("mousemove", 700 - i * 60);
    expect(scenes).toBe(1);
    // Held where the isle is just off the screen.
    expect(map.getCenter().lng).toBeCloseTo(1000 + 720, 0);
    mouse("mouseup", -1100);
  });

  it("one flick runs on for about a screen at most, in the editor too", async () => {
    await show([5000, 3000], OCEAN, true);
    await flicks(1, -750, 0);
    expect(x()).toBeGreaterThan(6000);
    expect(x()).toBeLessThan(5000 + 750 + 1440);
  });

  it("jumps with reduced motion", async () => {
    calm = true;
    await show([300, 1500]);
    await drag(900);
    await pass(149);
    expect(x()).toBe(-600);
    await pass(2);
    expect(x()).toBe(0);
  });

  it("without an ocean it slides back until 80 px of the map shows", async () => {
    await show([1300, 500], { kind: "map", mapId: "isle" }, false, false, alone);
    await drag(-900);
    await pass(2000);
    expect(map.getCenter().lng).toBeCloseTo(1000 - KEEP_PX + 720, 0);
    expect(handoffs).toBe(0);
  });

  it("once the canvas rests, one is in the map one has dragged to; a link stays as it opened", async () => {
    // Opened on the sea west of the reef, though the link names the isle.
    await show([5000, 3500], { kind: "map", mapId: "isle" });
    expect(handoffs).toBe(0);
    await drag(-1500);
    expect(handoffs).toBe(0);
    const spot = map.getCenter();
    await pass(2000);
    expect(now).toEqual({ kind: "map", mapId: "reef" });
    // The same ground: 500, 500 of the reef.
    expect([spot.lng, map.getCenter().lng]).toEqual([6500, 500]);
    expect(handoffs).toBe(1);
    expect(panned).toBe(true);
  });

  it("asked to keep the view, it stays in the map one drew on", async () => {
    await show([5000, 3500], { kind: "map", mapId: "isle" }, false, true);
    await drag(-1500);
    await pass(2000);
    expect(now).toEqual({ kind: "map", mapId: "isle" });
    expect(handoffs).toBe(0);
  });

  it("the editor's map stays the one it was", async () => {
    await show([5000, 3500], { kind: "map", mapId: "isle" }, true);
    await drag(-1500);
    await pass(2000);
    expect(handoffs).toBe(0);
  });

  it("waits until the arrow key is let go", async () => {
    await show([9900, 1500]);
    map.getContainer().focus();
    for (let i = 0; i < 4; i++) {
      key("keydown");
      await pass(500);
    }
    expect(x()).toBe(10220);
    key("keyup");
    await pass(2000);
    expect(x()).toBe(10000);
  });

  it("a zoom, or the next drag, calls it off", async () => {
    await show([9700, 1500]);
    await drag(-900);
    await pass(50);
    wheel();
    await pass(2000);
    expect(x()).toBeGreaterThan(10500);

    await drag(-100);
    await pass(50);
    mouse("mousedown", 700);
    mouse("mousemove", 650);
    const held = x();
    await pass(2000);
    expect(x()).toBe(held);
    mouse("mouseup", 650);
    await pass(2000);
    expect(x()).toBeLessThan(held);
  });

  it("lets the editor work far out", async () => {
    await show([9700, 1500], OCEAN, true);
    await drag(-900);
    await pass(2000);
    expect(x()).toBe(10600);
  });

  it("is for the user's own pans only", async () => {
    await show([9700, 1500]);
    await act(async () => map.panBy([900, 0], { animate: false }));
    await pass(2000);
    expect(x()).toBe(10600);
  });

  it("a zoom in over open sea ends at the sea's own depth; a drag to it keeps the zoom (R-125)", async () => {
    const deep = deepWorldMap("isle", 1000, 1000, { zoom: { min: -1, max: 3 } });
    const world = buildMapTree({
      ...makeProject({ maps: [deep, deepWorldMap("reef", 1000, 1000)] }),
      ocean: { ...tree.ocean!, onOcean: tree.roots.map((n) => n.placement!) },
    });
    const zoomIn = async () => {
      for (let i = 0; i < 20; i++) {
        wheel(720, 350);
        await pass(300);
      }
    };
    // The isle ends at 3 and the reef at 2.
    for (const roam of [false, true]) {
      await show([4500, 3000], OCEAN, roam, false, world);
      await zoomIn();
      expect(map.getZoom()).toBe(2.5);
      cleanup();
    }
    await show([1980, 1500], OCEAN, false, false, world);
    await zoomIn();
    expect(map.getZoom()).toBe(3);
    await drag(-500);
    await pass(2000);
    await zoomIn();
    expect(map.getZoom()).toBe(3);
    expect(document.querySelector(".leaflet-control-zoom-in")).toHaveClass("leaflet-disabled");
  });
});
