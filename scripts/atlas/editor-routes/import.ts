/**
 * The new editor's Sync and Paste notes (R-65):
 *   GET  import        what this computer may do, and the last import
 *   POST import/check  what an import would do; writes nothing
 *   POST import        write the ticked lines
 *   POST import/ticks  remember what the DM unticked
 *   POST import/undo   take an import back, or do it again
 *
 * R-01: while hosting is public a vault may be checked, never written.
 */
import path from "node:path";
import { HOSTING_PUBLIC_ERROR } from "../../../src/atlas/sync/hosting";
import type {
  ImportPick,
  ImportRequest,
  ImportResult,
  ImportStatus,
  NoteChoice,
  NoteDraft,
} from "../../../src/atlas/sync/importLine";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { v2SyncAllowed } from "../v2VaultPort";
import { editorReply, EditorRouteError, readEditorConfig } from "./contentRoot";
import { LeftOutUnreadableError, saveLeftOut } from "../syncLeftOut";
import { planImport, planWrites, rememberVault, syncedFolders } from "./importPlan";
import { applyImport, lastRun, removedRuns, undoImport } from "./importRuns";

const IMPORT_BODY_LIMIT_BYTES = 16 * 1024 * 1024;

const bad = (why: string) => new EditorRouteError(400, "InvalidBody", why);
const isText = (v: unknown): v is string => typeof v === "string";
const isTextList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isText);
const record = (v: unknown) =>
  (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;

const optional = (v: unknown) => (isText(v) ? v : undefined);

function readChoice(v: unknown): NoteChoice {
  const { type, visibility, folder } = record(v);
  return { type: optional(type), visibility: optional(visibility), folder: optional(folder) };
}

function readRequest(body: unknown): ImportRequest {
  const { world, vault, choices, drafts } = record(body);
  if (!isText(world) || !world) throw bad("Choose the world the notes go to.");
  if (vault !== undefined) {
    const { root, folders, ignore, sees, forget, whole, gone } = record(vault);
    if (!isText(root) || !path.isAbsolute(root)) {
      throw bad("Type the whole path of the vault folder, starting with the drive.");
    }
    if (!isTextList(folders) || !isTextList(ignore)) throw bad("vault folders must be a list");
    return {
      world,
      vault: {
        root,
        folders,
        ignore,
        ...(sees !== undefined && { sees }),
        ...(isTextList(forget) && { forget }),
        ...(whole === true && { whole }),
        ...(isTextList(gone) && { gone }),
      },
      choices: Object.fromEntries(
        Object.entries(record(choices)).map(([key, c]) => [key, readChoice(c)]),
      ),
    };
  }
  if (!Array.isArray(drafts) || drafts.length === 0) throw bad("There are no notes to import.");
  return {
    world,
    drafts: drafts.map((d: unknown): NoteDraft => {
      const { key, filename, text, title } = record(d);
      if (!isText(key) || !isText(filename) || !isText(text)) throw bad("a note is incomplete");
      return { key, filename, text, title: optional(title), ...readChoice(d) };
    }),
  };
}

function readPicks(body: unknown): ImportPick[] {
  const { picks } = record(body);
  if (!Array.isArray(picks)) throw bad("picks must be a list");
  return picks.map((p: unknown) => {
    const { key, stamp } = record(p);
    if (!isText(key) || !isText(stamp)) throw bad("a pick is incomplete");
    return { key, stamp };
  });
}

export const importStatusRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.import,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      readEditorConfig(root);
      const status: ImportStatus = {
        canSync: v2SyncAllowed(root),
        last: lastRun(root),
        removed: removedRuns(root),
        // An atlas with a mistake in it: Check says which.
        syncedFolders: await syncedFolders(root).catch(() => ({})),
      };
      return { status: 200, json: { ...status } };
    }),
};

export const importCheckRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.importCheck,
  takesBuildLock: false,
  body: { maxBytes: IMPORT_BODY_LIMIT_BYTES },
  handle: ({ root, body }) =>
    editorReply(async () => {
      const req = readRequest(body);
      const planned = await planImport(root, req);
      // A renamed or deleted DM note is known without a sync that writes something, and so
      // are they all on a computer that finds nothing to sync because another one did. An
      // empty or wrong folder tells nothing (`seenBefore`).
      const notWhole = rememberVault(root, planned);
      return { status: 200, json: { ...planned.check, ...(notWhole && { notWhole }) } };
    }),
};

export const importRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.import,
  takesBuildLock: true,
  body: { maxBytes: IMPORT_BODY_LIMIT_BYTES },
  handle: ({ root, body }) =>
    editorReply(async () => {
      const req = readRequest(body);
      if (req.vault && !v2SyncAllowed(root)) {
        throw new EditorRouteError(
          403,
          HOSTING_PUBLIC_ERROR,
          "Nothing was saved: this atlas's files are public, so notes from your vault stay out.",
        );
      }
      const writes = await planWrites(root, req, readPicks(body));
      const run = await applyImport(root, writes, {
        world: req.world,
        kind: req.vault ? "sync" : "paste",
      });
      const count = (what: string) =>
        writes.picked.filter((l) => l.what === what && !l.hideOnly).length;
      const result: ImportResult = {
        run,
        created: count("new"),
        updated: count("update"),
        renamed: count("rename"),
        removed: count("gone"),
        hidden: writes.picked.filter((l) => l.hideOnly).length,
        skippedImages: writes.skippedImages,
        leftOut: writes.leftOut,
        stale: writes.stale,
      };
      return { status: 200, json: { ...result } };
    }),
};

/** Remember what the DM unticked, or ticked again, in a Sync (R-118). */
export const importTicksRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.importTicks,
  takesBuildLock: false,
  body: { maxBytes: 1024 * 1024 },
  handle: ({ root, body }) =>
    editorReply(async () => {
      const { world, on, off } = record(body);
      if (!isText(world) || !world) throw bad("world is needed");
      if (!isTextList(on) || !isTextList(off)) throw bad("on and off must be lists");
      try {
        saveLeftOut(root, world, { on, off });
      } catch (e) {
        if (e instanceof LeftOutUnreadableError) throw new EditorRouteError(409, "LeftOut", e.message); // prettier-ignore
        throw e;
      }
      return { status: 200, json: {} };
    }),
};

export const importUndoRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.importUndo,
  takesBuildLock: true,
  body: { maxBytes: 4096 },
  handle: ({ root, body }) =>
    editorReply(async () => {
      const { id, undo } = record(body);
      if (!isText(id) || typeof undo !== "boolean") throw bad("id and undo are needed");
      return { status: 200, json: { run: await undoImport(root, id, undo) } };
    }),
};
