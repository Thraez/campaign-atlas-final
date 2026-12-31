/** R-123 on the real Leaflet map: the pins and names of every map on screen. */
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasPins, CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { apply } from "@/atlas/canvas/matrix";
import { placeInView } from "@/atlas/canvas/scene";
import type { MapPlacement } from "@/atlas/content/schema";
import { buildMapTree, type MapTree } from "@/atlas/ocean/mapTree";
import { nextView, type ViewCamera } from "@/atlas/ocean/zoomHandoff";
import { deepTree, deepTreeWith, deepWorldMap } from "../helpers/deepWorld";
import { makeEntity, makePlacement, makeProject } from "../helpers/makeProject";
import { screenSpot } from "../helpers/pinSpots";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
  // And it keeps the page's frame functions as it loads, so that its moves would run in real time,
  // beside the fake timers: an animated one began after `settle`, or before, as the machine was
  // fast. So it gets one that asks for whichever the page has now.
  const real = window.requestAnimationFrame.bind(window);
  const realCancel = window.cancelAnimationFrame.bind(window);
  const now = (fn: FrameRequestCallback): number =>
    window.requestAnimationFrame === now ? real(fn) : window.requestAnimationFrame(fn);
  const cancel = (id: number): void =>
    window.cancelAnimationFrame === cancel ? realCancel(id) : window.cancelAnimationFrame(id);
  window.requestAnimationFrame = now;
  window.cancelAnimationFrame = cancel;
});
vi.mock("@/hooks/use-reduce-motion", async (original) => ({
  ...(await original<object>()),
  useReduceMotion: () => !motion.on,
}));
const motion = vi.hoisted(() => ({ on: false }));
/** The canvas the pins are painted on, which jsdom lacks: what it was told last. */
interface Painted {
  x: number;
  y: number;
  name?: { text: string } | null;
  shown: number;
  named?: boolean;
}
const painted = vi.hoisted(() => ({
  on: false,
  /** Names whose picture can't be made. */
  not: (_text: string): boolean => false,
  now: [] as Painted[],
}));
vi.mock("@/atlas/canvas/pinSurface", () => ({
  pinSurface: () =>
    painted.on
      ? {
          markOf: () => ({}),
          nameOf: (_label: HTMLElement, text: string) => (painted.not(text) ? null : { text }),
          paint: (pins: Painted[]) => void (painted.now = [...pins]),
          clear: () => void (painted.now = []),
          remove: () => {},
        }
      : null,
}));
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

// Leaflet takes a page without transforms (jsdom) for one that only has whole zoom levels.
(L.Browser as { any3d: boolean }).any3d = true;

const VP = { width: 1000, height: 700 };
const OCEAN: CanvasView = { kind: "ocean" };
const on = (mapId: string): CanvasView => ({ kind: "map", mapId });

let mouse: boolean;
beforeEach(() => {
  mouse = true;
  heard.onEnterMap.mockReset();
  painted.on = false;
  motion.on = false;
  painted.now = [];
  painted.not = () => false;
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "Date",
      "performance",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });
  vi.stubGlobal("matchMedia", () => ({ matches: mouse }));
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(VP.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(VP.height);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "elementsFromPoint");
});

/** A capital, so a pin of the first rank, whose name always wants to stand. */
const pin = (
  title: string,
  mapId: string,
  x: number,
  y: number,
  more: Partial<MapPlacement> = {},
) => ({
  entity: makeEntity({ id: title.toLowerCase(), title, type: "capital" }),
  placement: makePlacement({
    id: `${title.toLowerCase()}@${mapId}`,
    entityId: title.toLowerCase(),
    mapId,
    x,
    y,
    ...more,
  }),
});
type Pin = ReturnType<typeof pin>;

function source(list: Pin[], more: Partial<CanvasPins> = {}) {
  return {
    placements: list.map((p) => p.placement),
    entityById: new Map(list.map((p) => [p.entity.id, p.entity])),
    onOpen: vi.fn(),
    onEnter: vi.fn(),
    ...more,
  };
}

/** All that waits for a free moment, done. */
const settle = () => act(async () => void (await vi.runAllTimersAsync()));

let map: L.Map;
let go: (view: CanvasView, camera: ViewCamera) => Promise<void>;
let view: CanvasView;
const heard = { onEnterMap: vi.fn<(id: string) => void>() };
/** Other pins, as a filter gives them. */
let give: (pins: CanvasPins) => void;
function Hold() {
  map = useMap();
  return null;
}
async function show(tree: MapTree, pins: CanvasPins, first: CanvasView, camera: ViewCamera) {
  function Page() {
    const [at, setAt] = useState({ view: first, camera });
    const [given, setGiven] = useState(pins);
    give = (next) => act(() => setGiven(next));
    view = at.view;
    go = async (v, c) => {
      act(() => setAt({ view: v, camera: c }));
      await settle();
    };
    return (
      <AtlasCanvas
        tree={tree}
        view={at.view}
        camera={at.camera}
        onCameraChange={(c) => setAt((o) => ({ ...o, camera: c }))}
        onViewChange={(v, c) => setAt({ view: v, camera: c })}
        pins={given}
        onEnterMap={heard.onEnterMap}
      >
        <Hold />
      </AtlasCanvas>
    );
  }
  render(<Page />);
  await settle();
}

const marks = () => [...document.querySelectorAll<HTMLElement>(".atlas-viewer-pin")];
const named = (title: string) => marks().find((m) => m.title.startsWith(title));
/** The element that holds a pin at its spot. */
const holder = (title: string) => named(title)!.parentElement!;
const visible = (title: string) => !!named(title) && Number(holder(title).style.opacity) > 0;
/** The names that stand, without the pointer or the focus. */
const standing = () =>
  [...document.querySelectorAll(".is-named > .atlas-pin-label")].map((l) => l.textContent).sort();
const tabStops = () =>
  marks()
    .filter((m) => m.tabIndex === 0)
    .map((m) => m.title.split(",")[0]);

const mouseOn = (el: Element, type: string, clientX: number) =>
  act(
    () =>
      void el.dispatchEvent(
        new MouseEvent(type, { clientX, clientY: 300, bubbles: true, which: 1 } as MouseEventInit),
      ),
  );

const WORLD = [
  pin("Mill", "isle", 1000, 800),
  pin("Lighthouse", "reef", 500, 500),
  pin("Market", "town", 1400, 1000),
  pin("Bar", "inn", 420, 620),
  pin("Barrel", "cellar", 400, 400),
];
const ground = (mapId: string, x: number, y: number) =>
  apply(placeInView(deepTree, OCEAN, mapId)!, [x, y]);

describe("round a zoom handoff", () => {
  it("every pin and name is the same element at the same place, all the way down", async () => {
    let at: ViewCamera = { center: ground("cellar", 400, 400), zoom: -3 };
    await show(deepTree, source(WORLD), OCEAN, at);
    const passed: string[] = [];
    for (let i = 0; i < 300 && passed.length < 4; i++) {
      at = { ...at, zoom: at.zoom + 0.1 };
      const r = nextView(deepTree, view, at, VP, { direction: "in" });
      if (r.kind === "stay") continue;
      await go(view, at);
      const all = () => [
        ...document.querySelectorAll<HTMLElement>(".atlas-pins__pin, .atlas-pins__name"),
      ];
      const before = all();
      const spots = before.map(screenSpot);
      const looks = before.map((e) => `${e.style.opacity} ${e.className}`);
      expect(marks().length).toBeGreaterThan(0);

      at = r.camera;
      await go(r.view, at);
      expect(all()).toEqual(before);
      all().forEach((e, n) => {
        const [x, y] = screenSpot(e);
        expect(Math.hypot(x - spots[n][0], y - spots[n][1])).toBeLessThan(0.1);
      });
      expect(all().map((e) => `${e.style.opacity} ${e.className}`)).toEqual(looks);
      passed.push(r.view.kind === "map" ? r.view.mapId : "ocean");
    }
    expect(passed).toEqual(["isle", "town", "inn", "cellar"]);
  });

  it("a map's pins show before one is in it, and one can press them there", async () => {
    const pins = source(WORLD);
    const into = placeInView(deepTree, on("isle"), "town")!;
    await show(deepTree, pins, on("isle"), { center: apply(into, [1400, 1000]), zoom: 0.2 });
    // As far in as one gets without entering the town.
    let at: ViewCamera = { center: apply(into, [1400, 1000]), zoom: 0.2 };
    const next = () => ({ ...at, zoom: at.zoom + 0.05 });
    while (nextView(deepTree, on("isle"), next(), VP, { direction: "in" }).kind === "stay")
      at = next();
    await go(on("isle"), at);
    expect(view).toEqual(on("isle"));
    expect(visible("Market")).toBe(true);
    fireEvent.click(named("Market")!, { detail: 1 });
    expect(pins.onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: "market", mapId: "town" }),
    );
  });

  it("the Tab key goes to the pins of the map one is in, the most important first", async () => {
    const mill = pin("Old Mill", "isle", 1900, 700, { pin: { priority: 2 } });
    const isle = { center: [1800, 1100] as [number, number], zoom: 0.5 };
    await show(deepTree, source([mill, ...WORLD]), on("isle"), isle);
    expect(tabStops()).toEqual(["Mill", "Old Mill"]);
    expect(screen.getByRole("group", { name: "isle" })).toContainElement(named("Mill")!);
    expect(document.querySelector('[data-pins="town"]')).toHaveAttribute("aria-hidden", "true");

    // A pin with the focus keeps it, and its place in the tab order, until it is left.
    act(() => named("Mill")!.focus());
    await go(OCEAN, { center: ground("isle", 1800, 1100), zoom: -0.5 });
    expect(document.activeElement).toBe(named("Mill"));
    act(() => named("Mill")!.blur());
    await settle();
    expect(tabStops()).toEqual([]);

    // A click puts the focus on a pin of another map: it is not hidden meanwhile.
    const group = named("Mill")!.closest("[data-pins]");
    expect(group).toHaveAttribute("aria-hidden", "true");
    act(() => named("Mill")!.focus());
    expect(group).not.toHaveAttribute("aria-hidden");
    act(() => named("Mill")!.blur());
    await settle();
    expect(group).toHaveAttribute("aria-hidden", "true");
  });
});

