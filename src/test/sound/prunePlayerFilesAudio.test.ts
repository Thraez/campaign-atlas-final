/**
 * arch-2026-11/06: the player files plugin's allowlist alone removes the
 * source-named audio beds (the separate audio prune plugin is gone). Mirrors
 * the real `dist/atlas/assets/audio/` layout: each bed's source-named file
 * beside its content-hashed copy, plus the DM picker's manifest.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pruneDisallowedFiles } from "../../../scripts/vite-plugin-prune-player-files";

let atlasDir: string;
const audio = (name: string) => path.join(atlasDir, "assets", "audio", name);

beforeEach(() => {
  atlasDir = fs.mkdtempSync(path.join(os.tmpdir(), "prune-files-audio-"));
  fs.mkdirSync(path.join(atlasDir, "assets", "audio"), { recursive: true });
  for (const name of [
    "cavern-drone.ogg",
    "cavern-drone.m4a",
    "ce5af482.ogg",
    "82635d4e.m4a",
    "manifest.json",
  ]) {
    fs.writeFileSync(audio(name), "x");
  }
  fs.writeFileSync(
    path.join(atlasDir, "atlas.json"),
    JSON.stringify({
      maps: [
        {
          soundscape: {
            areas: [
              {
                bed: {
                  src: "atlas/assets/audio/ce5af482.ogg",
                  srcFallback: "atlas/assets/audio/82635d4e.m4a",
                },
              },
            ],
          },
        },
      ],
    }),
  );
});
afterEach(() => {
  fs.rmSync(atlasDir, { recursive: true, force: true });
});

describe("pruneDisallowedFiles: audio beds", () => {
  it("removes the source-named beds and the manifest, keeps the hashed copies atlas.json names", () => {
    const removed = pruneDisallowedFiles(atlasDir);
    expect(removed).toEqual([
      "assets/audio/cavern-drone.m4a",
      "assets/audio/cavern-drone.ogg",
      "assets/audio/manifest.json",
    ]);
    expect(fs.readdirSync(path.join(atlasDir, "assets", "audio")).sort()).toEqual([
      "82635d4e.m4a",
      "ce5af482.ogg",
    ]);
  });

  it("removes a hashed copy atlas.json does not name", () => {
    fs.writeFileSync(audio("003bd929.ogg"), "x");
    expect(pruneDisallowedFiles(atlasDir)).toContain("assets/audio/003bd929.ogg");
  });

  it("is idempotent: a second run removes nothing", () => {
    pruneDisallowedFiles(atlasDir);
    expect(pruneDisallowedFiles(atlasDir)).toEqual([]);
  });
});
