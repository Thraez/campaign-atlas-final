/** What a note is called on its card: as on its pin. */
import { expect, it } from "vitest";
import { namedAsPin, pinNamesOf } from "@/atlas/pins/pinName";
import { makeEntity, makePlacement } from "../helpers/makeProject";

const note = makeEntity({ id: "lair", title: "The Lair" });
const pin = (x: number, label?: string, entityId = "lair") =>
  makePlacement({ id: `${entityId}@overview`, entityId, x, y: 5, label });
const inn = pin(1, "Quiet Inn");
const name = (...of: Parameters<typeof namedAsPin>) => namedAsPin(...of).title;

it("has the name its pins share, however one comes to it", () => {
  expect(name(note, [inn])).toBe("Quiet Inn");
  expect(name(note, [inn, pin(2, "Quiet Inn"), pin(3, "Mill", "mill")])).toBe("Quiet Inn");
});

it("with pins that don't agree: the pressed one's, else the note's title", () => {
  const pins = [inn, pin(2, "Mill"), pin(3), pin(4, "The Lair")];
  expect(name(note, pins)).toBe("The Lair");
  expect(pins.map((p) => name(note, pins, p))).toEqual([
    "Quiet Inn",
    "Mill",
    "The Lair",
    "The Lair",
  ]);
  // One of another note, and one that is no longer there, say nothing.
  expect(name(note, pins, pin(1, "Shop", "shop"))).toBe("The Lair");
  expect(name(note, pins, { ...inn, x: 99 })).toBe("The Lair");
});

it("is the note itself without a pin, or with a pin that has no name of its own", () => {
  expect(namedAsPin(note, [])).toBe(note);
  expect(namedAsPin(note, [pin(1, "The Lair")])).toBe(note);
  expect(namedAsPin(note, [pin(1)])).toBe(note);
  expect(note.title).toBe("The Lair");
});

it("a search knows each name its pins have, once, but never the title's", () => {
  const placements = [inn, pin(2, "Mill"), pin(3, "The Lair"), pin(4, "Quiet Inn"), pin(5), pin(6, "Shop", "shop")]; // prettier-ignore
  const project = { entities: [note, makeEntity({ id: "shop", title: "Shop" })], placements };
  expect(pinNamesOf(project, "lair")).toEqual(["Quiet Inn", "Mill"]);
  // The same list each time: a search keeps what it worked out for a note.
  expect(pinNamesOf(project, "lair")).toBe(pinNamesOf(project, "lair"));
  expect(pinNamesOf(project, "shop")).toEqual([]);
  expect(pinNamesOf(project, "gone")).toEqual([]);
});
