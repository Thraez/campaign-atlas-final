// R-33: the viewer on the shared canvas, on the built test world (both campaigns).
// v1 cases live in AtlasViewer.smoke.test.tsx and AtlasViewer.deepLinks.test.tsx, unchanged.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { formerMark } from "@/atlas/formerAddress";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as pwa from "@/pwa";
import { stableMap } from "../helpers/reactLeafletMock";
import type { AtlasProject } from "@/atlas/content/schema";
import { ownPlace } from "@/atlas/map/mapPlace";
import { insideOfRegion } from "@/atlas/story/inside";
import { apply } from "@/atlas/canvas/matrix";
import { viewToScreen } from "@/atlas/canvas/scene";
import { oceanPlacedBox } from "@/atlas/canvas/canvasGeometry";
import { worldTurn } from "@/atlas/ocean/mapTree";
import { serializeDeepLink } from "@/atlas/deepLink";

vi.mock("react-leaflet", async () => {
  const { makeReactLeafletModule } = await import("../helpers/reactLeafletMock");
  const base = makeReactLeafletModule();
  const json = (v: unknown) => JSON.stringify(v ?? null);
  return {
    ...base,
    Tooltip: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
      <span data-leaflet="Tooltip" className={className}>
        {children}
      </span>
    ),
    Marker: ({
      children,
      eventHandlers,
    }: {
      children?: React.ReactNode;
      eventHandlers?: { click?: () => void };
    }) => (
      <div data-leaflet="Marker" onClick={() => eventHandlers?.click?.()}>
        {children}
      </div>
    ),
    Polygon: ({
      children,
      positions,
      eventHandlers,
    }: {
      children?: React.ReactNode;
      positions: unknown;
      eventHandlers?: { click?: () => void };
    }) => (
      <div
        data-leaflet="Polygon"
        data-positions={json(positions)}
        onClick={() => eventHandlers?.click?.()}
      >
        {children}
      </div>
    ),
  };
});

// Keep the canvas's latest props, so a test can fire its handoff and camera callbacks.
let canvasProps: import("@/atlas/canvas/AtlasCanvas").AtlasCanvasProps;
vi.mock("@/atlas/canvas/AtlasCanvas", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/atlas/canvas/AtlasCanvas")>();
  return {
    ...orig,
    AtlasCanvas: (props: import("@/atlas/canvas/AtlasCanvas").AtlasCanvasProps) => {
      canvasProps = props;
      return orig.AtlasCanvas(props);
    },
  };
});

// The real one needs a laid-out map. This one shows whether the viewer asks for it.
vi.mock("@/atlas/AtlasMinimap", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/atlas/AtlasMinimap")>()),
  AtlasMinimap: () => <div className="atlas-minimap" role="img" aria-label="Minimap" />,
}));

const { runBuild } = await import("../../../scripts/build-atlas");
const { parseAtlasProject } = await import("@/atlas/content/atlasGuard");
const { default: AtlasViewer } = await import("@/pages/AtlasViewer");
const ROOT = path.resolve(__dirname, "../../..");
let root: string;
const projects = {} as Record<"main" | "sandbox", AtlasProject>;
const indexes = {} as Record<"main" | "sandbox", unknown>;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r33-"));
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  const r = await runBuild({ player: true, strict: true }, root);
  vi.restoreAllMocks();
  expect(r, r.error).toMatchObject({ ok: true });
  for (const c of ["main", "sandbox"] as const) {
    const file = path.join(root, ".atlas-campaigns", c, "atlas", "atlas.json");
    projects[c] = parseAtlasProject(JSON.parse(fs.readFileSync(file, "utf8")), file);
    indexes[c] = JSON.parse(
      fs.readFileSync(path.join(path.dirname(file), "search-index.json"), "utf8"),
    );
  }
}, 120_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => window.history.replaceState(null, "", "/"));

async function open(
  campaign: "main" | "sandbox",
  url = "/",
  project: AtlasProject = projects[campaign],
) {
  vi.stubGlobal(
    "fetch",
    vi.fn((u: string) =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve(String(u).includes("search-index") ? indexes[campaign] : project),
      } as unknown as Response),
    ),
  );
  window.history.replaceState(null, "", url);
  render(
    <MemoryRouter>
      <AtlasViewer />
    </MemoryRouter>,
  );
  await waitFor(() => expect(document.querySelector("main#atlas-main")).toBeInTheDocument());
}

const crumbs = () =>
  [...document.querySelectorAll("nav[aria-label='Breadcrumb'] li")].map((li) =>
    li.textContent!.replace(/^>/, "").trim(),
  );
const canvasView = () =>
  document.querySelector("[data-canvas-view]")?.getAttribute("data-canvas-view");
const frameLabels = () =>
  [...document.querySelectorAll(".atlas-canvas-label")].map((t) => t.textContent);

const archPin = () =>
  document.querySelector<HTMLElement>('.atlas-viewer-pin[title^="The Lantern Arch"]')!;
/** The page can be up a moment before its pins are. */
const seeArchPin = () => waitFor(() => expect(archPin()).not.toBeNull());
const urlParam = (name: string) => new URLSearchParams(window.location.search).get(name);
const searchFor = async (text: string) => {
  fireEvent.click(screen.getByRole("button", { name: /search atlas/i }));
  const box = await screen.findByRole("textbox", { name: "Search" });
  fireEvent.change(box, { target: { value: text } });
  return screen.queryAllByRole("option");
};

describe("the open story's own pin on a wide screen", () => {
  const story = () => screen.queryByRole("heading", { name: "Haskel Thimbleby", level: 2 });
  const pin = () => document.querySelector<HTMLElement>('.atlas-viewer-pin[title^="Haskel"]')!;
  const press = async () => {
    await waitFor(() => expect(pin()).not.toBeNull());
    fireEvent.click(pin());
    await waitFor(() => expect(story()).not.toBeNull());
  };

  it("changes nothing", async () => {
    await open("main", "/?map=oskmark");
    const before = window.history.length;
    await press();
    expect(window.history.length).toBe(before + 1);
    const { href } = window.location;
    await press();
    expect(window.history.length).toBe(before + 1);
    expect(window.location.href).toBe(href);
  });

  it("brings the side panel back when it was folded away, without a Back step", async () => {
    await open("main", "/?map=oskmark");
    await press();
    const steps = window.history.length;
    fireEvent.click(screen.getByRole("button", { name: "Collapse side panel" }));
    expect(story()).toBeNull();
    await press();
    expect(window.history.length).toBe(steps);
  });
});

describe("search opens any map (R-78)", () => {
  it("finds a map by its name and opens it from another one", async () => {
    await open("main", "/?map=skerrow-isles");
    const row = (await searchFor("tallowford")).find((r) => r.id === "sp-result-map:tallowford")!;
    expect(row).toHaveTextContent("Oskmark, Quessaly");
    fireEvent.click(row);
    await waitFor(() => expect(canvasView()).toBe("map:tallowford"));
    expect(urlParam("entity")).toBeNull();
  });

  it("goes to a map without the story of another place, but keeps one that leads to it (R-123)", async () => {
    await open("main", "/?map=tallowford&entity=pellam-ferry");
    const pick = async (id: string) => {
      const rows = await searchFor(id);
      fireEvent.click(rows.find((r) => r.id === `sp-result-map:${id}`)!);
      await waitFor(() => expect(canvasView()).toBe(`map:${id}`));
    };
    const len = window.history.length;
    await pick("hookhaven");
    await waitFor(() => expect(urlParam("entity")).toBeNull());
    expect(screen.queryByRole("heading", { name: /pellam/i })).toBeNull();
    expect(window.history.length).toBe(len + 1);

    act(() => window.history.back());
    await waitFor(() => expect(canvasView()).toBe("map:tallowford"));
    expect(urlParam("entity")).toBe("pellam-ferry");

    fireEvent.click((await searchFor("lantern arch"))[0]);
    await waitFor(() => expect(urlParam("entity")).toBe("the-lantern-arch"));
    await pick("brindlecross");
    expect(urlParam("entity")).toBe("the-lantern-arch");
  });

  it("sandbox: a map only main has is not found", async () => {
    await open("sandbox", "/?map=oskmark");
    for (const name of ["tallowford", "brindlecross", "skerrow", "hookhaven"]) {
      await searchFor(name);
      const ids = screen.queryAllByRole("option").map((r) => r.id);
      expect(ids.filter((id) => id.startsWith("sp-result-map:"))).toEqual([]);
      fireEvent.keyDown(window, { key: "Escape" });
    }
    await searchFor("quessaly");
    expect(document.getElementById("sp-result-map:quessaly-world")).not.toBeNull();
  });

  it("a story picked while another map is open goes to the story's own map, as one Back step", async () => {
    await open("main", "/?map=tallowford");
    const len = window.history.length;
    fireEvent.click((await searchFor("gilda"))[0]);
    await waitFor(() => expect(canvasView()).toBe("map:brindlecross"));
    expect(urlParam("entity")).toBe("gilda-moth");
    expect(canvasProps.camera).toMatchObject({ center: [200, 150] });
    expect(window.history.length).toBe(len + 1);
  });

  it("a story on the map in view stays on it, and one with no spot leaves the map alone", async () => {
    await open("main", "/?map=tallowford");
    fireEvent.click((await searchFor("pellam"))[0]);
    await waitFor(() => expect(urlParam("entity")).toBe("pellam-ferry"));
    expect(canvasView()).toBe("map:tallowford");
    fireEvent.click((await searchFor("mossbeck"))[0]);
    await waitFor(() => expect(urlParam("entity")).toBe("mossbeck-well"));
    expect(canvasView()).toBe("map:tallowford");
  });
});

