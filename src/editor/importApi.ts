/** The new editor's calls for Sync and Paste notes (R-65). */
import type {
  ImportCheck,
  ImportPick,
  ImportRequest,
  ImportResult,
  ImportRunSummary,
  ImportStatus,
} from "@/atlas/sync/importLine";
import { DEV_API_PATHS, DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";
import { ApiError, call, post } from "./api";

export interface VaultFolder {
  name: string;
  noteCount: number;
  /** How many of them "Never read" leaves. */
  toRead: number;
}

export interface ImportApi {
  status(): Promise<ImportStatus>;
  /** The top folders of a vault, and how much of each `ignore` leaves. Reads names, no note. */
  vaultFolders(vaultRoot: string, ignore: readonly string[]): Promise<VaultFolder[]>;
  check(req: ImportRequest): Promise<ImportCheck>;
  commit(req: ImportRequest, picks: ImportPick[]): Promise<ImportResult>;
  undo(id: string, undo: boolean): Promise<ImportRunSummary>;
}

export const importApi: ImportApi = {
  status: () => call(PATHS.import),
  vaultFolders: async (vaultRoot, ignore) => {
    try {
      const query = new URLSearchParams({ vaultRoot });
      for (const entry of ignore) query.append("ignore", entry);
      return (await call<{ folders: VaultFolder[] }>(`${DEV_API_PATHS.vaultFolders}?${query}`))
        .folders;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 400) throw e;
      throw new Error("There is no folder at that path. Check the vault folder.");
    }
  },
  check: (req) => post(PATHS.importCheck, JSON.stringify(req)),
  commit: (req, picks) => post(PATHS.import, JSON.stringify({ ...req, picks })),
  undo: async (id, undo) =>
    (await post<{ run: ImportRunSummary }>(PATHS.importUndo, JSON.stringify({ id, undo }))).run,
};
