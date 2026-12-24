/**
 * The new editor's API on its real dev-server routes, over a temporary copy of
 * the test world, or over `files` (path in the content folder -> what is in it):
 * what the store and the panels save is what would be on disk.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { EDITOR_V2_ROUTES } from "../../../scripts/atlas/editor-routes";
import { ApiError, type EditorApi, type FileWrite } from "@/editor/api";

export function editorServer(files?: Record<string, string | Buffer>) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-api-")));
  if (!files) fs.cpSync("content-next", path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync("atlas.next.config.json", path.join(root, "atlas.next.config.json"));
  const at = (rel: string) => path.join(root, "content-next", rel);
  const put = (rel: string, text: string | Buffer) => {
    fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
    fs.writeFileSync(at(rel), text);
  };
  for (const [rel, text] of Object.entries(files ?? {})) put(rel, text);

  async function call<T>(
    method: string,
    route: string,
    query: Record<string, string> = {},
    body?: unknown,
  ): Promise<T> {
    const url = new URL(`http://localhost${route}?${new URLSearchParams(query)}`);
    const handler = EDITOR_V2_ROUTES.find((r) => r.method === method && r.path === route)!;
    const reply = await handler.handle({ root, url, body });
    if (!("json" in reply)) throw new Error("not a JSON reply");
    const json = reply.json as Record<string, unknown>;
    if (reply.status === 200) return json as T;
    throw new ApiError(reply.status, String(json.detail), (json.paths as string[]) ?? [], String(json.error)); // prettier-ignore
  }

  /** Every write that reached the server, as its paths. */
  const writes: string[][] = [];
  const api: EditorApi = {
    source: () => call("GET", P.source),
    notes: async () => (await call<{ notes: never[] }>("GET", P.notes)).notes,
    note: (p) => call("GET", P.note, { path: p }),
    images: async (world) => (await call<{ images: string[] }>("GET", P.images, { world })).images,
    write: async (files: FileWrite[], over) => {
      writes.push(files.map((f) => f.path));
      return (await call<{ files: { path: string; hash: string | null }[] }>("POST", P.write, {}, { files, over })).files; // prettier-ignore
    },
    aside: async (files) => {
      await call("POST", P.historyAside, {}, { files });
    },
    upload: async (world, file) => ({
      path: `${world}/_atlas/images/${file.name}`,
      src: `images/${file.name}`,
      hash: "img",
      width: 8,
      height: 4,
      bytes: file.size,
    }),
    trash: async (image, restore, ifUnused) => {
      await call("POST", P.imageTrash, {}, { ...image, restore, ifUnused });
    },
  };
  return {
    root,
    api,
    writes,
    at,
    has: (rel: string) => fs.existsSync(at(rel)),
    read: (rel: string) => fs.readFileSync(at(rel), "utf8"),
    put,
    /** Any of the routes, for what `api` doesn't have. */
    call,
    /** Await it: a save still under way holds a folder open, and Windows only lets go of it once
     *  that save can go on. A clean-up that blocks would wait for nothing. */
    close: () =>
      fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
  };
}
