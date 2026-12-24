/** The calls of the "Earlier versions" panel (`editor-routes/history.ts`). */
import type { VersionDetail, VersionSummary } from "../../../scripts/atlas/editor-history/versions";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { call, editorApi, post } from "../api";

export type { VersionDetail, VersionFile, VersionSummary } from "../../../scripts/atlas/editor-history/versions"; // prettier-ignore

export interface HistoryApi {
  /** Newest first. */
  list(): Promise<VersionSummary[]>;
  open(id: string): Promise<VersionDetail>;
  /** Keep the atlas as it is on disk now. */
  keep(): Promise<void>;
  /** Where the zip is. */
  fullCopy(): Promise<string>;
  trash(picture: { path: string; hash: string }, restore: boolean): Promise<void>;
}

export const historyApi: HistoryApi = {
  list: async () => (await call<{ versions: VersionSummary[] }>(PATHS.history)).versions,
  open: (id) => call(`${PATHS.historyVersion}?id=${encodeURIComponent(id)}`),
  keep: async () => {
    await post(PATHS.history, "");
  },
  fullCopy: async () => (await post<{ file: string }>(PATHS.fullCopy, "")).file,
  trash: (picture, restore) => editorApi.trash(picture, restore),
};
