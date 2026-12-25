/**
 * Earlier versions of the atlas, for the editor's "Earlier versions" panel.
 *
 * A version is every source file and every note as it was, and the hash of
 * each map picture (the pictures themselves aren't copied: a deleted map's is
 * in the editor's trash for a while). One is kept before a save or an import
 * changes files, when the last one is 10 minutes old, and always when a save
 * replaces a text that another program wrote.
 *
 * Older ones go (`thin.ts`). What goes leaves a part behind: the files whose
 * text no version has any more, as long as it is one of the last few texts of
 * a file. So a file can go back a few steps however long ago those were. The
 * saved copies the editor kept before (R-73) are parts too.
 *
 * Kept in `.atlas-backups/editor-history/<content folder>/`, which git ignores
 * and no build reads (the texts hold DM secrets):
 *   versions/<time>.json   path -> hash, for the texts and for the pictures
 *   parts/<time>.json      the same, for some of the files
 *   texts/<hash>.gz        each text once, however many versions have it
 *   pictures.json          picture hashes already worked out, by size and time
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { readNote } from "../../../src/atlas/content/readNote";
import { readNotePath } from "../../../src/atlas/content/noteSource";
import { contentFilter } from "../../../src/atlas/content/scanContentFolder";
import type { AtlasFileV2 } from "../../../src/atlas/content/schemaV2";
import {
  ATLAS_FILE,
  parseSourceText,
  readMapImagePath,
  readSourcePath,
} from "../../../src/atlas/content/v2SourceSet";
import {
  EditorRouteError,
  hashOf,
  readSourceFiles,
  topFolders,
  type EditorConfig,
} from "../editor-routes/contentRoot";
import { TRASH_DIR } from "../editor-routes/image";
import { readContentFiles } from "../readContentFiles";
import { isVaultNote, readSyncMapSignals, SyncMapUnreadableError } from "../vaultContent";
import { HISTORY_DIR, historyDirOf } from "./place";
import { timesToDrop } from "./thin";

export { HISTORY_DIR };
export const VERSION_EVERY_MS = 10 * 60 * 1000;
/** How many different texts of a file always stay, the one it has now included. */
export const TEXTS_KEPT = 7;
/** Where R-73 kept its copies: `<content folder>/<file>/<time>.txt`. */
export const OLD_COPIES_DIR = ".local-atlas/saved-copies";

interface Version {
  /** ISO time. */
  at: string;
  /** Path -> hash of its text. */
  files: Record<string, string>;
  /** Notes that aren't UTF-8: nothing is said about them, then or later. */
  unreadable: string[];
  /** Map picture -> hash. */
  pictures: Record<string, string>;
  /** Only in a part: the campaigns there were then. */
  campaigns?: string[];
  /** Only in a part: what the DM gave up with Reload. It was never saved. */
  unsaved?: true;
  /** Kept because two texts of these files met: the DM took one, and this is the other. */
  conflict?: string[];
}

export interface VersionSummary {
  id: string;
  at: string;
  /** How many files aren't as they are now. */
  differs: number;
  /** It holds some of the files only. */
  part: boolean;
  /** Kept when the DM chose between two texts: the names of what they were of. */
  conflict?: string[];
}

export interface VersionFile {
  path: string;
  /** Its text then; null when it didn't exist. */
  text: string | null;
  /** Whether it exists now. */
  there: boolean;
  /** Came from the vault, then or now: the editor can't write it. */
  synced: boolean;
}

export interface VersionDetail {
  id: string;
  at: string;
  /** Set when it holds some of the files only: the campaigns there were then. */
  campaigns?: string[];
  /** Notes that couldn't be read then, so what they were isn't known. */
  unreadable?: string[];
  /** The files that aren't as they are now. */
  files: VersionFile[];
  /** Every picture there is now. */
  here: string[];
  /** The version's map pictures that are gone now, and can come back. */
  inTrash: { path: string; hash: string }[];
}

type Texts = { texts: Map<string, string>; unreadable: string[] };

const historyDir = (root: string, cfg: EditorConfig) => historyDirOf(root, cfg.contentRoot);

const versionsDir = (dir: string) => path.join(dir, "versions");
const partsDir = (dir: string) => path.join(dir, "parts");
const PART = "part-";
const isPart = (id: string) => id.startsWith(PART);
const versionFile = (dir: string, id: string) =>
  isPart(id)
    ? path.join(partsDir(dir), `${id.slice(PART.length)}.json`)
    : path.join(versionsDir(dir), `${id}.json`);
