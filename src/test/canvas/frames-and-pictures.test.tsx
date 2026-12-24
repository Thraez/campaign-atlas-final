/**
 * P-07: frames and pictures that respond. Through a react-leaflet mock that
 * stands in for the Leaflet elements the classes land on: an outline's path
 * and its label, a picture's `<img>` (map view) or `<image>` (ocean), and the
 * drawn chart paper.
 */
import fs from "node:fs";
import path from "node:path";
import React, { useEffect, useRef } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MapTreeNode } from "@/atlas/ocean/mapTree";

type Handlers = Record<string, (e: unknown) => void>;

vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("../helpers/reactLeafletMock");
  const base = makeReactLeafletModule();
  const json = (v: unknown) => JSON.stringify(v ?? null);
  return {
    ...base,
    Tooltip: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
      <div data-leaflet="Tooltip" className={className}>
        {children}
      </div>
    ),
    // An outline: its path, its label, and the Leaflet layer the `add` event hands over.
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
        const tip = {
          getElement: () => root.querySelector('[data-leaflet="Tooltip"]'),
          update() {},
        };
        eventHandlers?.add?.({
          target: { getElement: () => root.querySelector("path"), getTooltip: () => tip },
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
    SVGOverlay: ({
      children,
      eventHandlers,
      attributes,
      zIndex,
    }: {
      children?: React.ReactNode;
      eventHandlers?: Handlers;
      attributes?: Record<string, string>;
      zIndex?: number;
    }) => {
      useEffect(() => {
        eventHandlers?.add?.({ target: { bringToBack() {} } });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return (
        <div
          data-leaflet="SVGOverlay"
          data-map={attributes?.["data-canvas-map"]}
          data-style={attributes?.style}
          data-z={zIndex}
        >
          <svg>{children}</svg>
        </div>
      );
    },
    // An image overlay's <img>: its load reaches the `load` handler as Leaflet's would.
    ImageOverlay: ({
      url,
      className,
      eventHandlers,
    }: {
      url: string;
      className?: string;
      eventHandlers?: Handlers;
    }) => (
      <img
        data-leaflet="ImageOverlay"
        alt=""
        src={url}
        className={className}
        onLoad={(e) => eventHandlers?.load?.({ target: { getElement: () => e.currentTarget } })}
        onError={(e) => eventHandlers?.error?.({ target: { getElement: () => e.currentTarget } })}
      />
    ),
  };
});

let reduceMotion = false;
vi.mock("@/hooks/use-reduce-motion", () => ({ useReduceMotion: () => reduceMotion }));

const { ChildFrames, MapPictures, OceanMaps, LABEL_CLASS } =
  await import("@/atlas/canvas/CanvasLayers");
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

function frames() {
  const r = render(<ChildFrames node={parent} />);
  const path = r.container.querySelector("path")!;
  const label = r.container.querySelector<HTMLElement>('[data-leaflet="Tooltip"]')!;
  return { r, path, label };
}

describe("P-07 frames", () => {
  it("the label carries the label class, whose look is the display font", () => {
    const { label } = frames();
    expect(label.classList.contains(LABEL_CLASS)).toBe(true);
    expect(label.textContent).toBe("Oskmark");
    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    const rule = css.match(/\.atlas-canvas \.atlas-canvas-label \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/font-family:\s*var\(--font-display,\s*"Cinzel"/);
    expect(rule).toMatch(/letter-spacing/);
  });

  it("our transitions keep Leaflet's zoom transform while the map zooms (CSS)", () => {
    // jsdom can't run a zoom: check the stylesheet. Leaflet sets `transition:
    // transform` on .leaflet-zoom-animated under .leaflet-zoom-anim; a rule of
    // ours that sets `transition` on a tooltip or image must list it again there.
    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    for (const sel of [
      ".atlas-canvas-label.atlas-canvas-eased",
      ".atlas-canvas-picture.is-revealing",
    ]) {
      const esc = sel.replace(/[.-]/g, "\\$&");
      const twin = css.match(new RegExp(`\\.leaflet-zoom-anim ${esc} \\{([^}]*)\\}`))?.[1] ?? "";
      expect(twin, sel).toMatch(/transition:\s*transform 0\.25s cubic-bezier\(0, 0, 0\.25, 1\),/);
    }
  });

  it("the outline is created with the frame classes the stylesheet keys on", () => {
    const { r } = frames();
    // A creation prop: Leaflet never applies a className passed through pathOptions.
    const poly = r.container.querySelector('[data-leaflet="Polygon"]')!;
    expect(poly.getAttribute("data-class")).toBe("atlas-canvas-frame atlas-canvas-frame--child");
  });

  it("hover eases in on the outline and its label, and leaves on mouseout", () => {
    const { path, label } = frames();
    for (const el of [path, label]) {
      expect(el.classList.contains("is-hover")).toBe(false);
      expect(el.classList.contains("atlas-canvas-eased")).toBe(true);
    }
    fireEvent.mouseOver(path);
    for (const el of [path, label]) expect(el.classList.contains("is-hover")).toBe(true);
    fireEvent.mouseOut(path);
    for (const el of [path, label]) expect(el.classList.contains("is-hover")).toBe(false);
  });

  it("pressed from pointer-down until release anywhere, or a map drag", () => {
    const { path, label } = frames();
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
    const r = render(<ChildFrames node={parent} onEnterMap={onEnterMap} />);
    fireEvent.click(r.container.querySelector("path")!);
    expect(onEnterMap).toHaveBeenCalledWith("oskmark");
  });

  it("reduced motion: the same states, no ease", () => {
    reduceMotion = true;
    const { path, label } = frames();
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
  function pictures(
    node: MapTreeNode = parent,
    wrap?: (el: React.ReactElement) => React.ReactElement,
  ) {
    const el = <MapPictures node={node} />;
    const r = render(wrap ? wrap(el) : el);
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

  it("under a handoff ghost (P-05) a picture shows at once: the ghost's fade is the only one", () => {
    const { imgs } = pictures(parent, (el) => (
      <div className="leaflet-container">
        <div data-handoff-ghost="" />
        {el}
      </div>
    ));
    fireEvent.load(imgs[0]);
    expect(imgs[0].className).toBe("atlas-canvas-picture");
  });

  it("a wrapped map keeps its paper until every copy has settled", () => {
    const wrapped: MapTreeNode = { ...parent, map: { ...parent.map, wrapX: true } };
    const { imgs, papers } = pictures(wrapped);
    expect(imgs).toHaveLength(3);
    expect(papers).toHaveLength(3);
    fireEvent.load(imgs[0]);
    fireEvent.error(imgs[2]);
    for (const p of papers) expect(p.classList.contains("is-done")).toBe(false);
    fireEvent.load(imgs[1]);
    // A failed layer among loaded ones lets the paper go: no tan box round transparent art.
    for (const p of papers) expect(p.classList.contains("is-done")).toBe(true);
    expect(imgs[2].classList.contains("is-pending")).toBe(true);
  });

  it("the paper stays away when one of several loaded pictures is taken out or put back (R-67)", () => {
    const layer = (id: string) =>
      makeLayer({ id, src: `atlas/assets/maps/${id}.png`, width: 600, height: 400 });
    const withLayers = (...ids: string[]) => ({
      ...parent,
      map: { ...parent.map, layers: ids.map(layer) },
    });
    reduceMotion = true;
    const view = render(<MapPictures node={withLayers("a", "b", "c")} />);
    const paper = () => view.container.querySelector(".atlas-chart-paper")!;
    view.container.querySelectorAll("img").forEach((img) => fireEvent.load(img));
    expect(paper()).toHaveClass("is-done");
    // The editor draws a picked picture itself, with handles.
    view.rerender(<MapPictures node={withLayers("a", "b")} />);
    expect(paper()).toHaveClass("is-done");
    // Back again: a new picture, so the paper waits for that one only.
    view.rerender(<MapPictures node={withLayers("a", "b", "c")} />);
    expect(paper()).not.toHaveClass("is-done");
    fireEvent.load(view.container.querySelector('img[src$="c.png"]')!);
    expect(paper()).toHaveClass("is-done");
  });

  it("the paper lies under the pictures, so one that has loaded shows at once (R-67)", () => {
    const { container } = render(<MapPictures node={parent} />);
    // Leaflet's stylesheet puts an <svg> in a pane over its pictures.
    expect(container.querySelector('[data-leaflet="SVGOverlay"]')).toHaveAttribute(
      "data-style",
      "z-index: 0",
    );
  });

  it("a map whose pictures all fail keeps its paper", () => {
    const wrapped: MapTreeNode = { ...parent, map: { ...parent.map, wrapX: true } };
    const { imgs, papers } = pictures(wrapped);
    for (const img of imgs) fireEvent.error(img);
    for (const p of papers) expect(p.classList.contains("is-done")).toBe(false);
  });
});

describe("P-07 ocean pictures", () => {
  it("each top-level map's <image> starts hidden over its paper and shows on load", () => {
    const r = render(<OceanMaps roots={[parent]} oceanHeight={2000} />);
    const image = r.container.querySelector("image")!;
    const paper = r.container.querySelector(".atlas-chart-paper")!;
    expect(image.getAttribute("class")).toBe("atlas-canvas-picture is-pending");
    // The paper sits under the pictures, on the map's placed rect.
    expect(paper.nextElementSibling).toBe(image);
    const sheet = paper.querySelector(".atlas-chart-paper__sheet")!;
    expect(["x", "y", "width", "height"].map((a) => Number(sheet.getAttribute(a)))).toEqual([
      200, 300, 1200, 800,
    ]);
    fireEvent.load(image);
    expect(image.getAttribute("class")).toBe("atlas-canvas-picture is-revealing");
    expect(paper.getAttribute("class")).toContain("is-done");
  });

  it("a map later in the list lies on top, also when the order changes (R-71)", () => {
    const other: MapTreeNode = {
      ...parent,
      map: { ...parent.map, id: "other", name: "Other" },
      children: [],
    };
    const r = render(<OceanMaps roots={[parent, other]} oceanHeight={2000} />);
    const level = (id: string) => {
      const el = r.container.querySelector(`[data-map="${id}"]`)!;
      // What it starts with and what it changes to are the same.
      expect(el.getAttribute("data-style")).toBe(`z-index: ${el.getAttribute("data-z")}`);
      return Number(el.getAttribute("data-z"));
    };
    const outlines = () => [...r.container.querySelectorAll('[data-leaflet="Polygon"]')];
    expect(level("other")).toBeGreaterThan(level(parent.map.id));
    const before = outlines();
    r.rerender(<OceanMaps roots={[other, parent]} oceanHeight={2000} />);
    expect(level(parent.map.id)).toBeGreaterThan(level("other"));
    // Leaflet stacks outlines as they are added: every one is added again.
    expect(outlines().some((o) => before.includes(o))).toBe(false);
  });

  it("a new box remounts the pictures and the paper comes back until they load", () => {
    const r = render(<OceanMaps roots={[parent]} oceanHeight={2000} />);
    fireEvent.load(r.container.querySelector("image")!);
    expect(r.container.querySelector(".atlas-chart-paper")!.getAttribute("class")).toContain(
      "is-done",
    );
    const moved: MapTreeNode = { ...parent, placement: { ...parent.placement!, x: 260 } };
    r.rerender(<OceanMaps roots={[moved]} oceanHeight={2000} />);
    const image = r.container.querySelector("image")!;
    expect(image.getAttribute("class")).toBe("atlas-canvas-picture is-pending");
    expect(r.container.querySelector(".atlas-chart-paper")!.getAttribute("class")).not.toContain(
      "is-done",
    );
    fireEvent.load(image);
    expect(r.container.querySelector(".atlas-chart-paper")!.getAttribute("class")).toContain(
      "is-done",
    );
  });

  it("the ocean outline gets the same hover and press states", () => {
    const r = render(<OceanMaps roots={[parent]} oceanHeight={2000} />);
    const p = r.container.querySelector<SVGPathElement>('[data-leaflet="Polygon"] path')!;
    fireEvent.mouseOver(p);
    fireEvent.pointerDown(p);
    expect(p.classList.contains("is-hover")).toBe(true);
    expect(p.classList.contains("is-pressed")).toBe(true);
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
  const real = { getZoom: stableMap.getZoom, getBounds: stableMap.getBounds };
  afterEach(() => Object.assign(stableMap, real));

  /** The ocean, looked at from `zoom`; `inView` false: the map lies outside the screen. */
  function ocean(zoom: number, inView = true) {
    const look = (z: number, seen: boolean) => {
      const bounds = { ...real.getBounds(), intersects: () => seen };
      Object.assign(stableMap, { getZoom: () => z, getBounds: () => bounds });
    };
    look(zoom, inView);
    vi.mocked(stableMap.on).mockClear();
    const r = render(<OceanMaps roots={[withCopy]} oceanHeight={2000} />);
    const images = () => [...r.container.querySelectorAll("image")];
    return {
      images,
      shown: () => images().map((i) => i.getAttribute("href")),
      paperDone: () =>
        r.container.querySelector(".atlas-chart-paper")!.getAttribute("class")!.includes("is-done"),
      moveTo: (z: number, seen = true) => {
        look(z, seen);
        for (const [name, run] of vi.mocked(stableMap.on).mock.calls as unknown as [
          string,
          () => void,
        ][]) {
          if (name === "moveend") act(() => run());
        }
      },
    };
  }

  it("the ocean shows the copy, and does not ask for the whole picture", () => {
    const o = ocean(0);
    expect(o.shown()).toEqual([SMALL]);
    fireEvent.load(o.images()[0]);
    expect(o.paperDone()).toBe(true);
    o.moveTo(0.5);
    expect(o.shown()).toEqual([SMALL]);
  });

  it("zoomed in past the copy's own size, the whole one comes over it, then the copy goes", () => {
    vi.useFakeTimers();
    const o = ocean(0);
    fireEvent.load(o.images()[0]);
    o.moveTo(1); // 1200 wide on the ocean, 2400 on screen
    expect(o.shown()).toEqual([SMALL, WHOLE]);
    expect(o.paperDone()).toBe(true);
    fireEvent.load(o.images()[1]);
    expect(o.shown()).toEqual([SMALL, WHOLE]); // while it fades in
    act(() => vi.advanceTimersByTime(PICTURE_FADE_MS + 60));
    expect(o.shown()).toEqual([WHOLE]);
    // It stays: nothing is fetched twice.
    o.moveTo(-1);
    expect(o.shown()).toEqual([WHOLE]);
  });

  it("a map outside the screen waits for its whole picture until it comes into view", () => {
    const o = ocean(1, false);
    expect(o.shown()).toEqual([SMALL]);
    o.moveTo(1);
    expect(o.shown()).toEqual([SMALL, WHOLE]);
  });

  it("a copy that can't be loaded gives way to the whole picture", () => {
    const o = ocean(0);
    fireEvent.error(o.images()[0]);
    expect(o.shown()).toEqual([WHOLE]);
    expect(o.paperDone()).toBe(false);
    fireEvent.load(o.images()[0]);
    expect(o.paperDone()).toBe(true);
  });

  it("a whole picture that can't be loaded leaves the copy", () => {
    const o = ocean(1);
    fireEvent.load(o.images()[0]);
    fireEvent.error(o.images()[1]);
    expect(o.images()[0].getAttribute("class")).not.toContain("is-pending");
    expect(o.shown()).toContain(SMALL);
    expect(o.paperDone()).toBe(true);
  });

  it("in the map view the copy stands in until the whole picture is there", () => {
    vi.useFakeTimers();
    const r = render(<MapPictures node={withCopy} />);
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
    const r = render(<MapPictures node={withCopy} />);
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
