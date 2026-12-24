import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  handleVaultFoldersRequest,
  handleVaultScanRequest,
} from "../../../scripts/vite-plugin-atlas-save";

let root: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vault-folders-"));
  fs.mkdirSync(path.join(root, "03_Entities"));
  fs.writeFileSync(path.join(root, "03_Entities", "Corven.md"), "# Corven");
  fs.writeFileSync(path.join(root, "03_Entities", "Edric.md"), "# Edric");
  fs.mkdirSync(path.join(root, "03_Entities", "minor"));
  fs.writeFileSync(path.join(root, "03_Entities", "minor", "Soreth.md"), "# Soreth");
  fs.mkdirSync(path.join(root, "10_DmNotesAndSecrets"));
  fs.writeFileSync(path.join(root, "10_DmNotesAndSecrets", "Cabal.md"), "# Cabal");
  fs.writeFileSync(path.join(root, "loose.md"), "# Loose");
});

afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("handleVaultFoldersRequest", () => {
  it("counts notes per top-level folder, recursively", async () => {
    const res = await handleVaultFoldersRequest(root);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const entities = res.folders.find((f) => f.name === "03_Entities");
    expect(entities?.noteCount).toBe(3);
  });

  it("counts what the skip list leaves, as the scan reads it (R-89)", async () => {
    const left = async (...ignore: string[]) => {
      const res = await handleVaultFoldersRequest(root, ignore);
      const scan = await handleVaultScanRequest(root, ignore, ["03_Entities"]);
      if (!res.ok || !scan.ok) throw new Error("no answer");
      const { noteCount, toRead } = res.folders.find((f) => f.name === "03_Entities")!;
      expect(noteCount).toBe(3);
      expect(toRead).toBe(Object.keys(scan.files).length);
      return toRead;
    };
    expect(await left()).toBe(3);
    // Only the loose notes: the subfolder is still read.
    for (const loose of ["03_Entities/*.md", "03_Entities/*", "*/*.md"])
      expect(await left(loose)).toBe(1);
    expect(await left("03_Entities/{*,*/*}.md")).toBe(0);
    expect(await left("03_Entities/**")).toBe(0);
    expect(await left("03_entities")).toBe(0);
  });

  it("returns no file contents", async () => {
    const res = await handleVaultFoldersRequest(root);
    expect(JSON.stringify(res)).not.toContain("Corven");
  });

  it("lists every top-level folder so the DM chooses, and never pre-picks", async () => {
    const res = await handleVaultFoldersRequest(root);
    if (!res.ok) return;
    const names = res.folders.map((f) => f.name);
    expect(names).toContain("10_DmNotesAndSecrets");
    expect(res.folders.every((f) => !("selected" in f))).toBe(true);
  });

  it("errors cleanly when the path is not a directory", async () => {
    const res = await handleVaultFoldersRequest(path.join(root, "loose.md"));
    expect(res).toEqual({ ok: false, status: 400, error: "VaultNotDirectory" });
  });
});