const textFile = (dir: string, hash: string) =>
  path.join(dir, "texts", `${hash.slice("sha256:".length)}.gz`);
const idOf = (at: string) => at.replace(/[:.]/g, "-");
const ID = /^(?:part-)?\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/;

function writeWhole(file: string, data: string | Buffer): void {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { flush: true });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** The source files and the notes the editor lists, as they are on disk. */
function readTexts(cfg: EditorConfig): Texts {
  const texts = readSourceFiles(cfg.contentRoot);
  const unreadable: string[] = [];
  const reads = contentFilter(cfg);
  for (const { contentPath, raw } of readContentFiles(cfg.contentRoot, cfg.contentRoot)) {
    if (!readNotePath(contentPath) || !reads(contentPath)) continue;
    const asRead = () => fs.readFileSync(path.join(cfg.contentRoot, contentPath));
    if (raw.includes("\uFFFD") && !Buffer.from(raw, "utf8").equals(asRead())) {
      unreadable.push(contentPath);
    } else texts.set(contentPath, raw);
  }
  return { texts, unreadable };
}

/** Every file in the worlds' picture folders, with paths from the content root. */
function pictureFiles(contentRoot: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = path.join(contentRoot, rel);
    if (!fs.existsSync(abs)) return;
    for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
      if (d.isDirectory()) walk(`${rel}/${d.name}`);
      else if (d.isFile() && !d.name.startsWith(".")) out.push(`${rel}/${d.name}`);
    }
  };
  for (const world of topFolders(contentRoot)) walk(`${world}/_atlas/images`);
  return out;
}

async function hashFile(abs: string): Promise<string> {
  const sum = createHash("sha256");
  for await (const part of fs.createReadStream(abs)) sum.update(part as Buffer);
  return `sha256:${sum.digest("hex")}`;
}

/** The hash of each map picture. One that hasn't changed since last time isn't read again. */
async function hashPictures(dir: string, contentRoot: string): Promise<Record<string, string>> {
  type Known = Record<string, { size: number; time: number; hash: string }>;
  const file = path.join(dir, "pictures.json");
  let known: Known = {};
  try {
    known = JSON.parse(fs.readFileSync(file, "utf8")) as Known;
  } catch {
    // The first time, or damaged: work them all out.
  }
  const next: Known = {};
  for (const rel of pictureFiles(contentRoot).filter((p) => readMapImagePath(p))) {
    try {
      const abs = path.join(contentRoot, rel);
      const { size, mtimeMs: time } = fs.statSync(abs);
      const old = Object.hasOwn(known, rel) ? known[rel] : undefined;
      const hash = old?.size === size && old.time === time ? old.hash : await hashFile(abs);
      next[rel] = { size, time, hash };
    } catch {
      // Open in another program, or just gone: the texts matter more.
    }
  }
  writeWhole(file, JSON.stringify(next));
  return Object.fromEntries(Object.entries(next).map(([p, k]) => [p, k.hash]));
}

const idsIn = (dir: string): string[] =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .flatMap((f) => (f.endsWith(".json") && ID.test(f.slice(0, -5)) ? [f.slice(0, -5)] : []))
    : [];

/** The whole versions, newest first. */
const versionIds = (dir: string): string[] => idsIn(versionsDir(dir)).sort().reverse();
const partIds = (dir: string): string[] => idsIn(partsDir(dir)).map((id) => PART + id);

const timeOf = (id: string) =>
  new Date(id.replace(PART, "").replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));

/** Newest first; at the same moment a whole version comes before a part. */
const allIds = (dir: string): string[] =>
  [...versionIds(dir), ...partIds(dir)].sort((a, b) => timeOf(b).getTime() - timeOf(a).getTime());

function readVersion(dir: string, id: string): Version {
  return JSON.parse(fs.readFileSync(versionFile(dir, id), "utf8")) as Version;
}

function keepText(dir: string, text: string): string {
  const hash = hashOf(text);
  if (!fs.existsSync(textFile(dir, hash))) writeWhole(textFile(dir, hash), gzipSync(text));
  return hash;
}

