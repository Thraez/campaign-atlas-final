/**
 * Notes for the new editor (R-63): the list, one note's text, a world's
 * pictures, and what `write.ts` needs to save notes beside the YAML files.
 *
 * A note is `<world>/<folder>/<id>.md`. The routes touch only notes the build
 * reads, never one that Sync brought from the vault, and refuse a text the
 * build would refuse. A deleted note moves to `<world>/archive/`, which the
 * build doesn't read; undoing that takes the copy out again.
 */
import fs from "node:fs";
import path from "node:path";
import { noteEntry, noteProblem, readNotePath } from "../../../src/atlas/content/noteSource";
import { readNote } from "../../../src/atlas/content/readNote";
import { contentFilter } from "../../../src/atlas/content/scanContentFolder";
import { isSafeWorldId, readMapImagePath, worldFile } from "../../../src/atlas/content/v2SourceSet";
import { hasVaultSourceMarker } from "../../../src/atlas/import/vaultSourceMarker";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { readContentFiles } from "../readContentFiles";
import { isVaultNote, readSyncMapSignals, SyncMapUnreadableError } from "../vaultContent";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  nameIsTaken,
  readEditorConfig,
  type EditorConfig,
} from "./contentRoot";

/** Whether the editor may read and write a note at `rel`: in a world, and read by the build. */
export function isNotePath(
  rel: string,
  cfg: EditorConfig,
  alsoWritten: ReadonlySet<unknown> = new Set(),
): boolean {
  const at = readNotePath(rel);
  if (!at || !contentFilter(cfg)(rel)) return false;
  const world = worldFile(at.world);
  return alsoWritten.has(world) || fs.existsSync(path.join(cfg.contentRoot, world));
}

/** A note's text, or null when there is no such file. */
export function readNoteFile(contentRoot: string, rel: string): string | null {
  const abs = insideRoot(contentRoot, rel);
  if (!fs.existsSync(abs)) return null;
  const bytes = fs.readFileSync(abs);
  const text = bytes.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(bytes)) {
    throw new EditorRouteError(
      422,
      "NotText",
      `${rel} isn't saved as UTF-8 text. Save it as UTF-8 in another program first.`,
      { paths: [rel] },
    );
  }
  return text;
}

/** Sync's own record of what it brought in. Unreadable, it stops a write of `notes`. */
function syncSignals(root: string, notes?: readonly { path: string }[]) {
  try {
    return readSyncMapSignals(root);
  } catch (e) {
    if (!(e instanceof SyncMapUnreadableError)) throw e;
    if (notes) {
      throw new EditorRouteError(422, "SyncMapUnreadable", e.message, {
        paths: notes.map((n) => n.path),
      });
    }
    return { ids: new Set<string>(), hashes: new Set<string>() };
  }
}

function readIndex(cfg: EditorConfig) {
  const reads = contentFilter(cfg);
  return readContentFiles(cfg.contentRoot, cfg.contentRoot)
    .filter((f) => reads(f.contentPath))
    .map((f) => ({ ...f, note: readNote(f.raw, f.relPath) }));
}

/** Refuse a note that can't be saved. `now` holds the texts on disk. Nothing is written yet. */
export function checkNoteWrites(
  root: string,
  cfg: EditorConfig,
  writes: readonly { path: string; text: string | null }[],
  now: ReadonlyMap<string, string>,
): void {
  if (writes.length === 0) return;
  const refuse = (rel: string, code: string, why: string) =>
    new EditorRouteError(422, code, why, { paths: [rel] });
  const signals = syncSignals(root, writes);
  const written = new Set(writes.map((w) => w.path));
  const ids = new Map<string, string>();
  for (const { contentPath, note } of readIndex(cfg)) {
    if (!written.has(contentPath)) ids.set(note.id, contentPath);
  }
  for (const w of writes) {
    const old = now.get(w.path);
    if ([old, w.text].some((t) => typeof t === "string" && isVaultNote(t, w.path, signals))) {
      throw refuse(w.path, "Synced", `${w.path} comes from your vault. Change it in Obsidian.`);
    }
    if (w.text === null) continue;
    const problem = noteProblem(w.text, w.path);
    if (problem) throw refuse(w.path, "InvalidNote", problem);
    const note = readNote(w.text, w.path);
    const twin = ids.get(note.id);
    if (twin)
      throw refuse(w.path, "DuplicateId", `Another note has the id "${note.id}" (${twin}).`);
    ids.set(note.id, w.path);
    if (!note.isSecret) checkPictures(cfg, w.path, w.text, old, refuse);
  }
}

