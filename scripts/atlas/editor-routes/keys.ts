/**
 * A world's player keys (R-66): `<world>/_dm/character-keys.yaml`, the one file
 * in a `_dm` folder the editor may touch. Kept apart from the source files:
 * the keys never enter the store, its undo steps or a source reply, and git
 * ignores the file. Nothing here logs or quotes a key.
 */
import fs from "node:fs";
import path from "node:path";
import { isSafeWorldId, worldFile } from "../../../src/atlas/content/v2SourceSet";
import {
  characterKeysPath,
  parseCharacterKeys,
} from "../../../src/atlas/secrets/characterKeysFile";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  nameIsTaken,
  readEditorConfig,
} from "./contentRoot";

const KEYS_LIMIT_BYTES = 256 * 1024;

/** The absolute path of a world's keys file; the world has to exist. */
function keysFile(root: string, world: unknown): string {
  const { contentRoot } = readEditorConfig(root);
  if (
    typeof world !== "string" ||
    !isSafeWorldId(world) ||
    !fs.existsSync(insideRoot(contentRoot, worldFile(world)))
  ) {
    throw new EditorRouteError(403, "PathRefused", "unknown world");
  }
  return insideRoot(contentRoot, path.relative(contentRoot, characterKeysPath(contentRoot, world)));
}

const readText = (abs: string) => (fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null);

export const keysRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.keys,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => ({
      status: 200,
      text: JSON.stringify({ text: readText(keysFile(root, url.searchParams.get("world"))) }),
      headers: { "Cache-Control": "no-store" },
    })),
};

export const saveKeysRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.keys,
  takesBuildLock: true,
  body: { maxBytes: KEYS_LIMIT_BYTES },
  handle: ({ root, body }) =>
    editorReply(async () => {
      const { world, text, baseHash } = (body ?? {}) as Record<string, unknown>;
      const abs = keysFile(root, world);
      const bad = (why: string) => new EditorRouteError(400, "InvalidBody", why);
      if (typeof text !== "string") throw bad("text must be a string");
      if (typeof baseHash !== "string" && baseHash !== null) throw bad("baseHash is missing");
      const keys = parseCharacterKeys(text);
      if (!keys.ok || keys.unsupported.length > 0) throw bad("that isn't a list of names and keys");
      const now = readText(abs);
      const { contentRoot } = readEditorConfig(root);
      if (
        now === null &&
        nameIsTaken(contentRoot, path.relative(contentRoot, abs).split(path.sep).join("/"))
      ) {
        throw new EditorRouteError(409, "Conflict", "the keys file is there in other letters");
      }
      if ((now === null ? null : hashOf(now)) !== baseHash) {
        throw new EditorRouteError(409, "Conflict", "the keys changed on disk");
      }
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // Ignored by git too, should it be left behind.
      const tmp = `${abs}.tmp`;
      try {
        fs.writeFileSync(tmp, text, "utf8");
        fs.renameSync(tmp, abs);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
      return { status: 200, json: { ok: true } };
    }),
};