/** Keep the atlas as it is on disk now. */
export async function keepVersion(
  root: string,
  cfg: EditorConfig,
  now = new Date(),
  conflict: readonly string[] = [],
) {
  const dir = historyDir(root, cfg);
  fs.mkdirSync(versionsDir(dir), { recursive: true });
  fs.mkdirSync(path.join(dir, "texts"), { recursive: true });
  takeInOldCopies(root, cfg);
  const { texts, unreadable } = readTexts(cfg);
  const pictures = await hashPictures(dir, cfg.contentRoot);
  const files: Version["files"] = {};
  for (const [p, text] of texts) files[p] = keepText(dir, text);
  const met = conflict.length > 0 && { conflict: [...conflict] };
  const version: Version = { at: now.toISOString(), files, unreadable, pictures, ...met };
  // Last, so a version never names a text that isn't there.
  writeWhole(versionFile(dir, idOf(version.at)), JSON.stringify(version));
  thin(dir, now);
}

function thin(dir: string, now: Date): void {
  const drop = new Set(
    timesToDrop(versionIds(dir).map(timeOf), now).map((t) => idOf(t.toISOString())),
  );
  if (drop.size === 0) return;
  let kept: Map<string, Version>;
  try {
    kept = new Map(allIds(dir).map((id) => [id, readVersion(dir, id)]));
  } catch {
    return; // One can't be read, so what the others are needed for isn't known.
  }
  // A version and a part of one moment: an earlier run stopped half way. They
  // go on as one, or the part would go as if the version still had its texts.
  for (const id of drop) {
    const [v, part] = [kept.get(id)!, kept.get(PART + id)];
    if (!part) continue;
    const { unsaved } = part;
    kept.set(id, { ...v, files: { ...part.files, ...v.files }, ...(unsaved && { unsaved }) });
    kept.delete(PART + id);
  }
  const [newest] = versionIds(dir);
  const there = kept.get(newest)!.files;
  const key = (p: string, hash: string) => `${hash} ${p}`;
  const whole = new Set<string>();
  for (const [id, v] of kept) {
    if (isPart(id) || drop.has(id)) continue;
    for (const [p, hash] of Object.entries(v.files)) whole.add(key(p, hash));
  }
  const last = new Map<string, Set<string>>();
  /** Whether only this one still has one of the last texts of a file that is there. */
  const needed = ([p, hash]: [string, string]) => {
    const texts = last.get(p) ?? new Set();
    last.set(p, texts);
    if (texts.has(hash) || texts.size >= TEXTS_KEPT) return false;
    texts.add(hash);
    return !whole.has(key(p, hash));
  };
  // The parts are all there before a version goes.
  for (const [id, v] of kept) {
    const files = Object.entries(v.files);
    const mine = files.filter((f) =>
      Object.hasOwn(there, f[0]) ? needed(f) : isPart(id) && !whole.has(key(...f)),
    );
    if (!isPart(id) && !drop.has(id)) continue;
    if (mine.length > 0 && (!isPart(id) || mine.length < files.length)) {
      writePart(dir, { ...v, campaigns: v.campaigns ?? campaignsIn(dir, v) }, mine);
    }
    if (mine.length === 0)
      fs.rmSync(versionFile(dir, isPart(id) ? id : PART + id), { force: true });
    if (!isPart(id)) fs.rmSync(versionFile(dir, id), { force: true });
  }
  const used = new Set(
    allIds(dir).flatMap((id) =>
      Object.values(readVersion(dir, id).files).map((hash) => textFile(dir, hash)),
    ),
  );
  for (const f of fs.readdirSync(path.join(dir, "texts"))) {
    const abs = path.join(dir, "texts", f);
    if (!used.has(abs)) fs.rmSync(abs, { force: true });
  }
}

/** Keep these files of `v`, with what is kept of that moment already. */
function writePart(dir: string, v: Version, files: [string, string][]): void {
  fs.mkdirSync(partsDir(dir), { recursive: true });
  const part: Version = { ...v, files: Object.fromEntries(files), unreadable: [] };
  writeWhole(versionFile(dir, PART + idOf(v.at)), JSON.stringify(part));
}

const campaignsOf = (atlasText: string): string[] =>
  (parseSourceText(ATLAS_FILE, atlasText) as AtlasFileV2 | null)?.campaigns ?? [];

