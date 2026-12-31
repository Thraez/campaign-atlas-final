/** R-123: which pins the canvas should have in the page, on the deep world. */
import { describe, expect, it, vi } from "vitest";
import { apply, invert, multiply } from "@/atlas/canvas/matrix";
import {
  MAX_PINS,
  carriedMaps,
  inSlices,
  nameBoxOf,
  nameSpotOf,
  pinModel,
  pinsWanted,
  standingNames,
} from "@/atlas/canvas/pins";
import { placeInView, sceneFor, viewToScreen, worldToView } from "@/atlas/canvas/scene";
import { NAME_SIDES, type MapPlacement, type NameSide, type Point } from "@/atlas/content/schema";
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

/** R-128. The town lies turned on the isle, and the isle on the ocean. */
describe("the name of a map at one side of it", () => {
  const model = pinModel(deepTree, undefined);
  const town = model.get("town")!;
  const { width: w, height: h } = town.node.map;
  const at = (nameSide?: NameSide) =>
    nameSpotOf({
      ...town,
      node: { ...town.node, map: { ...town.node.map, nameSide } },
    });
  const size = { width: 60, height: 20, least: { width: 40, height: 14 } };

  it("stands over its middle, as before, when no side is set", () => {
    expect(at()).toEqual(apply(town.ground, [w / 2, h / 2]));
    expect(nameBoxOf("map", size, false)).toEqual({ minX: -32, maxX: 32, minY: -12, maxY: 12 });
  });

  it("lies clear of its picture on the map round it, at every size and with its sign", () => {
    const toIsle = invert(model.get("isle")!.ground);
    const corners = ([[0, 0], [w, 0], [w, h], [0, h]] as Point[]).map((c) => apply(multiply(toIsle, town.ground), c)); // prettier-ignore
    const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
    for (const side of NAME_SIDES)
      for (const grown of [0, 0.4, 1]) {
        const [x, y] = apply(toIsle, at(side));
        const box = nameBoxOf("map", size, true, grown, side);
        const gap = {
          above: Math.min(...ys) - (y + box.maxY),
          below: y + box.minY - Math.max(...ys),
          left: Math.min(...xs) - (x + box.maxX),
          right: x + box.minX - Math.max(...xs),
        };
        expect(gap[side], `${side} ${grown}`).toBeCloseTo(0, 6);
      }
  });
});

/** R-125, D10. The town's frame is 300 wide, its middle at 1650, 1200 on the isle. */
describe("a town with a pin has one name", () => {
  const town = (x: number, y: number, more: Partial<MapPlacement> = {}) =>
    at("isle", x, y, { opensMapId: "town", ...more });
  const model = (placements: MapPlacement[], opens = (id: string): string | undefined => id) =>
    pinModel(deepTree, { placements, opens, entityById: new Map([["farm", note]]) });
  const starts = (m: ReturnType<typeof model>, failed?: Set<string>, asked = vi.fn()) => {
    const sizes = (labels: unknown[], kind: string, least?: boolean) => {
      asked(labels.length, kind, !!least);
      return labels.map(() => ({ width: 60, height: 20 }));
    };
    const work = standingNames(deepTree, m, VP, 0, sizes, failed);
    let r = work.next();
    while (!r.done) r = work.next();
    return r.value;
  };

  it("its pin's, which no more important place takes away", () => {
    const big = at("isle", 1650, 1201, { pin: { priority: 10, labelMode: "always" } });
    const m = model([town(1650, 1200, { pin: { priority: 1 } }), big]);
    expect([...carriedMaps(m)]).toEqual(["town"]);
    const names = starts(m);
    expect(names.has("~map/town")).toBe(false);
    expect(names.has("~map/port")).toBe(true);
    const [other, own] = m.get("isle")!.pins;
    expect(own.carries).toBe("town");
    // It stands from where it shows, and the other gives way.
    expect(names.get(own.id)).toBeLessThan(-0.5);
    expect(names.get(other.id)).toBeGreaterThan(names.get(own.id)!);
  });

  it("and the map's own where the pin isn't there, lies beside it, opens nothing or has no name", () => {
    for (const m of [
      model([]),
      model([town(100, 100)]),
      model([town(1650, 1200)], () => undefined),
      model([town(1650, 1200, { pin: { labelMode: "hover" } })]),
      model([at("isle", 1650, 1200, { opensMapId: "port" })]),
    ]) {
      expect([...carriedMaps(m)]).toEqual([]);
      expect(starts(m).has("~map/town")).toBe(true);
    }
  });

  it("whose picture could not be loaded keeps it for longer, and none stands on it meanwhile", () => {
    const start = (y: number, failed?: Set<string>) => {
      const m = model([at("isle", 1650, y)]);
      return starts(m, failed).get(m.get("isle")!.pins[0].id) ?? Infinity;
    };
    const failed = new Set(["town"]);
    expect(start(1260, failed)).toBeGreaterThan(start(1260) + 0.1);
    expect(start(1260, failed)).toBeLessThan(0.5);
    // By the time there would be room for both, the pins under it have gone too.
    expect(start(1201, failed)).toBe(Infinity);
  });

  it("the names of such pins are measured at their least all at once", () => {
    const asked = vi.fn();
    starts(model([town(1650, 1200), at("isle", 2050, 1200, { opensMapId: "port" })]), undefined, asked); // prettier-ignore
    expect(asked.mock.calls.filter(([, kind, least]) => kind === "pin" && least)).toEqual([[2, "pin", true]]); // prettier-ignore
  });

  it("the most important's, of two", () => {
    const m = model([town(1640, 1200), town(1660, 1200, { pin: { priority: 9 } })]);
    expect(m.get("isle")!.pins.map((p) => p.carries)).toEqual(["town", undefined]);
    expect(m.get("isle")!.pins.map((p) => p.within)).toEqual(["town", "town"]);
  });
});

it("which names stand comes in slices, never one long task", async () => {
  const many = Array.from({ length: 400 }, (_, i) =>
    at("isle", (i % 20) * 200, Math.floor(i / 20) * 150),
  );
  const sizes = (labels: unknown[]) => labels.map(() => ({ width: 60, height: 20 }));
  const work = () => standingNames(deepTree, modelOf(many), VP, 0, sizes);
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
