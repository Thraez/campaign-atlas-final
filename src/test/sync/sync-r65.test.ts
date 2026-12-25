/** R-65: what the sync engine gained for the new editor, and the holes found on the way. */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkSyncMapWritable } from "../../../scripts/atlas/syncMapFile";
import type { ImportFolderConfig } from "@/atlas/content/schema";
import { hashContent } from "@/atlas/save/localFsSave";
import { commitSync, planSync, SyncMapNotWritableError, type SyncWorld } from "@/atlas/sync/sync";
import type { SyncSource } from "@/atlas/sync/vaultPort";
import { createMemoryVaultPort } from "../helpers/memoryVaultPort";

const importConfig: ImportFolderConfig = { folders: { npc: "npcs" }, defaultFolder: "imports" };
const source: SyncSource = { vaultRoot: "/vault", ignoreGlobs: [], candidateFolders: [] };
const FILE = "content/w/npcs/orla.md";

const world = (
  visibility: "player" | "dm" = "player",
  over: Partial<SyncWorld> = {},
): SyncWorld => ({
  worldId: "w",
  importConfig,
  existingById: new Map([["orla", FILE]]),
  entityMeta: new Map([["orla", { visibility, type: "npc", sourcePath: FILE }]]),
  ...over,
});
const note = (body: string, atlas = "  type: npc\n  visibility: player\n", title = "Orla") =>
  `---\ntitle: ${title}\natlas:\n${atlas}---\n${body}\n`;
const entry = async (vault: string, atlas?: string) => ({
  id: "orla",
  baseType: "npc",
  approvedHash: await hashContent(vault),
  ...(atlas === undefined ? {} : { syncedFileHash: await hashContent(atlas) }),
});

describe("a secret in the vault and an edit in the atlas", () => {
  it("writes the vault's secrecy with the vault's text", async () => {
    const synced = note("Known to all.");
    const port = createMemoryVaultPort({
      notes: { "a/Orla.md": note("The secret.", "  type: npc\n  visibility: dm\n") },
      atlas: { [FILE]: `${synced}Edited here.\n` },
      syncMap: { "a/Orla.md": await entry("older", synced) },
    });
    const plan = await planSync(port, world(), source);
    expect(plan.rows[0]).toMatchObject({
      needsReview: { reason: "vault-more-secret" },
      localEdits: true,
      included: false,
      resolvedVisibility: "dm",
    });
    await commitSync(port, world(), [{ ...plan.rows[0], included: true }], source);
    expect(port.atlas.get(FILE)).toContain("The secret.");
    expect(port.atlas.get(FILE)).toContain("visibility: dm");
  });
});

describe("ids", () => {
  it("holds two notes with one id and refuses to write both", async () => {
    const port = createMemoryVaultPort({
      notes: { "a/Twin.md": "One\n", "b/Twin.md": "Two\n" },
    });
    const plan = await planSync(port, world(), source);
    expect(plan.rows.map((r) => [r.needsReview?.reason, r.included])).toEqual([
      ["same-id", false],
      ["same-id", false],
    ]);
    const both = plan.rows.map((r) => ({ ...r, included: true }));
    await expect(commitSync(port, world(), both, source)).rejects.toThrow(/tick only one/);
    expect(port.writes).toEqual([]);
  });

  it("keeps the id of an atlas note that has none written when its title changes", async () => {
    const vault = note("Hi", undefined, "Orla Finch");
    const port = createMemoryVaultPort({
      notes: { "a/Orla.md": vault },
      atlas: { [FILE]: note("Hi") },
      syncMap: { "a/Orla.md": await entry("older") },
    });
    const plan = await planSync(port, world(), source);
    await commitSync(port, world(), plan.rows, source);
    expect(port.atlas.get(FILE)).toMatch(/title: Orla Finch[\s\S]*id: orla\n/);
  });
});

describe("a note that moved", () => {
  it("is followed by its atlas.id when its text changed too, and still guards edits made here", async () => {
    const atlas = "  id: orla\n  type: npc\n  visibility: player\n";
    const synced = note("Old", atlas);
    const port = createMemoryVaultPort({
      notes: { "b/Orla F.md": note("New", atlas) },
      atlas: { [FILE]: `${synced}Edited here.\n` },
      syncMap: { "a/Orla.md": await entry(synced, synced) },
    });
    const plan = await planSync(port, world(), source);
    expect(plan.rows[0]).toMatchObject({
      renamedFrom: "a/Orla.md",
      vaultState: "changed",
      needsReview: { reason: "local-edits" },
    });
    expect(plan.gone).toEqual([]);
    expect(port.writes).toEqual([]);
    await commitSync(port, world(), [{ ...plan.rows[0], included: true }], source);
    expect(Object.keys(port.syncMapOf("w"))).toEqual(["b/Orla F.md"]);
  });

  it("is gone when nothing in the vault is that note any more, and only in the folders read", async () => {
    const port = createMemoryVaultPort({
      notes: { "a/Else.md": "Hi\n" },
      syncMap: { "a/Orla.md": await entry("x") },
    });
    const plan = await planSync(port, world(), source);
    expect(plan.gone).toEqual([{ vaultRelPath: "a/Orla.md", id: "orla", path: FILE }]);
    const elsewhere = await planSync(port, world(), { ...source, candidateFolders: ["b"] });
    expect(elsewhere.gone).toEqual([]);
  });
});

describe("a sync map that can't be saved (R-49 item 3)", () => {
  it("stops the sync before a note or a picture is written", async () => {
    const port = createMemoryVaultPort({
      notes: { "a/New.md": "![[p.png]]\n" },
      images: ["a/p.png"],
      syncMapBlocked: "no DM build",
    });
    const plan = await planSync(port, world(), source);
    await expect(commitSync(port, world(), plan.rows, source)).rejects.toThrow(
      SyncMapNotWritableError,
    );
    expect(port.writes).toEqual([]);
    expect(port.copiedImages).toEqual([]);
  });

  it("is noticed without writing: no world, a broken map, a live lock", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sync-map-"));
    const local = path.join(root, ".local-atlas");
    try {
      await expect(checkSyncMapWritable(root, "w", null)).rejects.toThrow(/no build/);
      await checkSyncMapWritable(root, "w", ["w"]);
      expect(fs.existsSync(local)).toBe(false);
      fs.mkdirSync(local);
      fs.writeFileSync(path.join(local, "sync-map.json.lock"), "x");
      await expect(checkSyncMapWritable(root, "w", ["w"])).rejects.toThrow(/another sync/);
      fs.rmSync(path.join(local, "sync-map.json.lock"));
      fs.writeFileSync(path.join(local, "sync-map.json"), "{");
      await expect(checkSyncMapWritable(root, "w", ["w"])).rejects.toThrow(/not valid JSON/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