describe("a phone's first view and the welcome card", () => {
  const originalWidth = window.innerWidth;
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
  });
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    vi.restoreAllMocks();
  });
  const rect = (x: number, y: number, width: number, height: number): DOMRect => {
    const box = { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height };
    return { ...box, toJSON: () => box };
  };
  /** The screen, where the card is on it, and the canvas saying that it shows the whole ocean. */
  const fitted = (width: number, height: number, card: DOMRect) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(height);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return this.getAttribute("aria-label") === "Welcome" ? card : rect(0, 0, width, height);
    });
    const lands = oceanPlacedBox(canvasProps.tree)!;
    const center: [number, number] = [(lands.minX + lands.maxX) / 2, (lands.minY + lands.maxY) / 2];
    const zoom = Math.log2(300 / Math.max(lands.maxX - lands.minX, lands.maxY - lands.minY));
    act(() => canvasProps.onCameraChange!({ center, zoom }));
    const now = canvasProps.camera as { center: [number, number]; zoom: number };
    const at = (x: number, y: number) => [
      width / 2 + (x - now.center[0]) * 2 ** zoom,
      height / 2 + (y - now.center[1]) * 2 ** zoom,
    ];
    return { left: at(lands.minX, 0)[0], bottom: at(0, lands.maxY)[1], center, now: now.center };
  };

  it("stays clear of the card when the screen's height changes, until someone moves it", async () => {
    await open("main");
    expect(fitted(375, 800, rect(12, 420, 350, 150)).bottom).toBeLessThan(420);
    expect(fitted(375, 740, rect(12, 390, 350, 150)).bottom).toBeLessThan(390);
    act(() => canvasProps.onMovedByHand!());
    const after = fitted(375, 800, rect(12, 420, 350, 150));
    expect(after.now).toEqual(after.center);
  });

  it("leaves a view alone that is 1 or 2 px short of clear, upwards and sideways", async () => {
    await open("main");
    const up = fitted(375, 800, rect(12, 790, 350, 10));
    const side = fitted(844, 330, rect(64, 12, 10, 230));
    for (const need of [1, 2]) {
      const above = fitted(375, 800, rect(12, up.bottom + 24 - need, 350, 150));
      expect(above.now).toEqual(above.center);
      const beside = fitted(844, 330, rect(64, 12, side.left - 24 + need - 64, 230));
      expect(beside.now).toEqual(beside.center);
    }
    const more = fitted(375, 800, rect(12, up.bottom + 24 - 6, 350, 150));
    expect(more.bottom).toBeCloseTo(up.bottom - 6);
  });

  it("asks once for a screen of one size, and again when the size has changed", async () => {
    await open("main");
    const card = rect(12, 420, 350, 150);
    expect(fitted(375, 800, card).bottom).toBeLessThan(420);
    const again = fitted(375, 800, card);
    expect(again.now).toEqual(again.center);
    fitted(375, 740, rect(12, 390, 350, 150));
    expect(fitted(375, 800, card).bottom).toBeLessThan(420);
  });

  it("never moves a shared view, though it is the whole ocean", async () => {
    await open("main");
    const { center } = fitted(375, 800, rect(12, 790, 350, 10));
    const link = serializeDeepLink({
      campaign: null,
      mapId: null,
      entityId: null,
      center: { x: center[0], y: center[1] },
      zoom: -4,
    });
    cleanup();
    vi.restoreAllMocks();
    await open("main", `/?${link}`);
    const card = rect(12, 420, 350, 150);
    expect(fitted(375, 800, card).now).toEqual(center);
    expect(fitted(375, 740, card).now).toEqual(center);
  });

  it("a tap is no move, wherever it lands", async () => {
    fireEvent.pointerDown(document.body);
    await open("main");
    fireEvent.pointerDown(document.getElementById("atlas-main")!);
    expect(fitted(375, 800, rect(12, 420, 350, 150)).bottom).toBeLessThan(420);
    fireEvent.pointerDown(document.querySelector("header")!);
    expect(fitted(375, 740, rect(12, 390, 350, 150)).bottom).toBeLessThan(390);
  });

  it("goes beside the card on a phone on its side", async () => {
    await open("main");
    expect(fitted(844, 330, rect(64, 12, 224, 230)).left).toBeGreaterThan(288);
  });
});

