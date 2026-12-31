/** R-123 on the real Leaflet map: the canvas and its caller agree on where the map is, however it was moved. */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import L from "leaflet";
import { startTransition, useState, type ReactNode } from "react";
import { Polygon } from "react-leaflet";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasCamera, CanvasCameraState, CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { SETTLE_IDLE_MS } from "@/atlas/canvas/OceanZoomLimit";
import { depthAt } from "@/atlas/canvas/zoomDepth";
import { boxCentre, fromLatLng, oceanFitBox } from "@/atlas/canvas/canvasGeometry";
import { stackBySize } from "@/atlas/map/stackBySize";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { deepWorldMap } from "../helpers/deepWorld";
import { makeProject } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

// Leaflet takes a page without transforms (jsdom) for one that only has whole zoom levels.
(L.Browser as { any3d: boolean }).any3d = true;
(L.Browser as { touch: boolean }).touch = true;

let map: L.Map;
L.Map.addInitHook(function (this: L.Map) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  map = this;
});

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1440);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const SEA_HEIGHT = 6000;
const world = (reef: number) =>
  buildMapTree({
    ...makeProject({
      maps: [
        deepWorldMap("isle", 1000, 1000),
        deepWorldMap("town", 300, 300, {
          parent: "isle",
          frame: { x: 350, y: 350, width: 300, height: 300, rotation: 0 },
        }),
        deepWorldMap("wood", 60, 60, {
          parent: "isle",
          frame: { x: 900, y: 20, width: 60, height: 60, rotation: 0 },
        }),
        deepWorldMap("reef", 1000, 1000),
      ],
    }),
    ocean: {
      width: 10000,
      height: SEA_HEIGHT,
      sea: "default",
      onOcean: [
        { map: "isle", x: 1000, y: 1000, scale: 1, rotation: 0 },
        { map: "reef", x: 7000, y: 4000, scale: reef, rotation: 0 },
      ],
    },
  });
const tree = world(1);
const OCEAN: CanvasView = { kind: "ocean" };
const ISLE: CanvasView = { kind: "map", mapId: "isle" };

const nameOf = (v: CanvasView) => (v.kind === "map" ? v.mapId : "ocean");
let handoffs: string[];
let ask: (camera: CanvasCamera, glide?: boolean) => void;
beforeEach(() => {
  handoffs = [];
});

/** A page that follows the canvas when it has time, as the viewer does. */
function Page({
  view,
  camera,
  beside,
  children,
  on = tree,
}: {
  view: CanvasView;
  camera: CanvasCamera;
  beside?: ReactNode;
  children?: ReactNode;
  on?: typeof tree;
}) {
  const [at, setAt] = useState({ view, camera });
  const [glide, setGlide] = useState(0);
  ask = (c, gliding) => {
    if (gliding) setGlide((g) => g + 1);
    setAt((o) => ({ ...o, camera: c }));
  };
  return (
    <>
      <AtlasCanvas
        tree={on}
        view={at.view}
        camera={at.camera}
        glide={glide}
        onCameraChange={(c) => startTransition(() => setAt((o) => ({ ...o, camera: c })))}
        onViewChange={(v, c) => {
          handoffs.push(nameOf(v));
          setAt({ view: v, camera: c });
        }}
      >
        {children}
      </AtlasCanvas>
      {beside}
    </>
  );
}
/** The camera the page began with is on screen: Leaflet goes there with a transition. */
const arrived = async (zoom: number) => {
  await act(async () => {
    await vi.waitFor(() => {
      expect(map.getZoom()).toBe(zoom);
      expect((map as unknown as { _animatingZoom?: boolean })._animatingZoom).toBeFalsy();
    });
  });
};
const WHOLE = boxCentre(oceanFitBox(tree)!);
/** The ocean's fit, but for a pixel or two on screen. */
const expectWhole = () => {
  const [x, y] = fromLatLng(SEA_HEIGHT, map.getCenter());
  expect(Math.hypot(x - WHOLE[0], y - WHOLE[1]) * 2 ** map.getZoom()).toBeLessThan(2);
};
const centre = () => fromLatLng(SEA_HEIGHT, map.getCenter()).map(Math.round);

/** Turns the wheel in at a spot of the view, notch by notch. */
const wheelIn = async (spot: [number, number], height: number, notches: number, frameMs = 0) => {
  const at = map.latLngToContainerPoint([height - spot[1], spot[0]]);
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
      "Date",
    ],
  });
  if (frameMs) {
    const later = (f: FrameRequestCallback) =>
      setTimeout(() => f(performance.now()), frameMs) as unknown as number;
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation(later);
    vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => clearTimeout(id));
  }
  for (let i = 0; i < notches; i++) {
    await act(async () => {
      map.getContainer().dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -60,
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          cancelable: true,
        }),
      );
      await vi.advanceTimersByTimeAsync(200);
    });
  }
  await act(async () => {
    await vi.advanceTimersByTimeAsync(800);
  });
};

