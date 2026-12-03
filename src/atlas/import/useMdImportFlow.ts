/**
 * The editor's hook over Sync from Obsidian (`src/atlas/sync/sync.ts`): owns
 * the Staging modal's state and turns sync results and errors into toasts.
 * The steps themselves (scan, classify, conflict check, image copy, write,
 * sync map) live in `planSync` / `commitSync`; this only wires them to the
 * dev endpoint port and to React.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  buildStagingRows,
  updateStagingRow,
  type RawImportFile,
  type StagingRow,
  type StagingContext,
  type StagingRowPatch,
} from "./stagingState";
import { ImportCommitError } from "./buildImportChanges";
import { ConflictError, SaveBusyError } from "@/atlas/save/localFsSave";
import type { ImportFolderConfig } from "../content/schema";
import { summarizeImport, formatImportSummaryLine } from "./summarizeImport";
import {
  commitSync,
  DmBuildRequiredError,
  planSync,
  stagingContext,
  SyncMapNotSavedError,
  type SyncWorld,
} from "../sync/sync";
import { createDevEndpointPort } from "../sync/devEndpointPort";
import { HostingPublicError } from "../sync/hosting";
import { VaultScanError, type SyncSource, type VaultPort } from "../sync/vaultPort";

const TOAST_MESSAGE_MAX = 200;

/**
 * An error's message for a toast: its first line, capped (R-49). A parser
 * error (YAML) quotes the note's source on the lines after the first, which
 * doesn't belong in a toast.
 */
export function plainErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const line = raw.split(/\r?\n/, 1)[0].trim() || "unknown error";
  return line.length > TOAST_MESSAGE_MAX ? `${line.slice(0, TOAST_MESSAGE_MAX - 1)}…` : line;
}

export interface UseMdImportFlowArgs {
  /**
   * The world this flow imports and syncs into; drives the target-path
   * allowlist and which world's sync map a vault sync uses (R-14). Empty
   * means none picked: a vault sync is refused.
   */
  worldId: string;
  /** Folder configuration for the active world; drives the allowed-folder set. */
  importConfig: ImportFolderConfig;
  /**
   * Entity id → sourcePath for conflict detection (update vs create): this
   * world's entities only (`worldEntities` in `../sync/sync`), so a note can
   * never update another world's entity.
   */
  existingById: ReadonlyMap<string, string>;
  /** Entity id → its visibility and type in the DM atlas, so an update row shows
   *  the visibility it keeps and a secrecy increase is held for review. */
  entityMeta?: StagingContext["entityMeta"];
  /** Ids other worlds hold: a new note with one is held, never created (R-14). */
  idsInOtherWorlds?: ReadonlyMap<string, string>;
  /** Entities with a source file in the whole DM build (see `SyncWorld.dmBuildSize`). */
  dmBuildSize?: number;
  /** Called after a successful import so the editor can reload canon. */
  onImported: () => void | Promise<void>;
  /** Where sync reads and writes; the dev endpoint unless a test passes another. */
  port?: VaultPort;
}