/** A note players see may only show pictures that are there; the build fails on the rest. */
function checkPictures(
  cfg: EditorConfig,
  rel: string,
  text: string,
  old: string | undefined,
  refuse: (rel: string, code: string, why: string) => EditorRouteError,
): void {
  const pictures = (raw: string) => noteEntry(readNote(raw, rel), rel, false).pictures;
  const had = new Set(old === undefined ? [] : pictures(old));
  const world = rel.slice(0, rel.indexOf("/"));
  for (const p of pictures(text)) {
    const inside = p.startsWith("images/") && !p.split("/").includes("..");
    if (had.has(p) || (inside && fs.existsSync(path.join(cfg.contentRoot, world, "_atlas", p))))
      continue;
    throw refuse(rel, "NoPicture", `The picture ${p} isn't in this world's pictures.`);
  }
}

/** The other half of deleting a note, or of undoing that: its copy in `archive/`. */
export function moveToArchive(
  cfg: EditorConfig,
  rel: string,
  text: string | null,
  now: ReadonlyMap<string, string>,
): { path: string; text: string | null }[] {
  const { contentRoot } = cfg;
  const old = now.get(rel);
  const dir = `${rel.slice(0, rel.indexOf("/"))}/archive`;
  const stem = path.posix.basename(rel, ".md");
  const copy = (n: number) => `${dir}/${stem}${n === 1 ? "" : `-${n}`}.md`;
  if (text === null && old !== undefined) {
    let n = 1;
    while (nameIsTaken(contentRoot, copy(n))) n++;
    if (contentFilter(cfg)(copy(n))) {
      throw new EditorRouteError(
        422,
        "NoArchive",
        "atlas.next.config.json must exclude **/archive/** before a note can be deleted",
        { paths: [rel] },
      );
    }
    return [{ path: copy(n), text: old }];
  }
  if (text === null || old !== undefined) return [];
  for (let n = 1; nameIsTaken(contentRoot, copy(n)); n++) {
    // Taken by a copy in other letters: not this one's.
    if (!fs.existsSync(insideRoot(contentRoot, copy(n)))) continue;
    if (fs.readFileSync(insideRoot(contentRoot, copy(n)), "utf8") === text) {
      return [{ path: copy(n), text: null }];
    }
  }
  return [];
}

export const notesRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.notes,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      const signals = syncSignals(root);
      const notes = readIndex(readEditorConfig(root)).map(({ contentPath, raw, note }) => ({
        ...noteEntry(
          note,
          contentPath,
          hasVaultSourceMarker(note.atlas) || signals.ids.has(note.id),
        ),
        hash: hashOf(raw),
      }));
      notes.sort((a, b) => a.title.localeCompare(b.title));
      return { status: 200, json: { notes } };
    }),
};

export const noteRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.note,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => {
      const cfg = readEditorConfig(root);
      const rel = url.searchParams.get("path") ?? "";
      if (!isNotePath(rel, cfg)) {
        throw new EditorRouteError(403, "PathRefused", "that isn't a note of the atlas");
      }
      const text = readNoteFile(cfg.contentRoot, rel);
      if (text === null) throw new EditorRouteError(404, "NotFound", `${rel} is gone`);
      return { status: 200, json: { path: rel, text, hash: hashOf(text) } };
    }),
};

export const imagesRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.images,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => {
      const { contentRoot } = readEditorConfig(root);
      const world = url.searchParams.get("world") ?? "";
      if (!isSafeWorldId(world)) throw new EditorRouteError(403, "PathRefused", "unknown world");
      const dir = `${world}/_atlas/images`;
      const abs = insideRoot(contentRoot, dir);
      const names = fs.existsSync(abs) ? fs.readdirSync(abs).sort() : [];
      return {
        status: 200,
        json: {
          images: names.filter((f) => readMapImagePath(`${dir}/${f}`)).map((f) => `images/${f}`),
        },
      };
    }),
};
