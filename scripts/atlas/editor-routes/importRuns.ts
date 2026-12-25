/**
 * Writing an import and taking it back (R-65). Every run is kept in
 * `.local-atlas/editor-imports/<id>.json` with the text of each file before
 * and after, so undo puts back exactly what was there, sync map included.
 *
 * All or nothing, both ways: a file, or a sync-map entry, that isn't as the run
 * left it stops the whole undo, and a failed write puts back what was already
 * replaced. One that is as undo would leave it is passed over: the computer may
 * have stopped halfway through the run. A picture a run copied moves into the run's folder on undo, unless
 * something else uses it by then.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { readNote } from "../../../src/atlas/content/readNote";
import { checkSourceTexts, type SourceSet } from "../../../src/atlas/content/v2SourceSet";
import { worldSyncMap, type SyncMap } from "../../../src/atlas/import/syncMap";
import { HOSTING_PUBLIC_ERROR } from "../../../src/atlas/sync/hosting";
import type { ImportRunSummary } from "../../../src/atlas/sync/importLine";
import { keepVersionBefore } from "../editor-history/versions";
import { diskWords } from "../diskWords";
import { readContentFiles } from "../readContentFiles";
import { readRepoSyncMapFile, saveWorldSyncMap } from "../syncMapFile";
import { v2SyncAllowed } from "../v2VaultPort";
import { saveVaultNames } from "../vaultNames";
import { isVaultNote, readSyncMapSignals, SyncMapUnreadableError } from "../vaultContent";
import {
  EditorRouteError,
  hashOf,
  insideRoot,
  readEditorConfig,
  readSourceFiles,
  removeEmptyFolders,
} from "./contentRoot";
import { usesOf, type ImportWrites } from "./importPlan";
import { isUsed } from "./newAddress";
import { readNoteFile } from "./notes";

export const IMPORT_LOG_DIR = ".local-atlas/editor-imports";
const KEEP_RUNS = 20;

interface ImportRun extends ImportRunSummary {
  notes: ImportWrites["notes"];
  images: { path: string; hash: string }[];
  syncMap: ImportWrites["syncMap"];
}

const logDir = (root: string) => path.join(root, ...IMPORT_LOG_DIR.split("/"));
const runFile = (root: string, id: string) => path.join(logDir(root), `${id}.json`);

const summaryOf = ({ id, at, world, kind, count, undone }: ImportRun): ImportRunSummary => ({
  id,
  at,
  world,
  kind,
  count,
  undone,
});

/** Newest first. */
function runIds(root: string): string[] {
  const dir = logDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d+-[0-9a-f]+\.json$/.test(f))
    .map((f) => f.slice(0, -".json".length))
    .sort((a, b) => Number(b.split("-")[0]) - Number(a.split("-")[0]));
}

function readRun(root: string, id: string): ImportRun {
  const gone = new EditorRouteError(409, "NoRun", "That import can't be undone any more.");
  if (!/^\d+-[0-9a-f]+$/.test(id)) throw gone;
  try {
    return JSON.parse(fs.readFileSync(runFile(root, id), "utf8")) as ImportRun;
  } catch {
    throw gone;
  }
}

