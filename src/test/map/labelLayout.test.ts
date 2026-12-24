import { describe, expect, it } from "vitest";
import {
  LABEL_RISE_PX,
  placeLabels,
  type LabelCandidate,
  type PinLabelDecision,
} from "@/atlas/pins/labelLayout";

const pin = (x: number, y: number, more: Partial<LabelCandidate> = {}): LabelCandidate => ({
  x,
  y,
  size: { width: 100, height: 20 },
  mode: "auto",
  ...more,
});

/** The boxes of the names that stand, by the same measure as the screen. */
const standing = (pins: LabelCandidate[], decisions: PinLabelDecision[], scale = 1) =>
  pins
    .filter((_, i) => decisions[i] === "always")
    .map(({ x, y, size }) => ({
      left: x * scale - size.width / 2,
      right: x * scale + size.width / 2,
      top: y * scale - LABEL_RISE_PX - size.height,
      bottom: y * scale - LABEL_RISE_PX,
    }));

describe("placeLabels", () => {
  it("lets the name of the more important pin stand, and shows both when there is room", () => {
    expect(placeLabels([pin(0, 0), pin(90, 0)])).toEqual(["always", "hover"]);
    expect(placeLabels([pin(0, 0), pin(110, 0)])).toEqual(["always", "always"]);
    // Side by side is close; one above the other needs only the height.
    expect(placeLabels([pin(0, 0), pin(0, 60)])).toEqual(["always", "always"]);
  });

  it("does not let a name cover the pin of a name that stands", () => {
    // 45 px lower: the names are clear of each other, the pin above is not.
    expect(placeLabels([pin(0, 0), pin(0, 45)])).toEqual(["always", "hover"]);
  });

  it("goes by the width of each name", () => {
    const short = { size: { width: 30, height: 20 } };
    expect(placeLabels([pin(0, 0, short), pin(40, 0, short)])).toEqual(["always", "always"]);
  });

  it("puts what the DM set to always first, and leaves hover and never alone", () => {
    expect(
      placeLabels([
        pin(0, 0),
        pin(10, 0, { mode: "always" }),
        pin(900, 0, { mode: "hover" }),
        pin(1800, 0, { mode: "never" }),
      ]),
    ).toEqual(["hover", "always", "hover", "none"]);
  });

  it("gives way across the edge of a map that repeats sideways", () => {
    const pins = [pin(5, 0), pin(995, 0)];
    expect(placeLabels(pins)).toEqual(["always", "always"]);
    expect(placeLabels(pins, 1000)).toEqual(["always", "hover"]);
    // Narrower than the name itself: it would lie on its own copy.
    expect(placeLabels([pin(5, 0)], 80)).toEqual(["hover"]);
  });

  it("200 crowded pins: no two names touch at any zoom, and zooming in shows more", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pins = Array.from({ length: 200 }, () =>
      pin(rnd() * 390, rnd() * 290, { size: { width: 50 + rnd() * 100, height: 21 } }),
    );
    const counts = [1, 2, 4, 8, 16].map((scale) => {
      const at = pins.map((p) => ({ ...p, x: p.x * scale, y: p.y * scale }));
      const boxes = standing(pins, placeLabels(at), scale);
      const touching = boxes.filter((a, i) =>
        boxes.some(
          (b, j) =>
            j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
        ),
      );
      expect(touching).toEqual([]);
      return boxes.length;
    });
    expect(counts[0]).toBeGreaterThan(5);
    expect([...counts].sort((a, b) => a - b)).toEqual(counts);
    expect(counts[4]).toBeGreaterThan(150);
  });
});
