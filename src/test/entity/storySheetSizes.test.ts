// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { liftBy, nextSize, sheetHeightPx, sizeAfterDrag } from "@/atlas/entity/storySheetSizes";

const H = 812;
describe("the story sheet's heights", () => {
  it("grow from strip to half to full, on a low screen too", () => {
    for (const h of [812, 667, 340]) {
      const [a, b, c] = (["peek", "half", "full"] as const).map((s) => sheetHeightPx(s, h));
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThanOrEqual(c);
      expect(c).toBeLessThan(h);
    }
  });
  it("a press opens the strip, then changes between half and full", () => {
    expect([nextSize("peek"), nextSize("half"), nextSize("full")]).toEqual([
      "half",
      "full",
      "half",
    ]);
  });
  it("a drag ends at the nearest height, and a clear one always gets somewhere", () => {
    expect(sizeAfterDrag("peek", 20, H)).toBe("peek");
    expect(sizeAfterDrag("peek", 60, H)).toBe("half");
    expect(sizeAfterDrag("peek", 600, H)).toBe("full");
    expect(sizeAfterDrag("full", -60, H)).toBe("half");
    expect(sizeAfterDrag("half", -250, H)).toBe("peek");
    expect(sizeAfterDrag("full", 60, H)).toBe("full");
  });
  it("a full sheet stays under the clock and the camera of a phone (R-113)", () => {
    const root = document.documentElement;
    const before = sheetHeightPx("full", H);
    root.style.setProperty("--atlas-screen-top", "59px");
    try {
      expect(sheetHeightPx("full", H)).toBe(before - 59);
    } finally {
      root.style.removeProperty("--atlas-screen-top");
    }
  });
  it("only the strip is dragged away", () => {
    expect(sizeAfterDrag("peek", -60, H)).toBeNull();
    expect(sizeAfterDrag("half", -60, H)).toBe("peek");
  });
  it("lifts the camera by half the sheet, in map pixels", () => {
    expect(liftBy("peek", H, 0)).toBe(66);
    expect(liftBy("peek", H, 1)).toBe(33);
    expect(liftBy("full", H, 0)).toBe(liftBy("half", H, 0));
  });
  it("the strip grows with the reader's text size, as its style does", () => {
    const root = document.documentElement;
    root.style.fontSize = "32px";
    try {
      expect(sheetHeightPx("peek", H)).toBe(264);
      expect(sheetHeightPx("full", H)).toBe(H - 80);
    } finally {
      root.style.fontSize = "";
    }
  });
});
