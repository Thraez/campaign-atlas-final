/**
 * `POST /__atlas/v2/write` (ADR-0005): the files one save touches, the YAML
 * source files and the notes (R-63, `notes.ts`).
 *
 * All or nothing: every path, every base hash and the whole set the files
 * would make are checked before any file is written, and a failed write puts
 * back what was already replaced. `text: null` deletes a file (undo of a new
 * world), `baseHash: null` says the file must not exist yet. A deleted note
 * moves to its world's `archive/` folder instead, or with `undone` (undo of a
 * new note) to the editor's trash.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ATLAS_FILE,
  checkSourceTexts,
  readSourcePath,
} from "../../../src/atlas/content/v2SourceSet";
import type { DevRoute, DevRouteReply } from "../../vite-plugin-atlas-save";
import { diskWords } from "../diskWords";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { keepVersionBefore, noteSaved } from "../editor-history/versions";
import { trashNote } from "./image";
import { checkNoteWrites, isNotePath, moveToArchive, readNoteFile } from "./notes";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  readEditorConfig,
  readSourceFiles,
  removeEmptyFolders,
  type EditorConfig,
} from "./contentRoot";

export const WRITE_BODY_LIMIT_BYTES = 16 * 1024 * 1024;

export interface FileWrite {
  path: string;
  text: string | null;
  baseHash: string | null;
  undone?: boolean;
}

function readWrites(body: unknown, cfg: EditorConfig): FileWrite[] {
  const files = (body as { files?: unknown } | null)?.files;
  const bad = (why: string) => new EditorRouteError(400, "InvalidBody", why);
  if (!Array.isArray(files) || files.length === 0) throw bad("files must be a non-empty list");
  const seen = new Set<string>();
  // A new world's first notes are saved together with it.
  const worlds = new Set(files.map((f: unknown) => (f as { path?: unknown } | null)?.path));
  return files.map((f: unknown) => {
    const { path: p, text, baseHash, undone } = (f ?? {}) as Record<string, unknown>;
    if (typeof p !== "string" || !(readSourcePath(p) || isNotePath(p, cfg, worlds))) {
      throw new EditorRouteError(403, "PathRefused", `${JSON.stringify(p)} can't be written`);
    }
    if (seen.has(p.toLowerCase())) throw bad(`${p} is listed twice`);
    seen.add(p.toLowerCase());
    if (typeof text !== "string" && text !== null) throw bad(`${p}: text must be a string or null`);
    if (typeof baseHash !== "string" && baseHash !== null) throw bad(`${p}: baseHash is missing`);
    if (text === null && p === ATLAS_FILE) throw bad(`${p} can't be deleted`);
    return { path: p, text, baseHash, undone: undone === true };
  });
}

/**
 * Whether a file that is not there would share its place with another one, or its world's folder with
 * another world's, but for the letter case. Windows and macOS see one file there. Linux sees
 * two, and the atlas could then not be opened on the others.
 */
function nameIsTaken(contentRoot: string, rel: string): boolean {
  const abs = insideRoot(contentRoot, rel);
  if (fs.existsSync(abs)) return true;
  const inOtherLetters = (dir: string, name: string) => {
    const there = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    return !there.includes(name) && there.some((n) => n.toLowerCase() === name.toLowerCase());
  };
  return (
    inOtherLetters(contentRoot, rel.split("/")[0]) ||
    inOtherLetters(path.dirname(abs), path.basename(abs))
  );
}

