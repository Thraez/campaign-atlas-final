// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFogDraft, type FogTool } from "@/atlas/fog/useFogDraft";
import { fogShapeProblem } from "@/atlas/fog/fogShape";
import { validateCampaignFileV2 } from "@/atlas/content/schemaV2";
import type { MapDocument, Point, Region } from "@/atlas/content/schema";

const map = { id: "m", name: "M", width: 1000, height: 1000 } as unknown as MapDocument;

function draw(tool: FogTool, points: Point[]) {
  const h = renderHook(() => useFogDraft(map));
  act(() => h.result.current.setTool(tool));
  points.forEach((p) => act(() => h.result.current.addDraftPoint(p)));
  let ok = true;
  act(() => {
    ok = h.result.current.finishDraftPolygon();
  });
  return { ok, api: h.result.current };
}

describe("a fog shape with no area is refused (R-46)", () => {
  it.each<FogTool>(["polygon", "fog-polygon"])("%s: points on one line", (tool) => {
    const { ok, api } = draw(tool, [
      [0, 0],
      [5, 5],
      [9, 9],
    ]);
    expect(ok).toBe(false);
    expect(api.dirty).toBe(false);
    expect(api.draftPoints).toHaveLength(3);
  });

  it("a shape that only goes flat when rounded to whole pixels", () => {
    const { ok } = draw("fog-polygon", [
      [0, 0],
      [10, 0.4],
      [20, 0.2],
    ]);
    expect(ok).toBe(false);
  });

  it("a circle too small to survive rounding, and helpers that report it", () => {
    const { result } = renderHook(() => useFogDraft(map));
    let around = true;
    let region = true;
    act(() => {
      around = result.current.revealAroundPin([5, 5], 0.2);
      region = result.current.revealRegion({
        points: [
          [1, 1],
          [2, 2],
          [3, 3],
        ],
      } as unknown as Region);
    });
    expect([around, region]).toEqual([false, false]);
    expect(result.current.fog.reveals).toEqual([]);
  });

  it("keeps a self-crossing shape whose signed area is zero", () => {
    expect(
      fogShapeProblem([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ).toBeNull();
  });

  it("v2: a flat conceal in a campaign file is an error, as in v1", () => {
    const r = validateCampaignFileV2({
      id: "main",
      name: "Main",
      maps: {
        m: {
          state: "fogged",
          conceals: [
            [
              [0, 0],
              [5, 5],
              [9, 9],
            ],
          ],
        },
      },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(JSON.stringify(r.errors)).toMatch(/conceals.*no area/);
  });
});
