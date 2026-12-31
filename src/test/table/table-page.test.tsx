/** R-123, part 5: the page inside the table window, on the real Leaflet map. */
import { act, cleanup, render, screen } from "@testing-library/react";
import L from "leaflet";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deepTree } from "../helpers/deepWorld";
import { makeEntity, makePlacement, makeProject } from "../helpers/makeProject";

vi.hoisted(() => {
  (SVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({});
});
vi.mock("@/hooks/use-reduce-motion", async (original) => ({
  ...(await original<object>()),
  useReduceMotion: () => true,
}));
let marked = true;
vi.mock("@/pwa", async (original) => ({
  ...(await original<object>()),
  isPreview: () => marked,
}));
const project = {
  ...makeProject({
    maps: [...deepTree.byId.values()].map((n) => n.map),
    entities: [
      makeEntity({ id: "mill", title: "The Mill", summary: "It turns at night." }),
      makeEntity({ id: "lair", title: "The Lair" }),
    ],
    placements: [
      makePlacement({ id: "mill@isle", entityId: "mill", mapId: "isle" }),
      makePlacement({ id: "lair@isle", entityId: "lair", mapId: "isle", x: 10, y: 20, label: "Inn" }), // prettier-ignore
      makePlacement({ id: "lair@isle", entityId: "lair", mapId: "isle", x: 30, y: 40, label: "Shop" }), // prettier-ignore
    ],
  }),
  ocean: {
    width: 10000,
    height: 6000,
    sea: "default",
    onOcean: [
      { map: "isle", x: 1000, y: 1000, scale: 1, rotation: 15 },
      { map: "reef", x: 7000, y: 2000, scale: 1, rotation: 0 },
    ],
  },
};
vi.mock("@/atlas/content/loader", async (original) => ({
  ...(await original<object>()),
  loadAtlasContent: async () => project,
}));
const { default: TablePage } = await import("@/atlas/table/TablePage");
(L.Browser as { any3d: boolean }).any3d = true;

const HOST = "http://127.0.0.1:4290";
beforeEach(() => {
  marked = true;
  window.history.replaceState(null, "", "/atlas/table?host=4290");
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1600);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const open = async () => {
  const page = render(
    <MemoryRouter>
      <TablePage />
    </MemoryRouter>,
  );
  await act(async () => {});
  return page.container;
};
const say = (data: unknown, origin = HOST) =>
  act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, origin, source: window }));
  });
const view = (more: object = {}) => ({
  n: 1,
  view: { map: "isle", center: [2000, 1500], span: [400, 300], place: null, ...more },
});
const shown = (c: HTMLElement) =>
  c.querySelector("[data-canvas-view]")?.getAttribute("data-canvas-view");

it("shows the view it is told, and nothing on it can be pressed", async () => {
  const page = await open();
  expect(shown(page)).toBeUndefined();
  await say({ n: 1, view: null });
  expect(shown(page)).toBe("ocean");
  await say(view());
  expect(shown(page)).toBe("map:isle");
  // Pins are made of buttons: they lie in what neither mouse nor keys reach.
  for (const el of page.querySelectorAll("a, button, input, [tabindex]")) {
    expect(el.closest("[inert]")).not.toBeNull();
  }
  expect(page.querySelector(".leaflet-control-zoom")).toBeNull();
});

it("listens to its own window only", async () => {
  const page = await open();
  await say(view(), "http://127.0.0.1:4291");
  await say(view(), "https://evil.example");
  expect(shown(page)).toBeUndefined();
});

it("opens the card of a place it has, and nothing for another", async () => {
  await open();
  await say(view({ place: "mill" }));
  expect(screen.getByRole("heading", { name: "The Mill" })).toBeTruthy();
  expect(screen.getByText("It turns at night.")).toBeTruthy();
  await say(view({ place: "somewhere-hidden" }));
  expect(screen.queryByRole("heading")).toBeNull();
});

it("a card has the name of the pin it was opened by", async () => {
  await open();
  await say(view({ place: "lair", pin: [30, 40] }));
  expect(screen.getByRole("heading").textContent).toBe("Shop");
  await say(view({ place: "lair", pin: [10, 20] }));
  expect(screen.getByRole("heading").textContent).toBe("Inn");
  await say(view({ place: "lair" }));
  expect(screen.getByRole("heading").textContent).toBe("The Lair");
});

it("stays where it is for a map it doesn't have", async () => {
  const page = await open();
  await say(view());
  await say(view({ map: "somewhere-hidden" }));
  expect(shown(page)).toBe("map:isle");
});

it("is no page without the preview's mark", async () => {
  marked = false;
  const page = await open();
  expect(page.querySelector(".atlas-table")).toBeNull();
  expect(screen.getByText("There is no page at this address.")).toBeTruthy();
});
