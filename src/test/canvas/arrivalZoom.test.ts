import { expect, it } from "vitest";
import { arrivalZoom } from "@/atlas/canvas/arrivalZoom";

it("lands at a map's own size, and farther out only on a map far larger than any picture", () => {
  expect(arrivalZoom({ width: 4096, height: 3000 })).toBe(0);
  expect(arrivalZoom({ width: 8192, height: 8192 })).toBe(0);
  expect(arrivalZoom(undefined)).toBe(0);
  // 200,000 units: a phone's 375 px show some 4,600 of them, not 375.
  expect(arrivalZoom({ width: 200_000, height: 150_000 })).toBeCloseTo(-3.6, 1);
});