function saveRun(root: string, run: ImportRun): void {
  fs.mkdirSync(logDir(root), { recursive: true });
  const tmp = `${runFile(root, run.id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(run), { encoding: "utf8", flush: true });
  fs.renameSync(tmp, runFile(root, run.id));
}

/** The runs that took the vault's notes out and can still be undone: none of their notes is here again. */
export function removedRuns(root: string): ImportRunSummary[] {
  const { contentRoot } = readEditorConfig(root);
  return runIds(root).flatMap((id) => {
    try {
      const run = readRun(root, id);
      if (run.kind !== "removal" || run.undone) return [];
      const isBack = run.notes.some((n) => fs.existsSync(insideRoot(contentRoot, n.path)));
      return isBack ? [] : [summaryOf(run)];
    } catch {
      return []; // Damaged: it can't be undone.
    }
  });
}

/** The newest run that is still in place. */
export function lastRun(root: string): ImportRunSummary | null {
  for (const id of runIds(root)) {
    try {
      const run = readRun(root, id);
      if (!run.undone) return summaryOf(run);
    } catch {
      // A damaged record can't be undone: look further back.
    }
  }
  return null;
}

export async function applyImport(
  root: string,
  writes: Pick<ImportWrites, "notes" | "syncMap" | "vaultNames" | "why" | "vaultChoices"> & {
    images: ReadonlyMap<string, Buffer>;
    picked: readonly unknown[];
  },
  about: Pick<ImportRunSummary, "world" | "kind">,
): Promise<ImportRunSummary> {
  const now = new Date();
  const run: ImportRun = {
    id: `${now.getTime()}-${randomBytes(4).toString("hex")}`,
    at: now.toISOString(),
    ...about,
    count: writes.picked.length,
    undone: false,
    notes: writes.notes,
    images: [...writes.images].map(([p, bytes]) => ({ path: p, hash: hashOf(bytes) })),
    syncMap: writes.syncMap,
  };
  // Before any note: a synced note may link to one of these names. Undo keeps them.
  if (writes.vaultNames) {
    const { why, vaultChoices: choices } = writes;
    saveVaultNames(root, about.world, writes.vaultNames, { why, choices });
  }
  // The way back first: nothing is written that couldn't be undone.
  saveRun(root, run);
  try {
    await apply(root, run, "redo", writes.images);
  } catch (e) {
    fs.rmSync(runFile(root, run.id), { force: true });
    throw e;
  }
  // Notes taken out of a public atlas can only come back once it is private, however long that takes.
  const waiting = new Set(removedRuns(root).map((r) => r.id));
  for (const id of runIds(root).slice(KEEP_RUNS)) {
    if (waiting.has(id)) continue;
    fs.rmSync(runFile(root, id), { force: true });
    fs.rmSync(path.join(logDir(root), id), { recursive: true, force: true });
  }
  return summaryOf(run);
}

export async function undoImport(
  root: string,
  id: string,
  undo: boolean,
): Promise<ImportRunSummary> {
  const run = readRun(root, id);
  if (run.undone === undo) return summaryOf(run);
  await apply(root, run, undo ? "undo" : "redo");
  const next = { ...run, undone: undo };
  saveRun(root, next);
  return summaryOf(next);
}

async function apply(
  root: string,
  run: ImportRun,
  way: "undo" | "redo",
  fresh?: ReadonlyMap<string, Buffer>,
): Promise<void> {
  const cfg = readEditorConfig(root);
  await keepVersionBefore(root, cfg);
  const { contentRoot } = cfg;
  const undo = way === "undo";
  const changed = (what: string) =>
    new EditorRouteError(
      409,
      "Changed",
      fresh
        ? `Nothing was saved: ${what} changed. Check again.`
        : `Can't ${way} this import: ${what} changed since. Nothing was touched.`,
    );

  const all = run.notes.map((n) => ({
    path: n.path,
    abs: insideRoot(contentRoot, n.path),
    from: undo ? n.after : n.before,
    to: undo ? n.before : n.after,
  }));
  const notes = all.filter((n) => {
    // Refuses a file that isn't UTF-8: as text it couldn't be put back.
    const now = readNoteFile(contentRoot, n.path);
    if (now === n.from) return true;
    if (fresh || now !== n.to) throw changed(n.path);
    return false;
  });
  const map = worldSyncMap(await readRepoSyncMapFile(root), run.world);
  const nextMap: SyncMap = { ...map };
  for (const [key, { before, after }] of Object.entries(run.syncMap)) {
    const [from, to] = undo ? [after, before] : [before, after];
    const now = JSON.stringify(map[key] ?? null);
    if (now !== JSON.stringify(from) && (fresh || now !== JSON.stringify(to))) {
      throw changed("what Sync remembers about a note");
    }
    if (to === null) delete nextMap[key];
    else nextMap[key] = to;
  }
  refuseVaultText(root, notes);
  if (undo) refuseNotesInUse(contentRoot, run);
  if (!fresh) refuseIdsInUse(contentRoot, all, way);

  const images = undo
    ? unusedImages(contentRoot, run)
    : run.images.filter((i) => !fs.existsSync(insideRoot(contentRoot, i.path)));
  const kept = (rel: string) => path.join(logDir(root), run.id, path.posix.basename(rel));

  const done: (() => void)[] = [];
  const temps: string[] = [];
  try {
    for (const i of images) {
      const abs = insideRoot(contentRoot, i.path);
      if (undo) {
        fs.mkdirSync(path.dirname(kept(i.path)), { recursive: true });
        fs.copyFileSync(abs, kept(i.path));
        done.push(() => fs.copyFileSync(kept(i.path), abs));
        fs.rmSync(abs);
      } else {
        const bytes = fresh?.get(i.path) ?? fs.readFileSync(kept(i.path));
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        done.push(() => fs.rmSync(abs, { force: true }));
        fs.writeFileSync(abs, bytes, { flag: "wx" });
      }
    }
    for (const n of notes) {
      if (n.to === null) continue;
      fs.mkdirSync(path.dirname(n.abs), { recursive: true });
      temps.push(`${n.abs}.${process.pid}.tmp`);
      fs.writeFileSync(`${n.abs}.${process.pid}.tmp`, n.to, { encoding: "utf8", flush: true });
    }
    for (const n of notes) {
      if (n.to === null) fs.rmSync(n.abs, { force: true });
      else fs.renameSync(`${n.abs}.${process.pid}.tmp`, n.abs);
      // Only now: a file that couldn't be replaced can't be written back either.
      done.push(() => {
        if (n.from === null) fs.rmSync(n.abs, { force: true });
        else fs.writeFileSync(n.abs, n.from, "utf8");
      });
    }
    if (Object.keys(run.syncMap).length > 0) await saveWorldSyncMap(root, run.world, nextMap);
  } catch (e) {
    let stuck = 0;
    for (const back of done.reverse()) {
      try {
        back();
      } catch {
        stuck++; // The others still go back.
      }
    }
    const what = stuck === 0 ? "Nothing was saved" : `${stuck} files couldn't be put back`;
    throw new EditorRouteError(500, "WriteFailed", `${what}. ${diskWords(e)}`);
  } finally {
    for (const tmp of temps) fs.rmSync(tmp, { force: true });
  }
  for (const n of notes) if (n.to === null) removeEmptyFolders(contentRoot, n.path);
}

