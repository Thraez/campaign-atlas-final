/** R-122: the sea's ripples keep about one size on screen, whatever the zoom. */
import { expect, it } from "vitest";
import { GRAIN_CLASS, grainShare, grainSizes, showGrain } from "@/atlas/canvas/seaGrain";
import { HUGE_PX } from "@/atlas/ocean/zoomHandoff";

const sea = { src: "s", x: 0, y: 0, width: 22000, height: 16000, grain: { src: "g", size: 512 } };
const sizes = grainSizes(sea);
/** From the whole sea in a corner of a phone to as large as it is ever drawn. */
const zooms = Array.from({ length: 400 }, (_, i) => Math.log2(256 / 22000) + (i / 399) * 11);

it("at every zoom one or two sizes show, together as strong, and none is blown up", () => {
  expect(22000 * 2 ** zooms[399]).toBeCloseTo(HUGE_PX, 0);
  for (const zoom of zooms) {
    const shown = sizes.filter((s) => grainShare(s, zoom) > 1e-6);
    expect([1, 2]).toContain(shown.length);
    expect(shown.reduce((sum, s) => sum + grainShare(s, zoom) ** 2, 0)).toBeCloseTo(1, 6);
    for (const s of shown) {
      expect(s * 2 ** zoom).toBeGreaterThan(256);
      expect(s * 2 ** zoom).toBeLessThan(1024);
    }
  }
});

it("goes over evenly with the zoom: no size comes or goes at once", () => {
  for (const s of sizes)
    for (let i = 1; i < zooms.length; i++)
      expect(Math.abs(grainShare(s, zooms[i]) - grainShare(s, zooms[i - 1]))).toBeLessThan(0.05);
});

it("a sea without a sound grain has none", () => {
  expect(grainSizes({ ...sea, grain: undefined })).toEqual([]);
  expect(grainSizes({ ...sea, grain: { src: "g", size: 0 } })).toEqual([]);
});

it("hides what is out, but not while a zoom still takes it out", () => {
  const scene = document.createElement("div");
  for (const s of [512, 1024, 4096]) {
    const el = scene.appendChild(document.createElement("div"));
    el.className = GRAIN_CLASS;
    el.dataset.size = String(s);
  }
  const look = () =>
    [...scene.children].map((e) => (e as HTMLElement).style.visibility[0]).join("");
  showGrain(scene, 0, "");
  expect(look()).toBe("vhh");
  showGrain(scene, -1, "opacity 1s");
  expect(look()).toBe("vvh");
  // The next step of the zoom comes before the last has ended: the first is still on its way out.
  showGrain(scene, -1.5, "opacity 1s");
  expect(look()).toBe("vvh");
  showGrain(scene, -1, "");
  expect(look()).toBe("hvh");
});
