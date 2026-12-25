/**
 * `POST /__atlas/v2/start`: `{ name }` starts an atlas in the empty content
 * folder, with one campaign of that name. Refused when the folder holds
 * anything, a link too (`startAtlas.ts`).
 */
import type { DevRoute, DevRouteReply } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { startAtlas, StartRefused } from "../startAtlas";
import { editorReply, EditorRouteError, readContentFolder } from "./contentRoot";

export async function handleStart(root: string, body: unknown): Promise<DevRouteReply> {
  const name = (body as { name?: unknown } | null)?.name;
  if (typeof name !== "string") {
    throw new EditorRouteError(400, "InvalidBody", "Give your campaign a name.");
  }
  try {
    startAtlas(readContentFolder(root).contentRoot, name);
  } catch (e) {
    if (!(e instanceof StartRefused)) throw e;
    throw new EditorRouteError(e.code === "BadName" ? 422 : 409, e.code, e.message);
  }
  return { status: 200, json: { ok: true } };
}

export const startRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.start,
  takesBuildLock: true,
  body: { maxBytes: 4 * 1024 },
  handle: ({ root, body }) => editorReply(() => handleStart(root, body)),
};
