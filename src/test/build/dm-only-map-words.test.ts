// @vitest-environment node
/**
 * R-71: what the DM writes in the editor about a route, and what they call a
 * map's picture, never reach a player build. Built in process from a temp copy
 * of the v2 test world.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildAtlas } from "../../../scripts/build-atlas";

const ROOT = path.resolve(__dirname, "../../..");
const WORLD = "content-next/quessaly/_atlas/world.yaml";
let root = "";
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function testWorld() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r71-"));
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(path.join(ROOT, "atlas.next.config.json"), path.join(root, "atlas.config.json"));
  const file = path.join(root, WORLD);
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to] of [
    ["name: Gull Road", "name: Gull Road\n        description: Zanzibrel waits here"],
    ["src: images/quessaly-world.png,", "src: images/quessaly-world.png, name: Vormintide,"],
  ]) {
    expect(text).toContain(from);
    text = text.replace(from, to);
  }
  fs.writeFileSync(file, text);
}

describe("the DM's own words on a map", () => {
  it.each(["main", "sandbox"])("don't ship to %s, though the route and picture do", async (c) => {
    testWorld();
    const r = await buildAtlas(root, { player: true, strict: true, campaign: c });
    expect(r.report.failure).toBeUndefined();
    const map = r.project.maps.find((m) => m.id === "quessaly-world")!;
    expect(map.routes?.map((x) => x.id)).toContain("gull-road");
    expect(map.layers).toHaveLength(1);
    const out = JSON.stringify(r.project) + JSON.stringify(r.searchIndex);
    expect(out).not.toContain("Zanzibrel");
    expect(out).not.toContain("Vormintide");
  });
});