describe("the story sheet on a phone (R-78)", () => {
  const originalWidth = window.innerWidth;
  beforeEach(() => Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 }));
  afterEach(() =>
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth }),
  );
  const sheet = () => screen.getByRole("dialog", { name: "Gilda Moth" });

  it("a linked story opens at half; its handle makes it taller and shorter", async () => {
    await open("main", "/?entity=gilda-moth");
    expect(await screen.findByRole("dialog", { name: "Gilda Moth" })).toHaveAttribute(
      "data-size",
      "half",
    );
    // The spot shows above the sheet, not behind it.
    const { center } = canvasProps.camera as { center: [number, number] };
    expect(center[0]).toBe(200);
    expect(center[1]).toBeGreaterThan(150);
    fireEvent.click(within(sheet()).getByRole("button", { name: /taller/ }));
    expect(sheet()).toHaveAttribute("data-size", "full");
    fireEvent.click(within(sheet()).getByRole("button", { name: /shorter/ }));
    expect(sheet()).toHaveAttribute("data-size", "half");
  });

  it("a linked story shows above the sheet on a map that lies turned, too (R-123)", async () => {
    const project = structuredClone(projects.main);
    project.maps.find((m) => m.id === "brindlecross")!.frame!.rotation = 90;
    await open("main", "/?entity=gilda-moth", project);
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    const camera = canvasProps.camera as { center: [number, number]; zoom: number };
    const [width, height] = [375, 800];
    const turn = worldTurn(canvasProps.tree, canvasProps.tree.byId.get("brindlecross")!);
    const spot = project.placements.find((p) => p.entityId === "gilda-moth")!;
    const [x, y] = apply(viewToScreen({ ...camera, turn }, { width, height }), [spot.x, spot.y]);
    expect(x).toBeCloseTo(width / 2);
    expect(y).toBeLessThan(height / 2 - 50);
  });

  it("made taller, it clears the pin on screen, not one pressed far from here (R-123)", async () => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(750);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(375);
    try {
      const project = structuredClone(projects.main);
      const [here] = project.placements.filter((p) => p.entityId === "gilda-moth");
      const far = { ...here, id: "far", mapId: "skerrow-isles", x: 10, y: 10 };
      project.placements.push(far);
      await open("main", "/?map=skerrow-isles", project);
      act(() => canvasProps.pins!.onOpen(far));
      await screen.findByRole("dialog", { name: "Gilda Moth" });
      const at = { center: [here.x, here.y] as [number, number], zoom: 1 };
      act(() => canvasProps.onViewChange!({ kind: "map", mapId: "brindlecross" }, at));
      const strip = within(sheet()).getByRole("button", { name: "Read about Gilda Moth" });
      fireEvent.click(strip);
      const { center } = canvasProps.camera as typeof at;
      expect(center[0]).toBeCloseTo(here.x);
      expect(center[1]).toBeGreaterThan(here.y);
      expect(center[1]).toBeLessThan(here.y + 375);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("a link with a centre keeps it: a reload does not move the map", async () => {
    await open("main", "/?map=brindlecross&entity=gilda-moth&cx=200&cy=260&cz=0");
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    expect(canvasProps.camera).toMatchObject({ center: [200, 260] });
  });

  it("Show on map folds the story to a strip, which opens it again", async () => {
    await open("main", "/?entity=gilda-moth");
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Show on map" }));
    expect(sheet()).toHaveAttribute("data-size", "peek");
    expect(sheet()).toHaveTextContent("Brindlecross, Oskmark");
    expect(urlParam("entity")).toBe("gilda-moth");
    fireEvent.click(within(sheet()).getByRole("button", { name: "Read about Gilda Moth" }));
    expect(sheet()).toHaveAttribute("data-size", "half");
  });

  it("a pin that opens a map brings its story as the strip, and Back takes it away (R-83)", async () => {
    await open("main", "/?map=quessaly-world");
    const len = window.history.length;
    await seeArchPin();
    fireEvent.click(archPin());
    await waitFor(() => expect(canvasView()).toBe("map:brindlecross"));
    const arch = () => screen.queryByRole("dialog", { name: "The Lantern Arch" });
    expect(arch()).toHaveAttribute("data-size", "peek");
    expect(urlParam("entity")).toBe("the-lantern-arch");
    expect(window.history.length).toBe(len + 1);
    // Read on, then tap the pin again after Back: the strip, not the height it had.
    fireEvent.click(within(arch()!).getByRole("button", { name: /^Read about/ }));
    expect(arch()).toHaveAttribute("data-size", "half");
    act(() => window.history.back());
    await waitFor(() => expect(canvasView()).toBe("map:quessaly-world"));
    await waitFor(() => expect(arch()).toBeNull());
    await seeArchPin();
    fireEvent.click(archPin());
    await waitFor(() => expect(arch()).toHaveAttribute("data-size", "peek"));
  });

  it("sandbox: the same pin brings its strip and stays on its map (R-83)", async () => {
    await open("sandbox", "/?map=quessaly-world");
    await seeArchPin();
    fireEvent.click(archPin());
    const strip = await screen.findByRole("dialog", { name: "The Lantern Arch" });
    expect(strip).toHaveAttribute("data-size", "peek");
    expect(canvasView()).toBe("map:quessaly-world");
    expect(document.body.innerHTML).not.toMatch(/brindlecross/i);
  });

  describe("a pin pressed beside an open story", () => {
    const pinOf = (title: string) =>
      document.querySelector<HTMLElement>(`.atlas-viewer-pin[title^="${title}"]`)!;
    /** The sheet hears of a press at its click, by mouse or finger. */
    const press = (el: HTMLElement, pointerType = "mouse") => {
      const down = new MouseEvent("pointerdown", { bubbles: true });
      fireEvent(el, Object.assign(down, { pointerType, isPrimary: true }));
      fireEvent.click(el);
    };
    const story = () => screen.getByRole("dialog");
    const openHaskel = async () => {
      const project = structuredClone(projects.main);
      const haskel = project.placements.find((p) => p.entityId === "haskel-thimbleby")!;
      const label = "Pellam Ferry";
      const ferry = { ...haskel, id: "ferry", entityId: "pellam-ferry", label, x: 340, y: 60 };
      project.placements.push(ferry);
      await open("main", "/?map=oskmark", project);
      await waitFor(() => expect(pinOf("Haskel")).not.toBeNull());
      press(pinOf("Haskel"));
      await screen.findByRole("dialog", { name: "Haskel Thimbleby" });
      expect(story()).toHaveAttribute("data-size", "peek");
      fireEvent.click(within(story()).getByRole("button", { name: /^Read about/ }));
      // The sheet listens to the page from the next turn on.
      await act(() => new Promise((r) => setTimeout(r, 0)));
    };

    it.each(["mouse", "touch"])("%s: its story comes at the height there was", async (by) => {
      await openHaskel();
      press(pinOf("Pellam"), by);
      expect(story()).toHaveAccessibleName("Pellam Ferry");
      expect(story()).toHaveAttribute("data-size", "half");
      fireEvent.click(within(story()).getByRole("button", { name: /taller/ }));
      press(pinOf("Haskel"), by);
      expect(story()).toHaveAccessibleName("Haskel Thimbleby");
      expect(story()).toHaveAttribute("data-size", "full");
    });

    it.each(["mouse", "touch"])("%s: the open story's own pin changes nothing", async (by) => {
      await openHaskel();
      const steps = window.history.length;
      press(pinOf("Haskel"), by);
      expect(story()).toHaveAttribute("data-size", "half");
      expect(window.history.length).toBe(steps);
    });

    it("the pin of a story opened by a link takes it over without a Back step", async () => {
      await open("main", "/?map=oskmark&entity=haskel-thimbleby");
      await screen.findByRole("dialog", { name: "Haskel Thimbleby" });
      await waitFor(() => expect(pinOf("Haskel")).not.toBeNull());
      expect(story()).toHaveAttribute("data-size", "half");
      const steps = window.history.length;
      press(pinOf("Haskel"));
      expect(story()).toHaveAttribute("data-size", "half");
      expect(window.history.length).toBe(steps);
      expect(window.history.state).toMatchObject({ atlasPin: { entityId: "haskel-thimbleby" } });
      expect(urlParam("entity")).toBe("haskel-thimbleby");
    });

    it.each(["mouse", "touch"])("%s: the bare map still folds the story", async (by) => {
      await openHaskel();
      press(document.getElementById("atlas-main")!, by);
      expect(story()).toHaveAttribute("data-size", "peek");
      press(pinOf("Pellam"), by);
      expect(story()).toHaveAttribute("data-size", "peek");
    });
  });

  it("the strip closes with its X, and leaves nothing open", async () => {
    await open("main", "/?entity=gilda-moth");
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    fireEvent.click(within(sheet()).getByRole("button", { name: "Show on map" }));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(urlParam("entity")).toBeNull();
  });

  it("keeps the focus in the sheet when its height changes: on the handle for the keyboard", async () => {
    await open("main", "/?entity=gilda-moth");
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    const onMap = () => within(sheet()).getByRole("button", { name: "Show on map" });
    onMap().focus();
    fireEvent.keyDown(onMap(), { key: "Enter" });
    fireEvent.click(onMap());
    const strip = within(sheet()).getByRole("button", { name: "Read about Gilda Moth" });
    expect(strip).toHaveFocus();
    fireEvent.pointerDown(strip);
    fireEvent.click(strip);
    expect(sheet()).toHaveFocus();
  });

  it("the keyboard opens the strip after a drag that ended without a click", async () => {
    await open("main", "/?entity=gilda-moth");
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    const handle = within(sheet()).getByRole("button", { name: /taller/ });
    // jsdom has no pointer events of its own: a mouse event with their name and `isPrimary`.
    const finger = (type: string, clientY: number) =>
      fireEvent(
        handle,
        Object.assign(new MouseEvent(type, { bubbles: true, clientY }), { isPrimary: true }),
      );
    finger("pointerdown", 100);
    finger("pointermove", 700);
    finger("pointerup", 700);
    expect(sheet()).toHaveAttribute("data-size", "peek");
    const strip = within(sheet()).getByRole("button", { name: "Read about Gilda Moth" });
    fireEvent.keyDown(strip, { key: "Enter" });
    fireEvent.click(strip);
    expect(sheet()).toHaveAttribute("data-size", "half");
  });

  it("takes the minimap and Wander off the map while it lies over them", async () => {
    // A tablet: wide enough for both, too narrow for the side panel.
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 820 });
    await open("main", "/?map=brindlecross&entity=gilda-moth");
    await screen.findByRole("dialog", { name: "Gilda Moth" });
    expect(document.querySelector(".atlas-minimap")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Wander/ })).not.toBeInTheDocument();
    fireEvent.click(within(sheet()).getByRole("button", { name: "Close panel" }));
    await waitFor(() => expect(document.querySelector(".atlas-minimap")).not.toBeNull());
    expect(screen.getByRole("button", { name: /^Wander/ })).toBeInTheDocument();
  });

  it("a phone on its side has no minimap", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 812 });
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("max-height: 500px"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      await open("main", "/?map=brindlecross");
      expect(screen.getByRole("button", { name: /^Wander/ })).toBeInTheDocument();
      expect(document.querySelector(".atlas-minimap")).toBeNull();
    } finally {
      window.matchMedia = real;
    }
  });
});

