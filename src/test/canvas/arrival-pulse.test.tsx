/**
 * Q-05 on the canvas-glide fake map: a breadcrumb or Reset (the caller bumping
 * `glide`) pulses the frame it lands on once the glide lands; calm mode, a
 * plain zoom or pan, a camera change without a bump, a wheel handoff and a
 * glide stopped by the user never pulse.
 *
 * Zoom and pan are faked synchronously; `land()` ends a flight as Leaflet's
 * animation would. Timers are faked only for the pulse's own end.
 */
import type React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AtlasProject } from "@/atlas/content/schema";

type LL = { lat: number; lng: number };
type Handler = () => void;
type Bounds = [[number, number], [number, number]];

let landing: (() => void) | null = null;
const fake = {
  size: { x: 800, y: 600 },
  center: { lat: 0, lng: 0 } as LL,
  zoom: 0,
  options: { zoomSnap: 0, minZoom: -6 },
  _animatingZoom: false,
  handlers: new Map<string, Set<Handler>>(),
  on(ev: string, h: Handler) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, new Set());
    this.handlers.get(ev)!.add(h);
  },
  off(ev: string, h?: Handler) {
    if (h) this.handlers.get(ev)?.delete(h);
    else this.handlers.delete(ev);
  },
  fire(ev: string) {
    for (const h of [...(this.handlers.get(ev) ?? [])]) h();
  },
  getSize() {
    return this.size;
  },
  getCenter() {
    return this.center;
  },
  getZoom() {
    return this.zoom;
  },
  getMinZoom() {
    return this.options.minZoom;
  },
  getMaxZoom() {
    return 4;
  },
  moveTo(center: LL, zoom: number) {
    const zoomed = zoom !== this.zoom;
    if (zoomed) this.fire("zoomstart");
    this.fire("movestart");
    this.center = center;
    this.zoom = zoom;
    if (zoomed) this.fire("zoomend");
    this.fire("moveend");
  },
  setMinZoom: vi.fn(),
  setZoom: vi.fn(),
  invalidateSize: vi.fn(),
  container: document.createElement("div"),
  getContainer() {
    return this.container;
  },
  getPane(): HTMLElement | undefined {
    return undefined;
  },
  fitBounds: vi.fn((b: Bounds) => {
    fake.moveTo({ lat: (b[0][0] + b[1][0]) / 2, lng: (b[0][1] + b[1][1]) / 2 }, -1);
  }),
  setView: vi.fn((c: [number, number], z: number) => {
    fake.moveTo({ lat: c[0], lng: c[1] }, Math.max(z, fake.options.minZoom));
  }),
  // Q-01: the ocean floor slides to the fit with a pan (no zoomstart).
  panTo: vi.fn((c: [number, number]) => {
    fake.fire("movestart");
    fake.center = { lat: c[0], lng: c[1] };
    fake.fire("moveend");
  }),
  /** Leaflet's flyTo: zoomstart and movestart now, zoomend and moveend when it lands. */
  flyTo: vi.fn((c: [number, number], z: number) => {
    fake.fire("zoomstart");
    fake.fire("movestart");
    landing = () => {
      fake.center = { lat: c[0], lng: c[1] };
      fake.zoom = z;
      fake.fire("zoomend");
      fake.fire("moveend");
    };
  }),
  flyToBounds: vi.fn((b: Bounds) => {
    fake.flyTo([(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], -1);
  }),
};
const land = () =>
  act(() => {
    const l = landing;
    landing = null;
    l?.();
  });

vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("../helpers/reactLeafletMock");
  const SVGOverlay = ({ children }: { children?: React.ReactNode }) => <svg>{children}</svg>;
  // Keeps the layer options react-leaflet only reads at creation (not via pathOptions).
  const Polygon = (p: { className?: string; interactive?: boolean }) => (
    <div data-leaflet="Polygon" data-class={p.className} data-interactive={String(p.interactive)} />
  );
  return { ...makeReactLeafletModule(), SVGOverlay, Polygon, useMap: () => fake };
});

let reduceMotion = false;
vi.mock("@/hooks/use-reduce-motion", () => ({ useReduceMotion: () => reduceMotion }));

const { buildMapTree } = await import("@/atlas/ocean/mapTree");
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");
type Camera = import("@/atlas/canvas/AtlasCanvas").CanvasCamera;
type View = import("@/atlas/canvas/AtlasCanvas").CanvasView;