describe("a zoom in with the pointer near a map's edge", () => {
  it("goes into the map under the pointer once, though the centre lies in the sea", async () => {
    render(<Page view={OCEAN} camera={{ center: [500, 1500], zoom: -1.2 }} />);
    await arrived(-1.2);
    await wheelIn([1100, 1500], SEA_HEIGHT, 8);
    const { lng } = map.getCenter();
    expect(lng, "the centre is off the map").toBeLessThan(0);
    expect(handoffs).toEqual(["isle"]);
  });

  it("stays on the map under the pointer, though the centre lies in one inside it", async () => {
    // Beside the town's left edge, and the town over the middle of the screen.
    render(<Page view={ISLE} camera={{ center: [600, 500], zoom: 0.5 }} />);
    await arrived(0.5);
    await wheelIn([345, 500], 1000, 5);
    expect(map.getCenter().lng).toBeGreaterThan(350);
    expect(handoffs).toEqual([]);
  });

  it("beside a coast it is the land in the middle, once one gets no closer", async () => {
    render(<Page view={OCEAN} camera={{ center: [1700, 1300], zoom: -1.2 }} />);
    await arrived(-1.2);
    await wheelIn([2007.3, 1301.7], SEA_HEIGHT, 6);
    expect(handoffs, "not before the end").toEqual([]);
    await wheelIn([2007.3, 1301.7], SEA_HEIGHT, 20);
    expect(handoffs).toEqual(["isle"]);
  });

  it("gets just as close there on a slow device, whose zoom runs on long after the wheel", async () => {
    // A smaller reef's picture is sharper, so the open sea goes closer than the isle.
    const sharper = world(0.5);
    render(<Page on={sharper} view={OCEAN} camera={{ center: [1700, 1300], zoom: 0 }} />);
    await arrived(0);
    const size = map.getSize();
    const most = depthAt(sharper, OCEAN, [2007, 1300], size);
    // The middle of the screen lies on the isle, which goes less close than the water here.
    expect(depthAt(sharper, OCEAN, [1990, 1300], size)).toBeLessThan(most - 0.1);
    await wheelIn([2007, 1300], SEA_HEIGHT, 12, 250);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(handoffs).toEqual(["isle"]);
    expect(map.getZoom()).toBeCloseTo(most, 6);
  });
});

describe("a page that follows late", () => {
  const Slow = () => {
    const from = performance.now();
    while (performance.now() - from < 3);
    return null;
  };
  /** Something in the page that takes React a good while to draw. */
  const slow = () => Array.from({ length: 60 }, (_, i) => <Slow key={i} />);
  const START: CanvasCameraState = { center: [2500, 2000], zoom: -1 };
  const pan = (x: number) => map.panBy([x, 0], { animate: false });
  const later = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /** Until the map has got there, however slow the machine is. `live` then sees that it stays. */
  const there = (check: () => void) => vi.waitFor(check, { interval: 20, timeout: 15_000 });

  /** The same page, with its slow part drawn again at every camera. */
  function SlowPage() {
    const [camera, setCamera] = useState<CanvasCamera>(START);
    const [glide, setGlide] = useState(0);
    ask = (c, gliding) => {
      if (gliding) setGlide((g) => g + 1);
      setCamera(c);
    };
    return (
      <>
        <AtlasCanvas
          tree={tree}
          view={OCEAN}
          camera={camera}
          glide={glide}
          onCameraChange={(c) => startTransition(() => setCamera(c))}
        />
        {slow()}
      </>
    );
  }

  /** Runs outside `act`, which would leave React no work for later. */
  const live = async (run: () => Promise<void>) => {
    const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const was = g.IS_REACT_ACT_ENVIRONMENT;
    g.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      await run();
      await later(600);
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = was;
    }
  };

  it("does not pull the map back to where it was one move ago", async () => {
    render(<SlowPage />);
    await arrived(START.zoom);
    await live(async () => {
      const setView = vi.spyOn(map, "setView");
      pan(200);
      await later(60);
      pan(200);
      await later(600);
      expect(setView).not.toHaveBeenCalled();
    });
    expect(centre()).toEqual([3300, 2000]);
  });

  it("does go where the page asks, also to a place the canvas was at before", async () => {
    render(<SlowPage />);
    await arrived(START.zoom);
    await live(async () => {
      pan(200);
      await later(400);
      pan(200);
      // Back to the first move's place, while the second one is still on its way.
      ask({ center: [2900, 2000], zoom: -1 });
      await there(() => expect(centre()).toEqual([2900, 2000]));
    });
    expect(centre()).toEqual([2900, 2000]);
  });

  it("goes back to the whole view on Reset, before the page has heard of the pan", async () => {
    render(<SlowPage />);
    await arrived(START.zoom);
    await live(async () => {
      ask("fit");
      await vi.waitFor(() => expectWhole(), { interval: 5 });
      pan(200);
      expect(expectWhole).toThrow();
      ask("fit", true);
      await there(expectWhole);
    });
    expectWhole();
  });
});

