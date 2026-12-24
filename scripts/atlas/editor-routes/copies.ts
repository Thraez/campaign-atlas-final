/**
 * Older copies of the files the editor overwrites (R-73), in
 * `.local-atlas/saved-copies/<content folder>/<file>/<time>.txt`: on this
 * computer only, and git ignores the folder. Read only from outside: `write.ts`
 * makes them, and the editor brings one back as a change of its own.
 *
 * The editor saves after every change, so a copy per save would hold the last
 * seconds only. One is kept when the newest is `EVERY_MS` old, and always when
 * the text that goes was written by something else than this editor.
 */
import fs from "node:fs";
import path from "node:path";
import { readSourcePath } from "../../../src/atlas/content/v2SourceSet";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  readEditorConfig,
  type EditorConfig,
} from "./contentRoot";
import { isNotePath } from "./notes";

export const COPIES_DIR = ".local-atlas/saved-copies";
export const COPIES_KEPT = 6;
export const EVERY_MS = 10 * 60_000;
const COPY = /^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)\.txt$/;

/** What this server last wrote to a file, by absolute path. */
const written = new Map<string, string>();

const copiesRoot = (root: string, cfg: EditorConfig) =>
  path.join(root, COPIES_DIR, path.basename(cfg.contentRoot));

/** The ids of a file's copies, oldest first. An id is the time it was made. */
function idsOf(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .flatMap((f) => COPY.exec(f)?.[1] ?? [])
    .sort();
}

/** `2026-12-24T08-30-00-000Z` as a date. */
const timeOf = (id: string) =>
  new Date(id.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));

/**
 * After a save: keep the old text of the files it replaced. A copy that can't
 * be made never fails the save, which is done by now.
 */
export function keepCopies(
  root: string,
  cfg: EditorConfig,
  files: readonly { path: string; old: string | undefined; text: string | null }[],
  now = new Date(),
): void {
  for (const f of files) {
    const abs = path.join(cfg.contentRoot, f.path);
    try {
      const mine = f.old !== undefined && written.get(abs) === hashOf(f.old);
      if (f.text === null) written.delete(abs);
      else written.set(abs, hashOf(f.text));
      if (f.old === undefined || f.old === f.text) continue;
      const dir = path.join(copiesRoot(root, cfg), f.path);
      const ids = idsOf(dir);
      const newest = ids.at(-1);
      if (newest) {
        if (mine && now.getTime() - timeOf(newest).getTime() < EVERY_MS) continue;
        if (fs.readFileSync(path.join(dir, `${newest}.txt`), "utf8") === f.old) continue;
      }
      fs.mkdirSync(dir, { recursive: true });
      const id = now.toISOString().replace(/[:.]/g, "-");
      fs.writeFileSync(path.join(dir, `${id}.txt`), f.old, "utf8");
      for (const old of ids.slice(0, Math.max(0, ids.length + 1 - COPIES_KEPT))) {
        fs.rmSync(path.join(dir, `${old}.txt`), { force: true });
      }
    } catch (e) {
      console.warn(`[atlas] no copy of ${f.path} was kept: ${String(e)}`);
    }
  }
}

const canHaveCopies = (cfg: EditorConfig, rel: string) =>
  (readSourcePath(rel) !== null || isNotePath(rel, cfg)) &&
  fs.existsSync(insideRoot(cfg.contentRoot, rel));

/** Every file that is still there and has copies, newest copy first. */
export function listCopies(root: string, cfg: EditorConfig) {
  const top = copiesRoot(root, cfg);
  const out: { path: string; copies: { id: string; at: string }[] }[] = [];
  const walk = (dir: string, rel: string) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.isDirectory()) walk(path.join(dir, d.name), rel ? `${rel}/${d.name}` : d.name);
    }
    const ids = rel ? idsOf(dir) : [];
    if (ids.length === 0 || !canHaveCopies(cfg, rel)) return;
    out.push({
      path: rel,
      copies: ids.reverse().map((id) => ({ id, at: timeOf(id).toISOString() })),
    });
  };
  if (fs.existsSync(top)) walk(top, "");
  return out.sort((a, b) => b.copies[0].id.localeCompare(a.copies[0].id));
}

export const copiesRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.copies,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => ({
      status: 200,
      json: { files: listCopies(root, readEditorConfig(root)) },
    })),
};

export const copyRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.copy,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => {
      const cfg = readEditorConfig(root);
      const rel = url.searchParams.get("path") ?? "";
      const id = url.searchParams.get("id") ?? "";
      if (!COPY.test(`${id}.txt`) || !canHaveCopies(cfg, rel)) {
        throw new EditorRouteError(403, "PathRefused", "that isn't a saved copy");
      }
      const abs = path.join(copiesRoot(root, cfg), rel, `${id}.txt`);
      if (!fs.existsSync(abs)) {
        throw new EditorRouteError(
          404,
          "NotFound",
          "That copy is gone: newer ones took its place.",
        );
      }
      return { status: 200, json: { text: fs.readFileSync(abs, "utf8") } };
    }),
};
