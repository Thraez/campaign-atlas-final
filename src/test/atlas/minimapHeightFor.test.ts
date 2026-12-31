// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { minimapGround, minimapHeightFor } from "@/atlas/AtlasMinimap";
import { makeMap } from "../helpers/makeProject";

describe("minimapHeightFor (pure)", () => {
  it("scales height to the map's aspect ratio at the default width", () => {
    const map = makeMap({ width: 1000, height: 500 });
    expect(minimapHeightFor(map)).toBe(90); // 180 * (500/1000)
  });

  it("respects a custom target width", () => {
    const map = makeMap({ width: 1000, height: 500 });
    expect(minimapHeightFor(map, 100)).toBe(50);
  });

  it("never returns less than the 40px floor for very wide maps", () => {
    const map = makeMap({ width: 4000, height: 200 });
    expect(minimapHeightFor(map)).toBe(40);
  });
});

it("shows paper behind a town that fades into its land, and the sea behind any other map (R-125)", () => {
  const layer = { id: "base", src: "a.webp", x: 0, y: 0, width: 9, height: 9, opacity: 1, visible: true, zIndex: 0 }; // prettier-ignore
  const ground = (parent: string | undefined, blended: boolean) =>
    minimapGround(makeMap({ oceanColor: "blue", parent, layers: [{ ...layer, blended }] }));
  expect(ground("isle", true)).toContain("--atlas-paper");
  expect([ground(undefined, true), ground("isle", false), ground(undefined, false)]).toEqual([
    "blue",
    "blue",
    "blue",
  ]);
});
