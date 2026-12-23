/**
 * R-63: a note deleted in the editor sits in `archive/`. Writing a new one with
 * the same name must not stop publishing or cut the links to it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { runBuild } from "../../../scripts/build-atlas";

let root = "";
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

it("a new note may take the name of an archived one", async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-twin-")));
  fs.cpSync("content-next", path.join(root, "content"), { recursive: true });
  const cfg = JSON.parse(fs.readFileSync("atlas.next.config.json", "utf8"));
  fs.writeFileSync(
    path.join(root, "atlas.config.json"),
    JSON.stringify({ ...cfg, contentRoot: "content" }),
  );
  const note = path.join(root, "content/quessaly/places/saltmeadow.md");
  fs.mkdirSync(path.join(root, "content/quessaly/archive"));
  fs.writeFileSync(
    path.join(root, "content/quessaly/archive/saltmeadow.md"),
    fs.readFileSync(note, "utf8").replace(/Sheep[^]*/, "An older text, only for the DM.\n"),
  );
  for (const m of ["log", "warn", "error"] as const) {
    vi.spyOn(console, m).mockImplementation(() => {});
  }
  const r = await runBuild({ player: true, strict: true, campaign: "main" }, root);
  expect(r, r.error).toMatchObject({ ok: true });
  const store = path.join(root, cfg.outputDir, "main/atlas/atlas.json");
  const atlas = JSON.parse(fs.readFileSync(store, "utf8"));
  const arch = atlas.entities.find((e: { id: string }) => e.id === "the-lantern-arch");
  expect(arch.bodyHtml).toContain("Saltmeadow");
  expect(JSON.stringify(atlas)).not.toContain("only for the DM");
});