describe("a town with a pin (R-125, D10)", () => {
  const town = pin("Town", "isle", 1650, 1200, { opensMapId: "town" });
  const opens = (id: string) => (id === "town" ? "Town" : undefined);
  const mapNames = () =>
    [...document.querySelectorAll(".atlas-pins__name")].map((e) => e.textContent);
  const outlineOf = (name: string) =>
    document.querySelector(`path[aria-label="Open the map ${name}"]`);
  const NEAR: ViewCamera = { center: [1650, 1200], zoom: 0 };

  it("has one name, one stop for the Tab key, and says it once", async () => {
    await show(deepTree, source([town, ...WORLD], { opens }), on("isle"), NEAR);
    expect(mapNames()).toContain("port");
    expect(mapNames()).not.toContain("town");
    expect(standing()).toContain("TownOpens its map");
    expect(named("Town")!.title).toBe("Town, Capital, opens its map");
    // The outline says it; the pin is for the pointer.
    expect(outlineOf("town")).toHaveAttribute("tabindex", "0");
    expect(tabStops()).toEqual(["Mill"]);
    expect(named("Town")).toHaveAttribute("aria-hidden", "true");
    // With the focus from a click it is there for a screen reader, till it is left.
    act(() => named("Town")!.focus());
    expect(named("Town")).not.toHaveAttribute("aria-hidden");
    act(() => named("Town")!.blur());
    await settle();
    expect(named("Town")).toHaveAttribute("aria-hidden", "true");

    // Where the town is off screen it has no outline: then the pin is the stop.
    await go(on("isle"), { center: [3900, 2900], zoom: 1.5 });
    expect(outlineOf("town")).toBeNull();
    expect(tabStops()).toContain("Town");
    expect(named("Town")).not.toHaveAttribute("aria-hidden");
  });

  it("has the map's name without the pin", async () => {
    await show(deepTree, source(WORLD, { opens }), on("isle"), NEAR);
    expect(mapNames()).toContain("town");
  });

  it("never has two names or none on the way in", async () => {
    await show(deepTree, source([town, ...WORLD], { opens }), on("isle"), NEAR);
    for (let zoom = -1; zoom < 0.6; zoom += 0.1) {
      await go(on("isle"), { ...NEAR, zoom });
      expect(mapNames()).not.toContain("town");
      if (visible("Town")) expect(standing()).toContain("TownOpens its map");
    }
  });
});