export async function handleWrite(root: string, body: unknown): Promise<DevRouteReply> {
  const cfg = readEditorConfig(root);
  const { contentRoot } = cfg;
  const writes = readWrites(body, cfg);
  await keepVersionBefore(
    root,
    cfg,
    writes.map((w) => w.path),
    new Date(),
    (body as { over?: unknown }).over === true,
  );
  const notes = writes.filter((w) => !readSourcePath(w.path));
  const now = readSourceFiles(contentRoot);
  for (const n of notes) {
    const text = readNoteFile(contentRoot, n.path);
    if (text !== null) now.set(n.path, text);
  }

  const stale = writes.filter((w) => {
    const current = now.get(w.path);
    if (current === undefined && nameIsTaken(contentRoot, w.path)) return true;
    return (current === undefined ? null : hashOf(current)) !== w.baseHash;
  });
  if (stale.length > 0) {
    throw new EditorRouteError(409, "Conflict", `${stale[0].path} changed on disk`, {
      paths: stale.map((w) => w.path),
    });
  }

  checkNoteWrites(root, cfg, notes, now);
  const next = new Map([...now].filter(([p]) => readSourcePath(p)));
  for (const w of writes) {
    if (!readSourcePath(w.path)) continue;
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

  const moves = notes.flatMap((n) => {
    if (n.text !== null || !n.undone) return moveToArchive(cfg, n.path, n.text, now);
    if (now.has(n.path)) trashNote(root, n.path, now.get(n.path)!);
    return [];
  });
  const made = moves.filter((m) => m.text !== null);
  const removed = moves.filter((m) => m.text === null);
  for (const m of removed) now.set(m.path, readNoteFile(contentRoot, m.path)!);
  // The copy in the archive is there before the note goes, and goes after it is back.
  const targets = [...made, ...writes, ...removed].map((w) => ({
    path: w.path,
    text: w.text,
    abs: insideRoot(contentRoot, w.path),
  }));
  replaceFiles(targets, now);
  for (const w of targets) if (w.text === null) removeEmptyFolders(contentRoot, w.path);
  noteSaved(cfg, targets);
  return {
    status: 200,
    json: {
      files: writes.map((w) => ({ path: w.path, hash: w.text === null ? null : hashOf(w.text) })),
    },
  };
}

/**
 * Write every file, or put back what was there. Each goes beside its place
 * first and is on the disk before it takes that place, so a computer that
 * stops leaves a file as it was or as it will be, never half. `now`: the texts there are.
 */
export function replaceFiles(
  targets: readonly { path: string; abs: string; text: string | null }[],
  now: ReadonlyMap<string, string>,
): void {
  const tmpOf = (abs: string) => `${abs}.${process.pid}.tmp`;
  const temps: string[] = [];
  const replaced: (typeof targets)[number][] = [];
  try {
    for (const t of targets) {
      if (t.text === null) continue;
      fs.mkdirSync(path.dirname(t.abs), { recursive: true });
      temps.push(tmpOf(t.abs));
      fs.writeFileSync(tmpOf(t.abs), t.text, { encoding: "utf8", flush: true });
    }
    for (const t of targets) {
      if (t.text === null) fs.rmSync(t.abs, { force: true });
      else fs.renameSync(tmpOf(t.abs), t.abs);
      // Only now: a file that couldn't be replaced is as it was.
      replaced.push(t);
    }
  } catch (e) {
    const stuck: string[] = [];
    for (const t of replaced) {
      const old = now.get(t.path);
      try {
        if (old === undefined) fs.rmSync(t.abs, { force: true });
        else fs.writeFileSync(t.abs, old, "utf8");
      } catch {
        stuck.push(t.path); // The others still go back.
      }
    }
    const what =
      stuck.length === 0
        ? "Nothing was saved."
        : `This couldn't be put back as it was: ${stuck.join(", ")}.`;
    throw new EditorRouteError(500, "WriteFailed", `${what} ${diskWords(e)}`);
  } finally {
    for (const tmp of temps) fs.rmSync(tmp, { force: true });
  }
}

export const writeRoute: DevRoute = {
  method: "POST",
  path: DEV_EDITOR_V2_PATHS.write,
  takesBuildLock: true,
  body: { maxBytes: WRITE_BODY_LIMIT_BYTES },
  handle: ({ root, body }) => editorReply(() => handleWrite(root, body)),
};
