/** R-79: what a player reads for a route's length, and that the editor says the same. */
import { describe, expect, it } from "vitest";
import type { MapScale, Point, Route } from "@/atlas/content/schema";
import { routeTooltipLines } from "@/atlas/map/featureStyle";
import { distanceText, NO_SCALE } from "@/editor/model/scale";

const points: Point[] = [
  [0, 0],
  [400, 0],
];
const route = { id: "lane", name: "Lane", mode: "foot" } as Route;
const mi = (unitsPerPixel: number): MapScale => ({ unitsPerPixel, unitLabel: "mi" });

describe("a route's length", () => {
  it.each([
    [0.0001, "0.04 mi"],
    [0.005, "2 mi"],
    [0.0123, "4.92 mi"],
    [5, "2000 mi"],
  ])("at %s mi a pixel reads %s to players and in the editor", (perPixel, text) => {
    expect(routeTooltipLines(route, points, mi(perPixel)).detail).toBe(text);
    expect(distanceText(points, mi(perPixel))).toBe(text);
  });

  it.each([
    ["left for later", NO_SCALE],
    ["missing", undefined],
    ["zero", mi(0)],
  ])("gives players no distance and no travel time when the scale is %s", (_, scale) => {
    const lines = routeTooltipLines({ ...route, speed: 3 }, points, scale);
    expect(lines).toEqual({ name: "Lane", detail: "" });
  });
});