describe("a pinch", () => {
  type Pinch = Record<"_onTouchStart" | "_onTouchMove" | "_onTouchEnd", (e: unknown) => void>;
  const fingers = (apart: number, x: number, y: number) => ({
    touches: [x - apart / 2, x + apart / 2].map((clientX) => ({ clientX, clientY: y })),
    preventDefault: () => {},
  });
  const frame = () => act(() => new Promise<void>((r) => setTimeout(r, 40)));
  /** Fingers `from` apart about `a` move to `to` apart about `b`, and lift once that is drawn. */
  const pinch = async (
    from: number,
    to: number,
    a: [number, number] = [700, 300],
    b: [number, number] = a,
  ) => {
    const touch = map.touchZoom as unknown as Pinch;
    await act(async () => {
      map.getContainer().dispatchEvent(new Event("touchstart"));
      touch._onTouchStart(fingers(from, ...a));
      touch._onTouchMove(fingers(to, ...b));
    });
    await frame();
    await act(async () => touch._onTouchEnd({}));
  };

  it("ends with one zoomend and then its moveend, each time", async () => {
    render(<Page view={OCEAN} camera={{ center: [4000, 3000], zoom: -1 }} />);
    await arrived(-1);
    const ends: string[] = [];
    map.on("zoomend moveend", (e) => ends.push(`${e.type} ${map.getZoom().toFixed(2)}`));
    await pinch(200, 150);
    await pinch(200, 150);
    const [once, twice] = [1, 2].map((n) => (-1 + n * Math.log2(0.75)).toFixed(2));
    expect(ends).toEqual([
      `zoomend ${once}`,
      `moveend ${once}`,
      `zoomend ${twice}`,
      `moveend ${twice}`,
    ]);
  });

  /** The ground at a spot of the screen, in the isle's pixels. */
  const groundAt = (spot: [number, number], height: number) =>
    fromLatLng(height, map.containerPointToLatLng(spot));

  it("goes into the map the fingers end on, also when they moved, and nothing on screen moves", async () => {
    render(<Page view={ISLE} camera={{ center: [430, 500], zoom: 0 }} />);
    await arrived(0);
    const [from, to]: [number, number][] = [
      [920, 350],
      [820, 380],
    ];
    const [x, y] = groundAt(from, 1000);
    await pinch(60, 240, from, to);
    expect(handoffs).toEqual(["town"]);
    const [tx, ty] = groundAt(to, 300);
    expect(tx + 350).toBeCloseTo(x, 0);
    expect(ty + 350).toBeCloseTo(y, 0);
    expect(map.getZoom()).toBeCloseTo(2, 6);
  });

  it("stays in a map the fingers never left, though they moved", async () => {
    render(
      <Page view={{ kind: "map", mapId: "town" }} camera={{ center: [80, 150], zoom: 1.3 }} />,
    );
    await arrived(1.3);
    await pinch(60, 180, [530, 350], [660, 350]);
    expect(handoffs).toEqual([]);
  });

  it("is forgotten once it is over: a wheel after it zooms about its own pointer", async () => {
    render(<Page view={ISLE} camera={{ center: [430, 500], zoom: 0 }} />);
    await arrived(0);
    // On the town, but not far enough to go in; then in beside it.
    await pinch(100, 150, [820, 350]);
    expect(handoffs).toEqual([]);
    await wheelIn([343, 500], 1000, 3);
    // Close enough to go into the town, not yet as close as one gets here.
    expect(map.getZoom()).toBeGreaterThan(1.3);
    expect(map.getZoom()).toBeLessThan(2.4);
    expect(handoffs).toEqual([]);
  });

  it("all the way out settles on the whole ocean", async () => {
    render(<Page view={OCEAN} camera={{ center: [2500, 2000], zoom: -2 }} />);
    await arrived(-2);
    await pinch(400, 50);
    expect(map.getZoom()).toBeCloseTo(map.getMinZoom(), 6);
    await act(async () => {
      await vi.waitFor(() => expectWhole(), { timeout: SETTLE_IDLE_MS + 2000 });
    });
  });
});

it("a map's outline lies over an area and under all else the page draws, also as outlines come and go", async () => {
  const square = (from: number, to: number): [number, number][] => [
    [from, from],
    [from, to],
    [to, to],
    [to, from],
  ];
  const { container } = render(
    <Page view={ISLE} camera={{ center: [250, 650], zoom: 1 }}>
      <Polygon
        positions={square(100, 900)}
        className="area"
        eventHandlers={{
          add: (e) => stackBySize((e.target as L.Polygon).getElement()!, square(100, 900)),
        }}
      />
      <Polygon positions={square(300, 700)} className="route" />
    </Page>,
  );
  await arrived(1);
  const comesTo = (...order: string[]) =>
    waitFor(() => {
      const paths = [...container.querySelectorAll(".leaflet-overlay-pane path")];
      const names = paths.map(
        (p) =>
          p.getAttribute("aria-label") ??
          ["area", "route"].find((c) => p.classList.contains(c)) ??
          "?",
      );
      expect(names).toEqual(order);
    });
  // Close by the town, the wood is off screen.
  await comesTo("area", "Open the map town", "route");
  await act(async () => ask({ center: [500, 500], zoom: 0 }));
  await arrived(0);
  await comesTo("area", "Open the map town", "Open the map wood", "route");
  await act(async () => ask({ center: [250, 650], zoom: 1 }));
  await comesTo("area", "Open the map town", "route");
});
