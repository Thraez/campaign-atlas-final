/**
 * R-91: on a crowded map the areas for a finger overlap. A press goes to the pin
 * whose middle is nearest, not to the one that happens to lie on top. Real
 * Leaflet; jsdom has no layout, so the marks' places are given.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MapContainer } from "react-leaflet";
import type { Entity } from "@/atlas/content/schema";
import { FlatCRS } from "@/atlas/map/flatCRS";
import { PlacementMarkers } from "@/atlas/map/PlacementMarkers";
import { makeEntity, makePlacement } from "../helpers/makeProject";

const entities = new Map<string, Entity>([
  ["inn", makeEntity({ id: "inn", title: "Inn", type: "settlement" })],
  ["mill", makeEntity({ id: "mill", title: "Mill", type: "settlement" })],
]);
const placements = [
  makePlacement({ id: "inn@m", entityId: "inn", x: 100, y: 100 }),
  makePlacement({ id: "mill@m", entityId: "mill", x: 115, y: 100 }),
];
const opened = vi.fn();
/** The pin goes along, for the name on the card. */
const by = (entityId: string) => ({ through: expect.objectContaining({ entityId }) as unknown });
let mouse = false;
const area = (x: number) => ({ x, y: 78, width: 44, height: 44 }) as DOMRect;

/** The Inn's middle at 100, the Mill's at 115, both 44 wide, the Mill on top. */
function crowded() {
  render(
    <MapContainer crs={FlatCRS} center={[100, 100]} zoom={0}>
      <PlacementMarkers
        dx={0}
        H={200}
        placements={placements}
        entityById={entities}
        onOpenEntity={opened}
        visited={new Set()}
        openId={null}
      />
    </MapContainer>,
  );
  const inn = screen.getByTitle(/^Inn/);
  const mill = screen.getByTitle(/^Mill/);
  inn.getBoundingClientRect = () => area(78);
  mill.getBoundingClientRect = () => area(93);
  document.elementsFromPoint = () => [mill, inn, document.body];
  return { inn, mill };
}

beforeEach(() => {
  mouse = false;
  vi.stubGlobal("matchMedia", () => ({ matches: mouse }));
  opened.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "elementsFromPoint");
});

describe("a press where pins overlap", () => {
  it("opens the pin whose middle is nearest, once", () => {
    const { mill } = crowded();
    fireEvent.click(mill, { clientX: 101, clientY: 100, detail: 1 });
    expect(opened.mock.calls).toEqual([["inn", false, by("inn")]]);
  });

  it("opens the one on top when that is the nearest", () => {
    const { mill } = crowded();
    fireEvent.click(mill, { clientX: 112, clientY: 100, detail: 1 });
    expect(opened.mock.calls).toEqual([["mill", false, by("mill")]]);
  });

  it("leaves a press without a place, as a screen reader's, to its own pin", () => {
    const { mill } = crowded();
    fireEvent.click(mill, { clientX: 0, clientY: 0, detail: 0 });
    expect(opened.mock.calls).toEqual([["mill", false, by("mill")]]);
  });

  it("with a mouse opens the pin that lit up", () => {
    mouse = true;
    const { mill } = crowded();
    fireEvent.click(mill, { clientX: 101, clientY: 100, detail: 1 });
    expect(opened.mock.calls).toEqual([["mill", false, by("mill")]]);
  });
});