/** The campaigns of a whole version. None when that can't be read: then nothing it shows is open. */
function campaignsIn(dir: string, v: Version): string[] {
  try {
    return campaignsOf(readText(dir, v.files[ATLAS_FILE]));
  } catch {
    return [];
  }
}

/**
 * Make the saved copies of R-73 parts, once. The files one save replaced have
 * one time, so they are one part. The old folder goes only when every copy in
 * it is kept here; when anything fails it stays, and the next time tries again.
 */
function takeInOldCopies(root: string, cfg: EditorConfig): void {
  const top = path.join(root, ...OLD_COPIES_DIR.split("/"), path.basename(cfg.contentRoot));
  if (!fs.existsSync(top)) return;
  try {
    const dir = historyDir(root, cfg);
    fs.mkdirSync(path.join(dir, "texts"), { recursive: true });
    const byTime = new Map<string, [string, string][]>();
    /** `atlas.yaml` as it was at some moment, oldest first. */
    const atlases: { time: number; campaigns: string[] }[] = [];
    for (const d of fs.readdirSync(top, { recursive: true, withFileTypes: true })) {
      if (!d.isFile()) continue;
      const rel = path.relative(top, d.parentPath).split(path.sep).join("/");
      const id = d.name.replace(/\.txt$/, "");
      if (id === d.name || isPart(id) || !ID.test(id)) throw new Error(`${d.name} isn't a copy`);
      const text = fs.readFileSync(path.join(d.parentPath, d.name), "utf8");
      byTime.set(id, [...(byTime.get(id) ?? []), [rel, keepText(dir, text)]]);
      if (rel === ATLAS_FILE) {
        atlases.push({ time: timeOf(id).getTime(), campaigns: campaignsOf(text) });
      }
    }
    for (const id of versionIds(dir)) {
      const campaigns = campaignsIn(dir, readVersion(dir, id));
      atlases.push({ time: timeOf(id).getTime(), campaigns });
    }
    const nowAtlas = fs.readFileSync(path.join(cfg.contentRoot, ATLAS_FILE), "utf8");
    atlases.push({ time: Infinity, campaigns: campaignsOf(nowAtlas) });
    atlases.sort((a, b) => a.time - b.time);
    for (const [id, files] of byTime) {
      const time = timeOf(id).getTime();
      // Surely there then: on both sides of that moment.
      const after = atlases.find((a) => a.time >= time)!.campaigns;
      const before = atlases.filter((a) => a.time < time).at(-1)?.campaigns ?? after;
      const campaigns = after.filter((c) => before.includes(c));
      const at = timeOf(id).toISOString();
      const old = fs.existsSync(versionFile(dir, PART + id)) && readVersion(dir, PART + id);
      const all = [...Object.entries(old ? old.files : {}), ...files];
      writePart(dir, { at, files: {}, unreadable: [], pictures: {}, campaigns }, all);
    }
    fs.rmSync(top, { recursive: true, force: true });
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.warn(`[atlas] The older saved copies in ${top} couldn't be taken over yet. ${why}`);
  }
}

/** What this server last wrote to a file, by absolute path. */
const written = new Map<string, string>();

/** Told by each save, so a text from another program is known by the next one. */
export function noteSaved(
  cfg: EditorConfig,
  files: readonly { path: string; text: string | null }[],
): void {
  for (const f of files) {
    const abs = path.join(cfg.contentRoot, f.path);
    if (f.text === null) written.delete(abs);
    else written.set(abs, hashOf(f.text));
  }
}

/** Whether a file's text is another program's and not in the last version. */
function fromElsewhere(cfg: EditorConfig, rel: string, last: Version): boolean {
  const abs = path.join(cfg.contentRoot, rel);
  if (!fs.existsSync(abs) || last.unreadable.includes(rel)) return false;
  const hash = hashOf(fs.readFileSync(abs, "utf8"));
  const had = Object.hasOwn(last.files, rel) ? last.files[rel] : undefined;
  return written.get(abs) !== hash && had !== hash;
}

/**
 * Called before files change. Never throws: a version that can't be kept must
 * not stop the save. `paths`: the files a save is about to replace. `always`:
 * the DM writes over what someone else, or another window, put there.
 */
