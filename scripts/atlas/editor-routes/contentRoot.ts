/**
 * What every new-editor route (ADR-0005) needs from disk: the v2 content root,
 * its source files, and safe absolute paths inside it.
 *
 * The routes read the config `editorConfigFile` names and refuse a content root
 * that isn't schema v2, so before cutover the new editor can't write `content/`.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ATLAS_FILE, campaignFile, worldFile } from "../../../src/atlas/content/v2SourceSet";
import type { DevRouteReply } from "../../vite-plugin-atlas-save";
import { ATLAS_GONE, NO_ATLAS_YET } from "../devRoutes";
import { hadAtlas } from "../editor-history/place";
import { editorConfigFile, realEntries } from "../liveContent";

/** A refusal with its HTTP reply; `editorReply` sends it. */
export class EditorRouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    detail: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(detail);
  }
}

export async function editorReply(run: () => Promise<DevRouteReply>): Promise<DevRouteReply> {
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof EditorRouteError)) throw e;
    return { status: e.status, json: { error: e.code, detail: e.message, ...e.extra } };
  }
}

export interface EditorConfig {
  /** Absolute, symlinks resolved. */
  contentRoot: string;
  hosting: "public" | "private";
  /** The campaign whose site is the one online (`pagesSite.ts`). */
  pagesCampaign?: string;
  include: string[];
  exclude: string[];
}

/** The config the editor works on and its content folder, whether or not that holds an atlas. */
export function readContentFolder(
  root: string,
  name = editorConfigFile(root),
): {
  raw: Record<string, unknown>;
  contentRoot: string;
} {
  const file = path.join(root, name);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    throw new EditorRouteError(409, "NoConfig", `${name} can't be read`);
  }
  const contentRoot = path.resolve(root, String(raw.contentRoot ?? ""));
  if (!contentRoot.startsWith(path.resolve(root) + path.sep)) {
    throw new EditorRouteError(409, "NoConfig", "contentRoot must be a folder in the repo");
  }
  return { raw, contentRoot };
}

/** "npcs", "npcs and places", "npcs, places and 4 more". */
export function listNames(names: readonly string[]): string {
  const shown = names.length > 3 ? names.slice(0, 2) : names;
  const last = names.length > 3 ? `${names.length - 2} more` : shown[shown.length - 1];
  const first = names.length > 3 ? shown : shown.slice(0, -1);
  return first.length > 0 ? `${first.join(", ")} and ${last}` : last;
}

/** `file`: another config than the one the editor works with. */
export function readEditorConfig(root: string, file?: string): EditorConfig {
  const { raw, contentRoot } = readContentFolder(root, file);
  if (!fs.existsSync(path.join(contentRoot, ATLAS_FILE))) {
    const found = realEntries(contentRoot);
    if (found.length === 0) {
      if (hadAtlas(root, contentRoot)) {
        throw new EditorRouteError(
          409,
          ATLAS_GONE,
          `Your atlas isn't in the folder "${String(raw.contentRoot)}" any more: the folder is empty or gone. ` +
            `If you moved it, put it back. If it is lost, "npm run atlas:restore" shows your backups.`,
        );
      }
      throw new EditorRouteError(409, NO_ATLAS_YET, "There is no atlas here yet.");
    }
    throw new EditorRouteError(
      409,
      "NotSchemaV2",
      `The folder "${String(raw.contentRoot)}" has files in it, but no atlas this editor can open. ` +
        `It holds ${listNames(found)}. To start a new atlas here, move them out first. ` +
        `(Missing: ${ATLAS_FILE})`,
    );
  }
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    contentRoot: fs.realpathSync(contentRoot),
    // Fail closed: anything but "private" counts as public.
    hosting: raw.hosting === "private" ? "private" : "public",
    ...(typeof raw.pagesCampaign === "string" && { pagesCampaign: raw.pagesCampaign }),
    include: list(raw.include),
    exclude: list(raw.exclude),
  };
}

export function hashOf(data: string | Buffer): string {
  return "sha256:" + createHash("sha256").update(data).digest("hex");
}

/**
 * The absolute path of `rel`, which the caller has already checked by name.
 * Refuses a path that passes through a symlink out of the content root.
 */
export function insideRoot(contentRoot: string, rel: string): string {
  const abs = path.join(contentRoot, rel);
  let probe = abs;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  if (
    real !== path.resolve(probe) ||
    (real !== contentRoot && !real.startsWith(contentRoot + path.sep))
  ) {
    throw new EditorRouteError(403, "PathRefused", `${rel} leads through a link`);
  }
  return abs;
}

/**
 * Whether there is a file at `rel`, or one whose path differs only in letter case. Windows and
 * macOS see one file there. Linux sees two, and the atlas could then not be opened on the others.
 * A folder in other letters is no clash by itself: another name in it is free.
 */
export function nameIsTaken(contentRoot: string, rel: string): boolean {
  if (fs.existsSync(insideRoot(contentRoot, rel))) return true;
  let at = [contentRoot];
  for (const name of rel.split("/")) {
    at = at.flatMap((dir) =>
      fs.existsSync(dir) && fs.statSync(dir).isDirectory()
        ? fs
            .readdirSync(dir)
            .filter((n) => n.toLowerCase() === name.toLowerCase())
            .map((n) => path.join(dir, n))
        : [],
    );
  }
  return at.length > 0;
}

/** Every v2 source file on disk: path -> text. */
export function readSourceFiles(contentRoot: string): Map<string, string> {
  const out = new Map<string, string>();
  const add = (rel: string) => {
    const abs = insideRoot(contentRoot, rel);
    if (fs.existsSync(abs)) out.set(rel, fs.readFileSync(abs, "utf8"));
  };
  add(ATLAS_FILE);
  const campaigns = path.join(contentRoot, "_atlas", "campaigns");
  if (fs.existsSync(campaigns)) {
    for (const d of fs.readdirSync(campaigns, { withFileTypes: true })) {
      if (d.isFile() && d.name.endsWith(".yaml") && !d.name.startsWith(".")) {
        add(campaignFile(d.name.slice(0, -".yaml".length)));
      }
    }
  }
  for (const name of topFolders(contentRoot)) add(worldFile(name));
  return out;
}

/** The content root's own folders: a new world may not take one of these names. */
export function topFolders(contentRoot: string): string[] {
  return fs
    .readdirSync(contentRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "_atlas")
    .map((d) => d.name)
    .sort();
}

/** Remove the folders above a removed file that are now empty, up to the content root. */
export function removeEmptyFolders(contentRoot: string, rel: string): void {
  for (let dir = path.posix.dirname(rel); dir !== "."; dir = path.posix.dirname(dir)) {
    try {
      fs.rmdirSync(path.join(contentRoot, dir));
    } catch {
      return; // Not empty.
    }
  }
}
