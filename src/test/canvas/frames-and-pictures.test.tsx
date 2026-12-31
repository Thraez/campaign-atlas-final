/**
 * P-07: frames and pictures that respond. Through a react-leaflet mock that
 * stands in for the Leaflet element the classes land on: an outline's path. The
 * map's name beside it, the pictures and their drawn chart paper are elements of
 * our own (`PinLayer`, `ScenePicture`, R-123).
 */
import fs from "node:fs";
import path from "node:path";
import React, { useEffect, useRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapTree, MapTreeNode } from "@/atlas/ocean/mapTree";

type Handlers = Record<string, (e: unknown) => void>;

vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("../helpers/reactLeafletMock");
  const base = makeReactLeafletModule();
  const json = (v: unknown) => JSON.stringify(v ?? null);
  return {
    ...base,
    // An outline: its path, and the Leaflet layer the `add` event hands over.
    Polygon: ({
      children,
      pathOptions,
      className,
      eventHandlers,
    }: {
      children?: React.ReactNode;
      pathOptions?: unknown;
      className?: string;
      eventHandlers?: Handlers;
    }) => {
      const box = useRef<HTMLDivElement>(null);
      useEffect(() => {
        const root = box.current!;
        eventHandlers?.add?.({
          target: {
            getElement: () => root.querySelector("path"),
          },
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <div data-leaflet="Polygon" data-path={json(pathOptions)} data-class={className} ref={box}>
          <svg>
            <path
              onClick={() => eventHandlers?.click?.({})}
              onMouseOver={() => eventHandlers?.mouseover?.({})}
              onMouseOut={() => eventHandlers?.mouseout?.({})}
            />
          </svg>
          {children}
        </div>
      );
    },
  };
});

let reduceMotion = false;
vi.mock("@/hooks/use-reduce-motion", () => ({ useReduceMotion: () => reduceMotion }));

const { SceneMarks } = await import("@/atlas/canvas/SceneMarks");
const { ScenePicture } = await import("@/atlas/canvas/ScenePicture");
const { PICTURE_FADE_MS } = await import("@/atlas/canvas/pictureReveal");
const { makeMap, makeLayer } = await import("../helpers/makeProject");
const { stableMap } = await import("../helpers/reactLeafletMock");

const child: MapTreeNode = {
  map: makeMap({
    id: "oskmark",
    name: "Oskmark",
    width: 600,
    height: 400,
    parent: "quessaly",
    frame: { x: 300, y: 80, width: 180, height: 120, rotation: 0 },
  }),
  parentId: "quessaly",
  placement: null,
  children: [],
};
const parent: MapTreeNode = {
  map: makeMap({
    id: "quessaly",
    name: "Quessaly",
    width: 600,
    height: 400,
    layers: [makeLayer({ id: "base", src: "atlas/assets/maps/q.png", width: 600, height: 400 })],
  }),
  parentId: null,
  placement: { map: "quessaly", x: 200, y: 300, scale: 2, rotation: 0 },
  children: [child],
};

beforeEach(() => {
  reduceMotion = false;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const q = (root: ParentNode, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];

const tree: MapTree = {
  ocean: null,
  roots: [parent],
  byId: new Map([
    ["quessaly", parent],
    ["oskmark", child],
  ]),
} as unknown as MapTree;

/** The marks as one sees them from the parent map, or from the ocean. */
function marksOf(kind: "map" | "ocean" = "map", onEnterMap?: (id: string) => void) {
  // The names, as `PinLayer` hands them over: each in an element that holds its place.
  const holder = document.createElement("div");
  const label = holder.appendChild(document.createElement("div"));
  const r = render(
    <SceneMarks
      tree={tree}
      view={kind === "map" ? { kind, mapId: "quessaly" } : { kind }}
      viewHeight={400}
      maps={kind === "map" ? [child] : [parent]}
      marks={{ current: new Map() }}
      names={{ current: new Map([[kind === "map" ? "oskmark" : "quessaly", holder]]) }}
      onEnterMap={onEnterMap}
    />,
  );
  const path = r.container.querySelector("path")!;
  return { r, path, label };
}

/** One map's pictures, as the scene layer hands them over. */
function Pictures({
  node,
  whole = true,
  near = whole,
  copies = false,
  known = new Set<string>(),
}: {
  node: MapTreeNode;
  whole?: boolean;
  near?: boolean;
  copies?: boolean;
  known?: Set<string>;
}) {
  return (
    <ScenePicture
      node={node}
      whole={whole}
      near={near}
      copies={copies}
      paper
      tint={false}
      cover={null}
      box={noBox}
      known={{ current: known }}
      onDone={noDone}
    />
  );
}
const noBox = () => {};
const noDone = () => {};

describe("P-07 frames", () => {
  it("our transitions keep Leaflet's zoom transform while the map zooms (CSS)", () => {
    // jsdom can't run a zoom: check the stylesheet. Leaflet sets `transition:
    // transform` on .leaflet-zoom-animated under .leaflet-zoom-anim; a rule of
    // ours that sets `transition` on such an element must list it again there.
    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    // Pictures lie in the scene, which Leaflet never transitions one by one, and of a map's
    // name only the part inside, which has no place of its own, eases.
    for (const sel of [".atlas-pins__pin"]) {
      const esc = sel.replace(/[.-]/g, "\\$&");
      const twin = css.match(new RegExp(`\\.leaflet-zoom-anim ${esc} \\{([^}]*)\\}`))?.[1] ?? "";
      expect(twin, sel).toMatch(/transition:\s*transform 0\.25s cubic-bezier\(0, 0, 0\.25, 1\),/);
    }
  });

  it("no look of an outline is for a blended map (CSS)", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    const rules = [...css.matchAll(/([^{}]*\.atlas-canvas-frame(?![-\w])[^{}]*)\{([^}]*)\}/g)];
    const drawing = rules.filter(([, , body]) => /-opacity: (?!0;)/.test(body));
    expect(drawing.length).toBeGreaterThan(0);
    for (const [, sel] of drawing) expect(sel).toContain(":not(.atlas-canvas-frame--blended)");
    // It has to win from `path.leaflet-interactive:focus-visible`, the ring of a region.
    expect(css).toContain(".atlas-canvas-frame.atlas-canvas-frame--blended {");
  });

  it("a pin's name that doesn't stand shows while its map has the pointer (CSS)", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    const rule = css.match(/([^{}]*\.is-named > \.atlas-pin-label,[^{}]*)\{([^}]*)\}/)!;
    expect(rule[1]).toContain(".atlas-pins .atlas-pin-label:is(.is-hover, .is-pressed),");
    expect(rule[2]).toMatch(/opacity: var\(--shown\);\s*visibility: inherit;/);
  });

  it("the outline is created with the frame classes the stylesheet keys on", () => {
    const { r } = marksOf();
    // A creation prop: Leaflet never applies a className passed through pathOptions.
    const poly = r.container.querySelector('[data-leaflet="Polygon"]')!;
    expect(poly.getAttribute("data-class")).toBe("atlas-canvas-frame atlas-canvas-frame--child");
  });

  it("hover eases in on the outline and its label, and leaves on mouseout", () => {
    const { path, label } = marksOf();
    for (const el of [path, label]) {
      expect(el.classList.contains("is-hover")).toBe(false);
      expect(el.classList.contains("atlas-canvas-eased")).toBe(true);
    }
    fireEvent.mouseOver(path);
    for (const el of [path, label]) expect(el.classList.contains("is-hover")).toBe(true);
    fireEvent.mouseOut(path);
    for (const el of [path, label]) expect(el.classList.contains("is-hover")).toBe(false);
  });

  it("the name, which outlives its outline, keeps no hover look when one goes in", () => {
    const { r, path, label } = marksOf();
    fireEvent.mouseOver(path);
    r.unmount();
    expect(label.classList.contains("is-hover")).toBe(false);
  });

  it("pressed from pointer-down until release anywhere, or a map drag", () => {
    const { path, label } = marksOf();
    fireEvent.pointerDown(path);
    for (const el of [path, label]) expect(el.classList.contains("is-pressed")).toBe(true);
    fireEvent.pointerUp(window);
    for (const el of [path, label]) expect(el.classList.contains("is-pressed")).toBe(false);

    fireEvent.pointerDown(path);
    expect(path.classList.contains("is-pressed")).toBe(true);
    const drag = vi
      .mocked(stableMap.on)
      .mock.calls.filter(([name]) => name === "dragstart")
      .at(-1)![1] as () => void;
    act(() => drag());
    expect(path.classList.contains("is-pressed")).toBe(false);
  });

  it("a click still enters the map", () => {
    const onEnterMap = vi.fn();
    const { path } = marksOf("map", onEnterMap);
    fireEvent.click(path);
    expect(onEnterMap).toHaveBeenCalledWith("oskmark");
  });

  it("reduced motion: the same states, no ease", () => {
    reduceMotion = true;
    const { path, label } = marksOf();
    fireEvent.mouseOver(path);
    fireEvent.pointerDown(path);
    for (const el of [path, label]) {
      expect(el.classList.contains("is-hover")).toBe(true);
      expect(el.classList.contains("is-pressed")).toBe(true);
      expect(el.classList.contains("atlas-canvas-eased")).toBe(false);
    }
    fireEvent.pointerUp(window);
  });
});