describe("the name of a map one is near", () => {
  const at = (zoom: number): ViewCamera => ({ center: [1650, 1200], zoom });
  const town = pin("Town", "isle", 1650, 1200, { opensMapId: "town" });
  const opens = (id: string) => (id === "town" ? "Town" : undefined);
  const outline = () => document.querySelector<SVGPathElement>('path[aria-label="Open the map town"]')!; // prettier-ignore
  const own = () => [...document.querySelectorAll<HTMLElement>(".atlas-pins__name")].find((n) => n.textContent === "town"); // prettier-ignore
  const read = (el: HTMLElement, name: string) => Number(el.style.getPropertyValue(name));
  const load = async () => {
    for (const img of document.querySelectorAll('[data-canvas-map="town"] img'))
      fireEvent.load(img);
    await settle();
  };

  it("grows, stays until the picture is there, and then only answers the pointer and the focus", async () => {
    await show(deepTree, source(WORLD), on("isle"), at(-2));
    const small = read(own()!, "--grown");
    expect(small).toBeLessThan(0.3);
    expect(read(own()!, "--name")).toBe(1);
    await go(on("isle"), at(-0.05));
    expect(read(own()!, "--grown")).toBe(1);
    expect(read(own()!, "--name")).toBe(1);
    await load();
    expect(read(own()!, "--name")).toBe(0);
    expect(read(own()!, "--able")).toBe(1);

    const label = own()!.firstElementChild!;
    fireEvent.mouseOver(outline());
    expect(label).toHaveClass("is-hover");
    fireEvent.mouseOut(outline());
    expect(label).not.toHaveClass("is-hover");
    // One with an edge shows the focus there, and its name too.
    act(() => outline().focus());
    expect(label).toHaveClass("is-hover");
    expect(outline()).not.toHaveClass("is-hover");
    act(() => outline().blur());
    expect(label).not.toHaveClass("is-hover");
  });

  it("goes from its pin too, and comes back as the map's own, for the pointer", async () => {
    await show(deepTree, source([town, ...WORLD], { opens }), on("isle"), at(-1));
    expect(read(holder("Town"), "--name")).toBe(1);
    expect(read(holder("Town"), "--grown")).toBeLessThan(1);
    fireEvent.mouseOver(outline());
    // The pin's name stands: the other waits under it, not seen.
    expect(own()).toHaveAttribute("data-pointed");
    expect(read(own()!, "--late")).toBe(0);
    fireEvent.mouseOut(outline());
    expect(own()).toBeUndefined();

    await go(on("isle"), at(-0.05));
    await load();
    expect(read(holder("Town"), "--name")).toBe(0);
    expect(holder("Town")).toHaveClass("is-nameless");
    fireEvent.mouseOver(outline());
    expect(read(own()!, "--late")).toBe(1);
  });

  it.each([true, false])(
    "is there once for the pointer at every zoom, its pin's or its own (motion: %s)",
    async (moves) => {
      motion.on = moves;
      await show(deepTree, source([town, ...WORLD], { opens }), on("isle"), at(-3.09));
      fireEvent.mouseOver(outline());
      const seen: [pin: number, own: number][] = [];
      for (let zoom = -3.09; zoom < 0.3; zoom += 0.05) {
        act(() => void map.setView([1800, 1650], zoom, { animate: false }));
        await settle();
        await load();
        const el = named("Town")?.parentElement;
        const pins = el ? Number(el.style.opacity) * read(el, "--name") : 0;
        seen.push([pins, read(own()!, "--late")]);
      }
      for (const [pins, late] of seen) expect(pins + late).toBeCloseTo(1, 2);
      expect(seen[0]).toEqual([1, 0]);
      expect(seen.at(-1)).toEqual([0, 1]);
      expect(seen.some(([pins]) => pins > 0 && pins < 1)).toBe(moves);
    },
  );

  it("stays with its pin where there is no picture to say it", async () => {
    const pins = source([town, ...WORLD], { opens });
    await show(deepTree, pins, on("isle"), at(-0.05));
    // Not there yet.
    expect(visible("Town")).toBe(true);
    expect(read(holder("Town"), "--name")).toBe(1);
    await load();
    expect(visible("Town")).toBe(false);
    cleanup();
    const bare = deepTreeWith("town");
    bare.byId.get("town")!.map.layers = [];
    await show(bare, pins, on("isle"), at(-0.05));
    expect(visible("Town")).toBe(true);
    expect(read(holder("Town"), "--name")).toBe(1);
  });

  describe("in one movement from far to near", () => {
    const hut = pin("Hut", "isle", 1600, 1180);
    const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const fly = async (loads: boolean) => {
      const seen: { picture: number; hut: number; name: number; since: number }[] = [];
      let came = Infinity;
      act(() => void map.flyTo([1800, 1650], 0.8, { duration: 3, easeLinearity: 1 }));
      for (let t = 0; t < 2900; t += 50) {
        await advance(50);
        expect(document.querySelector("[data-canvas-view]")).toHaveAttribute("data-moving");
        const img = document.querySelector('[data-canvas-map="town"] img');
        if (loads && img && came === Infinity) {
          for (const i of document.querySelectorAll('[data-canvas-map="town"] img')) fireEvent.load(i); // prettier-ignore
          came = t;
        }
        const box = document.querySelector<HTMLElement>('[data-canvas-map="town"]');
        const name = own() ? read(own()!, "--name") : read(holder("Town"), "--name");
        const pinNow = Number(holder("Hut").style.opacity);
        seen.push({ picture: Number(box?.style.opacity ?? 0), hut: pinNow, name, since: t - came });
      }
      await settle();
      return seen;
    };

    it.each(["its own", "its pin's"])(
      "it goes as the picture comes, and so do the pins under it: %s",
      async (whose) => {
        motion.on = true;
        const list = whose === "its own" ? [hut, ...WORLD] : [town, hut, ...WORLD];
        await show(deepTree, source(list, { opens }), on("isle"), at(-2));
        act(() => void map.setView([1800, 1650], -2, { animate: false }));
        await settle();
        for (const visit of ["first", "second"]) {
          const seen = await fly(visit === "first");
          const there = seen.filter((s) => s.picture > 0 && (visit === "second" || s.since > 300));
          expect(there.length).toBeGreaterThan(5);
          for (const s of there) expect(s.hut).toBeCloseTo(1 - s.picture, 1);
          expect(there.some((s) => s.hut > 0.05 && s.hut < 0.95)).toBe(true);
          expect(seen[0].name).toBe(1);
          expect(seen.at(-1)!.name).toBe(0);
          // Never in one step.
          for (const k of ["hut", "name"] as const)
            seen.slice(1).forEach((s, i) => expect(seen[i][k] - s[k]).toBeLessThan(0.5));
          act(() => void map.setView([1800, 1650], -2, { animate: false }));
          await settle();
        }
      },
    );

    it("a picture that comes late, close by, takes them away in a fade, not in one frame", async () => {
      motion.on = true;
      await show(deepTree, source([hut, ...WORLD]), on("isle"), at(0.05));
      act(() => void map.setView([1800, 1650], 0.05, { animate: false }));
      await settle();
      expect(visible("Hut")).toBe(true);
      act(() => void map.fire("movestart"));
      for (const i of document.querySelectorAll('[data-canvas-map="town"] img')) fireEvent.load(i);
      await advance(125);
      for (const n of [Number(holder("Hut").style.opacity), read(own()!, "--name")]) {
        expect(n).toBeGreaterThan(0.2);
        expect(n).toBeLessThan(0.8);
      }
      await advance(200);
      const picture = Number(document.querySelector<HTMLElement>('[data-canvas-map="town"]')!.style.opacity); // prettier-ignore
      expect(picture).toBeGreaterThan(0.7);
      expect(Number(holder("Hut").style.opacity)).toBeCloseTo(1 - picture, 2);
      expect(read(own()!, "--name")).toBe(0);
    });
  });

  it("without a picture it goes only where one leaves the map, and the pins under it with it", async () => {
    const hut = pin("Hut", "isle", 1600, 1180);
    const bare = deepTreeWith("town");
    bare.byId.get("town")!.map.layers = [];
    for (const [tree, how] of [
      [bare, "none"],
      [deepTree, "failed"],
    ] as const) {
      await show(tree, source([town, hut, ...WORLD], { opens }), on("isle"), at(0));
      if (how === "failed")
        for (const i of document.querySelectorAll('[data-canvas-map="town"] img'))
          fireEvent.error(i);
      expect([visible("Town"), visible("Hut")]).toEqual([true, true]);
      act(() => void map.setView([1800, 1650], 3.5, { animate: false }));
      await act(async () => void (await vi.advanceTimersByTimeAsync(500)));
      expect([visible("Town"), visible("Hut")]).toEqual([false, false]);
      cleanup();
    }
  });

  it("the focus keeps it when the pointer has been on another map", async () => {
    await show(deepTree, source(WORLD), on("isle"), at(-0.05));
    await load();
    const label = own()!.firstElementChild!;
    const port = document.querySelector('path[aria-label="Open the map port"]')!;
    act(() => outline().focus());
    fireEvent.mouseOver(port);
    fireEvent.mouseOut(port);
    expect(label).toHaveClass("is-hover");
    cleanup();

    // Where its pin has the name, and its middle is off the screen.
    await show(deepTree, source([town, ...WORLD], { opens }), on("isle"), at(-0.05));
    await load();
    act(() => outline().focus());
    expect(own()).toHaveAttribute("data-pointed");
    fireEvent.mouseOver(document.querySelector('path[aria-label="Open the map port"]')!);
    fireEvent.mouseOut(document.querySelector('path[aria-label="Open the map port"]')!);
    expect(own()).toHaveAttribute("data-pointed");
  });

  it("a land on the ocean keeps its look: no name for the focus, and its own light", async () => {
    await show(deepTree, source([]), OCEAN, { center: ground("isle", 2000, 1500), zoom: -3 });
    const isle = document.querySelector<SVGPathElement>('path[aria-label="Open the map isle"]')!;
    const label = [...document.querySelectorAll(".atlas-canvas-label")].find((l) => l.textContent === "isle")!; // prettier-ignore
    expect(label).not.toHaveClass("atlas-canvas-label--inner");
    act(() => isle.focus());
    expect(label).not.toHaveClass("is-hover");
    fireEvent.mouseOver(isle);
    expect(label).toHaveClass("is-hover");
  });

  it("(hidden) is quieter than the name, and still said", async () => {
    const tree = deepTreeWith("town"); // a map of its own to rename
    tree.byId.get("town")!.map.name = "Town (hidden)";
    await show(tree, source(WORLD), on("isle"), at(-1));
    expect(document.querySelector(".atlas-canvas-label__note")).toHaveTextContent("(hidden)");
    expect(document.querySelector('path[aria-label="Open the map Town (hidden)"]')).not.toBeNull();
  });
});

