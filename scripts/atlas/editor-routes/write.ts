/**
 * `POST /__atlas/v2/write` (ADR-0005): the YAML files one save touches.
 *
 * All or nothing: every path, every base hash and the whole set the files
 * would make are checked before any file is written, and a failed write puts
 * back what was already replaced. `text: null` deletes a file (undo of a new
 * world), `baseHash: null` says the file must not exist yet.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ATLAS_FILE,
  checkSourceTexts,
  readSourcePath,
} from "../../../src/atlas/content/v2SourceSet";
import type { DevRoute, DevRouteReply } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  readEditorConfig,
  readSourceFiles,
  removeEmptyFolders,
} from "./contentRoot";

export const WRITE_BODY_LIMIT_BYTES = 16 * 1024 * 1024;

interface FileWrite {
  path: string;
  text: string | null;
  baseHash: string | null;
}

function readWrites(body: unknown): FileWrite[] {
  const files = (body as { files?: unknown } | null)?.files;
  const bad = (why: string) => new EditorRouteError(400, "InvalidBody", why);
  if (!Array.isArray(files) || files.length === 0) throw bad("files must be a non-empty list");
  const seen = new Set<string>();
  return files.map((f: unknown) => {
    const { path: p, text, baseHash } = (f ?? {}) as Record<string, unknown>;
    if (typeof p !== "string" || !readSourcePath(p)) {
      throw new EditorRouteError(403, "PathRefused", `${JSON.stringify(p)} can't be written`);
    }
    if (seen.has(p.toLowerCase())) throw bad(`${p} is listed twice`);
    seen.add(p.toLowerCase());
    if (typeof text !== "string" && text !== null) throw bad(`${p}: text must be a string or null`);
    if (typeof baseHash !== "string" && baseHash !== null) throw bad(`${p}: baseHash is missing`);
    if (text === null && p === ATLAS_FILE) throw bad(`${p} can't be deleted`);
    return { path: p, text, baseHash };
  });
}

export async function handleWrite(root: string, body: unknown): Promise<DevRouteReply> {
  const writes = readWrites(body);
  const { contentRoot } = readEditorConfig(root);
  const now = readSourceFiles(contentRoot);

  const stale = writes.filter((w) => {
    const current = now.get(w.path);
    return (current === undefined ? null : hashOf(current)) !== w.baseHash;
  });
  if (stale.length > 0) {
    throw new EditorRouteError(409, "Conflict", `${stale[0].path} changed on disk`, {
      paths: stale.map((w) => w.path),
    });
  }

  const next = new Map(now);
  for (const w of writes) {
    if (w.text === null) next.delete(w.path);
    else next.set(w.path, w.text);
  }
  const check = checkSourceTexts(next);
  if (check.ok === false) {
    const first = check.issues[0];
    throw new EditorRouteError(422, "Invalid", `${first.file}: ${first.path}: ${first.message}`, {
      issues: check.issues,
    });
  }

  const targets = writes.map((w) => ({ ...w, abs: insideRoot(contentRoot, w.path) }));
  const temps: string[] = [];
  const replaced: typeof targets = [];
  try {
    for (const t of targets) {
      if (t.text === null) continue;
      fs.mkdirSync(path.dirname(t.abs), { recursive: true });
      const tmp = `${t.abs}.${process.pid}.tmp`;
      temps.push(tmp);
      fs.writeFileSync(tmp, t.text, "utf8");
    }
    for (const t of targets) {
      replaced.push(t);
      if (t.text === null) fs.rmSync(t.abs, { force: true });
      else fs.renameSync(`${t.abs}.${process.pid}.tmp`, t.abs);
    }
  } catch (e) {
    for (const t of replaced) {
      const old = now.get(t.path);
      if (old === undefined) fs.rmSync(t.abs, { force: true });
      else fs.writeFileSync(t.abs, old, "utf8");
    }
    const why = e instanceof Error ? e.message : String(e);
    throw new EditorRouteError(500, "WriteFailed", `nothing was saved: ${why}`);
  } finally {
    for (const tmp of temps) fs.rmSync(tmp, { force: true });
  }
  for (const w of writes) if (w.text === null) removeEmptyFolders(contentRoot, w.path);
  return {
    status: 200,
    json: {
      files: writes.map((w) => ({ path: w.path, hash: w.text === null ? null : hashOf(w.text) })),
    },
  };
}

export const writeRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.write,
  takesBuildLock: true,
  body: { maxBytes: WRITE_BODY_LIMIT_BYTES },
  handle: ({ root, body }) => editorReply(() => handleWrite(root, body)),
};