describe("P-07 map pictures", () => {
  function pictures(node: MapTreeNode = parent, copies = false) {
    const r = render(<Pictures node={node} copies={copies} />);
    return {
      r,
      imgs: q(r.container, "img"),
      papers: q(r.container, ".atlas-chart-paper"),
    };
  }

  it("starts in the placeholder state: picture hidden, chart paper drawn", () => {
    const { imgs, papers } = pictures();
    expect(imgs).toHaveLength(1);
    expect(imgs[0].className).toBe("atlas-canvas-picture is-pending");
    expect(papers).toHaveLength(1);
    expect(papers[0].classList.contains("is-done")).toBe(false);
    // Drawn, not a picture: a sheet, a grid and a neat line.
    expect(papers[0].querySelector("image, img")).toBeNull();
    expect(papers[0].querySelector(".atlas-chart-paper__sheet")).not.toBeNull();
    expect(papers[0].querySelector(".atlas-chart-paper__grid")!.getAttribute("d")).toMatch(/^M/);
  });

  it("on load the picture fades in, then the fade class goes; the paper is done", () => {
    vi.useFakeTimers();
    const { imgs, papers } = pictures();
    fireEvent.load(imgs[0]);
    expect(imgs[0].classList.contains("is-pending")).toBe(false);
    expect(imgs[0].classList.contains("is-revealing")).toBe(true);
    expect(papers[0].classList.contains("is-done")).toBe(true);
    expect(papers[0].classList.contains("atlas-canvas-eased")).toBe(true);
    act(() => vi.advanceTimersByTime(PICTURE_FADE_MS + 60));
    expect(imgs[0].className).toBe("atlas-canvas-picture");
  });

  it("calm mode: shown at once on load, no fade classes anywhere", () => {
    reduceMotion = true;
    const { r, imgs, papers } = pictures();
    expect(imgs[0].classList.contains("is-pending")).toBe(true);
    fireEvent.load(imgs[0]);
    expect(imgs[0].className).toBe("atlas-canvas-picture");
    expect(papers[0].classList.contains("is-done")).toBe(true);
    expect(r.container.querySelector(".is-revealing, .atlas-canvas-eased")).toBeNull();
  });

  it("a picture this canvas has shown before is there at once", () => {
    const known = new Set([parent.map.layers[0].src]);
    const { container } = render(<Pictures node={parent} known={known} />);
    expect(container.querySelector("img")!.className).toBe("atlas-canvas-picture");
    expect(container.querySelector(".atlas-chart-paper")).toHaveClass("is-done");
  });

  it("a wrapped map's copies come once its own picture is in", () => {
    const wrapped: MapTreeNode = { ...parent, map: { ...parent.map, wrapX: true } };
    const { r, imgs, papers } = pictures(wrapped, true);
    expect(imgs).toHaveLength(1);
    expect(papers).toHaveLength(1);
    fireEvent.load(imgs[0]);
    expect(q(r.container, "img")).toHaveLength(3);
    expect(papers[0].classList.contains("is-done")).toBe(true);
  });

  it("the paper stays away when one of several loaded pictures is taken out or put back (R-67)", () => {
    const layer = (id: string) =>
      makeLayer({ id, src: `atlas/assets/maps/${id}.png`, width: 600, height: 400 });
    const withLayers = (...ids: string[]) => ({
      ...parent,
      map: { ...parent.map, layers: ids.map(layer) },
    });
    reduceMotion = true;
    const view = render(<Pictures node={withLayers("a", "b", "c")} />);
    const paper = () => view.container.querySelector(".atlas-chart-paper")!;
    view.container.querySelectorAll("img").forEach((img) => fireEvent.load(img));
    expect(paper()).toHaveClass("is-done");
    // The editor draws a picked picture itself, with handles.
    view.rerender(<Pictures node={withLayers("a", "b")} />);
    expect(paper()).toHaveClass("is-done");
    // Back again: a new picture, so the paper waits for that one only.
    view.rerender(<Pictures node={withLayers("a", "b", "c")} />);
    expect(paper()).not.toHaveClass("is-done");
    fireEvent.load(view.container.querySelector('img[src$="c.png"]')!);
    expect(paper()).toHaveClass("is-done");
  });

  it("the paper lies under the pictures, so one that has loaded shows at once (R-67)", () => {
    const { container } = render(<Pictures node={parent} />);
    const paper = container.querySelector(".atlas-chart-paper")!;
    const img = container.querySelector("img")!;
    expect(paper.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("layers lie in zIndex order, at their place in the map", () => {
    const layer = (id: string, zIndex: number, x: number) =>
      makeLayer({ id, src: `atlas/assets/maps/${id}.png`, x, width: 300, height: 200, zIndex });
    const two = {
      ...parent,
      map: { ...parent.map, layers: [layer("top", 2, 300), layer("base", 1, 0)] },
    };
    const { container } = render(<Pictures node={two} />);
    const imgs = q(container, "img");
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual([
      "/atlas/assets/maps/base.png",
      "/atlas/assets/maps/top.png",
    ]);
    expect([imgs[1].style.left, imgs[1].style.width]).toEqual(["50%", "50%"]);
  });

  it("a map that moves keeps its loaded picture", () => {
    const r = render(<Pictures node={parent} />);
    const img = r.container.querySelector("img")!;
    fireEvent.load(img);
    r.rerender(<Pictures node={{ ...parent, placement: { ...parent.placement!, x: 260 } }} />);
    expect(r.container.querySelector("img")).toBe(img);
    expect(r.container.querySelector(".atlas-chart-paper")).toHaveClass("is-done");
  });

  it("the ocean outline gets the same hover and press states", () => {
    const { path } = marksOf("ocean");
    fireEvent.mouseOver(path);
    fireEvent.pointerDown(path);
    expect(path.classList.contains("is-hover")).toBe(true);
    expect(path.classList.contains("is-pressed")).toBe(true);
    fireEvent.pointerUp(window);
  });
});

/** R-91: a big world picture has a small copy, for where it is shown small. */
describe("small copies of pictures", () => {
  const SMALL = "/atlas/assets/maps/s.webp";
  const WHOLE = "/atlas/assets/maps/q.png";
  const withCopy: MapTreeNode = {
    ...parent,
    children: [],
    map: { ...parent.map, layers: [{ ...parent.map.layers[0], small: SMALL.slice(1) }] },
  };
  /** The map shown small (`whole` false) or too large for its copy. */
  function shownAt(whole: boolean) {
    const r = render(<Pictures node={withCopy} whole={whole} />);
    const images = () => q(r.container, "img");
    return {
      images,
      shown: () => images().map((i) => i.getAttribute("src")),
      paperDone: () =>
        r.container.querySelector(".atlas-chart-paper")!.classList.contains("is-done"),
      grow: () => r.rerender(<Pictures node={withCopy} whole />),
      goOut: () => r.rerender(<Pictures node={withCopy} whole near={false} />),
    };
  }

  it("shown small, it has the copy and does not ask for the whole picture", () => {
    const o = shownAt(false);
    expect(o.shown()).toEqual([SMALL]);
    fireEvent.load(o.images()[0]);
    expect(o.paperDone()).toBe(true);
    expect(o.shown()).toEqual([SMALL]);
  });

  it("shown larger than the copy, the whole one comes over it, then the copy goes", () => {
    vi.useFakeTimers();
    const o = shownAt(false);
    fireEvent.load(o.images()[0]);
    o.grow();
    expect(o.shown()).toEqual([SMALL, WHOLE]);
    expect(o.paperDone()).toBe(true);
    fireEvent.load(o.images()[1]);
    expect(o.shown()).toEqual([SMALL, WHOLE]); // while it fades in
    act(() => vi.advanceTimersByTime(PICTURE_FADE_MS + 60));
    expect(o.shown()).toEqual([WHOLE]);
  });

  it("a copy that can't be loaded gives way to the whole picture", () => {
    const o = shownAt(false);
    fireEvent.error(o.images()[0]);
    expect(o.shown()).toEqual([WHOLE]);
    expect(o.paperDone()).toBe(false);
    fireEvent.load(o.images()[0]);
    expect(o.paperDone()).toBe(true);
  });

  it("a whole picture that can't be loaded leaves the copy", () => {
    const o = shownAt(true);
    fireEvent.load(o.images()[0]);
    fireEvent.error(o.images()[1]);
    expect(o.images()[0].getAttribute("class")).not.toContain("is-pending");
    expect(o.shown()).toContain(SMALL);
    expect(o.paperDone()).toBe(true);
  });

  it("a whole picture that couldn't be loaded is asked for again after a pause, or once online", () => {
    vi.useFakeTimers();
    const o = shownAt(true);
    fireEvent.load(o.images()[0]);
    const whole = o.images()[1];
    const asked = vi.spyOn(whole, "setAttribute");
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const online = () => act(() => void window.dispatchEvent(new Event("online")));
    const pauses = [2000, 4000, 8000, 15_000, 30_000, 60_000];
    pauses.forEach((pause, i) => {
      fireEvent.error(whole);
      wait(pause - 1);
      expect(asked).toHaveBeenCalledTimes(i);
      wait(1);
      expect(asked).toHaveBeenCalledTimes(i + 1);
      expect(asked).toHaveBeenLastCalledWith("src", WHOLE);
    });
    fireEvent.error(whole);
    wait(3_600_000);
    expect(asked).toHaveBeenCalledTimes(6);
    online();
    expect(asked).toHaveBeenCalledTimes(7);
    // The network is not there yet as the browser says so: the pauses start again with the short one.
    fireEvent.error(whole);
    wait(2000);
    expect(asked).toHaveBeenCalledTimes(8);
    expect(o.paperDone()).toBe(true);
    // It loads, takes the copy's place, and is left alone.
    fireEvent.load(whole);
    wait(PICTURE_FADE_MS + 60);
    expect(o.images()).toEqual([whole]);
    expect(whole.classList.contains("is-pending")).toBe(false);
    online();
    wait(3_600_000);
    expect(asked).toHaveBeenCalledTimes(8);
  });

  it("back at a land whose whole picture failed, it is asked for at once", () => {
    vi.useFakeTimers();
    const o = shownAt(true);
    const whole = o.images()[1];
    const asked = vi.spyOn(whole, "setAttribute");
    for (const pause of [2000, 4000, 8000]) {
      fireEvent.error(whole);
      act(() => vi.advanceTimersByTime(pause));
    }
    fireEvent.error(whole);
    expect(asked).toHaveBeenCalledTimes(3);
    o.goOut();
    expect(o.images()[1]).toBe(whole);
    expect(asked).toHaveBeenCalledTimes(3);
    o.grow();
    expect(asked).toHaveBeenCalledTimes(4);
    // Still under way: not asked for twice.
    o.goOut();
    o.grow();
    expect(asked).toHaveBeenCalledTimes(4);
    fireEvent.error(whole);
    act(() => vi.advanceTimersByTime(2000));
    expect(asked).toHaveBeenCalledTimes(5);
  });

  it("in the map view the copy stands in until the whole picture is there", () => {
    vi.useFakeTimers();
    const r = render(<Pictures node={withCopy} />);
    const imgs = () => q(r.container, "img");
    const shown = () => imgs().map((i) => i.getAttribute("src"));
    expect(shown()).toEqual([SMALL, WHOLE]);
    fireEvent.load(imgs()[0]);
    expect(r.container.querySelector(".atlas-chart-paper")!.getAttribute("class")).toContain(
      "is-done",
    );
    fireEvent.load(imgs()[1]);
    act(() => vi.advanceTimersByTime(PICTURE_FADE_MS + 60));
    expect(shown()).toEqual([WHOLE]);
  });

  it("in the map view the copy stays while the whole picture is still being decoded", async () => {
    vi.useFakeTimers();
    const r = render(<Pictures node={withCopy} />);
    const imgs = () => q(r.container, "img") as unknown as HTMLImageElement[];
    const shown = () => imgs().map((i) => i.getAttribute("src"));
    let decoded = () => {};
    // jsdom's <img> has no decode().
    imgs()[1].decode = () => new Promise<void>((done) => (decoded = done));
    fireEvent.load(imgs()[0]);
    fireEvent.load(imgs()[1]);
    act(() => vi.advanceTimersByTime(PICTURE_FADE_MS * 10));
    expect(shown()).toEqual([SMALL, WHOLE]);
    expect(imgs()[0].classList.contains("is-pending")).toBe(false);
    expect(imgs()[1].classList.contains("is-pending")).toBe(true);
    await act(async () => decoded());
    expect(imgs()[1].classList.contains("is-pending")).toBe(false);
    expect(shown()).toEqual([SMALL, WHOLE]); // while it fades in
    act(() => vi.advanceTimersByTime(PICTURE_FADE_MS + 60));
    expect(shown()).toEqual([WHOLE]);
  });
});