export function useMdImportFlow(args: UseMdImportFlowArgs) {
  const {
    worldId,
    importConfig,
    existingById,
    entityMeta,
    idsInOtherWorlds,
    dmBuildSize,
    onImported,
  } = args;
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [open, setOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const defaultPort = useMemo(() => createDevEndpointPort(), []);
  const port = args.port ?? defaultPort;
  /** The vault the open rows came from (null for dropped or pasted files). */
  const sourceRef = useRef<SyncSource | null>(null);

  const world = useMemo(
    (): SyncWorld => ({
      worldId,
      importConfig,
      existingById,
      entityMeta,
      idsInOtherWorlds,
      dmBuildSize,
    }),
    [worldId, importConfig, existingById, entityMeta, idsInOtherWorlds, dmBuildSize],
  );
  const ctx = useMemo(() => stagingContext(world), [world]);

  const openWithInputs = useCallback(
    (inputs: RawImportFile[]) => {
      if (inputs.length === 0) {
        toast.error("No .md files to stage");
        return;
      }
      sourceRef.current = null;
      setRows(buildStagingRows(inputs, ctx));
      setOpen(true);
    },
    [ctx],
  );

  const openWithFiles = useCallback(
    async (files: File[]) => {
      const mdFiles = files.filter((f) => /\.md$/i.test(f.name));
      const dropped = files.length - mdFiles.length;
      if (mdFiles.length === 0) {
        toast.error("Only .md files supported");
        return;
      }
      if (dropped > 0) {
        toast.warning(`Skipped ${dropped} non-.md file${dropped === 1 ? "" : "s"}`);
      }
      const inputs = await Promise.all(
        mdFiles.map(async (f) => ({ filename: f.name, raw: await f.text() })),
      );
      openWithInputs(inputs);
    },
    [openWithInputs],
  );

  const openWithVaultScan = useCallback(
    async (
      vaultRoot: string,
      ignoreGlobs: string[],
      candidateFolders: string[],
      /** The world to sync into, named by the caller (R-14); must be this flow's world. */
      targetWorldId: string,
    ) => {
      if (!targetWorldId || targetWorldId !== worldId) {
        toast.error(
          targetWorldId
            ? `Sync can't target "${targetWorldId}" here: this view works on "${worldId || "no world"}".`
            : "Pick a world to sync into first.",
        );
        return;
      }
      const source: SyncSource = { vaultRoot, ignoreGlobs, candidateFolders };
      let planned: StagingRow[];
      try {
        planned = (await planSync(port, world, source)).rows;
      } catch (err) {
        if (err instanceof DmBuildRequiredError) {
          toast.error(err.message);
          return;
        }
        if (err instanceof VaultScanError) {
          toast.error(
            err.status === 413
              ? "Vault is too large to scan — more than 25 MB of Obsidian notes"
              : `Vault scan failed: ${err.message}`,
          );
          return;
        }
        // e.g. an unreadable sync map: say so rather than lose it in a rejected promise.
        if (err instanceof Error) {
          toast.error(`Sync failed: ${plainErrorMessage(err)}`);
          return;
        }
        throw err;
      }
      if (planned.length === 0) {
        toast.error("No .md files to stage");
        return;
      }
      sourceRef.current = source;
      setRows(planned);
      setOpen(true);
    },
    [port, world, worldId],
  );

  const patchRow = useCallback(
    (id: string, patch: StagingRowPatch) => {
      setRows((rs) => rs.map((r) => (r.id === id ? updateStagingRow(r, patch, ctx) : r)));
    },
    [ctx],
  );

  const cancel = useCallback(() => {
    setOpen(false);
    setRows([]);
  }, []);

  const commit = useCallback(async () => {
    setIsImporting(true);
    try {
      const result = await commitSync(port, world, rows, sourceRef.current);
      const count = result.saved;
      if (result.skippedImages > 0) {
        const n = result.skippedImages;
        toast.warning(`${n} image${n === 1 ? "" : "s"} skipped — not in the folders you picked.`);
      }
      if (result.rebuilt === false) {
        toast.warning(`Imported ${count} file${count === 1 ? "" : "s"} but atlas rebuild failed`, {
          // The build's stderr can quote a note (a YAML error): first line only.
          description: result.rebuildError
            ? plainErrorMessage(result.rebuildError)
            : "Run `npm run atlas:build` manually.",
          duration: 12_000,
        });
      } else {
        const summary = summarizeImport(rows);
        const mainLine = formatImportSummaryLine(summary);
        const couldntLine =
          summary.couldntBeRead > 0
            ? `${summary.couldntBeRead} couldn't be read — check the source file${summary.couldntBeRead === 1 ? "" : "s"}.`
            : undefined;
        const description = [mainLine, couldntLine].filter(Boolean).join("\n") || undefined;
        if (summary.couldntBeRead > 0) {
          toast.warning(`Imported ${count} note${count === 1 ? "" : "s"} and rebuilt the atlas`, {
            description,
            duration: 10_000,
          });
        } else {
          toast.success(`Imported ${count} note${count === 1 ? "" : "s"} and rebuilt the atlas`, {
            description,
          });
        }
      }
      setOpen(false);
      setRows([]);
      // R-51: the notes are saved; a failed reload is no "Import failed".
      try {
        await onImported();
      } catch (reloadErr) {
        toast.error(`Reload failed: ${plainErrorMessage(reloadErr)}`);
      }
    } catch (err) {
      if (err instanceof ConflictError) {
        // ConflictError on the import path means the on-disk state diverged
        // from what staging saw. For "already-exists" the most common cause
        // is a file with the same target path that wasn't yet in atlas.json
        // (e.g. imports/ items the build pipeline hasn't ingested yet) — so
        // staging never saw it as a conflict row, and simply re-opening the
        // modal won't change that: existingById/existingPaths are still
        // stale until the atlas is rebuilt and canon is reloaded. Tell the
        // user the step that actually makes the row detectable again, not
        // the checkbox that only works once it is.
        const summary =
          err.reason === "already-exists"
            ? "Target file exists on disk but wasn't in the project yet. Run `npm run atlas:build` and reload canon, then re-open the modal and check 'Select all overwrites' — or rename the target to skip the collision."
            : err.reason === "stale-base"
              ? "File changed outside the editor between staging and commit. Reload canon and retry."
              : "File disappeared between staging and commit. Reload canon and retry.";
        toast.error(`Import conflict: ${err.failedPath}`, {
          description: summary,
          duration: 12_000,
        });
      } else if (err instanceof HostingPublicError) {
        // R-01: the server refused a real sync; say why instead of "Import failed".
        toast.error("Sync is off while the repo is public", {
          description: err.message,
          duration: 15_000,
        });
      } else if (err instanceof SaveBusyError) {
        toast.error("Another save is already in flight — try again in a moment");
      } else if (err instanceof ImportCommitError) {
        toast.error(`Could not prepare import: ${err.message}`, {
          description:
            err.message === "No rows selected for import"
              ? "Every row is either blocked (parse error / outside allowlist) or an unchecked conflict. Resolve the per-row issues in the staging modal first."
              : undefined,
          duration: 10_000,
        });
      } else if (err instanceof SyncMapNotSavedError) {
        // R-49: the notes are on disk, so this is no "Import failed": say what
        // was saved and what wasn't, and reload, as after a success (the staged
        // rows are stale now; a retry would only meet "already exists").
        // Built from parts, each cut to its first line: the rebuild's stderr
        // can quote a note.
        const n = err.saved;
        toast.warning(`Saved ${n} note${n === 1 ? "" : "s"}, but not the sync map`, {
          description: [
            `The sync map wasn't saved: ${plainErrorMessage(err.reason)}.`,
            err.rebuildError
              ? `The DM rebuild failed: ${plainErrorMessage(err.rebuildError)}`
              : undefined,
            "Fix the DM build (npm run atlas:build) and sync again.",
          ]
            .filter(Boolean)
            .join("\n"),
          duration: 15_000,
        });
        setOpen(false);
        setRows([]);
        try {
          await onImported();
        } catch (reloadErr) {
          toast.error(`Reload failed: ${plainErrorMessage(reloadErr)}`);
        }
      } else {
        toast.error(`Import failed: ${plainErrorMessage(err)}`);
      }
    } finally {
      setIsImporting(false);
    }
  }, [port, world, rows, onImported]);

  return {
    open,
    rows,
    isImporting,
    openWithFiles,
    openWithInputs,
    openWithVaultScan,
    patchRow,
    cancel,
    commit,
  };
}