// ocean 3000x2000; isle 600x400 at (200,300) scale 1; cove 400x300 in the
// isle's frame (0,0)-(100,75), entered at isle zoom 2 (cove zoom = isle zoom - 2).
const project = {
  schemaVersion: 2,
  maps: [
    { id: "isle", name: "Isle", width: 600, height: 400, layers: [] },
    {
      id: "cove",
      name: "Cove",
      width: 400,
      height: 300,
      layers: [],
      parent: "isle",
      frame: { x: 0, y: 0, width: 100, height: 75, rotation: 0 },
      enterZoom: 2,
    },
  ],
  ocean: {
    width: 3000,
    height: 2000,
    sea: "default",
    onOcean: [{ map: "isle", x: 200, y: 300, scale: 1, rotation: 0 }],
  },
} as unknown as AtlasProject;
const world = buildMapTree(project);
const OCEAN: View = { kind: "ocean" };
const ISLE: View = { kind: "map", mapId: "isle" };
const COVE: View = { kind: "map", mapId: "cove" };

function mount(view: View, camera: Camera, onViewChange = vi.fn(), tree = world) {
  const onCameraChange = vi.fn();
  const el = (v: View, c: Camera, g: number) => (
    <AtlasCanvas
      tree={tree}
      view={v}
      camera={c}
      glide={g}
      onCameraChange={onCameraChange}
      onViewChange={onViewChange}
    />
  );
  let glide = 0;
  const r = render(el(view, camera, glide));
  return {
    onCameraChange,
    onViewChange,
    /** A plain camera or view change (a jump). */
    update: (v: View, c: Camera) =>
      act(() => {
        r.rerender(el(v, c, glide));
      }),
    /** A crumb or Reset: the same change with the glide counter bumped. */
    glideTo: (v: View, c: Camera) =>
      act(() => {
        glide += 1;
        r.rerender(el(v, c, glide));
      }),
  };
}

let now = 1000;
let clock: { mockRestore: () => void } | null = null;
beforeEach(() => {
  now = 1000;
  clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  reduceMotion = false;
  landing = null;
  fake.size = { x: 800, y: 600 };
  fake.center = { lat: 0, lng: 0 };
  fake.zoom = 0;
  fake.options.minZoom = -6;
  fake.handlers.clear();
  fake.container = document.createElement("div");
  for (const f of [fake.fitBounds, fake.setView, fake.flyTo, fake.flyToBounds]) f.mockClear();
});
afterEach(() => {
  cleanup();
  clock?.mockRestore();
});

const { ARRIVAL_PULSE_MS } = await import("@/atlas/canvas/ArrivalPulse");

const pulsing = () => document.querySelector("[data-arrival-pulse]") !== null;
const polygons = () => document.querySelectorAll('[data-leaflet="Polygon"]').length;
const isleZoom = (zoom = 1.2) => act(() => fake.moveTo({ lat: 1500, lng: 500 }, zoom));

