/** Earlier versions of the atlas (`editor-history/versions.ts`), and a full copy as a zip. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { makeBackup } from "../backup";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { keepAside, keepVersion, listVersions, openVersion } from "../editor-history/versions";
import { readSourcePath } from "../../../src/atlas/content/v2SourceSet";
import { editorReply, EditorRouteError, readEditorConfig } from "./contentRoot";
import { isNotePath } from "./notes";
import { WRITE_BODY_LIMIT_BYTES } from "./write";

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

/** What the DM has unsaved and gives up for what is on disk: kept as an earlier version. */
export const asideRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.historyAside,
  takesBuildLock: false,
  body: { maxBytes: WRITE_BODY_LIMIT_BYTES },
  handle: ({ root, body }) =>
    editorReply(async () => {
      const cfg = readEditorConfig(root);
      const files = (body as { files?: unknown } | null)?.files;
      const texts = new Map<string, string>();
      for (const f of Array.isArray(files) ? files : []) {
        const { path: p, text } = (f ?? {}) as { path?: unknown; text?: unknown };
        if (typeof p !== "string" || typeof text !== "string") continue;
        if (!readSourcePath(p) && !isNotePath(p, cfg)) {
          throw new EditorRouteError(403, "PathRefused", `${JSON.stringify(p)} can't be kept`);
        }
        texts.set(p, text);
      }
      if (texts.size > 0) keepAside(root, cfg, texts);
      return { status: 200, json: { kept: texts.size } };
    }),
};
