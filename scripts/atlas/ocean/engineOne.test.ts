/**
 * R-122: engine 1 is frozen. A recipe that names it must give the same bytes for
 * ever, so its results are held here as they were before engine 2 was built. If
 * this fails, the change belongs in a new engine, not in these numbers.
 */
import crypto from "node:crypto";
import { expect, it } from "vitest";
import { paintedMap } from "../../../src/test/helpers/paintedMap";
import { applyBlend, planBlend } from "./blendPicture";
import { blendRecipe, seaRecipe } from "./recipe";
import { seaTint } from "./seaTint";

const hash = (...parts: Uint8Array[]) => {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest("hex").slice(0, 24);
};

it("a recipe that names engine 1 gives the bytes it always gave", () => {
  const map = paintedMap(500, 380);
  const recipe = blendRecipe({ engine: 1, leaveOut: [[[0, 0], [0.3, 0], [0.3, 0.2]]] }); // prettier-ignore
  // The key of a kept result: another order or another field would make every map anew.
  expect(JSON.stringify(recipe)).toBe(
    '{"engine":1,"trim":0.05,"leaveOut":[[[0,0],[0.3,0],[0.3,0.2]]],"fade":0.07,"coast":0.5,"glow":0.6,"land":9}',
  );
  const plan = planBlend(map, recipe, 99);
  applyBlend(map, plan);
  const tint = seaTint(
    [{ sea: plan.sea, corners: [[0, 0], [500, 0], [0, 380]] }], // prettier-ignore
    seaRecipe({}),
  )!;
  expect({
    picture: hash(map.data),
    sea: hash(plan.sea.data),
    tint: hash(tint.picture!.data),
    color: tint.color,
  }).toMatchInlineSnapshot(`
    {
      "color": [
        25,
        60,
        86,
      ],
      "picture": "cc495e0ce74f8e0028309cf0",
      "sea": "be3e43d309fc7e58195a2a5e",
      "tint": "04a39cff60a192f61198e96e",
    }
  `);
});