describe("a region with no note (R-79)", () => {
  it("lists the places and maps inside it, and a map there can be entered", async () => {
    const project = structuredClone(projects.main);
    const map = project.maps.find((m) => m.id === "oskmark")!;
    // One area over the whole map, with no note of its own.
    map.regions = [
      {
        id: "r-all",
        mapId: map.id,
        name: "Everything",
        visibility: "player",
        points: [
          [0, 0],
          [map.width, 0],
          [map.width, map.height],
          [0, map.height],
        ],
      },
    ];
    const inside = insideOfRegion(project, map, map.regions[0]);
    expect(inside.places.length).toBeGreaterThan(0);
    await open("main", "/?map=oskmark", project);
    const popup = within(document.querySelector<HTMLElement>('[data-leaflet="Popup"]')!);
    for (const p of inside.places) {
      expect(popup.getByRole("button", { name: p.title })).toBeInTheDocument();
    }
    fireEvent.click(popup.getByRole("button", { name: "Tallowford" }));
    await waitFor(() => expect(canvasView()).toBe("map:tallowford"));
  });
});

describe("a pin with a name of its own", () => {
  const Q = "quessaly-world";
  /** The arch in disguise; `more`: names of further pins of it, beside the first. */
  const disguised = (label: string, ...more: string[]) => {
    const project = structuredClone(projects.main);
    const pins = project.placements;
    const arch = pins.find((p) => p.entityId === "the-lantern-arch" && p.mapId === Q)!;
    project.placements = pins.filter((p) => p.entityId !== "the-lantern-arch");
    for (const [i, name] of [label, ...more].entries()) {
      project.placements.push({ ...arch, x: arch.x + 9 * i, label: name, opensMapId: undefined });
    }
    return project;
  };
  const pinOf = (name: string) =>
    document.querySelector<HTMLElement>(`.atlas-viewer-pin[title^="${name}"]`)!;
  const heading = (name: string) => screen.queryByRole("heading", { name });
  const width = window.innerWidth;
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  });

  it("the pin, its small card and its story all have it", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("pointer: fine") || query.includes("min-width"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await open("main", `/?map=${Q}`, disguised("Old Gate"));
    await waitFor(() => expect(pinOf("Old Gate")).not.toBeNull());
    fireEvent.mouseOver(pinOf("Old Gate"));
    const card = await screen.findByRole("dialog", { name: "Old Gate preview" });
    expect(card).not.toHaveTextContent("The Lantern Arch");
    fireEvent.click(within(card).getByRole("button", { name: "Old Gate" }));
    await waitFor(() => expect(heading("Old Gate")).not.toBeNull());
    expect(heading("The Lantern Arch")).toBeNull();
  });

  it("a link straight to the note has it too, on a phone as well", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    await open("main", "/?entity=the-lantern-arch", disguised("Old Gate"));
    const sheet = await screen.findByRole("dialog", { name: "Old Gate" });
    // The sheet's own name, and the story's.
    expect(within(sheet).getAllByRole("heading", { name: "Old Gate" })).toHaveLength(2);
  });

  it("with two names the pressed pin's counts, and by a link the note's title", async () => {
    await open("main", `/?map=${Q}&entity=the-lantern-arch`, disguised("Old Gate", "Toll House"));
    await waitFor(() => expect(heading("The Lantern Arch")).not.toBeNull());
    await waitFor(() => expect(pinOf("Toll House")).not.toBeNull());
    fireEvent.click(pinOf("Toll House"));
    await waitFor(() => expect(heading("Toll House")).not.toBeNull());
    fireEvent.click(pinOf("Old Gate"));
    await waitFor(() => expect(heading("Old Gate")).not.toBeNull());
    expect(heading("Toll House")).toBeNull();
  });

  it("a sealed part stays as the player left it when another pin of the note is pressed", async () => {
    const project = disguised("Old Gate", "Toll House");
    const note = project.entities.find((e) => e.id === "the-lantern-arch")!;
    note.bodyHtml = '<p>Stone.</p><span data-secret-id="s1"></span>';
    note.secrets = [{ id: "s1", lockType: "password", salt: "", iv: "", ciphertext: "" } as never];
    await open("main", `/?map=${Q}`, project);
    await waitFor(() => expect(pinOf("Old Gate")).not.toBeNull());
    fireEvent.click(pinOf("Old Gate"));
    const field = await screen.findByLabelText("Password for this secret");
    fireEvent.change(field, { target: { value: "half a wo" } });
    for (const name of ["Old Gate", "Toll House"]) {
      fireEvent.click(pinOf(name));
      await waitFor(() => expect(heading(name)).not.toBeNull());
      expect(screen.getByLabelText("Password for this secret")).toBe(field);
      expect(field).toHaveValue("half a wo");
    }
  });

  it("Back, Forward and a reload show the name of the pin that was pressed then", async () => {
    const project = disguised("Old Gate", "Toll House");
    const is = (name: string) => waitFor(() => expect(heading(name)).not.toBeNull());
    await open("main", `/?map=${Q}`, project);
    await waitFor(() => expect(pinOf("Old Gate")).not.toBeNull());
    fireEvent.click(pinOf("Old Gate"));
    await is("Old Gate");
    // The very same address.
    fireEvent.click(pinOf("Toll House"));
    await is("Toll House");
    act(() => window.history.back());
    await is("Old Gate");
    // After a move of the map.
    act(() => canvasProps.onCameraChange!({ center: [120, 130], zoom: 1 }));
    await waitFor(() => expect(urlParam("cx")).toBe("120"));
    fireEvent.click(pinOf("Toll House"));
    await is("Toll House");
    act(() => canvasProps.onCameraChange!({ center: [90, 80], zoom: 1 }));
    await waitFor(() => expect(urlParam("cx")).toBe("90"));
    act(() => window.history.back());
    await is("Old Gate");
    act(() => window.history.forward());
    await is("Toll House");
    // Another story, and back.
    fireEvent.click((await searchFor("mossbeck"))[0]);
    await waitFor(() => expect(urlParam("entity")).toBe("mossbeck-well"));
    act(() => window.history.back());
    await is("Toll House");
    expect(window.location.href).not.toMatch(/pin|toll/i);

    const page = () =>
      render(
        <MemoryRouter>
          <AtlasViewer />
        </MemoryRouter>,
      );
    cleanup();
    page();
    await is("Toll House");
    // The pin is gone by the next visit: the name of the one that is left.
    cleanup();
    project.placements.pop();
    page();
    await is("Old Gate");
  });

  it("a pin that opens a map brings its story under the pin's name", async () => {
    const project = disguised("Old Gate", "Toll House");
    project.placements.at(-1)!.opensMapId = "brindlecross";
    await open("main", `/?map=${Q}`, project);
    await waitFor(() => expect(pinOf("Toll House")).not.toBeNull());
    fireEvent.click(pinOf("Toll House"));
    await waitFor(() => expect(canvasView()).toBe("map:brindlecross"));
    expect(heading("Toll House")).not.toBeNull();
  });
});

