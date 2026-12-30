/** R-122 on the real Leaflet map: maps that blend into the sea have no edge, and lie on its colours. */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CanvasView } from "@/atlas/canvas/AtlasCanvas";
import { parseAtlasProject } from "@/atlas/content/atlasGuard";
import { buildMapTree } from "@/atlas/ocean/mapTree";
import { makeLayer, makeMap, makeProject } from "../helpers/makeProject";

// Leaflet looks for SVG support as it loads, and jsdom lacks this one method.
vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
vi.mock("@/hooks/use-reduce-motion", async (original) => ({
  ...(await original<object>()),
  useReduceMotion: () => false,
}));
const { AtlasCanvas } = await import("@/atlas/canvas/AtlasCanvas");

const tint = (name: string) => ({
  src: `atlas/assets/maps/${name}.webp`,
  x: -100,
  y: -50,
  width: 2000,
  height: 1000,
});
const map = (id: string, blended: boolean) =>
  makeMap({
    id,
    name: id,
    width: 800,
    height: 600,
    layers: [makeLayer({ id, src: `atlas/assets/maps/${id}.webp`, width: 800, height: 600, ...(blended && { blended }) })], // prettier-ignore
    ...(blended && { tint: tint(`sea-${id}`), oceanColor: "#112233" }),
  });
const project = (ocean: object = {}) => ({
  ...makeProject({ maps: [map("north", true), map("south", true), map("plain", false)] }),
  schemaVersion: 2,
  ocean: {
    width: 4000,
    height: 3000,
    sea: "default",
    color: "#162126",
    tint: tint("sea-ocean"),
    ...ocean,
    // north and south overlap.
    onOcean: ["north", "south", "plain"].map((id, i) => ({
      map: id,
      x: i * 500,
      y: 0,
      scale: 1,
      rotation: 0,
    })),
  },
});

async function draw(view: CanvasView, ocean?: object) {
  const onEnterMap = vi.fn();
  const tree = buildMapTree(parseAtlasProject(project(ocean) as never));
  const { container } = render(
    <AtlasCanvas tree={tree} view={view} camera="fit" onEnterMap={onEnterMap} />,
  );
  await act(async () => {});
  const all = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];
  const tints = all("img").filter((i) => i.getAttribute("src")?.includes("/sea-"));
  const sea = all('[data-testid="ocean-background"]')[0];
  return { container, all, tints, sea, onEnterMap };
}

afterEach(cleanup);

it("the ocean: its colour, the tint under every map, and no paper or edge round a blended one", async () => {
  const d = await draw({ kind: "ocean" });
  expect(d.sea.style.background).toBe("rgb(22, 33, 38)");
  expect(d.tints).toHaveLength(1);
  expect(d.tints[0].getAttribute("src")).toContain("sea-ocean.webp");
  const maps = d.all("[data-canvas-map]");
  const after = Node.DOCUMENT_POSITION_FOLLOWING;
  // The scene's elements are stacked as they come: the sea's colour first.
  for (const m of maps) expect(d.tints[0].compareDocumentPosition(m) & after).toBeTruthy();
  const paper = (id: string) => d.all(`[data-canvas-map="${id}"] .atlas-chart-paper`).length;
  expect([paper("north"), paper("south"), paper("plain")]).toEqual([0, 0, 1]);
  expect(d.all(".atlas-canvas-frame--blended")).toHaveLength(2);
  expect(d.all(".atlas-canvas-frame--ocean")).toHaveLength(1);
  // Both pictures of the two that overlap are there, the later one on top.
  expect(maps.map((m) => m.dataset.canvasMap)).toEqual(["north", "south", "plain"]);
  expect(d.all("[data-canvas-map] img")).toHaveLength(3);
});

it("a blended map still has its name, and answers hover and click", async () => {
  const d = await draw({ kind: "ocean" });
  const label = d.all(".atlas-canvas-label").find((l) => l.textContent === "south")!;
  const outline = d.all(".atlas-canvas-frame--blended")[1];
  expect(outline.getAttribute("aria-label")).toBe("Open the map south");
  fireEvent.mouseOver(outline);
  expect(label.classList.contains("is-hover")).toBe(true);
  expect(label.classList.contains("atlas-canvas-label--blended")).toBe(true);
  // Leaflet's own look stays without a line, on hover too.
  expect(outline.getAttribute("stroke-opacity")).toBe("0");
  expect(outline.getAttribute("fill-opacity")).toBe("0");
  fireEvent.click(outline);
  expect(d.onEnterMap).toHaveBeenCalledWith("south");
});

it("inside a map on the ocean: still the one sea, and no paper round a blended one", async () => {
  // One canvas (R-123): going into a map changes neither the sea's colour nor its tint.
  const d = await draw({ kind: "map", mapId: "north" });
  expect(d.sea.style.background).toBe("rgb(22, 33, 38)");
  expect(d.tints.map((t) => t.getAttribute("src"))).toEqual([
    expect.stringContaining("sea-ocean.webp"),
  ]);
  expect(d.all('[data-canvas-map="north"] .atlas-chart-paper')).toHaveLength(0);
  cleanup();
  const plain = await draw({ kind: "map", mapId: "plain" });
  expect(plain.all('[data-canvas-map="plain"] .atlas-chart-paper')).toHaveLength(1);
});

