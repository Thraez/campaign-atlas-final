/** What a note is called on its card: as on its pin. */
import { expect, it } from "vitest";
import { namedAsPin } from "@/atlas/pins/pinName";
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
