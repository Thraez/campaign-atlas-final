/**
 * Earlier versions of the atlas, for the editor's "Earlier versions" panel.
 *
 * A version is every source file and every note as it was, and the hash of
 * each map picture (the pictures themselves aren't copied: a deleted map's is
 * in the editor's trash for a while). One is kept before a save or an import
 * changes files, when the last one is older than 30 minutes.
 *
 * Kept in `.atlas-backups/editor-history/<content folder>/`, which git ignores
 * and no build reads (the texts hold DM secrets):
 *   versions/<time>.json   path -> hash, for the texts and for the pictures
 *   texts/<hash>.gz        each text once, however many versions have it
 *   pictures.json          picture hashes already worked out, by size and time
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { readNotePath } from "../../../src/atlas/content/noteSource";
import { contentFilter } from "../../../src/atlas/content/scanContentFolder";
import {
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
import { timesToDrop } from "./thin";

export const HISTORY_DIR = ".atlas-backups/editor-history";
export const VERSION_EVERY_MS = 30 * 60 * 1000;

interface Version {
  /** ISO time. */
  at: string;
  /** Path -> hash of its text. */
  files: Record<string, string>;
  /** Notes that aren't UTF-8: nothing is said about them, then or later. */
  unreadable: string[];
  /** Map picture -> hash. */
  pictures: Record<string, string>;
}

export interface VersionSummary {
  id: string;
  at: string;
  /** How many files aren't as they are now. */
  differs: number;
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
  /** The files that aren't as they are now. */
  files: VersionFile[];
  /** Every picture there is now. */
  here: string[];
  /** The version's map pictures that are gone now, and can come back. */
  inTrash: { path: string; hash: string }[];
}

type Texts = { texts: Map<string, string>; unreadable: string[] };

function historyDir(root: string, cfg: EditorConfig): string {
  const rel = path.relative(fs.realpathSync(root), cfg.contentRoot);
  return path.join(root, ...HISTORY_DIR.split("/"), rel.split(path.sep).join("+"));
}

const versionsDir = (dir: string) => path.join(dir, "versions");
const versionFile = (dir: string, id: string) => path.join(versionsDir(dir), `${id}.json`);
const textFile = (dir: string, hash: string) =>
  path.join(dir, "texts", `${hash.slice("sha256:".length)}.gz`);
const idOf = (at: string) => at.replace(/[:.]/g, "-");
const ID = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/;

function writeWhole(file: string, data: string | Buffer): void {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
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

/** Newest first. */
function versionIds(dir: string): string[] {
  if (!fs.existsSync(versionsDir(dir))) return [];
  return fs
    .readdirSync(versionsDir(dir))
    .flatMap((f) => (f.endsWith(".json") && ID.test(f.slice(0, -5)) ? [f.slice(0, -5)] : []))
    .sort()
    .reverse();
}

const timeOf = (id: string) =>
  new Date(id.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));

function readVersion(dir: string, id: string): Version {
  return JSON.parse(fs.readFileSync(versionFile(dir, id), "utf8")) as Version;
}

/** Keep the atlas as it is on disk now. */
export async function keepVersion(root: string, cfg: EditorConfig, now = new Date()) {
  const dir = historyDir(root, cfg);
  fs.mkdirSync(versionsDir(dir), { recursive: true });
  fs.mkdirSync(path.join(dir, "texts"), { recursive: true });
  const { texts, unreadable } = readTexts(cfg);
  const pictures = await hashPictures(dir, cfg.contentRoot);
  const files: Version["files"] = {};
  for (const [p, text] of texts) {
    files[p] = hashOf(text);
    if (!fs.existsSync(textFile(dir, files[p]))) {
      writeWhole(textFile(dir, files[p]), gzipSync(text));
    }
  }
  const version: Version = { at: now.toISOString(), files, unreadable, pictures };
  // Last, so a version never names a text that isn't there.
  writeWhole(versionFile(dir, idOf(version.at)), JSON.stringify(version));
  thin(dir, now);
}

function thin(dir: string, now: Date): void {
  const drop = timesToDrop(versionIds(dir).map(timeOf), now);
  if (drop.length === 0) return;
  for (const t of drop) fs.rmSync(versionFile(dir, idOf(t.toISOString())), { force: true });
  const used = new Set<string>();
  try {
    for (const id of versionIds(dir)) {
      for (const hash of Object.values(readVersion(dir, id).files)) used.add(textFile(dir, hash));
    }
  } catch {
    return; // One can't be read: leave every text, it may be needed.
  }
  for (const f of fs.readdirSync(path.join(dir, "texts"))) {
    const abs = path.join(dir, "texts", f);
    if (!used.has(abs)) fs.rmSync(abs, { force: true });
  }
}

/**
 * Called before files change. Never throws: a version that can't be kept must
 * not stop the save.
 */
export async function keepVersionBefore(
  root: string,
  cfg: EditorConfig,
  now = new Date(),
): Promise<void> {
  try {
    const recent = versionIds(historyDir(root, cfg)).some((id) => {
      const age = now.getTime() - timeOf(id).getTime();
      return age >= 0 && age < VERSION_EVERY_MS;
    });
    if (!recent) await keepVersion(root, cfg, now);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.warn(`[atlas] Couldn't keep an earlier version. The save goes on. ${why}`);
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
  const paths = new Set([...Object.keys(version.files), ...now.texts.keys()]);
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
export function listVersions(root: string, cfg: EditorConfig): VersionSummary[] {
  const dir = historyDir(root, cfg);
  const now = readTexts(cfg);
  return versionIds(dir).flatMap((id) => {
    try {
      const version = readVersion(dir, id);
      return [{ id, at: version.at, differs: differing(dir, version, now).length }];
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
    inTrash: Object.entries(version.pictures).flatMap(([p, hash]) => {
      const at = readMapImagePath(p);
      if (!at || present.has(p)) return [];
      const name = `${hash.slice("sha256:".length)}-${at.world}-${at.file}`;
      return fs.existsSync(path.join(root, TRASH_DIR, name)) ? [{ path: p, hash }] : [];
    }),
  };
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