/** R-01: while the repo is public, no text from a vault is written, by a paste or an undo either. */
function refuseVaultText(root: string, notes: { path: string; to: string | null }[]): void {
  if (v2SyncAllowed(root)) return;
  const refused = (why: string) => new EditorRouteError(403, HOSTING_PUBLIC_ERROR, why);
  let signals: ReturnType<typeof readSyncMapSignals>;
  try {
    signals = readSyncMapSignals(root);
  } catch (e) {
    if (!(e instanceof SyncMapUnreadableError)) throw e;
    throw refused(`Nothing was saved: this computer's list of synced notes can't be read.`);
  }
  const hit = notes.find((n) => n.to !== null && isVaultNote(n.to, n.path, signals));
  if (hit) {
    throw refused(
      `Nothing was saved: ${hit.path} came from your vault, and this atlas's files are public.`,
    );
  }
}

function readSet(contentRoot: string, way: "undo" | "redo"): SourceSet {
  const checked = checkSourceTexts(readSourceFiles(contentRoot));
  if (checked.ok) return checked.set;
  throw new EditorRouteError(409, "BadAtlas", `Can't ${way}: an atlas file has a mistake in it.`);
}

/**
 * A note that gets its other id back would leave behind what was set for the one it has now: a pin
 * with nothing to show, or a "DM only" that no longer hides it.
 */
function refuseIdsInUse(
  contentRoot: string,
  notes: readonly { path: string; from: string | null; to: string | null }[],
  way: "undo" | "redo",
): void {
  const changed = notes.flatMap(({ path: p, from, to }) => {
    if (from === null || to === null) return [];
    const now = readNote(from, p);
    return now.id === readNote(to, p).id ? [] : [now];
  });
  if (changed.length === 0) return;
  const set = readSet(contentRoot, way);
  const own = new Map(notes.map((n) => [n.path, n.to]));
  const after = readContentFiles(contentRoot, contentRoot).flatMap(({ contentPath, raw }) => {
    const text = own.has(contentPath) ? own.get(contentPath)! : raw;
    return text === null ? [] : [readNote(text, contentPath)];
  });
  const used = changed.find((n) => isUsed(n.id, { notes: after, set }));
  if (used) {
    throw new EditorRouteError(
      409,
      "InUse",
      `Can't ${way} this import: it would give "${used.title}" another web address, and your maps, a tie or a setting use the one it has now. Take those away first.`,
    );
  }
}

/** Taking a note back that has a place on a map would leave its pin with nothing to show. */
function refuseNotesInUse(contentRoot: string, run: ImportRun): void {
  const removed = run.notes.filter((n) => n.before === null && n.after !== null);
  if (removed.length === 0) return;
  const world = readSet(contentRoot, "undo").worlds.get(run.world);
  if (!world) throw new EditorRouteError(409, "BadAtlas", "Can't undo: its world is gone.");
  // A note a run archived isn't on the map under its archive path.
  const archived = new Set(run.notes.flatMap((n) => (n.after === null ? [n.before] : [])));
  for (const n of removed) {
    if (archived.has(n.after)) continue;
    const note = readNote(n.after!, n.path);
    if (usesOf(world, note.id) > 0) {
      throw new EditorRouteError(
        409,
        "InUse",
        `Can't undo this import: "${note.title}" is on a map now. Take it off the map first.`,
      );
    }
  }
}

/** The run's pictures that are as it left them and that nothing else names. */
function unusedImages(contentRoot: string, run: ImportRun): ImportRun["images"] {
  if (run.images.length === 0) return [];
  const own = new Map(run.notes.map((n) => [n.path, n.before]));
  const texts = [
    ...readSourceFiles(contentRoot).values(),
    ...readContentFiles(contentRoot, contentRoot).map((f) =>
      own.has(f.contentPath) ? (own.get(f.contentPath) ?? "") : f.raw,
    ),
  ];
  return run.images.filter((i) => {
    const abs = insideRoot(contentRoot, i.path);
    const name = path.posix.basename(i.path);
    return (
      fs.existsSync(abs) &&
      hashOf(fs.readFileSync(abs)) === i.hash &&
      !texts.some((t) => t.includes(name))
    );
  });
}
