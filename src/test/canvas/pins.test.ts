/** R-123: which pins the canvas should have in the page, on the deep world. */
import { describe, expect, it } from "vitest";
import { apply, multiply } from "@/atlas/canvas/matrix";
import { MAX_PINS, inSlices, pinModel, pinsWanted, standingNames } from "@/atlas/canvas/pins";
import { placeInView, sceneFor, viewToScreen, worldToView } from "@/atlas/canvas/scene";
import type { MapPlacement } from "@/atlas/content/schema";
import { deepTree } from "../helpers/deepWorld";
import { makeEntity, makePlacement } from "../helpers/makeProject";

const VP = { width: 1000, height: 700 };
const OCEAN = { kind: "ocean" } as const;
const note = makeEntity({ id: "farm", title: "Farm" });
const at = (mapId: string, x: number, y: number, more: Partial<MapPlacement> = {}) =>
  makePlacement({ id: `farm-${x}-${y}@${mapId}`, entityId: "farm", mapId, x, y, ...more });
const modelOf = (placements: MapPlacement[]) =>
  pinModel(deepTree, { placements, entityById: new Map([["farm", note]]) });

/** The pins wanted with this spot of a map in the middle, by id. */
function wanted(
  model: ReturnType<typeof modelOf>,
  [mapId, x, y]: [string, number, number],
  zoom: number,
  kept?: ReadonlySet<string>,
) {
  const center = apply(placeInView(deepTree, OCEAN, mapId)!, [x, y]);
  const camera = { center, zoom, turn: 0 };
  const toScreen = multiply(viewToScreen(camera, VP), worldToView(deepTree, OCEAN)!);
  const scene = sceneFor(deepTree, OCEAN, camera, VP);
  return pinsWanted(model, scene, toScreen, VP, kept).map((p) => p.id);
}

describe("the pins of an atlas", () => {
  it("one on a map, or of a note, that this player doesn't get is nowhere", () => {
    const model = modelOf([
      at("secret-keep", 10, 10),
      at("isle", 10, 10, { entityId: "secret-note" }),
      at("isle", 20, 20),
    ]);
    expect(model.has("secret-keep")).toBe(false);
    expect(JSON.stringify([...model.values()].map((m) => m.pins))).not.toMatch(/secret/);
    expect(model.get("isle")!.pins).toHaveLength(1);
  });

  it("know which maps lie over them", () => {
    const [over, beside] = modelOf([at("isle", 1650, 1200), at("isle", 100, 100)]).get(
      "isle",
    )!.pins;
    expect(over.under).toEqual(["town"]);
    expect(beside.under).toEqual([]);
  });
});

describe("the pins in the page", () => {
  it("are none of a map too small on screen, and one that is there stays a while longer", () => {
    const model = modelOf([at("isle", 2000, 1500)]);
    const spot: [string, number, number] = ["isle", 2000, 1500];
    const zooms = Array.from({ length: 60 }, (_, i) => -6 + i * 0.1);
    const id = model.get("isle")!.pins[0].id;
    const comes = zooms.find((z) => wanted(model, spot, z).includes(id))!;
    const stays = zooms.find((z) => wanted(model, spot, z, new Set([id])).includes(id))!;
    expect(comes).toBeGreaterThan(-6);
    expect(comes - stays).toBeCloseTo(1, 0);
  });

  it("when there are too many, are those on the screen", () => {
    const row = (y: number) => Array.from({ length: 200 }, (_, i) => at("isle", 1500 + i, y));
    const model = modelOf([...row(100), ...row(2900)]);
    const ids = wanted(model, ["isle", 1750, 2900], 1);
    expect(ids).toHaveLength(MAX_PINS);
    expect(ids.filter((id) => id.includes("-2900@"))).toHaveLength(200);
  });
});

it("which names stand comes in slices, never one long task", async () => {
  const many = Array.from({ length: 400 }, (_, i) =>
    at("isle", (i % 20) * 200, Math.floor(i / 20) * 150),
  );
  const sizes = (labels: unknown[]) => labels.map(() => ({ width: 60, height: 20 }));
  const work = () => standingNames(deepTree, modelOf(many), VP, { turn: 0, maxZoom: 4 }, sizes);
  let steps = 0;
  for (const all = work(); !all.next().done;) steps++;
  expect(steps).toBeGreaterThan(400);
  const names = await new Promise<Map<string, number>>((done) => void inSlices(work(), done));
  expect([...names.keys()]).toEqual(expect.arrayContaining(["~map/isle", "~map/cellar"]));
  let told = false;
  inSlices(work(), () => (told = true))();
  await new Promise((r) => setTimeout(r, 0));
  expect(told).toBe(false);
});