describe("a town blended into the land (R-125)", () => {
  const NEAR: ViewCamera = { center: [1650, 1200], zoom: 0 };
  const blended = deepTreeWith("town");
  const town = pin("Town", "isle", 1650, 1200, { opensMapId: "town" });
  const opens = (id: string) => (id === "town" ? "Town" : undefined);
  const outlineOf = (name: string) =>
    document.querySelector<SVGPathElement>(`path[aria-label="Open the map ${name}"]`)!;
  const names = () => [...document.querySelectorAll<HTMLElement>(".atlas-pins__name")];
  const ringed = () => names().flatMap((n) => (n.dataset.focused ? [n.textContent] : []));
  const seen = (p: Element) => [p.getAttribute("stroke-opacity"), p.getAttribute("fill-opacity")];

  it("has no edge, at rest, under the pointer or pressed; a map with hard edges keeps its own", async () => {
    await show(blended, source(WORLD), on("isle"), NEAR);
    const path = outlineOf("town");
    expect(path).toHaveClass("atlas-canvas-frame--blended");
    expect(path).not.toHaveClass("atlas-canvas-frame--child");
    expect(path).toHaveClass("leaflet-interactive");
    expect(seen(path)).toEqual(["0", "0"]);
    fireEvent.mouseOver(path);
    fireEvent.pointerDown(path);
    expect(seen(path)).toEqual(["0", "0"]);
    const label = names().find((n) => n.textContent === "town")!.firstElementChild;
    expect(label).toHaveClass("is-hover", "is-pressed");
    fireEvent.pointerUp(window);
    expect(outlineOf("port")).toHaveClass("atlas-canvas-frame--child");
    expect(seen(outlineOf("port"))).not.toEqual(["0", "0"]);
  });

  it("the keyboard's focus is on its name, which is brought on screen, until it goes on", async () => {
    await show(blended, source(WORLD), on("isle"), NEAR);
    const pan = vi.spyOn(map, "panInside");
    act(() => outlineOf("town").focus());
    expect(ringed()).toEqual(["town"]);
    expect(pan).toHaveBeenCalledTimes(1);
    // One with an edge has the ring there.
    act(() => outlineOf("port").focus());
    expect(ringed()).toEqual([]);
    expect(pan).toHaveBeenCalledTimes(1);
  });

  describe("with the map on its way", () => {
    const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
    /** What ends and starts, in order, and where a map's middle is on screen. */
    const heard = () => {
      const log: string[] = [];
      map.on("movestart moveend zoomstart zoomend", (e) => void log.push(e.type));
      return log;
    };
    const canvas = () => document.querySelector("[data-canvas-view]")!;
    const spotOf = (lat: number, lng: number) => map.latLngToContainerPoint([lat, lng]);
    /** The town just outside the screen, at its left. */
    const BESIDE: ViewCamera = { center: [2200, 1200], zoom: 0 };
    let middle: L.LatLng;
    const beside = async (pins = source(WORLD)) => {
      motion.on = true;
      await show(blended, pins, on("isle"), BESIDE);
      // From here on moves run in real time.
      vi.useRealTimers();
      await wait(300);
      const c = map.getCenter();
      middle = L.latLng(c.lat, c.lng - 550);
      expect(spotOf(middle.lat, middle.lng).x).toBeLessThan(0);
    };

    it("a pan for the stop before ends first, with its end told, and the town comes on screen", async () => {
      await beside();
      const log = heard();
      act(() => void map.panBy([300, 0], { duration: 1 }));
      await wait(300);
      expect(log).toEqual(["movestart"]);
      act(() => outlineOf("town").focus());
      expect(log).toEqual(["movestart", "moveend", "movestart"]);
      await wait(900);
      expect(log).toEqual(["movestart", "moveend", "movestart", "moveend"]);
      expect(spotOf(middle.lat, middle.lng).x).toBeGreaterThan(0);
      expect(canvas()).not.toHaveAttribute("data-moving");
    });

    it.each(["outline", "pin"])(
      "a glide lands where it was going; then the %s comes on screen",
      async (what) => {
        // Beside the town, whose picture would take its place.
        const mill = pin("Mill", "isle", 1650, 1450);
        await beside(source([mill]));
        const log = heard();
        const c = map.getCenter();
        act(() => void map.flyTo([c.lat, c.lng + 300], 0.6, { duration: 0.5 }));
        await wait(200);
        const el = what === "pin" ? named("Mill")! : outlineOf("town");
        const pan = vi.spyOn(map, "panInside");
        act(() => el.focus());
        expect(document.activeElement).toBe(el);
        expect(pan).not.toHaveBeenCalled();
        expect(log).not.toContain("moveend");
        await wait(1300);
        expect(map.getZoom()).toBeCloseTo(0.6, 3);
        expect(log.filter((e) => e === "zoomend")).toHaveLength(1);
        expect(log.filter((e) => e === "moveend")).toHaveLength(2);
        expect(pan).toHaveBeenCalledTimes(1);
        expect(spotOf(middle.lat, middle.lng).x).toBeGreaterThan(0);
        expect(canvas()).not.toHaveAttribute("data-moving");
      },
    );

    it("nothing more moves if the focus has gone on by the time it lands", async () => {
      await beside();
      act(() => void map.flyTo(map.getCenter(), 0.6, { duration: 0.5 }));
      await wait(200);
      const pan = vi.spyOn(map, "panInside");
      act(() => outlineOf("town").focus());
      act(() => map.getContainer().focus());
      await wait(1300);
      expect(map.getZoom()).toBeCloseTo(0.6, 3);
      expect(pan).not.toHaveBeenCalled();
    });

    it.each(["outline", "pin"])(
      "the window that comes back leaves the map where it is: %s",
      async (what) => {
        await beside(source([pin("Mill", "isle", 1650, 1200)]));
        const el = what === "pin" ? named("Mill")! : outlineOf("town");
        act(() => el.focus());
        await wait(900);
        const pan = vi.spyOn(map, "panInside");
        /** As a browser does it: the element stays the active one, and hears of it all the same. */
        const windowGoes = (type: "blur" | "focus") =>
          act(() => {
            if (type === "focus") window.dispatchEvent(new Event(type));
            el.dispatchEvent(new FocusEvent(type));
            el.dispatchEvent(
              new FocusEvent(`focus${type === "blur" ? "out" : "in"}`, { bubbles: true }),
            );
            if (type === "blur") window.dispatchEvent(new Event(type));
          });
        windowGoes("blur");
        windowGoes("focus");
        await wait(50);
        expect(pan).not.toHaveBeenCalled();
        expect(ringed()).toEqual(what === "pin" ? [] : ["town"]);
        act(() => map.getContainer().focus());
        act(() => el.focus());
        expect(pan).toHaveBeenCalledTimes(1);
      },
    );
  });

  it("comes to blend, and no longer, while its outline is there: the same element, in its place", async () => {
    motion.on = true;
    const page = (tree: MapTree) => (
      <AtlasCanvas tree={tree} view={on("isle")} camera={NEAR} pins={source(WORLD)} />
    );
    const r = render(page(deepTree));
    await settle();
    const path = outlineOf("town");
    const place = () => [...path.parentElement!.children].indexOf(path);
    const was = place();
    const looks = () => ["child", "blended"].filter((l) => path.classList.contains(`atlas-canvas-frame--${l}`)); // prettier-ignore
    expect(looks()).toEqual(["child"]);
    act(() => path.focus());
    for (const [tree, look] of [
      [blended, "blended"],
      [deepTree, "child"],
    ] as const) {
      r.rerender(page(tree));
      await settle();
      expect(outlineOf("town")).toBe(path);
      expect(looks()).toEqual([look]);
      expect(path).toHaveClass("atlas-canvas-frame", "leaflet-interactive", "atlas-canvas-eased");
      expect(seen(path)[0] === "0").toBe(look === "blended");
      expect(place()).toBe(was);
      expect(document.activeElement).toBe(path);
      expect(ringed()).toEqual(look === "blended" ? ["town"] : []);
    }
  });

  it("a click puts no ring there", async () => {
    await show(blended, source(WORLD), on("isle"), NEAR);
    const path = outlineOf("town");
    vi.spyOn(path, "matches").mockReturnValue(false);
    act(() => path.focus());
    expect(ringed()).toEqual([]);
  });

  it("with a pin that has the name: the pin's name answers the pointer, the map's own the keyboard", async () => {
    motion.on = true;
    await show(blended, source([town, ...WORLD], { opens }), on("isle"), NEAR);
    const label = () => holder("Town").querySelector(".atlas-pin-label");
    fireEvent.mouseOver(outlineOf("town"));
    expect(label()).toHaveClass("is-hover");
    // Its own fade has to go on while the map moves.
    expect(label()).not.toHaveClass("atlas-canvas-eased");
    expect(outlineOf("town")).toHaveClass("atlas-canvas-eased");
    fireEvent.mouseOut(outlineOf("town"));
    expect(label()).not.toHaveClass("is-hover");
    expect(names().map((n) => n.textContent)).not.toContain("town");

    act(() => outlineOf("town").focus());
    expect(ringed()).toEqual(["town"]);
    expect(holder("Town").dataset.aside).toBe("true");
    act(() => outlineOf("town").blur());
    expect(names().map((n) => n.textContent)).not.toContain("town");
    expect(holder("Town").dataset.aside).toBeUndefined();
    fireEvent.mouseOver(outlineOf("town"));
    expect(label()).toHaveClass("is-hover");
  });

  it("nothing of the focus is left once its map is gone", async () => {
    await show(blended, source(WORLD), on("isle"), NEAR);
    act(() => outlineOf("town").focus());
    await go(on("isle"), { center: [3900, 2900], zoom: 1.5 });
    expect(outlineOf("town")).toBeNull();
    await go(on("isle"), NEAR);
    expect(ringed()).toEqual([]);
  });
});

describe("a map beside the current one", () => {
  it("shows its pins once the canvas is dragged there, and a press opens their story", async () => {
    const pins = source(WORLD);
    await show(deepTree, pins, on("isle"), { center: [3800, 1500], zoom: -1.3 });
    expect(visible("Lighthouse")).toBe(false);
    const pane = map.getPanes().mapPane;
    mouseOn(pane, "mousedown", 900);
    mouseOn(pane, "mousemove", 500);
    mouseOn(pane, "mousemove", 100);
    await act(async () => void (await vi.advanceTimersByTimeAsync(400))); // no run-on
    mouseOn(pane, "mouseup", 100);
    await settle();
    expect(visible("Lighthouse")).toBe(true);
    const light = named("Lighthouse")!;
    mouseOn(light, "mousedown", 500);
    mouseOn(light, "mouseup", 500);
    fireEvent.click(light, { detail: 1 });
    expect(pins.onOpen).toHaveBeenCalledWith(expect.objectContaining({ mapId: "reef" }));
    // The isle has gone off screen, and from this far out one is not in the reef yet.
    expect(view).toEqual(OCEAN);
  });
});