export async function keepVersionBefore(
  root: string,
  cfg: EditorConfig,
  paths: readonly string[] = [],
  now = new Date(),
  always = false,
): Promise<void> {
  try {
    const dir = historyDir(root, cfg);
    const recent = versionIds(dir).find((id) => {
      const age = now.getTime() - timeOf(id).getTime();
      return age >= 0 && age < VERSION_EVERY_MS;
    });
    if (recent && !always) {
      const last = readVersion(dir, recent);
      if (!paths.some((p) => fromElsewhere(cfg, p, last))) return;
    }
    await keepVersion(root, cfg, now, always ? paths : []);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.warn(`[atlas] Couldn't keep an earlier version. The save goes on. ${why}`);
  }
}

/**
 * Keep texts the DM had unsaved and gave up for what is on disk, as a part of
 * their own: "Earlier versions" lists it. Only for files the editor writes.
 */
export function keepAside(
  root: string,
  cfg: EditorConfig,
  texts: ReadonlyMap<string, string>,
  now = new Date(),
): void {
  const dir = historyDir(root, cfg);
  fs.mkdirSync(path.join(dir, "texts"), { recursive: true });
  let at = now;
  while (
    fs.existsSync(versionFile(dir, idOf(at.toISOString()))) ||
    fs.existsSync(versionFile(dir, PART + idOf(at.toISOString())))
  ) {
    at = new Date(at.getTime() + 1);
  }
  const files = [...texts].map(([p, text]): [string, string] => [p, keepText(dir, text)]);
  const atlas = texts.get(ATLAS_FILE) ?? readSourceFiles(cfg.contentRoot).get(ATLAS_FILE);
  let campaigns: string[] = [];
  try {
    campaigns = campaignsOf(atlas ?? "");
  } catch {
    // Then nothing it shows is open.
  }
  const empty = { files: {}, unreadable: [], pictures: {} };
  const conflict = [...texts.keys()];
  writePart(dir, { at: at.toISOString(), ...empty, campaigns, unsaved: true, conflict }, files);
}

/**
 * The source files of each version, newest first. One that is damaged is passed
 * over, and so is what was never saved: the DM chose the other text.
 */
export function* pastSources(
  root: string,
  cfg: EditorConfig,
): Generator<{ id: string; at: string; part: boolean; files: Map<string, string> }> {
  const dir = historyDir(root, cfg);
  for (const id of allIds(dir)) {
    try {
      const v = readVersion(dir, id);
      if (v.unsaved) continue;
      const files = Object.entries(v.files).filter(([p]) => readSourcePath(p));
      yield {
        id,
        at: v.at,
        part: isPart(id),
        files: new Map(files.map(([p, hash]) => [p, readText(dir, hash)])),
      };
    } catch {
      continue;
    }
  }
}

function readText(dir: string, hash: string): string {
  let text: string;
  try {
    text = gunzipSync(fs.readFileSync(textFile(dir, hash))).toString("utf8");
  } catch {
    text = "";
  }
  if (hashOf(text) !== hash) {
    throw new EditorRouteError(409, "Damaged", "This version is damaged and can't be read.");
  }
  return text;
}

