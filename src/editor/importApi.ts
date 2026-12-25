/** The new editor's calls for Sync and Paste notes (R-65). */
import type {
  ImportCheck,
  ImportPick,
  ImportRequest,
  ImportResult,
  ImportRunSummary,
  ImportStatus,
} from "@/atlas/sync/importLine";
import type { TickMarks } from "@/atlas/sync/lineEffects";
import { DEV_API_PATHS, DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";
import { ApiError, call, post } from "./api";

export interface VaultFolder {
  name: string;
  noteCount: number;
  /** How many of them "Never read" leaves. */
  toRead: number;
  /** The folders inside it with notes, by their path in the vault. */
  inside: string[];
  /** All of them, also without notes. */
  all: string[];
}

export interface ImportApi {
  status(): Promise<ImportStatus>;
  /** The top folders of a vault, and how much of each `ignore` leaves. Reads names, no note. */
  vaultFolders(vaultRoot: string, ignore: readonly string[]): Promise<VaultFolder[]>;
  check(req: ImportRequest): Promise<ImportCheck>;
  commit(req: ImportRequest, picks: ImportPick[]): Promise<ImportResult>;
  /** Keep which lines the DM unticked, for the next sync. */
  remember(world: string, marks: TickMarks): Promise<void>;
  undo(id: string, undo: boolean): Promise<ImportRunSummary>;
  /** Take every note that came from the vault out of the atlas, one run for each world. */
  removeVault(): Promise<ImportRunSummary[]>;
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
  remember: async (world, marks) => {
    await post(PATHS.importTicks, JSON.stringify({ world, ...marks }));
  },
  undo: async (id, undo) =>
    (await post<{ run: ImportRunSummary }>(PATHS.importUndo, JSON.stringify({ id, undo }))).run,
  removeVault: async () =>
    (await post<{ runs: ImportRunSummary[] }>(PATHS.importRemoveVault, "{}")).runs,
};