describe("AtlasViewer, v2 output", () => {
  it.each(["main", "sandbox"] as const)(
    "%s: opens on the ocean with an Ocean crumb and no Select",
    async (c) => {
      await open(c);
      expect(canvasView()).toBe("ocean");
      expect(crumbs()).toEqual(["Ocean"]);
      expect(screen.queryByRole("combobox", { name: /choose map/i })).not.toBeInTheDocument();
      expect(screen.getByText(/^(Click|Tap) or zoom into a map$/)).toBeInTheDocument();
      expect(document.querySelector("header")!.textContent).toContain(projects[c].campaign!.name);
    },
  );

  it("main: the ocean frames Quessaly and Skerrow Isles, never a sandbox name", async () => {
    await open("main");
    expect(frameLabels()).toEqual(["Quessaly", "Skerrow Isles"]);
  });

  it("sandbox: the ocean frames only Quessaly", async () => {
    await open("sandbox");
    expect(frameLabels()).toEqual(["Quessaly"]);
  });

  it("sandbox: Oskmark shows no frame or crumb for Brindlecross, Tallowford or Skerrow Isles", async () => {
    await open("sandbox", "/?map=oskmark");
    expect(crumbs()).toEqual(["Ocean", "Quessaly", "Oskmark"]);
    expect(frameLabels()).toEqual([]);
    const text = (document.body.textContent ?? "").toLowerCase();
    for (const name of ["brindlecross", "tallowford", "skerrow"]) expect(text).not.toContain(name);
  });

  it("sandbox: a map only main has (?map=tallowford) opens the ocean", async () => {
    await open("sandbox", "/?map=tallowford");
    expect(canvasView()).toBe("ocean");
    expect(crumbs()).toEqual(["Ocean"]);
    expect(new URLSearchParams(window.location.search).has("map")).toBe(false);
  });

  it("main: Oskmark does frame Brindlecross and Tallowford (so the sandbox checks can fail)", async () => {
    await open("main", "/?map=oskmark");
    expect(frameLabels().sort()).toEqual(["Brindlecross", "Tallowford"]);
  });

  it("main: a click on a map enters it (a Back entry), and Back returns to the ocean", async () => {
    await open("main");
    const len = window.history.length;
    fireEvent.click(document.querySelectorAll('[data-leaflet="Polygon"]')[0]);
    await waitFor(() => expect(canvasView()).toBe("map:quessaly-world"));
    expect(crumbs()).toEqual(["Ocean", "Quessaly"]);
    expect(window.history.length).toBe(len + 1);
    expect(new URLSearchParams(window.location.search).get("map")).toBe("quessaly-world");
    act(() => window.history.back());
    await waitFor(() => expect(canvasView()).toBe("ocean"));
  });

  it("main: a pin that opens a map takes one click and one Back step, with its story (R-83)", async () => {
    await open("main", "/?map=quessaly-world");
    await seeArchPin();
    expect(archPin()).toHaveAccessibleName(/opens the map Brindlecross/i);
    expect(archPin().parentElement).toHaveTextContent("Opens Brindlecross");
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(archPin());
    await waitFor(() => expect(canvasView()).toBe("map:brindlecross"));
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
    const url = new URLSearchParams(window.location.search);
    expect([url.get("map"), url.get("entity")]).toEqual(["brindlecross", "the-lantern-arch"]);
    act(() => window.history.back());
    await waitFor(() => expect(canvasView()).toBe("map:quessaly-world"));
    expect(new URLSearchParams(window.location.search).has("entity")).toBe(false);
  });

  describe("pointing at a map (ux-flows p1)", () => {
    const point = (id: string | null) =>
      act(() => canvasProps.onFrameHover!(id, id ? new MouseEvent("mouseover") : undefined));
    const mouse = (fine: boolean) =>
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: fine ? query.includes("pointer: fine") : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    /** `quessaly-world` gets a story: the test world's Oskmark note, renamed. */
    const withStory = (summary: string) => {
      const project = structuredClone(projects.main);
      const note = project.entities.find((e) => e.id === "oskmark")!;
      Object.assign(note, { id: "quessaly-world", title: "The Land of Quessaly", summary });
      return project;
    };
    const card = () => screen.queryByRole("dialog", { name: "The Land of Quessaly preview" });
    /**
     * The card opens on a timer, so a test that expects none runs the timers out. They are
     * faked only while pointing: opening the page waits on real ones.
     */
    const pointAt = (...ids: string[]) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        ids.forEach(point);
        act(() => void vi.runAllTimers());
      } finally {
        vi.useRealTimers();
      }
    };

    it("shows its story's card on the ocean, and takes it away", async () => {
      mouse(true);
      await open("main", "/", withStory("Low hills and long roads."));
      point("quessaly-world");
      await waitFor(() => expect(card()).toHaveTextContent("Low hills and long roads."));
      // One line: who and what is inside would cover the map.
      expect(card()).not.toHaveTextContent("People");
      point(null);
      await waitFor(() => expect(card()).toBeNull());
    });

    it("goes when the map zooms under it (R-123)", async () => {
      mouse(true);
      await open("main", "/", withStory("Low hills and long roads."));
      const { on, off } = stableMap;
      on.mockClear();
      point("quessaly-world");
      await waitFor(() => expect(card()).not.toBeNull());
      const heard = on.mock.calls.find(([types]) => String(types).split(" ").includes("zoom"))!;
      act(() => heard[1]());
      expect(card()).toBeNull();
      // Only while a card is open: the page has nothing to do in a frame of a zoom.
      expect(off).toHaveBeenCalledWith(...heard);
    });

    it("goes with Back, which takes the map away from under it (R-123)", async () => {
      mouse(true);
      await open("main", "/", withStory("Low hills and long roads."));
      fireEvent.click(document.querySelectorAll('[data-leaflet="Polygon"]')[1]);
      await waitFor(() => expect(canvasView()).toBe("map:skerrow-isles"));
      point("quessaly-world");
      await waitFor(() => expect(card()).not.toBeNull());
      act(() => window.history.back());
      await waitFor(() => expect(canvasView()).toBe("ocean"));
      expect(card()).toBeNull();
    });

    it("shows none for a map without a story, one without a summary, or a touch screen", async () => {
      mouse(true);
      await open("main", "/", withStory(""));
      pointAt("quessaly-world", "skerrow-isles");
      expect(document.querySelector(".atlas-peek-card")).toBeNull();
      cleanup();
      mouse(false);
      await open("main", "/", withStory("Low hills and long roads."));
      pointAt("quessaly-world");
      expect(document.querySelector(".atlas-peek-card")).toBeNull();
    });
  });

  it("the story of the pin leads to the map from elsewhere, and not once you are there (R-83)", async () => {
    await open("main", "/?map=quessaly-world&entity=the-lantern-arch");
    const button = () => screen.queryByRole("button", { name: "Open the map Brindlecross" });
    await waitFor(() => expect(button()).not.toBeNull());
    fireEvent.click(button()!);
    await waitFor(() => expect(canvasView()).toBe("map:brindlecross"));
    expect(button()).toBeNull();
  });

  it("sandbox: the same pin is plain, on the map and in its story (R-83)", async () => {
    await open("sandbox", "/?map=quessaly-world");
    await seeArchPin();
    fireEvent.click(archPin());
    await waitFor(() => expect(window.location.search).toContain("entity=the-lantern-arch"));
    expect(canvasView()).toBe("map:quessaly-world");
    expect(document.body.innerHTML).not.toMatch(/brindlecross|opens the map|open the map/i);
  });

  it("a pin pressed from the ocean opens its story, and the map stays as it was (R-123)", async () => {
    // This campaign has no Brindlecross: there the arch opens no map.
    await open("sandbox");
    expect(canvasView()).toBe("ocean");
    await seeArchPin();
    const { camera } = canvasProps;
    fireEvent.click(archPin());
    await waitFor(() => expect(urlParam("entity")).toBe("the-lantern-arch"));
    expect(canvasView()).toBe("ocean");
    expect(canvasProps.camera).toBe(camera);
  });

  it("an area whose note has its pin on another map opens the story where one is (R-123)", async () => {
    const project = structuredClone(projects.main);
    const map = project.maps.find((m) => m.id === "quessaly-world")!;
    map.regions = [
      {
        id: "r",
        mapId: map.id,
        name: "Moth land",
        entityId: "gilda-moth",
        visibility: "player",
        points: [
          [0, 0],
          [100, 0],
          [100, 100],
        ],
      },
    ];
    await open("main", "/", project);
    await seeArchPin();
    // What lies on a map as it is seen from the ocean; without a screen the canvas asks for none.
    const { camera, renderMap, tree } = canvasProps;
    const shapes = render(<>{renderMap!(tree.byId.get(map.id)!, ownPlace(map))}</>);
    fireEvent.click(shapes.container.querySelector("[data-leaflet=Polygon]")!);
    await waitFor(() => expect(urlParam("entity")).toBe("gilda-moth"));
    expect(canvasView()).toBe("ocean");
    expect(canvasProps.camera).toBe(camera);
  });

  it("while measuring, a pin takes no one to another map: it opens its story (R-123)", async () => {
    await open("main", "/?map=quessaly-world");
    await seeArchPin();
    fireEvent.click(screen.getByRole("button", { name: /distance ruler/i }));
    expect(archPin()).not.toHaveAccessibleName(/opens the map/i);
    fireEvent.click(archPin());
    await waitFor(() => expect(urlParam("entity")).toBe("the-lantern-arch"));
    expect(canvasView()).toBe("map:quessaly-world");
  });

  it("while measuring, a pan leaves the map one measures on the current one (R-123)", async () => {
    await open("main", "/?map=oskmark");
    expect(canvasProps.keepView).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /distance ruler/i }));
    expect(canvasProps.keepView).toBe(true);
  });

  it("a map in the URL opens it with its crumbs, and the Ocean crumb goes back, pushing history", async () => {
    await open("main", "/?map=oskmark");
    expect(canvasView()).toBe("map:oskmark");
    expect(crumbs()).toEqual(["Ocean", "Quessaly", "Oskmark"]);
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
    await waitFor(() => expect(canvasView()).toBe("ocean"));
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
    expect(new URLSearchParams(window.location.search).has("map")).toBe(false);
  });

  it("an unknown map opens the ocean and ignores cx/cy/cz", async () => {
    await open("sandbox", "/?map=brindlecross&cx=10&cy=20&cz=3");
    expect(canvasView()).toBe("ocean");
    expect(crumbs()).toEqual(["Ocean"]);
    expect(new URLSearchParams(window.location.search).get("cz")).not.toBe("3");
  });

  it("an ocean URL with no map keeps its camera", async () => {
    await open("main", "/?cx=900&cy=800&cz=-2");
    expect(canvasView()).toBe("ocean");
    expect(new URLSearchParams(window.location.search).get("cx")).toBe("900");
  });

  it("Back and Forward re-apply the map in the URL", async () => {
    await open("main", "/?map=oskmark");
    window.history.pushState({}, "", "/");
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    await waitFor(() => expect(canvasView()).toBe("ocean"));
    window.history.pushState({}, "", "/?map=quessaly-world");
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    await waitFor(() => expect(canvasView()).toBe("map:quessaly-world"));
  });

  it("the ruler puts the crosshair class on the canvas", async () => {
    await open("main", "/?map=oskmark");
    expect(document.querySelector(".atlas-ruler")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /distance ruler/i }));
    expect(document.querySelector(".atlas-canvas.atlas-ruler")).not.toBeNull();
  });

  it("the ruler is off, and says why, on a map with no scale (R-79)", async () => {
    const map = projects.main.maps.find((m) => m.id === "oskmark")!;
    const { scale } = map;
    map.scale = { unitsPerPixel: 1, unitLabel: "px" };
    try {
      await open("main", "/?map=oskmark");
      const ruler = screen.getByRole("button", { name: /distance ruler/i });
      expect(ruler).toBeDisabled();
      expect(ruler).toHaveAttribute("title", "This map has no scale to measure by");
      // The button style's own class would keep the tooltip from ever showing.
      expect(ruler).not.toHaveClass("disabled:pointer-events-none");
    } finally {
      map.scale = scale;
    }
  });

  it("the ruler is off, and says why, on the ocean", async () => {
    await open("main");
    const ruler = screen.getByRole("button", { name: /distance ruler/i });
    expect(ruler).toBeDisabled();
    expect(ruler).toHaveAttribute("title", "The sea has no scale. Go into a map to measure");
  });

  it("on the ocean the ruler sends no one into a map where none has a scale", async () => {
    const project = structuredClone(projects.main);
    for (const m of project.maps) m.scale = { unitsPerPixel: 1, unitLabel: "px" };
    await open("main", "/", project);
    expect(screen.getByRole("button", { name: /distance ruler/i })).toHaveAttribute(
      "title",
      "No map here has a scale to measure by",
    );
  });

  describe("a campaign site's home is the ocean (R-79)", () => {
    beforeEach(() => vi.stubGlobal("__CAMPAIGN_SITE__", true));
    const home = () =>
      within(document.querySelector("header")!).getByRole("link", { name: "Home" });

    it("the compass shows the ocean without leaving the page, as one Back step", async () => {
      await open("main", "/?map=oskmark");
      expect(home()).toHaveAttribute("href", "/atlas");
      const len = window.history.length;
      fireEvent.click(home());
      await waitFor(() => expect(canvasView()).toBe("ocean"));
      expect(window.history.length).toBe(len + 1);
      act(() => window.history.back());
      await waitFor(() => expect(canvasView()).toBe("map:oskmark"));
    });

    it("the compass on the ocean adds no Back step", async () => {
      await open("main");
      const len = window.history.length;
      fireEvent.click(home());
      expect(canvasView()).toBe("ocean");
      expect(window.history.length).toBe(len);
    });
  });

  describe("history and camera memory", () => {
    const search = () => new URLSearchParams(window.location.search);
    const spies = () => ({
      push: vi.spyOn(window.history, "pushState"),
      replace: vi.spyOn(window.history, "replaceState"),
    });

    it("a handoff pushes, a pan or zoom replaces, the Ocean crumb fits, a map crumb remembers", async () => {
      await open("main");
      const { push, replace } = spies();
      const ocean = { center: [1000, 700] as [number, number], zoom: -1.5 };
      act(() => canvasProps.onCameraChange!(ocean));
      expect(push).not.toHaveBeenCalled();
      expect(replace).toHaveBeenCalled();
      expect(search().get("cx")).toBe("1000");

      // Zooming in past Quessaly's threshold: the canvas hands the view over.
      act(() =>
        canvasProps.onViewChange!(
          { kind: "map", mapId: "quessaly-world" },
          { center: [300, 200], zoom: 0.5 },
        ),
      );
      expect(push).toHaveBeenCalledTimes(1);
      expect(search().get("map")).toBe("quessaly-world");
      expect(search().get("cx")).toBe("300");
      expect(crumbs()).toEqual(["Ocean", "Quessaly"]);

      // Panning and zooming inside it only replace.
      push.mockClear();
      act(() => canvasProps.onCameraChange!({ center: [310, 210], zoom: 1 }));
      act(() => canvasProps.onCameraChange!({ center: [320, 220], zoom: 1.25 }));
      expect(push).not.toHaveBeenCalled();
      expect(search().get("cx")).toBe("320");

      // Q-01: the Ocean crumb shows the ocean fit (as first load and Reset do),
      // not the camera the user left the ocean at (the handoff point).
      const glideBefore = canvasProps.glide;
      fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
      expect(push).toHaveBeenCalledTimes(1);
      expect(canvasProps.view).toEqual({ kind: "ocean" });
      expect(canvasProps.camera).toBe("fit");
      expect(canvasProps.glide).toBe((glideBefore ?? 0) + 1);
      expect(search().has("map")).toBe(false);
      expect(search().get("cx")).toBeNull();
      // The canvas reports the fitted camera; the ocean remembers that one.
      act(() => canvasProps.onCameraChange!(ocean));

      // And Quessaly's crumb-less return (handoff back in) is remembered too.
      act(() =>
        canvasProps.onViewChange!(
          { kind: "map", mapId: "quessaly-world" },
          { center: [330, 230], zoom: 0.5 },
        ),
      );
      act(() => canvasProps.onCameraChange!({ center: [340, 240], zoom: 0.75 }));
      act(() =>
        canvasProps.onViewChange!(
          { kind: "map", mapId: "oskmark" },
          { center: [50, 60], zoom: 0.25 },
        ),
      );
      fireEvent.click(screen.getByRole("button", { name: "Quessaly" }));
      expect(canvasProps.view).toEqual({ kind: "map", mapId: "quessaly-world" });
      expect(canvasProps.camera).toEqual({ center: [340, 240], zoom: 0.75 });
      push.mockRestore();
      replace.mockRestore();
    });

    it("a crumb to a map one has dragged away from shows that map, not where the drag ended (R-123)", async () => {
      await open("main", "/?map=quessaly-world");
      const drag = { center: [9000, 200] as [number, number], zoom: 0.5 };
      act(() => canvasProps.onCameraChange!(drag));
      act(() =>
        canvasProps.onViewChange!(
          { kind: "map", mapId: "oskmark" },
          { center: [50, 60], zoom: 0.25 },
          true,
        ),
      );
      fireEvent.click(screen.getByRole("button", { name: "Quessaly" }));
      expect(canvasProps.view).toEqual({ kind: "map", mapId: "quessaly-world" });
      expect(canvasProps.camera).toBe("fit");
    });

    it("nor when a wheel zoom comes before the drag has settled, or the ruler was on (R-125)", async () => {
      await open("main", "/?map=quessaly-world");
      const there = { center: [320, 220] as [number, number], zoom: 0.5 };
      const drag = { center: [9000, 200] as [number, number], zoom: 0.5 };
      const oskmark = { kind: "map", mapId: "oskmark" } as const;
      const back = () => fireEvent.click(screen.getByRole("button", { name: "Quessaly" }));
      act(() => canvasProps.onCameraChange!(there));
      act(() => canvasProps.onCameraChange!(drag));
      // By a zoom: the canvas doesn't say it was a drag.
      act(() => canvasProps.onViewChange!(oskmark, { center: [50, 60], zoom: 0.25 }));
      back();
      expect(canvasProps.camera).toBe("fit");
      // With the ruler on a drag leads to no other view, and one leaves by a crumb.
      act(() => canvasProps.onCameraChange!(there));
      fireEvent.click(screen.getByRole("button", { name: /distance ruler/i }));
      act(() => canvasProps.onCameraChange!(drag));
      fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
      act(() => canvasProps.onEnterMap!("oskmark"));
      back();
      expect(canvasProps.camera).toBe("fit");
    });

    it("what stands round the map waits until a zoom into another has come to rest (R-123)", async () => {
      await open("main");
      const minimap = () => screen.queryByRole("img", { name: "Minimap" });
      expect(minimap()).toBeNull();
      act(() =>
        canvasProps.onViewChange!(
          { kind: "map", mapId: "quessaly-world" },
          { center: [300, 200], zoom: 0.5 },
        ),
      );
      expect(crumbs()).toEqual(["Ocean", "Quessaly"]);
      expect(minimap()).toBeNull();
      await waitFor(() => expect(minimap()).not.toBeNull());
      // A map one asks for has it at once.
      fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
      expect(minimap()).toBeNull();
    });

    it("a crumb to a view not visited yet lands fitted", async () => {
      await open("main", "/?map=oskmark");
      fireEvent.click(screen.getByRole("button", { name: "Ocean" }));
      expect(canvasProps.camera).toBe("fit");
      expect(search().get("cx")).toBeNull();
    });
  });
  // R-35: links name their campaign. `c` is a check; a link that names something this output
  // lacks must look the same whatever the reason (another campaign, DM-only, never existed).
  describe("campaign links (c=)", () => {
    const NOTICE = "That link leads to something this atlas doesn't show. Here is the map instead.";
    const search = () => new URLSearchParams(window.location.search);
    const notices = () =>
      screen.queryAllByRole("status").filter((n) => n.textContent!.includes(NOTICE));
    /** Everything a viewer of the page could compare, after the page has settled. */
    async function page(campaign: "main" | "sandbox", url: string) {
      const len = window.history.length;
      await open(campaign, url);
      await act(async () => {});
      const snap = {
        url: window.location.pathname + window.location.search,
        history: window.history.length - len,
        view: canvasView(),
        crumbs: crumbs(),
        frames: frameLabels(),
        notice: notices().length,
        html: document.body.innerHTML,
      };
      cleanup();
      return snap;
    }
    const mainOnlyEntity = () => {
      const sb = new Set(projects.sandbox.entities.map((e) => e.id));
      return projects.main.entities.find((e) => !sb.has(e.id))!;
    };

    it("a link with a note's or map's former id opens it, at today's address (R-107)", async () => {
      const mark = (kind: "map" | "entity", id: string) => formerMark(kind, id, "main");
      const project = structuredClone(projects.main);
      project.maps.find((m) => m.id === "tallowford")!.former = [await mark("map", "old-ford")];
      project.entities.find((e) => e.id === "pellam-ferry")!.former = [
        await mark("entity", "old-ferry"),
      ];
      await open("main", "/?c=main&map=old-ford&entity=old-ferry", project);
      await waitFor(() => expect(canvasView()).toBe("map:tallowford"));
      expect(search().get("map")).toBe("tallowford");
      expect(search().get("entity")).toBe("pellam-ferry");
      expect(notices()).toHaveLength(0);
      cleanup();
      await open("main", "/?c=sandbox&map=old-ford", project);
      await waitFor(() => expect(notices()).toHaveLength(1));
      expect(search().get("map")).toBeNull();
    });

    it("the chip shows the campaign's name, and is a plain label off a local host", async () => {
      await open("sandbox");
      const chip = document.querySelector("[data-campaign-chip]")!;
      expect(chip.textContent).toBe(projects.sandbox.campaign!.name);
      // jsdom's host is localhost: the picker link. A hosted host: no link at all.
      expect(chip.tagName).toBe("A");
      expect(chip.getAttribute("href")).toBe("http://localhost:4300/");
      cleanup();
      const real = window.location;
      vi.stubGlobal(
        "location",
        Object.assign(Object.create(Object.getPrototypeOf(real)), {
          hostname: "campaign-atlas.example.org",
          pathname: "/",
          search: "",
          protocol: "https:",
        }),
      );
      await open("sandbox");
      vi.unstubAllGlobals();
      expect(document.querySelector("[data-campaign-chip]")!.tagName).toBe("SPAN");
      expect(document.querySelector("a[href*='4300']")).toBeNull();
    });

    it("v2 writes c=<its campaign> on every URL it writes, and a right c shows no notice", async () => {
      await open("sandbox");
      expect(search().get("c")).toBe("sandbox");
      expect(notices()).toHaveLength(0);
      fireEvent.click(document.querySelectorAll('[data-leaflet="Polygon"]')[0]);
      await waitFor(() => expect(canvasView()).toBe("map:quessaly-world"));
      expect(search().get("c")).toBe("sandbox");
      expect(search().get("map")).toBe("quessaly-world");
      cleanup();
      await open("sandbox", "/?c=sandbox&map=oskmark");
      expect(canvasView()).toBe("map:oskmark");
      expect(notices()).toHaveLength(0);
    });

    it("a missing c works as before and gets c written", async () => {
      await open("main", "/?map=oskmark");
      expect(canvasView()).toBe("map:oskmark");
      expect(notices()).toHaveLength(0);
      expect(search().get("c")).toBe("main");
    });

    it("another campaign's id, and a map or entity this output lacks, all look the same", async () => {
      const hidden = mainOnlyEntity();
      const urls = [
        "/?c=main",
        "/?c=zzz-nope",
        "/?c=main&map=oskmark&cx=10&cy=20&cz=1",
        "/?c=sandbox&map=tallowford",
        "/?map=tallowford",
        "/?map=zzz-nope",
        `/?entity=${encodeURIComponent(hidden.id)}`,
        "/?c=sandbox&entity=zzz-nope",
        `/?c=main&map=tallowford&entity=${encodeURIComponent(hidden.id)}&cx=5&cy=6`,
      ];
      const pages = [];
      for (const u of urls) pages.push(await page("sandbox", u));
      const [first, ...rest] = pages;
      expect(first.notice).toBe(1);
      expect(first.view).toBe("ocean");
      expect(first.crumbs).toEqual(["Ocean"]);
      expect(first.url).toBe("/?c=sandbox");
      for (const [i, p] of rest.entries()) expect(p, urls[i + 1]).toEqual(first);
    });

    it("a place on a map that is gone opens where it is now, whatever the map's id (R-125)", async () => {
      const { mapId } = projects.sandbox.placements.find((p) => p.entityId === "marra-quillon")!;
      const pages = [];
      for (const map of ["zzz-nope", "tallowford"])
        pages.push(await page("sandbox", `/?map=${map}&entity=marra-quillon&cx=5&cy=6&cz=3`));
      expect(pages[1]).toEqual(pages[0]);
      expect(pages[0]).toMatchObject({ view: `map:${mapId}`, notice: 0 });
      expect(pages[0].url).toMatch(/^\/\?c=sandbox&/);
      expect(pages[0].url).toContain("entity=marra-quillon");
      expect(pages[0].html).toContain("Marra Quillon");
    });

    it("the same notice is shown whatever the id: its text is fixed and no id appears anywhere", async () => {
      const hidden = mainOnlyEntity();
      const ids = ["tallowford", "zzz-nope", "zzcamp", hidden.id, hidden.title];
      for (const u of [
        "/?c=zzcamp",
        "/?map=tallowford",
        "/?map=zzz-nope",
        `/?entity=${encodeURIComponent(hidden.id)}`,
      ]) {
        await open("sandbox", u);
        expect(notices()[0].textContent).toBe(NOTICE + "Dismiss");
        const text = (document.body.textContent ?? "").toLowerCase();
        const where = window.location.href.toLowerCase();
        for (const id of ids) {
          expect(text, `${u} text has ${id}`).not.toContain(id.toLowerCase());
          expect(where, `${u} URL has ${id}`).not.toContain(id.toLowerCase());
        }
        cleanup();
      }
    });

    it("the notice goes on Dismiss, and on the next move", async () => {
      await open("sandbox", "/?c=main");
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
      expect(notices()).toHaveLength(0);
      cleanup();
      await open("sandbox", "/?c=main");
      fireEvent.click(document.querySelectorAll('[data-leaflet="Polygon"]')[0]);
      await waitFor(() => expect(canvasView()).toBe("map:quessaly-world"));
      expect(notices()).toHaveLength(0);
    });

    it("opening an entity clears the notice", async () => {
      await open("sandbox", "/?c=main");
      expect(notices()).toHaveLength(1);
      fireEvent.click(document.querySelector('[aria-label="Search atlas (Ctrl+K)"]')!);
      const dialog = await screen.findByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Search"), { target: { value: "haskel" } });
      await waitFor(() =>
        expect(dialog.querySelector("#sp-result-haskel-thimbleby")).not.toBeNull(),
      );
      fireEvent.click(dialog.querySelector("#sp-result-haskel-thimbleby")!);
      await waitFor(() => expect(search().get("entity")).toBe("haskel-thimbleby"));
      expect(notices()).toHaveLength(0);
    });

    it("a v2 build with no campaign (DM or dev) skips the c check", async () => {
      const saved = projects.sandbox.campaign;
      delete projects.sandbox.campaign;
      try {
        await open("sandbox", "/?c=anything&map=oskmark");
        expect(notices()).toHaveLength(0);
        expect(canvasView()).toBe("map:oskmark");
        expect(search().has("c")).toBe(false);
      } finally {
        projects.sandbox.campaign = saved;
      }
    });

    it("Back/Forward onto a wrong-campaign entry gives the same notice, ocean and URL", async () => {
      await open("sandbox", "/?c=sandbox&map=oskmark");
      expect(notices()).toHaveLength(0);
      window.history.pushState({}, "", "/?c=main&map=tallowford");
      act(() => window.dispatchEvent(new PopStateEvent("popstate")));
      await waitFor(() => expect(canvasView()).toBe("ocean"));
      expect(notices()).toHaveLength(1);
      expect(window.location.search).toBe("?c=sandbox");
    });

    it("main: its own hidden-from-sandbox map is not 'not found' on main", async () => {
      await open("main", "/?c=main&map=tallowford");
      expect(canvasView()).toBe("map:tallowford");
      expect(notices()).toHaveLength(0);
    });
  });
});