const sorted = (_key: string, v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
    : v;

/** What a source file says, by the hash of its text: a save writes the same thing another way. */
const meanings = new Map<string, string>();
function meaningOf(file: string, hash: string, text: () => string): string {
  const key = `${file} ${hash}`;
  let meaning = meanings.get(key);
  if (meaning === undefined) {
    const value = parseSourceText(file, text());
    meaning = value ? hashOf(JSON.stringify(value, sorted)) : hash;
    if (meanings.size > 5000) meanings.clear();
    meanings.set(key, meaning);
  }
  return meaning;
}

/** The files that aren't as they were in a version. */
function differing(dir: string, version: Version, now: Texts): string[] {
  const skip = new Set([...version.unreadable, ...now.unreadable]);
  const paths = new Set([
    ...Object.keys(version.files),
    ...(version.campaigns ? [] : now.texts.keys()),
  ]);
  return [...paths].filter((p) => {
    if (skip.has(p)) return false;
    const then = Object.hasOwn(version.files, p) ? version.files[p] : undefined;
    const text = now.texts.get(p);
    if (then === undefined || text === undefined) return true;
    const hash = hashOf(text);
    if (then === hash) return false;
    if (!readSourcePath(p)) return true;
    try {
      return meaningOf(p, then, () => readText(dir, then)) !== meaningOf(p, hash, () => text);
    } catch {
      return true;
    }
  });
}

/** Newest first. */
/** What the texts that met are of, by the names they had then. */
function conflictNames(dir: string, v: Version): string[] {
  const names = (v.conflict ?? [])
    .filter((p) => Object.hasOwn(v.files, p))
    .map((p) => {
      const text = readText(dir, v.files[p]);
      if (p === ATLAS_FILE) return "the atlas";
      if (!readSourcePath(p)) return readNote(text, p).title || p;
      type Named = { name?: string; world?: { name?: string } } | null;
      const file = parseSourceText(p, text) as Named;
      return file?.world?.name ?? file?.name ?? p;
    });
  return [...new Set(names)];
}

export function listVersions(root: string, cfg: EditorConfig): VersionSummary[] {
  const dir = historyDir(root, cfg);
  takeInOldCopies(root, cfg);
  const now = readTexts(cfg);
  return allIds(dir).flatMap((id) => {
    try {
      const version = readVersion(dir, id);
      const differs = differing(dir, version, now).length;
      // A part that is as it is now has nothing to give.
      if (isPart(id) && differs === 0) return [];
      const conflict = conflictNames(dir, version);
      return [
        {
          id,
          at: version.at,
          differs,
          part: isPart(id),
          ...(conflict.length > 0 && { conflict }),
        },
      ];
    } catch {
      return []; // Damaged.
    }
  });
}

export function openVersion(root: string, cfg: EditorConfig, id: string): VersionDetail {
  const dir = historyDir(root, cfg);
  if (!ID.test(id) || !fs.existsSync(versionFile(dir, id))) {
    throw new EditorRouteError(404, "NotFound", "That version is gone.");
  }
  const version = readVersion(dir, id);
  const now = readTexts(cfg);
  const synced = vaultNotes(root);
  const here = pictureFiles(cfg.contentRoot);
  const present = new Set(here);
  return {
    id,
    at: version.at,
    ...(version.campaigns && { campaigns: version.campaigns }),
    ...(version.unreadable.length > 0 && { unreadable: version.unreadable }),
    files: differing(dir, version, now).map((p) => {
      const then = Object.hasOwn(version.files, p) ? readText(dir, version.files[p]) : null;
      const text = now.texts.get(p) ?? null;
      return {
        path: p,
        text: then,
        there: text !== null,
        synced: !readSourcePath(p) && [then, text].some((t) => t !== null && synced(t, p)),
      };
    }),
    here,
    inTrash: trashedPictures(root, cfg, version).filter((p) => !present.has(p.path)),
  };
}

/** Of what is in the trash, the pictures of a version. An old copy didn't say which: all of them. */
function trashedPictures(root: string, cfg: EditorConfig, version: Version) {
  const dir = path.join(root, TRASH_DIR);
  if (!fs.existsSync(dir)) return [];
  const names = new Set(fs.readdirSync(dir));
  const known = Object.entries(version.pictures);
  if (version.campaigns && known.length === 0) {
    const worlds = topFolders(cfg.contentRoot);
    const newestLast = [...names].sort(
      (a, b) => fs.statSync(path.join(dir, a)).mtimeMs - fs.statSync(path.join(dir, b)).mtimeMs,
    );
    const found = newestLast.flatMap((name) => {
      const [, hex, rest] = /^([0-9a-f]{64})-(.+)$/.exec(name) ?? [];
      const world = worlds.find((w) => rest?.startsWith(`${w}-`));
      const p = world && `${world}/_atlas/images/${rest.slice(world.length + 1)}`;
      return p && readMapImagePath(p) ? [{ path: p, hash: `sha256:${hex}` }] : [];
    });
    return [...new Map(found.map((f) => [f.path, f])).values()];
  }
  return known.flatMap(([p, hash]) => {
    const at = readMapImagePath(p);
    const name = at && `${hash.slice("sha256:".length)}-${at.world}-${at.file}`;
    return name && names.has(name) ? [{ path: p, hash }] : [];
  });
}

function vaultNotes(root: string): (text: string, path: string) => boolean {
  try {
    const signals = readSyncMapSignals(root);
    return (text, p) => isVaultNote(text, p, signals);
  } catch (e) {
    if (!(e instanceof SyncMapUnreadableError)) throw e;
    // Any note could be one, and the save would refuse them all.
    return () => true;
  }
}
