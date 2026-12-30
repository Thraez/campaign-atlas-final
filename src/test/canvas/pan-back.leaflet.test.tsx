/** R-123 on the real Leaflet map: dragged or panned out to an empty sea, the canvas slides back to the nearest map. */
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
const OCEAN: CanvasView = { kind: "ocean" };
let handoffs: number;
/** What the canvas said of the last one. */
let panned: boolean | undefined;
/** The view on screen. */
let now: CanvasView;
/** Every place the map came to rest at. */
let rests: number[];

/** Zoom 0, so an ocean px is one on screen; `screen` 1440 x 700, `isle` 1000..2000. */
async function show(center: [number, number], view = OCEAN, roam = false, keepView = false) {
  function Page() {
    const [at, setAt] = useState<{ view: CanvasView; camera: CanvasCamera }>({
      view,
      camera: { center, zoom: 0 },
    });
    now = at.view;
    return (
      <AtlasCanvas
        tree={tree}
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
const wheel = () =>
  fire(map.getContainer(), new WheelEvent("wheel", { deltaY: -40, bubbles: true }));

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

/** The middle of the screen with 80 px of the isle's right edge on it. */
const REACH = 2000 - KEEP_PX + 720;

describe("lost at sea", () => {
  it("after a drag the canvas slides back until 80 px of the nearest map shows, once", async () => {
    await show([2300, 1500]);
    await drag(-900);
    expect(x()).toBe(3200);
    await pass(2000);
    expect(x()).toBe(REACH);
    expect(rests).toEqual([3200, REACH]);
    // The next move of the page's own is no zoom of the user's.
    await act(async () => map.setZoom(1, { animate: false }));
    expect(handoffs).toBe(0);
  });

  it("stays where it is while a map is within reach", async () => {
    await show([2300, 1500]);
    await drag(-300);
    await pass(2000);
    expect(rests).toEqual([2600]);
  });

  it("jumps with reduced motion", async () => {
    calm = true;
    await show([2300, 1500]);
    await drag(-900);
    await pass(149);
    expect(x()).toBe(3200);
    await pass(2);
    expect(x()).toBe(REACH);
  });

  it("from inside a map it finds the way back too, and stays in that view", async () => {
    await show([1300, 500], { kind: "map", mapId: "isle" });
    await drag(-900);
    await pass(2000);
    expect(map.getCenter().lng).toBeCloseTo(REACH - 1000, 0);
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

  it("asked to keep the view, it slides back but stays in the map one drew on", async () => {
    await show([5000, 3500], { kind: "map", mapId: "isle" }, false, true);
    await drag(-1500);
    await pass(2000);
    expect(now).toEqual({ kind: "map", mapId: "isle" });
    expect(handoffs).toBe(0);
  });

  it("slid back to another map, one is on the ocean that both lie on", async () => {
    await show([4000, 3500], { kind: "map", mapId: "isle" });
    await drag(-100);
    await pass(2000);
    expect(now).toEqual(OCEAN);
    expect(x()).toBe(7000 + KEEP_PX - 720);
    expect(handoffs).toBe(1);
  });

  it("the editor's map stays the one it was", async () => {
    await show([5000, 3500], { kind: "map", mapId: "isle" }, true);
    await drag(-1500);
    await pass(2000);
    expect(handoffs).toBe(0);
  });

  it("waits until the arrow key is let go", async () => {
    await show([2600, 1500]);
    map.getContainer().focus();
    for (let i = 0; i < 4; i++) {
      key("keydown");
      await pass(500);
    }
    expect(x()).toBe(2920);
    key("keyup");
    await pass(2000);
    expect(x()).toBe(REACH);
  });

  it("a zoom, or the next drag, calls it off", async () => {
    await show([2300, 1500]);
    await drag(-900);
    await pass(50);
    wheel();
    await pass(2000);
    expect(x()).toBeGreaterThan(3000);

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
    await show([2300, 1500], OCEAN, true);
    await drag(-900);
    await pass(2000);
    expect(x()).toBe(3200);
  });

  it("is for the user's own pans only", async () => {
    await show([2300, 1500]);
    await act(async () => map.panBy([900, 0], { animate: false }));
    await pass(2000);
    expect(x()).toBe(3200);
  });
});
