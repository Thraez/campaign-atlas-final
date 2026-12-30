/** R-115 on the real Leaflet map: a map reveals itself the first time a player enters it. */
import fs from "node:fs";
import path from "node:path";
import { useState } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type L from "leaflet";
import { useMap } from "react-leaflet";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { makeLayer, makeMap, makeProject } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
const { setCalmMode, _resetCalmModeForTests } = await import("@/hooks/use-reduce-motion");
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");
const { REVEAL_FADE_MS, REVEAL_NAME_MS, ZOOM_STOPPED_MS } =
  await import("@/atlas/canvas/useMapReveal");
type View = import("@/atlas/canvas/AtlasCanvas").CanvasView;
type Camera = import("@/atlas/canvas/AtlasCanvas").CanvasCamera;

const layer = (id: string, small?: string) => ({
  ...makeLayer({ id, src: `${id}.webp`, width: 800, height: 600 }),
  ...(small ? { small } : {}),
});
const tree = buildMapTree({
  ...makeProject({
    maps: [
      makeMap({
        id: "isle",
        name: "Isle",
        width: 800,
        height: 600,
        layers: [layer("base", "base-small.webp"), layer("roads")],
      }),
    ],
  }),
  schemaVersion: 2,
  ocean: {
    width: 4000,
    height: 3000,
    sea: "default",
    onOcean: [{ map: "isle", x: 1000, y: 1000, scale: 1, rotation: 0 }],
  },
} as Parameters<typeof buildMapTree>[0]);

let seen: Set<string>;
let map: L.Map;
const GetMap = () => {
  map = useMap();
  return null;
};

function Viewer({
  start,
  list,
  world = tree,
}: {
  start: View;
  list?: Set<string>;
  world?: typeof tree;
}) {
  const [at, setAt] = useState<{ view: View; camera: Camera }>({ view: start, camera: "fit" });
  return (
    <AtlasCanvas
      tree={world}
      view={at.view}
      camera={at.camera}
      seenMaps={list}
      onEnterMap={(mapId) => setAt({ view: { kind: "map", mapId }, camera: "fit" })}
      onViewChange={(view, camera) => setAt({ view, camera })}
    >
      <GetMap />
    </AtlasCanvas>
  );
}

const open = (start: View = { kind: "map", mapId: "isle" }, list: Set<string> | undefined = seen) =>
  render(<Viewer start={start} list={list} />).container;

const paper = (c: Element) => c.querySelector(".atlas-chart-paper")!;
/** The paper that lies over the pictures; without one, no classes at all. */
const cover = (c: Element) =>
  c.querySelector(".is-cover")?.classList ?? document.createElement("div").classList;
const name = (c: Element) => c.querySelector(".atlas-reveal-name");
const picture = (c: Element, src: string) =>
  [...c.querySelectorAll("img")].find((i) => i.src.endsWith(src))!;
const loadAll = (c: Element) => {
  fireEvent.load(picture(c, "base-small.webp"));
  fireEvent.load(picture(c, "roads.webp"));
};
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
/** As every map opened before: the picture fades in itself, over the paper. */
const opensPlainly = (c: Element) => {
  expect(cover(c).contains("is-cover")).toBe(false);
  expect(name(c)).toBeNull();
};