describe("the pin of the open story", () => {
  const HOME = { center: [2000, 1500] as [number, number], zoom: -1.5 };
  const crowd = Array.from({ length: 420 }, (_, i) =>
    pin(`C${i}`, "isle", 100 + (i % 25) * 150, 100 + Math.floor(i / 25) * 170),
  );
  const low = pin("Low", "isle", 2000, 1500, { pin: { priority: -5 } });
  const all = async () => {
    for (let i = 0; i < 30; i++) await settle();
  };

  it("is in the page however many more important ones there are, and so is one with the focus", async () => {
    const pins = source([...crowd, low]);
    await show(deepTree, pins, on("isle"), HOME);
    await all();
    expect(named("Low,")).toBeUndefined();
    cleanup();
    await show(deepTree, { ...pins, openId: "low" }, on("isle"), HOME);
    await all();
    expect(visible("Low,")).toBe(true);
    // The last one there is room for.
    const last = marks().at(-1)!;
    act(() => last.focus());
    await go(on("isle"), { ...HOME, zoom: -1.6 });
    await all();
    expect(document.activeElement).toBe(last);
    expect(last.isConnected).toBe(true);
  });

  it("has its name, also one whose name never stands", async () => {
    const quiet = pin("Quiet", "isle", 2000, 1500, { pin: { labelMode: "never" } });
    await show(deepTree, source([quiet]), on("isle"), HOME);
    expect(holder("Quiet")).not.toHaveTextContent("Quiet");
    cleanup();
    await show(deepTree, source([quiet], { openId: "quiet" }), on("isle"), HOME);
    expect(holder("Quiet")).toHaveTextContent("Quiet");
  });
});

describe("a pin, by pointer and by key", () => {
  const HOME = { center: [1000, 800] as [number, number], zoom: -0.5 };

  it("opens its story by a click, Enter or Space, and the map hears nothing of the click", async () => {
    const pins = source(WORLD);
    await show(deepTree, pins, on("isle"), HOME);
    const onMap = vi.fn();
    map.on("click", onMap);
    const mill = named("Mill")!;
    fireEvent.click(mill, { detail: 1 });
    fireEvent.keyDown(mill, { key: "Enter" });
    fireEvent.keyDown(mill, { key: " " });
    expect(pins.onOpen).toHaveBeenCalledTimes(3);
    // A key held down is one press.
    fireEvent.keyDown(mill, { key: "Enter", repeat: true });
    fireEvent.keyDown(mill, { key: "a" });
    expect(pins.onOpen).toHaveBeenCalledTimes(3);
    expect(onMap).not.toHaveBeenCalled();
  });

  it("does nothing when the press has dragged the map", async () => {
    const pins = source(WORLD);
    await show(deepTree, pins, on("isle"), HOME);
    const mill = named("Mill")!;
    mouseOn(mill, "mousedown", 500);
    mouseOn(mill, "mousemove", 540);
    mouseOn(mill, "mousemove", 580);
    mouseOn(mill, "mouseup", 580);
    fireEvent.click(mill, { detail: 1 });
    expect(pins.onOpen).not.toHaveBeenCalled();
    // A screen reader's press has no drag before it.
    fireEvent.click(mill, { detail: 0 });
    expect(pins.onOpen).toHaveBeenCalledTimes(1);
    await settle();
    mouseOn(mill, "mousedown", 500);
    mouseOn(mill, "mouseup", 500);
    fireEvent.click(mill, { detail: 1 });
    expect(pins.onOpen).toHaveBeenCalledTimes(2);
  });

  it("one that opens a map goes there, and says so; without that map it is plain", async () => {
    const gate = pin("Gate", "isle", 1000, 800, { opensMapId: "town" });
    const gone = pin("Well", "isle", 1200, 900, { opensMapId: "not-here" });
    const pins = source([gate, gone], { opens: (id) => (id === "town" ? "Town" : undefined) });
    await show(deepTree, pins, on("isle"), HOME);
    expect(named("Gate")).toHaveAccessibleName("Gate, Capital, opens the map Town");
    expect(holder("Gate")).toHaveTextContent("GateOpens Town");
    act(() => named("Gate")!.focus());
    fireEvent.keyDown(named("Gate")!, { key: "Enter" });
    expect(pins.onEnter).toHaveBeenCalledWith("town", "gate", gate.placement);
    // The pin goes with this view.
    expect(document.activeElement).toBe(map.getContainer());

    expect(named("Well")).toHaveAccessibleName("Well, Capital");
    expect(document.body.innerHTML).not.toContain("not-here");
    fireEvent.click(named("Well")!, { detail: 1 });
    expect(pins.onOpen).toHaveBeenCalledTimes(1);
  });

  it("goes by its own name, for a screen reader and the pointer too", async () => {
    await show(deepTree, source([pin("Lair", "isle", 1000, 800, { label: "Inn" })]), on("isle"), HOME); // prettier-ignore
    expect(document.querySelector('[data-pin="isle/lair@isle"]')).toHaveAccessibleName("Inn, Capital"); // prettier-ignore
    expect(document.body.innerHTML).not.toContain("Lair");
  });

  it("comes into view with the focus", async () => {
    await show(deepTree, source(WORLD), on("isle"), { center: [1700, 800], zoom: 0 });
    expect(screenSpot(holder("Mill"))[0]).toBeLessThan(0);
    act(() => named("Mill")!.focus());
    await settle();
    expect(screenSpot(holder("Mill"))[0]).toBeGreaterThanOrEqual(22);
  });

  it("tells its caller when the pointer comes and goes", async () => {
    const pins = source(WORLD, { onPeek: vi.fn(), onPeekLeave: vi.fn() });
    await show(deepTree, pins, on("isle"), HOME);
    fireEvent.mouseOver(named("Mill")!);
    expect(pins.onPeek).toHaveBeenCalledWith(
      expect.objectContaining({ entityId: "mill" }),
      expect.any(MouseEvent),
    );
    fireEvent.mouseOut(named("Mill")!);
    expect(pins.onPeekLeave).toHaveBeenCalledTimes(1);
  });

  describe("where the areas for a finger overlap (R-91)", () => {
    /** The Inn's middle at 100, the Mill's at 115, both 44 wide, the Mill on top. */
    async function crowded(x: number, { detail = 1, finger = true } = {}) {
      mouse = !finger;
      const pins = source([pin("Inn", "isle", 1000, 800), pin("Mill", "isle", 1020, 800)]);
      await show(deepTree, pins, on("isle"), HOME);
      const [inn, mill] = [named("Inn")!, named("Mill")!];
      const area = (left: number) => ({ x: left, y: 78, width: 44, height: 44 }) as DOMRect;
      inn.getBoundingClientRect = () => area(78);
      mill.getBoundingClientRect = () => area(93);
      document.elementsFromPoint = () => [mill, inn, document.body];
      fireEvent.click(mill, { clientX: x, clientY: 100, detail });
      return vi.mocked(pins.onOpen).mock.calls.map(([p]) => p.entityId);
    }
    it("a press opens the pin whose middle is nearest, once", async () => {
      expect(await crowded(101)).toEqual(["inn"]);
    });
    it("and the one on top when that is the nearest", async () => {
      expect(await crowded(112)).toEqual(["mill"]);
    });
    it("a press without a place, as a screen reader's, is for its own pin", async () => {
      expect(await crowded(0, { detail: 0 })).toEqual(["mill"]);
    });
    it("a mouse opens the pin that lit up", async () => {
      expect(await crowded(101, { finger: false })).toEqual(["mill"]);
    });
  });
});