// R-38: at phone width the bar is breadcrumb and search; the other controls live in the menu.
describe("AtlasViewer, v2 phone bar", () => {
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes("max-width: 767px"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  const header = () => within(document.querySelector("header")!);
  const openMenu = () =>
    fireEvent.click(header().getByRole("button", { name: /navigation menu/i }));

  it("asks what is saved of the maps on the ocean, while the ocean is on screen (R-87)", async () => {
    const asked = vi.spyOn(pwa, "setOfflineMap");
    await open("main");
    expect(canvasView()).toBe("ocean");
    const on = projects.main.ocean!.onOcean.map((p) => p.map);
    const pictures = projects.main.maps
      .filter((m) => on.includes(m.id))
      .flatMap((m) => m.layers.map((l) => l.src));
    expect(pictures.length).toBeGreaterThan(0);
    expect([...asked.mock.lastCall![0]!.layerSrcs].sort()).toEqual(pictures.sort());
    asked.mockRestore();
  });

  it("asks for a big picture's small copy on the ocean, and for both on its map (R-91)", async () => {
    const project = structuredClone(projects.main);
    const world = project.maps.find((m) => m.id === project.ocean!.onOcean[0].map)!;
    const { src } = world.layers[0];
    world.layers[0].small = "atlas/assets/maps/small.webp";
    const asked = vi.spyOn(pwa, "setOfflineMap");
    const sources = () => asked.mock.lastCall![0]!.layerSrcs;
    await open("main", "/", project);
    expect(sources()).toContain(world.layers[0].small);
    expect(sources()).not.toContain(src);
    cleanup();
    await open("main", `/?map=${world.id}`, project);
    expect(sources()).toEqual(expect.arrayContaining([src, world.layers[0].small]));
    asked.mockRestore();
  });

  it("keeps only the menu, home, breadcrumb and search in the bar", async () => {
    await open("main", "/?map=oskmark");
    const bar = header();
    expect(bar.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
    expect(bar.getByRole("button", { name: /search atlas/i })).toBeInTheDocument();
    for (const name of [/distance/i, /calm mode/i, /offline/i, /grid/i]) {
      expect(bar.queryByRole("button", { name })).not.toBeInTheDocument();
    }
    expect(document.querySelector("header [data-campaign-chip]")).toBeNull();
  });

  it("keeps the pin legend and the minimap off the map; the menu has the legend (R-78)", async () => {
    await open("main", "/?map=oskmark");
    expect(screen.queryByRole("button", { name: /pin legend/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /minimap/i })).not.toBeInTheDocument();
    openMenu();
    const legend = await screen.findByRole("region", { name: "Legend" });
    expect(legend).toHaveTextContent("Person");
  });

  it("offers the ruler and calm mode in the menu, under the campaign's name; the ruler closes it", async () => {
    await open("main", "/?map=oskmark");
    openMenu();
    const tools = await screen.findByRole("group", { name: "Map tools" });
    expect(screen.getByRole("dialog").textContent).toContain(projects.main.campaign!.name);
    const calm = within(tools).getByRole("button", { name: /calm mode/i });
    const before = calm.getAttribute("aria-pressed");
    fireEvent.click(calm);
    expect(calm.getAttribute("aria-pressed")).not.toBe(before);
    fireEvent.click(calm);
    const ruler = within(tools).getByRole("button", { name: /measure distance/i });
    expect(ruler).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(ruler);
    await waitFor(() =>
      expect(screen.queryByRole("group", { name: "Map tools" })).not.toBeInTheDocument(),
    );
  });

  it("the ruler from the drawer turns the ruler on, and Done measuring turns it off", async () => {
    await open("main", "/?map=oskmark");
    expect(screen.queryByRole("button", { name: /done measuring/i })).not.toBeInTheDocument();
    openMenu();
    const tools = await screen.findByRole("group", { name: "Map tools" });
    fireEvent.click(within(tools).getByRole("button", { name: /measure distance/i }));
    const done = await screen.findByRole("button", { name: /done measuring/i });
    // Q-03: placed with the ruler hint as one group (src/index.css).
    expect(done).toHaveClass("atlas-ruler-done");
    // The map area tells the hint's CSS to sit under the button.
    const main = document.querySelector("main#atlas-main")!;
    expect(main).toHaveAttribute("data-ruler-done");
    // (The hint portals into the map container, which the Leaflet mock keeps detached.)
    fireEvent.click(done);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /done measuring/i })).not.toBeInTheDocument(),
    );
    expect(main).not.toHaveAttribute("data-ruler-done");
  });

  it("names the home link after the campaign, since the chip is not on the phone bar", async () => {
    await open("main", "/?map=oskmark");
    expect(
      header().getByRole("link", { name: `${projects.main.campaign!.name}, home` }),
    ).toBeInTheDocument();
  });
});

