// @vitest-environment node
/**
 * Distance and travel time on two maps with different scales, from the DM's
 * files to what a player and the DM read (docs/GOALS.md, Travel): a route on
 * the world map (5 mi a pixel) and one on the map inside it (1 mi a pixel).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildAtlas } from "../../../scripts/build-atlas";
import type { AtlasProject } from "@/atlas/content/schema";
import { routeTooltipLines } from "@/atlas/map/featureStyle";
import { measureDistance } from "@/atlas/ruler/measureDistance";
import { distanceText, travelText } from "@/editor/model/scale";

const REPO = path.resolve(__dirname, "../../..");
let root: string;
let atlas: AtlasProject;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-scales-"));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(REPO, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  // The same speed on both, so only the scale can make the times differ.
  const file = path.join(root, "content-next/quessaly/_atlas/world.yaml");
  let text = fs.readFileSync(file, "utf8");
  for (const name of ["Gull Road", "Heron Trail"]) {
    expect(text).toContain(`name: ${name}\n`);
    text = text.replace(`name: ${name}\n`, `name: ${name}\n        speed: 10\n`);
  }
  fs.writeFileSync(file, text);
  const r = await buildAtlas(root, { player: true, strict: true, campaign: "sandbox" });
  expect(r.report.failure).toBeUndefined();
  atlas = r.project;
}, 60_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("each map measures by its own scale", () => {
  it.each([
    // Its two legs are 215.4 and 100 px: 157.7 hours at 10 miles an hour.
    { mapId: "quessaly-world", id: "gull-road", miles: 1577, time: "7 days" },
    { mapId: "oskmark", id: "heron-trail", miles: 140, time: "14 h" },
  ])("$id on $mapId", ({ mapId, id, miles, time }) => {
    const map = atlas.maps.find((m) => m.id === mapId)!;
    const route = map.routes!.find((r) => r.id === id)!;
    const points = route.resolvedPoints!;
    expect(route.speed).toBe(10);
    // The player's hover text, the player's ruler and the editor agree.
    const { detail } = routeTooltipLines(route, points, map.scale);
    expect(parseFloat(detail)).toBeCloseTo(miles, 0);
    expect(detail).toContain(" mi");
    expect(detail).toContain(time);
    const ruler = points.slice(1).map(([x, y], i) => {
      const [px, py] = points[i];
      return parseFloat(measureDistance({ x: px, y: py }, { x, y }, map.scale).label);
    });
    expect(ruler.reduce((a, b) => a + b)).toBeCloseTo(miles, 0);
    expect(parseFloat(distanceText(points, map.scale!))).toBeCloseTo(miles, 0);
    expect(travelText(points, map.scale!, route.speed)).toBe(time);
  });
});