afterEach(() => void vi.unstubAllGlobals());
beforeEach(() => {
  vi.useFakeTimers();
  seen = new Set();
  for (const [side, px] of [
    ["clientWidth", 1000],
    ["clientHeight", 700],
  ] as const) {
    vi.spyOn(HTMLElement.prototype, side, "get").mockReturnValue(px);
  }
});
afterEach(() => {
  cleanup();
  _resetCalmModeForTests();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the first time", () => {
  it("the paper covers the pictures until all are in, then fades as one, and the name goes", () => {
    // Sharp enough a screen that the whole picture is asked for, beside its small copy.
    vi.stubGlobal("devicePixelRatio", 100);
    const c = open();
    expect(cover(c).contains("is-cover")).toBe(true);
    fireEvent.load(picture(c, "base-small.webp"));
    // Under the paper it shows at once, with no fade of its own.
    expect(picture(c, "base-small.webp").classList.contains("is-pending")).toBe(false);
    expect(picture(c, "base-small.webp").classList.contains("is-revealing")).toBe(false);
    expect(cover(c).contains("is-lifting")).toBe(false);
    expect(seen.has("isle")).toBe(false);

    fireEvent.load(picture(c, "roads.webp"));
    expect(cover(c).contains("is-lifting")).toBe(true);
    expect(name(c)?.textContent).toBe("Isle");
    expect(seen.has("isle")).toBe(true);
    // The whole picture comes in while the paper fades: no second fade.
    fireEvent.load(picture(c, "base.webp"));
    expect(picture(c, "base.webp").classList.contains("is-revealing")).toBe(false);
    expect(cover(c).contains("is-lifting")).toBe(true);

    wait(REVEAL_NAME_MS);
    expect(name(c)).not.toBeNull();
    wait(300);
    opensPlainly(c);
    // Hidden with no ease: under a see-through (fogged) part it would come back for a moment.
    expect(paper(c).classList.contains("is-done")).toBe(true);
    expect(paper(c).classList.contains("atlas-canvas-eased")).toBe(false);
  });

  it("a map in it whose name would stand in the large one gives way until that has gone", () => {
    const isle = tree.byId.get("isle")!.map;
    const inside = (id: string, x: number) =>
      makeMap({
        id,
        name: id,
        width: 100,
        height: 100,
        parent: "isle",
        frame: { x, y: 200, width: 100, height: 100, rotation: 0 },
      });
    const world = buildMapTree({
      ...makeProject({ maps: [isle, inside("Under", 300), inside("Beside", 600)] }),
      ocean: {
        width: 4000,
        height: 3000,
        sea: "default",
        onOcean: [{ map: "isle", x: 1000, y: 1000, scale: 1, rotation: 0 }],
      },
    });
    const rect = (x: number) => ({ left: x, right: x + 200, top: 100, bottom: 140 }) as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return rect(this.textContent === "Beside" ? 500 : 100);
    });
    const c = render(
      <Viewer start={{ kind: "map", mapId: "isle" }} list={seen} world={world} />,
    ).container;
    const gaveWay = () => [...c.querySelectorAll(".gives-way")].map((e) => e.textContent);
    expect(gaveWay()).toEqual([]);
    loadAll(c);
    expect(name(c)?.textContent).toBe("Isle");
    expect(gaveWay()).toContain("Under");
    expect(gaveWay()).not.toContain("Beside");
    wait(REVEAL_NAME_MS + 300);
    expect(name(c)).toBeNull();
    expect(gaveWay()).toEqual([]);
  });

  it("only once, and never without a list (the editor)", () => {
    seen.add("isle");
    const c = open();
    loadAll(c);
    opensPlainly(c);
    expect(picture(c, "roads.webp").classList.contains("is-revealing")).toBe(true);
    cleanup();
    const editor = render(<Viewer start={{ kind: "map", mapId: "isle" }} />).container;
    loadAll(editor);
    opensPlainly(editor);
  });

  it("the stylesheet has the same times", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../../index.css"), "utf8");
    expect(css).toContain(`animation: atlas-reveal-paper ${REVEAL_FADE_MS}ms`);
    expect(css).toContain(`animation: atlas-reveal-name ${REVEAL_NAME_MS}ms`);
  });
});

describe("skipping", () => {
  const inputs: [string, (el: Element) => boolean][] = [
    ["a tap", (el) => fireEvent.pointerDown(el)],
    ["a key", (el) => fireEvent.keyDown(el, { key: "a" })],
    ["the wheel", (el) => fireEvent.wheel(el)],
    ["a drag", (el) => fireEvent.touchMove(el)],
  ];
  it.each(inputs)("%s shows the map at once and is left to do its own job", (_, input) => {
    const c = open();
    loadAll(c);
    expect(name(c)).not.toBeNull();
    // `false` would mean the reveal had stopped it.
    expect(input(document.body)).toBe(true);
    opensPlainly(c);
    expect(paper(c).classList.contains("is-done")).toBe(true);
  });

  it("while the pictures load it counts as seen, and they come in as on any other visit", () => {
    const c = open();
    fireEvent.pointerDown(document.body);
    expect(seen.has("isle")).toBe(true);
    opensPlainly(c);
    loadAll(c);
    opensPlainly(c);
    expect(picture(c, "roads.webp").classList.contains("is-revealing")).toBe(true);
  });

  it("a key still held from opening the map does not skip", () => {
    const c = open();
    loadAll(c);
    fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
    expect(name(c)).not.toBeNull();
  });
});

describe("calm mode", () => {
  it("nothing at all, and the map counts as seen", () => {
    setCalmMode(true);
    const c = open();
    loadAll(c);
    opensPlainly(c);
    expect(seen.has("isle")).toBe(true);
  });

  it("turned on halfway, it ends the reveal", () => {
    const c = open();
    loadAll(c);
    wait(300);
    act(() => setCalmMode(true));
    opensPlainly(c);
    expect(paper(c).classList.contains("is-done")).toBe(true);
  });
});

describe("zooming in", () => {
  it("only the name comes, once the zoom has stopped", () => {
    const c = open({ kind: "ocean" });
    fireEvent.pointerDown(map.getContainer());
    act(() => void map.setView([1700, 1400], 1, { animate: false }));
    expect(c.querySelector("[data-canvas-view]")!.getAttribute("data-canvas-view")).toBe(
      "map:isle",
    );
    loadAll(c);
    opensPlainly(c);
    wait(ZOOM_STOPPED_MS - 50);
    fireEvent.wheel(document.body);
    wait(ZOOM_STOPPED_MS - 50);
    opensPlainly(c);
    expect(seen.has("isle")).toBe(false);
    wait(50);
    expect(cover(c).contains("is-cover")).toBe(false);
    expect(name(c)?.textContent).toBe("Isle");
    expect(seen.has("isle")).toBe(true);
    fireEvent.wheel(document.body);
    expect(name(c)).toBeNull();
  });
});
