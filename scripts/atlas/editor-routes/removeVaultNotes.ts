/**
 * `POST /__atlas/v2/import/remove-vault`: takes every note that came from the vault out of the
 * content folder, by the publish check's own test (R-01). For an atlas that is public again: the
 * archive is in the repository too, so they go to the run's record in `.local-atlas/`. The Sync
 * panel puts them back, but not while the atlas is public.
 */
import fs from "node:fs";
import path from "node:path";
import { readNote } from "../../../src/atlas/content/readNote";
import { worldSyncMap } from "../../../src/atlas/import/syncMap";
import type { ImportRunSummary } from "../../../src/atlas/sync/importLine";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { keepVersionBefore } from "../editor-history/versions";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { readRepoSyncMapFile } from "../syncMapFile";
import { SyncMapUnreadableError, vaultNoteTest } from "../vaultContent";
import { editorReply, EditorRouteError, readEditorConfig } from "./contentRoot";
import type { ImportWrites } from "./importPlan";
import { applyImport } from "./importRuns";
import { readNoteFile } from "./notes";

function testOf(root: string) {
  try {
    return vaultNoteTest(root);
  } catch (e) {
    if (!(e instanceof SyncMapUnreadableError)) throw e;
    throw new EditorRouteError(
      409,
      "SyncMap",
      "Nothing was removed: this computer's list of synced notes can't be read, so it isn't known which notes came from your vault.",
    );
  }
}

/** One run for each world, so each can be undone. */
export async function removeVaultNotes(root: string): Promise<ImportRunSummary[]> {
  const { contentRoot } = readEditorConfig(root);
  const { fromVault } = testOf(root);
  const byWorld = new Map<string, ImportWrites["notes"]>();
  for (const e of fs.readdirSync(contentRoot, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith(".md")) continue;
    const abs = path.join(e.parentPath, e.name);
    const rel = path.relative(contentRoot, abs).split(path.sep).join("/");
    if (!(await fromVault(fs.readFileSync(abs, "utf8"), rel))) continue;
    const world = rel.split("/")[0];
    const before = readNoteFile(contentRoot, rel);
    byWorld.set(world, [...(byWorld.get(world) ?? []), { path: rel, before, after: null }]);
  }
  if (byWorld.size === 0) {
    throw new EditorRouteError(409, "NoNotes", "No note in the atlas came from your vault.");
  }
  // Always one: their pins go right after this, and only Earlier versions has those then.
  await keepVersionBefore(root, readEditorConfig(root), [], new Date(), true);
  const runs: ImportRunSummary[] = [];
  for (const [world, notes] of byWorld) {
    const ids = new Set(notes.map((n) => readNote(n.before!, n.path).id));
    const map = worldSyncMap(await readRepoSyncMapFile(root), world);
    const syncMap = Object.fromEntries(
      Object.entries(map).flatMap(([p, entry]) =>
        ids.has(entry.id) ? [[p, { before: entry, after: null }]] : [],
      ),
    );
    const writes = { notes, images: new Map(), syncMap, picked: notes, why: null };
    runs.push(await applyImport(root, writes, { world, kind: "removal" }));
  }
  return runs;
}

export const removeVaultNotesRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.importRemoveVault,
  takesBuildLock: true,
  body: { maxBytes: 1024 },
  handle: ({ root }) =>
    editorReply(async () => ({ status: 200, json: { runs: await removeVaultNotes(root) } })),
};
