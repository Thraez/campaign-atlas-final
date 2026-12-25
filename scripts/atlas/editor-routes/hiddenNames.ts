/**
 * `GET /__atlas/v2/hidden-names` (R-118): for each campaign the names its players may not read of
 * notes that the atlas doesn't list: the vault's DM notes, deleted ones, and those in a folder the
 * build skips. The editor knows the rest itself. They are the ones `check-derived-secrets` looks for.
 */
import path from "node:path";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { deriveSecretsFromVault } from "../../check-derived-secrets";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { readContent } from "../editor-publish/content";
import { editorReply } from "./contentRoot";

export function namesOutside(root: string): Record<string, string[]> {
  const c = readContent(root);
  const listed = new Set(c.loaded.notes.map((n) => path.resolve(root, n.file)));
  return Object.fromEntries(
    c.campaigns.map(({ id }) => [
      id,
      deriveSecretsFromVault(c.configPath, id)
        .filter((s) => !listed.has(path.resolve(root, s.source)))
        .map((s) => s.name),
    ]),
  );
}

export const hiddenNamesRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.hiddenNames,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => ({ status: 200, json: { names: namesOutside(root) } })),
};