it("the tint fades in when it has loaded, like any picture", async () => {
  const d = await draw({ kind: "ocean" });
  expect(d.tints[0].classList.contains("is-pending")).toBe(true);
  fireEvent.load(d.tints[0]);
  await act(async () => {});
  expect(d.tints[0].classList.contains("is-pending")).toBe(false);
  expect(d.tints[0].classList.contains("is-revealing")).toBe(true);
});

it("a sea of engine 2 has its grain over all of it, under every map, and no moving waves", async () => {
  const grain = { src: "atlas/assets/maps/grain-ocean.webp", size: 256 };
  const waves = (d: Awaited<ReturnType<typeof draw>>) => d.all('[data-testid="ocean-wave"]').length; // prettier-ignore
  const d = await draw({ kind: "ocean" }, { tint: { ...tint("sea-ocean"), grain } });
  const sizes = d.all(".atlas-sea-grain");
  const shown = sizes.filter((e) => e.style.visibility === "visible");
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.length).toBeLessThan(3);
  const [g] = shown;
  expect(g.style.backgroundImage).toContain("grain-ocean.webp");
  expect(parseFloat(g.style.backgroundSize)).toBeGreaterThan(0);
  // Drawn in this order: the sea's colours, their grain, the maps.
  const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); // prettier-ignore
  expect(after(d.tints[0], g)).toBe(true);
  for (const m of d.all(".atlas-scene [data-canvas-map]")) expect(after(g, m)).toBe(true);
  expect(waves(d)).toBe(0);
  cleanup();
  // A damaged grain leaves the sea without it.
  const bad = await draw({ kind: "ocean" }, { tint: { ...tint("sea-ocean"), grain: { src: "x", size: 0 } } }); // prettier-ignore
  expect(bad.tints).toHaveLength(1);
  expect(bad.all(".atlas-sea-grain")).toHaveLength(0);
});

it("the sea's colour comes later in the editor, and lies under everything then too", async () => {
  const grain = { src: "atlas/assets/maps/grain-ocean.webp", size: 256 };
  const canvas = (ocean: object) => (
    <AtlasCanvas
      tree={buildMapTree(parseAtlasProject(project(ocean) as never))}
      view={{ kind: "ocean" }}
      camera="fit"
    />
  );
  const { container, rerender } = render(canvas({ tint: undefined }));
  await act(async () => {});
  rerender(canvas({ color: "#304050", tint: { ...tint("sea-ocean"), grain } }));
  await act(async () => {});
  const sea = container.querySelector<HTMLElement>(".atlas-canvas")!;
  expect(sea.style.background).toBe("rgb(48, 64, 80)");
  expect(container.querySelector<HTMLElement>(".leaflet-container")!.style.background).toBe(
    "transparent",
  );
});

it("a damaged colour or tint in the atlas is left out", async () => {
  const d = await draw(
    { kind: "ocean" },
    { color: "url(x)", tint: { src: 5, x: 0, y: 0, width: 1, height: 1 } },
  );
  expect(d.tints).toHaveLength(0);
  expect(d.sea.style.background).toBe("rgb(24, 49, 63)");
});

it("rises out of the sea the first time a player enters it, and a tap ends that (R-115)", async () => {
  const seen = new Set<string>();
  const tree = buildMapTree(parseAtlasProject(project() as never));
  const { container } = render(
    <AtlasCanvas tree={tree} view={{ kind: "map", mapId: "north" }} camera="fit" seenMaps={seen} />,
  );
  await act(async () => {});
  const rising = container.querySelector('[data-canvas-map="north"]')!.classList;
  expect(rising.contains("is-map-waiting")).toBe(true);
  await act(async () => {
    fireEvent.load([...container.querySelectorAll("img")].find((i) => i.src.endsWith("north.webp") && !i.src.includes("sea-"))!); // prettier-ignore
  });
  expect(rising.contains("is-map-waiting")).toBe(false);
  expect(rising.contains("is-map-rising")).toBe(true);
  expect(container.querySelector(".atlas-reveal-name")!.textContent).toBe("north");
  fireEvent.pointerDown(window);
  expect(rising.contains("is-map-rising")).toBe(false);
  expect([...seen]).toEqual(["north"]);
});

it("a map later in the list lies on top, also when the order changes (R-71)", async () => {
  const before = project();
  const after = project({});
  after.ocean.onOcean.reverse();
  const treeOf = (p: unknown) => buildMapTree(parseAtlasProject(p as never));
  const view: CanvasView = { kind: "ocean" };
  const r = render(<AtlasCanvas tree={treeOf(before)} view={view} camera="fit" />);
  await act(async () => {});
  // Pictures and outlines (which take the click) are both stacked as they come in the page.
  const pictures = () =>
    [...r.container.querySelectorAll<HTMLElement>("[data-canvas-map]")].map(
      (m) => m.dataset.canvasMap,
    );
  const outlines = () =>
    [...r.container.querySelectorAll("path.atlas-canvas-frame")].map((p) =>
      p.getAttribute("aria-label")!.replace("Open the map ", ""),
    );
  expect(pictures()).toEqual(["north", "south", "plain"]);
  expect(outlines()).toEqual(["north", "south", "plain"]);
  r.rerender(<AtlasCanvas tree={treeOf(after)} view={view} camera="fit" />);
  await act(async () => {});
  expect(pictures()).toEqual(["plain", "south", "north"]);
  expect(outlines()).toEqual(["plain", "south", "north"]);
});
