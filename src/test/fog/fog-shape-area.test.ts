import { describe, expect, it } from "vitest";
import { fogShapeProblem } from "@/atlas/fog/fogShape";
import { validateCampaignFileV2 } from "@/atlas/content/schemaV2";

describe("a fog shape with no area is refused (R-46)", () => {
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