describe("names", () => {
  const near = [
    pin("Hamlet", "isle", 1020, 800, { pin: { priority: 5 } }),
    pin("Crown", "isle", 1000, 800),
  ];

  it("where two would overlap the more important stands; further in both do", async () => {
    await show(deepTree, source(near), on("isle"), { center: [1000, 800], zoom: -0.5 });
    expect(standing()).toEqual(["Crown"]);
    const crown = holder("Crown");
    await go(on("isle"), { center: [1000, 800], zoom: 3 });
    expect(standing()).toEqual(["Crown", "Hamlet"]);
    await go(on("isle"), { center: [1000, 800], zoom: -0.5 });
    expect(standing()).toEqual(["Crown"]);
    expect(holder("Crown")).toBe(crown);
  });

  it("two pins of one note, which share an id, are two pins, and one gives way", async () => {
    const twice = [1000, 1020].map((x) => pin("Hamlet", "isle", x, 800));
    await show(deepTree, source(twice), on("isle"), { center: [1000, 800], zoom: -0.5 });
    expect(marks()).toHaveLength(2);
    expect(standing()).toEqual(["Hamlet"]);
  });

  it("until it is known which stand there are pins and no names; the old answer stays until a new one", async () => {
    const pins = source(near);
    render(
      <AtlasCanvas
        tree={deepTree}
        view={on("isle")}
        camera={{ center: [1000, 800], zoom: -0.5 }}
        pins={pins}
      >
        <Hold />
      </AtlasCanvas>,
    );
    await act(async () => {});
    expect(marks().length).toBeGreaterThan(0);
    expect(standing()).toEqual([]);
    await settle();
    expect(standing()).toEqual(["Crown"]);
    // The screen gets another size: the names are worked out again.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
    act(() => void map.invalidateSize({ animate: false }));
    expect(standing()).toEqual(["Crown"]);
    await settle();
    expect(standing()).toEqual(["Crown"]);
  });
});

describe("a name at the edge of the screen", () => {
  const LONG = "The Very Long Name of a Town";
  const tree = (() => {
    const t = deepTreeWith("town");
    t.byId.get("town")!.map.name = LONG;
    return t;
  })();
  const name = () => [...document.querySelectorAll<HTMLElement>(".atlas-pins__name")].find((n) => n.textContent === LONG)!; // prettier-ignore
  const shift = (el: HTMLElement) => ["--shift-x", "--shift-y"].map((k) => parseFloat(el.style.getPropertyValue(k) || "0")); // prettier-ignore
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
  });
  /** The town's middle is about this far from the left of the screen. */
  const at = (x: number, zoom = 0): ViewCamera => ({ center: [1650 + (VP.width / 2 - x) / 2 ** zoom, 1200], zoom }); // prettier-ignore

  it("a map's moves over until it is whole, and back when there is room", async () => {
    await show(tree, source([]), on("isle"), at(500));
    expect(name()).not.toHaveClass("is-shifted");
    await go(on("isle"), at(20));
    expect(name()).toHaveClass("is-shifted");
    expect(shift(name())[0]).toBeGreaterThan(0);
    expect(shift(name())[1]).toBe(0);
    await go(on("isle"), at(980));
    expect(shift(name())[0]).toBeLessThan(0);
    await go(on("isle"), at(500));
    expect(name()).not.toHaveClass("is-shifted");
    expect(shift(name())).toEqual([0, 0]);
  });

  describe("beside its map", () => {
    const sided = (nameSide: "left" | "below") => {
      const t = deepTreeWith("town");
      Object.assign(t.byId.get("town")!.map, { name: LONG, nameSide });
      return t;
    };

    it("one at the left is whole with the room of its sign, though that has faded", async () => {
      await show(sided("left"), source([]), on("isle"), at(500));
      expect(name()).toHaveAttribute("data-side", "left");
      expect(name()).not.toHaveClass("is-shifted");
      await go(on("isle"), at(200, 0.2));
      expect(name().style.getPropertyValue("--sign")).toBe("0");
      // Its left edge as the stylesheet has it: 1.45em (14px) and 2px beside its spot.
      const left = screenSpot(name())[0] - 200 - 1.45 * 14 - 2;
      expect(left).toBeLessThan(0);
      expect(left + shift(name())[0]).toBeGreaterThanOrEqual(0);
    });

    /** The name is 200 by 20 at (400, 300), as jsdom lays nothing out. */
    const lay = () =>
      vi.spyOn(name().firstElementChild!, "getBoundingClientRect").mockReturnValue({ left: 400, right: 600, top: 300, bottom: 320, height: 20 } as DOMRect); // prettier-ignore
    const pressAt = (el: Element, x: number, y = 310) =>
      fireEvent.click(el, { clientX: x, clientY: y, detail: 1 });
    const outline = () => document.querySelector(`path[aria-label="Open the map ${LONG}"]`)!;

    it("the pointer on the name is on the map", async () => {
      await show(sided("below"), source([]), on("isle"), at(500, -1));
      lay();
      const box = map.getContainer();
      const { onEnterMap } = heard;
      pressAt(box, 500);
      expect(onEnterMap.mock.calls).toEqual([["town"]]);
      pressAt(box, 610); // its sign
      expect(onEnterMap).toHaveBeenCalledTimes(2);
      pressAt(box, 390);
      pressAt(box, 500, 330);
      expect(onEnterMap).toHaveBeenCalledTimes(2);

      fireEvent.mouseMove(box, { clientX: 500, clientY: 310 });
      expect(outline()).toHaveClass("is-hover");
      expect(box).toHaveClass("is-on-name");
      // Over to the picture, and then off it.
      fireEvent.mouseOver(outline(), { clientX: 500, clientY: 299 });
      fireEvent.mouseMove(outline(), { clientX: 500, clientY: 299 });
      expect(outline()).toHaveClass("is-hover");
      expect(box).not.toHaveClass("is-on-name");
      fireEvent.mouseOut(outline(), { relatedTarget: box });
      expect(outline()).not.toHaveClass("is-hover");
      // And from the picture straight onto the name.
      fireEvent.mouseOver(outline(), { clientX: 500, clientY: 299 });
      fireEvent.mouseOut(outline(), { clientX: 500, clientY: 310, relatedTarget: box });
      fireEvent.mouseOver(box, { clientX: 500, clientY: 310, relatedTarget: outline() });
      expect(outline()).toHaveClass("is-hover");
      fireEvent.mouseMove(box, { clientX: 500, clientY: 330 });
      expect(outline()).not.toHaveClass("is-hover");
      fireEvent.mouseMove(box, { clientX: 500, clientY: 310 });
      fireEvent.mouseMove(box, { clientX: 500, clientY: 330 });
      expect(outline()).not.toHaveClass("is-hover");
    });

    it("a name that the map moves away from under the pointer lets go of it", async () => {
      await show(sided("below"), source([]), on("isle"), at(500, -1));
      const laid = lay();
      fireEvent.mouseMove(map.getContainer(), { clientX: 500, clientY: 310 });
      expect(outline()).toHaveClass("is-hover");
      laid.mockReturnValue({ left: 400, right: 600, top: 100, bottom: 120, height: 20 } as DOMRect);
      await go(on("isle"), at(480, -1));
      expect(outline()).not.toHaveClass("is-hover");
      expect(map.getContainer()).not.toHaveClass("is-on-name");
      // And off the map altogether.
      fireEvent.mouseMove(map.getContainer(), { clientX: 500, clientY: 110 });
      expect(outline()).toHaveClass("is-hover");
      map.getContainer().dispatchEvent(new MouseEvent("mouseleave"));
      await settle();
      expect(outline()).not.toHaveClass("is-hover");
    });

    it("what lies under it keeps its own press, and a faded name takes none", async () => {
      const mill = pin("Mill", "isle", 1700, 1700);
      const pins = source([mill]);
      await show(sided("below"), pins, on("isle"), at(500, -1));
      lay();
      pressAt(named("Mill")!, 500);
      expect(pins.onOpen).toHaveBeenCalledTimes(1);
      name().style.setProperty("--name", "0.2");
      pressAt(map.getContainer(), 500);
      expect(heard.onEnterMap).not.toHaveBeenCalled();
    });

    it("a name over its map's middle takes none", async () => {
      await show(tree, source([]), on("isle"), at(500, -1));
      lay();
      pressAt(map.getContainer(), 500);
      expect(heard.onEnterMap).not.toHaveBeenCalled();
    });
  });

  it("nothing is worked out while the map moves, only once it stands still", async () => {
    await show(tree, source([]), on("isle"), at(500));
    const set = vi.spyOn(name().style, "setProperty");
    act(() => {
      map.fire("movestart");
      map.panBy([480, 0], { animate: false });
    });
    expect(set.mock.calls.filter(([k]) => k === "--shift-x")).toEqual([]);
    await settle();
    expect(name()).toHaveClass("is-shifted");
  });

  it.each(["its own", "its pin's"])(
    "that of a map whose middle is off it comes on screen for the pointer: %s",
    async (whose) => {
      const opens = (id: string) => (id === "town" ? LONG : undefined);
      const town = pin(LONG, "isle", 1650, 1200, { opensMapId: "town" });
      const pins = source(whose === "its own" ? [] : [town], { opens });
      await show(tree, pins, on("isle"), at(-60));
      const el = () => (whose === "its own" ? name() : holder(LONG));
      const spot = screenSpot(el())[0];
      expect(spot).toBeLessThan(0);
      expect(el()).not.toHaveClass("is-shifted");
      const outline = document.querySelector(`path[aria-label="Open the map ${LONG}"]`)!;
      fireEvent.mouseOver(outline);
      expect(spot + shift(el())[0]).toBeGreaterThanOrEqual(100); // half the name's width
      expect(spot + shift(el())[0]).toBeLessThan(120);
      expect(el()).toHaveClass("is-apart");
      fireEvent.mouseOut(outline);
      expect(el()).not.toHaveClass("is-shifted");
      expect(el()).not.toHaveClass("is-apart");
    },
  );

  it("a pin's that opens a map moves too, other pins' names stay", async () => {
    const opens = (id: string) => (id === "town" ? LONG : undefined);
    const town = pin(LONG, "isle", 1650, 1200, { opensMapId: "town" });
    const mill = pin("The Mill by the River", "isle", 1700, 1700);
    await show(tree, source([town, mill], { opens }), on("isle"), at(20, -1));
    expect(holder(LONG)).toHaveClass("is-shifted");
    expect(shift(holder(LONG))[0]).toBeGreaterThan(0);
    expect(visible("The Mill")).toBe(true);
    expect(screenSpot(holder("The Mill"))[0]).toBeLessThan(100); // half its name's width
    expect(holder("The Mill")).not.toHaveClass("is-shifted");
  });

  describe("whose pin or map is another in the middle of a move", () => {
    const opens = (id: string) => (id === "town" ? LONG : undefined);
    const town = (title = LONG) => ({ ...pin(title, "isle", 1650, 1200, { id: "t", opensMapId: "town" }) }); // prettier-ignore
    const drag = (by: number) => act(() => void map.panBy([by, 0], { animate: false }));

    it("a pin's goes back to its spot, and stays whole where it still has to", async () => {
      await show(tree, source([town()], { opens }), on("isle"), at(20, -1));
      const el = holder(LONG);
      const was = shift(el);
      expect(was[0]).toBeGreaterThan(0);
      drag(5);
      give(source([town()], { opens }));
      expect(holder(LONG)).toBe(el);
      expect(shift(el)).toEqual(was); // as long as it moves
      drag(-5);
      await settle();
      expect(shift(el)).toEqual(was);

      drag(-400);
      give(source([town()], { opens }));
      await settle();
      expect(holder(LONG)).toBe(el);
      expect(el).not.toHaveClass("is-shifted");
      expect(shift(el)).toEqual([0, 0]);
    });

    it("a new short name has the room it needs, not that of the old one", async () => {
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return this.textContent!.startsWith("Ox") ? 30 : 200;
      });
      await show(tree, source([town()], { opens }), on("isle"), at(20, -1));
      const el = holder(LONG);
      expect(el).toHaveClass("is-shifted");
      drag(1);
      give(source([town("Ox")], { opens: (id) => (id === "town" ? "Ox" : undefined) }));
      await settle();
      expect(holder("Ox")).toBe(el);
      expect(el).not.toHaveClass("is-shifted");
      expect(shift(el)).toEqual([0, 0]);
    });

    it("a map's own goes back to its spot too", async () => {
      const renamed = (to: string) => {
        const t = deepTreeWith("town");
        t.byId.get("town")!.map.name = to;
        return t;
      };
      const page = (t: MapTree, x: number) => (
        <AtlasCanvas tree={t} view={on("isle")} camera={at(x)} pins={none}>
          <Hold />
        </AtlasCanvas>
      );
      const none = source([]);
      const { rerender } = render(page(tree, 20));
      await settle();
      const el = name();
      expect(el).toHaveClass("is-shifted");
      drag(-1);
      rerender(page(renamed("Ox"), 500));
      await settle();
      expect(el).toBeInTheDocument();
      expect(el.textContent).toBe("Ox");
      expect(el).not.toHaveClass("is-shifted");
      expect(shift(el)).toEqual([0, 0]);
    });
  });

  it("eases over at rest only, and not with reduced motion", async () => {
    for (const eases of [true, false]) {
      motion.on = eases;
      await show(tree, source([]), on("isle"), at(500));
      // jsdom never ends Leaflet's own animated move, so straight there.
      act(() => void map.setView([1800, at(20).center[0]], 0, { animate: false }));
      await settle();
      expect(name()).toHaveClass("is-shifted");
      expect(name().classList.contains("is-shifting")).toBe(eases);
      act(() => void map.panBy([-3, 0], { animate: false }));
      expect(name()).toHaveClass("is-shifted");
      expect(name()).not.toHaveClass("is-shifting");
      cleanup();
    }
  });

  it("not onto another name that stands", async () => {
    // On screen, where the isle lies turned, its name is just right of the town's.
    const beside = pin("Crown", "isle", 1650 + 233, 1200 - 38);
    await show(tree, source([]), on("isle"), at(20));
    const far = shift(name())[0];
    expect(far).toBeGreaterThan(0);
    give(source([beside]));
    await settle();
    expect(standing()).toContain("Crown");
    expect(name()).not.toHaveClass("is-shifted");
  });
});