// R-48: closing the side note and the sheet.
describe("AtlasViewer, v2: closing the side note and the sheet (R-48)", () => {
  const originalWidth = window.innerWidth;
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
  });
  const placed = () => {
    const ids = new Set(projects.main.placements.map((p) => p.entityId));
    return projects.main.entities.find((e) => ids.has(e.id))!;
  };
  const headingShows = (title: string) =>
    [...document.querySelectorAll("h2")].some((h) => h.textContent === title);
  const entityParam = () => new URLSearchParams(window.location.search).get("entity");

  it("a note opened from the side list takes the focus, and Escape gives it back", async () => {
    await open("main");
    const row = () => within(screen.getByTestId("reading-panel-welcome")).getAllByRole("button")[0];
    const name = row().firstChild!.textContent!;
    row().focus();
    fireEvent.click(row());
    const title = await screen.findByRole("heading", { level: 2, name });
    await waitFor(() => expect(title).toHaveFocus());
    fireEvent.keyDown(title, { key: "Escape" });
    await waitFor(() => expect(row()).toHaveFocus());
    expect(row()).toHaveTextContent(name);
  });

  it("Escape closes the side note on a wide screen and drops entity= from the URL", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    const e = placed();
    await open("main", `/?c=main&entity=${encodeURIComponent(e.id)}`);
    await waitFor(() => expect(headingShows(e.title)).toBe(true));
    const len = window.history.length;

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() => expect(headingShows(e.title)).toBe(false));
    expect(entityParam()).toBeNull();
    expect(window.history.length).toBe(len);
  });

  it.each(["Escape", "the close button"])(
    "closing the sheet with %s drops entity= from the URL without a new Back entry",
    async (how) => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
      const e = placed();
      await open("main", `/?c=main&entity=${encodeURIComponent(e.id)}`);
      const sheet = await screen.findByRole("dialog");
      expect(sheet).toHaveTextContent(e.title);
      const len = window.history.length;

      if (how === "Escape") fireEvent.keyDown(sheet, { key: "Escape" });
      else fireEvent.click(within(sheet).getAllByRole("button", { name: /close/i })[0]);

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(entityParam()).toBeNull());
      expect(window.history.length).toBe(len);
    },
  );
});
