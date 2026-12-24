/** Earlier versions of the atlas (`editor-history/versions.ts`), and a full copy as a zip. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { makeBackup } from "../backup";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { keepVersion, listVersions, openVersion } from "../editor-history/versions";
import { editorReply, readEditorConfig } from "./contentRoot";

export const historyRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.history,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => ({
      status: 200,
      json: { versions: listVersions(root, readEditorConfig(root)) },
    })),
};

/** Keep the atlas as it is now, however new the last version is. */
export const keepVersionRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.history,
  takesBuildLock: true,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      await keepVersion(root, readEditorConfig(root));
      return { status: 200, json: { ok: true } };
    }),
};

export const versionRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.historyVersion,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => ({
      status: 200,
      json: openVersion(root, readEditorConfig(root), url.searchParams.get("id") ?? ""),
    })),
};

/** No build lock: the files are all read in one go, and packing them can take minutes. */
export const fullCopyRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.fullCopy,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      readEditorConfig(root);
      return { status: 200, json: { file: (await makeBackup(root)).file } };
    }),
};