describe("arrival pulse (Q-05)", () => {
  it("Reset pulses the map once its glide lands, and the pulse goes by itself", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const m = mount(ISLE, { center: [100, 100], zoom: 2 });
      const before = polygons();
      m.glideTo(ISLE, "fit");
      expect(pulsing()).toBe(false); // still flying
      land();
      expect(pulsing()).toBe(true);
      expect(polygons()).toBe(before + 1); // the isle's edge
      // Its class and click-through are layer options, not pathOptions.
      const pulse = document.querySelector('[data-class="atlas-arrival-pulse"]');
      expect(pulse?.getAttribute("data-interactive")).toBe("false");
      act(() => {
        vi.advanceTimersByTime(ARRIVAL_PULSE_MS);
      });
      expect(pulsing()).toBe(false);
      expect(polygons()).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a crumb up the tree pulses on landing, not on the cut before the glide", () => {
    const m = mount(COVE, { center: [200, 150], zoom: 1 });
    m.glideTo(ISLE, "fit");
    // the cut (setView) has fired its moveend; nothing yet
    expect(fake.setView).toHaveBeenCalled();
    expect(pulsing()).toBe(false);
    land();
    expect(pulsing()).toBe(true);
  });

  it("a town blended into the land has no edge to pulse (R-125)", () => {
    const [isle, cove] = project.maps;
    const layers = [{ id: "c", src: "c.webp", x: 0, y: 0, width: 400, height: 300, blended: true }];
    const maps = [isle, { ...cove, layers }] as AtlasProject["maps"];
    const m = mount(COVE, { center: [200, 150], zoom: 2 }, vi.fn(), buildMapTree({ ...project, maps })); // prettier-ignore
    m.glideTo(COVE, "fit");
    land();
    expect(document.querySelector('[data-class="atlas-arrival-pulse"]')).toBeNull();
  });

  it("the Ocean crumb pulses every placed map", () => {
    const m = mount(ISLE, { center: [300, 200], zoom: 2 });
    m.glideTo(OCEAN, { center: [1500, 1000], zoom: 0.5 });
    const before = polygons();
    land();
    expect(pulsing()).toBe(true);
    expect(polygons()).toBe(before + 1); // one top-level map in this tree
  });

  it("no pulse in calm mode (reduced motion)", () => {
    reduceMotion = true;
    const m = mount(ISLE, { center: [100, 100], zoom: 2 });
    m.glideTo(ISLE, "fit");
    land();
    m.glideTo(OCEAN, { center: [1500, 1000], zoom: 0.5 });
    land();
    expect(pulsing()).toBe(false);
  });

  it("no pulse on a plain zoom or pan, or a camera change without a bump", () => {
    const m = mount(OCEAN, { center: [1500, 1000], zoom: -2 });
    act(() => fake.moveTo({ lat: 1000, lng: 1400 }, -1.5)); // a zoom
    act(() => fake.moveTo({ lat: 900, lng: 1300 }, -1.5)); // a pan
    m.update(OCEAN, "fit");
    m.update(OCEAN, { center: [1200, 900], zoom: -1 });
    expect(pulsing()).toBe(false);
  });

  it("no pulse on a wheel handoff", () => {
    const m = mount(OCEAN, { center: [1500, 1000], zoom: 0 });
    fake.container.dispatchEvent(new Event("wheel"));
    isleZoom();
    expect(m.onViewChange).toHaveBeenCalledTimes(1);
    expect(pulsing()).toBe(false);
  });

  it("no pulse when the user stops the glide (a drag, or a wheel)", () => {
    const m = mount(OCEAN, { center: [1500, 1000], zoom: -2 });
    m.glideTo(OCEAN, { center: [500, 500], zoom: 1 });
    fake.container.dispatchEvent(new Event("mousedown"));
    landing = null; // the drag stops the flight
    act(() => {
      fake.center = { lat: 1400, lng: 600 };
      fake.fire("moveend");
    });
    expect(pulsing()).toBe(false);

    m.glideTo(OCEAN, { center: [1500, 1000], zoom: -1 });
    fake.container.dispatchEvent(new Event("wheel"));
    now += 40;
    landing = null;
    act(() => fake.moveTo({ lat: 1000, lng: 1500 }, -0.5));
    expect(pulsing()).toBe(false);
  });

  it("a stale pulse never comes back when its view returns", () => {
    const m = mount(ISLE, { center: [100, 100], zoom: 2 });
    m.glideTo(ISLE, "fit");
    land();
    expect(pulsing()).toBe(true);
    m.update(OCEAN, { center: [1500, 1000], zoom: -1 });
    expect(pulsing()).toBe(false);
    m.update(ISLE, { center: [100, 100], zoom: 2 });
    expect(pulsing()).toBe(false);
  });
  it("calm mode turned on mid-pulse clears it: turning calm off later replays nothing", () => {
    const m = mount(ISLE, { center: [100, 100], zoom: 2 });
    m.glideTo(ISLE, "fit");
    land();
    expect(pulsing()).toBe(true);
    reduceMotion = true; // calm on from the menu, outside the map
    m.update(ISLE, "fit");
    expect(pulsing()).toBe(false);
    reduceMotion = false; // calm off again, same view, nothing arrived
    m.update(ISLE, "fit");
    expect(pulsing()).toBe(false);
  });

  it("a glide that lands after calm mode turned on never pulses, then or later", () => {
    const m = mount(ISLE, { center: [100, 100], zoom: 2 });
    m.glideTo(ISLE, "fit");
    reduceMotion = true; // calm on while the flight carries on
    m.update(ISLE, "fit");
    land();
    expect(pulsing()).toBe(false);
    reduceMotion = false;
    m.update(ISLE, "fit");
    expect(pulsing()).toBe(false);
  });

  it("a resize mid-glide (invalidateSize: move, moveend, resize) is not the landing", () => {
    const m = mount(ISLE, { center: [100, 100], zoom: 2 });
    m.glideTo(ISLE, "fit");
    act(() => {
      fake.fire("move");
      fake.fire("moveend");
      fake.fire("resize");
    });
    expect(pulsing()).toBe(false);
    land();
    expect(pulsing()).toBe(true);
  });
});