describe("many pins", () => {
  const crowd = () =>
    Array.from({ length: 700 }, (_, i) =>
      pin(`Farm${i}`, "isle", 100 + (i % 70) * 50, 100 + Math.floor(i / 70) * 250),
    );

  it("those of a map one zooms to come in on the way, and the rest are back at the end", async () => {
    await show(deepTree, source([...crowd(), pin("Market", "town", 1400, 1000)]), on("isle"), {
      center: [2000, 1500],
      zoom: -2,
    });
    for (let i = 0; i < 15; i++) await settle(); // a batch each
    expect(marks()).toHaveLength(300);
    expect(named("Market")).toBeUndefined();
    const [x, y] = apply(placeInView(deepTree, on("isle"), "town")!, [1400, 1000]);
    // It moves on every 50 ms: never still.
    for (let i = 0; i < 40; i++) {
      const zoom = Math.min(1.2, -2 + i / 5);
      act(() => void map.setView([3000 - y, x + (i % 2)], zoom, { animate: false }));
      await act(async () => void (await vi.advanceTimersByTimeAsync(50)));
    }
    expect(visible("Market")).toBe(true);
    expect(marks().length).toBeLessThanOrEqual(300);
    await settle();
    // Every pin of the isle the Tab key can reach has its place again, also beside the screen.
    const drawn = (m: HTMLElement) =>
      Number(m.parentElement!.style.opacity) > 0 && !m.parentElement!.matches(".is-away");
    const farms = marks().filter((m) => m.title.startsWith("Farm") && drawn(m));
    expect(farms.length).toBeGreaterThan(100);
    const toScreen = placeInView(deepTree, on("isle"), "isle")!;
    for (const farm of farms) {
      const i = Number(farm.title.match(/\d+/)![0]);
      const at = apply(toScreen, [100 + (i % 70) * 50, 100 + Math.floor(i / 70) * 250]);
      const p = map.latLngToContainerPoint([3000 - at[1], at[0]]);
      const spot = screenSpot(farm.parentElement!);
      expect(Math.hypot(spot[0] - p.x, spot[1] - p.y)).toBeLessThan(1);
    }
  });

  /** A zoom that goes on: with reduced motion one step alone is painted by no canvas. */
  const zoomTo = (zoom: number) => {
    for (const z of [zoom - 0.01, zoom])
      act(() => void map.setView(map.getCenter(), z, { animate: false }));
  };
  const farms = () =>
    Array.from({ length: 200 }, (_, i) =>
      pin(`Farm${i}`, "isle", 100 + (i % 20) * 180, 100 + Math.floor(i / 20) * 250, {
        pin: { labelMode: "always" },
      }),
    );

  it("stay elements in a single zoom step with reduced motion", async () => {
    painted.on = true;
    await show(deepTree, source(farms()), on("isle"), { center: [2000, 1500], zoom: -2 });
    for (let i = 0; i < 15; i++) await settle();
    const step = (zoom: number) =>
      act(() => void map.setView(map.getCenter(), zoom, { animate: false }));
    step(-1.9);
    expect(document.querySelector(".is-painted")).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(250)));
    step(-1.8);
    expect(document.querySelector(".is-painted")).toBeNull();
    step(-1.7); // a second one at once: the zoom goes on
    expect(document.querySelector(".is-painted")).not.toBeNull();
  });

  it("fade their names from where they are, also after a painting that was cut short", async () => {
    painted.on = true;
    motion.on = true;
    await show(deepTree, source(farms()), on("isle"), { center: [2000, 1500], zoom: -2 });
    for (let i = 0; i < 15; i++) await settle();
    const coming = () => painted.now.filter((p) => p.named && p.shown < 1);
    const step = (zoom: number) =>
      act(() => void map.setView(map.getCenter(), zoom, { animate: false }));
    step(-1.99);
    step(-1.2);
    expect(coming().length).toBeGreaterThan(0);
    fireEvent.pointerDown(map.getContainer());
    expect(painted.now).toEqual([]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    step(-1.7);
    const going = painted.now.filter((p) => p.name && !p.named);
    expect(going.length).toBeGreaterThan(0);
    expect(going.every((p) => p.shown === 1)).toBe(true); // the first picture of their fade
  });

  it("are painted while the map zooms, each at its spot, and are elements again at rest", async () => {
    painted.on = true;
    const list = crowd().map((p) => ({ ...p, entity: { ...p.entity, type: "npc" as const } }));
    const pins = source(list);
    await show(deepTree, pins, on("isle"), { center: [2000, 1500], zoom: -2 });
    for (let i = 0; i < 15; i++) await settle();
    const away = () => document.querySelectorAll(".is-painted").length;
    const spotOf = (i: number) => {
      const at = apply(placeInView(deepTree, on("isle"), "isle")!, [
        100 + (i % 70) * 50,
        100 + Math.floor(i / 70) * 250,
      ]);
      const p = map.latLngToContainerPoint([3000 - at[1], at[0]]);
      return [p.x, p.y];
    };
    expect(away()).toBe(0);
    await act(async () => void (await vi.advanceTimersByTimeAsync(300))); // the last to come are in
    zoomTo(-1.95);
    expect(painted.now.length).toBeGreaterThanOrEqual(40);
    expect(away()).toBeGreaterThanOrEqual(painted.now.length);
    const spots = list.map((_, i) => spotOf(i));
    for (const { x, y } of painted.now) {
      expect(Math.min(...spots.map((s) => Math.hypot(s[0] - x, s[1] - y)))).toBeLessThan(1.5);
    }
    // One is in the page once: as an element or painted.
    const shown = marks().filter((m) => !m.closest(".is-painted, .is-away, .is-unseen"));
    expect(shown.length + away()).toBeLessThanOrEqual(300);

    // A press brings the elements back at once, at their spots.
    fireEvent.pointerDown(map.getContainer());
    expect(away()).toBe(0);
    expect(painted.now).toEqual([]);
    zoomTo(-1.9);
    expect(away()).toBeGreaterThan(0);
    await settle();
    expect(away()).toBe(0);
    expect(painted.now).toEqual([]);
    for (const m of marks().filter((e) => !e.closest(".is-unseen"))) {
      const [x, y] = screenSpot(m.parentElement!);
      const to = spotOf(Number(m.title.match(/\d+/)![0]));
      expect(Math.hypot(x - to[0], y - to[1])).toBeLessThan(1.5);
    }
  });

  it("have their names painted too, those that stand and no others, and keep them at rest", async () => {
    painted.on = true;
    painted.not = (text) => /7$/.test(text);
    const list = farms();
    await show(deepTree, source(list), on("isle"), { center: [2000, 1500], zoom: -2 });
    for (let i = 0; i < 15; i++) await settle();
    for (const zoom of [-1.95, -1.5, -1]) {
      zoomTo(zoom);
      await act(async () => void (await vi.advanceTimersByTimeAsync(180))); // the last are in
      const paintedPins = [...document.querySelectorAll<HTMLElement>(".is-painted")].filter(
        (el) => !el.matches(".is-away"),
      );
      const inPicture = painted.now.filter((p) => p.name).map((p) => p.name!.text);
      expect(painted.now.filter((p) => p.name).every((p) => p.shown === 1)).toBe(true);
      expect(inPicture.length).toBeGreaterThan(0);
      // One whose name can't be painted keeps its element.
      expect(inPicture.filter((t) => /7$/.test(t))).toEqual([]);
      const texts = new Map(
        paintedPins.map((el) => [el.querySelector(".atlas-pin-label")!.textContent!, el]),
      );
      await settle();
      expect(document.querySelector(".is-painted")).toBeNull();
      const stand = [...texts].filter(([, el]) => el.matches(".is-named:not(.is-unseen)"));
      expect(inPicture.sort()).toEqual(
        stand
          .map(([text]) => text)
          .filter((t) => !/7$/.test(t))
          .sort(),
      );
      // The names are there at once, and fade again from then on.
      await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
      expect(document.querySelector(".is-back")).toBeNull();
    }
  });

  it("that a filter takes away in the middle of a zoom leave the painting at once", async () => {
    painted.on = true;
    const list = crowd().map((p) => ({ ...p, entity: { ...p.entity, type: "npc" as const } }));
    await show(deepTree, source(list), on("isle"), { center: [2000, 1500], zoom: -2 });
    for (let i = 0; i < 15; i++) await settle();
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    zoomTo(-1.95);
    expect(painted.now.length).toBeGreaterThanOrEqual(40);
    give(source(list.slice(0, 3)));
    expect(marks().length).toBeLessThanOrEqual(3);
    expect(painted.now.length).toBeLessThanOrEqual(3);
    give(source([]));
    expect(painted.now).toEqual([]);
  });

  it("stay elements where they are few", async () => {
    painted.on = true;
    await show(deepTree, source(crowd().slice(0, 8)), on("isle"), {
      center: [2000, 1500],
      zoom: -2,
    });
    zoomTo(-1.9);
    expect(painted.now).toEqual([]);
    expect(document.querySelector(".is-painted")).toBeNull();
  });

  it("come a few at a time, the most important first, and never more than 300", async () => {
    const list = Array.from({ length: 700 }, (_, i) =>
      pin(`Farm${i}`, "isle", 100 + (i % 70) * 50, 100 + Math.floor(i / 70) * 250, {
        pin: { priority: 7 },
      }),
    );
    list.push(pin("Crown", "isle", 1800, 1200));
    const waiting: IdleRequestCallback[] = [];
    vi.stubGlobal("requestIdleCallback", (run: IdleRequestCallback) => waiting.push(run));
    vi.stubGlobal("cancelIdleCallback", (id: number) => (waiting[id - 1] = () => {}));
    /** One free moment of the browser's. */
    const pump = () =>
      act(async () =>
        waiting.splice(0).forEach((run) => run({ didTimeout: false, timeRemaining: () => 8 })),
      );
    render(
      <AtlasCanvas
        tree={deepTree}
        view={on("isle")}
        camera={{ center: [2000, 1500], zoom: -2 }}
        pins={source(list)}
      />,
    );
    await act(async () => {});
    expect(named("Crown")).toBeDefined();
    let had = marks().length;
    expect(had).toBeLessThanOrEqual(40);
    while (waiting.length > 0) {
      await pump();
      expect(marks().length - had).toBeLessThanOrEqual(20);
      had = marks().length;
    }
    expect(had).toBe(300);
  });
});

describe("a map that wraps", () => {
  it("has its pins on the copies beside it too; those are no second stops for the Tab key", async () => {
    const tree = buildMapTree({
      ...makeProject({ maps: [deepWorldMap("globe", 1000, 800, { wrapX: true })] }),
      ocean: {
        width: 4000,
        height: 3000,
        sea: "default",
        onOcean: [{ map: "globe", x: 1500, y: 1000, scale: 1, rotation: 0 }],
      },
    });
    const pins = source([pin("Crown", "globe", 100, 400)]);
    await show(tree, pins, on("globe"), { center: [900, 400], zoom: 0.5 });
    const all = marks();
    expect(all).toHaveLength(3);
    expect(tabStops()).toEqual(["Crown"]);
    const xs = all.map((m) => screenSpot(m.parentElement!)[0]).sort((a, b) => a - b);
    const width = 1000 * 2 ** map.getZoom();
    expect(xs[1] - xs[0]).toBeCloseTo(width, 1);
    expect(xs[2] - xs[1]).toBeCloseTo(width, 1);
    fireEvent.click(
      all.find((m) => m.tabIndex === -1)!,
      { detail: 1 },
    );
    expect(pins.onOpen).toHaveBeenCalledTimes(1);
  });
});
