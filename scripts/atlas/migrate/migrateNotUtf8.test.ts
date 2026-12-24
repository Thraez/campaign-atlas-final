// @vitest-environment node
/** A note that isn't UTF-8 is refused by name: rewritten as text, its letters would be lost. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { readConfig } from "./checkMigration";
import { planMigrateUp } from "./migrateV2";

it("refuses to move the pins out of a note that isn't UTF-8", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-migrate-latin1-"));
  try {
    fs.cpSync("src/test/fixtures/migrate-v2-site", root, { recursive: true });
    const config = readConfig(path.join(root, "atlas.config.json"));
    const contentRoot = path.join(root, config.contentRoot);
    const rel = fs
      .readdirSync(contentRoot, { recursive: true, encoding: "utf8" })
      .find((f) => f.endsWith(".md") && fs.readFileSync(path.join(contentRoot, f), "utf8").includes("placements:"))!; // prettier-ignore
    fs.appendFileSync(path.join(contentRoot, rel), Buffer.from([0x0a, 0xe9, 0x0a]));
    const plan = () =>
      planMigrateUp({ contentRoot, config, root, publicDir: path.join(root, "public") });
    expect(plan).toThrow(/isn't saved as UTF-8/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
