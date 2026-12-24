/**
 * Keeps the DM's own atlas (`.local-atlas/atlas.json`) in step with the live
 * content (R-67). `predev` asks once, before the dev server starts. The new
 * editor saves files and builds nothing, so the dev server asks again each time
 * `/atlas` reads the atlas.
 */
import fs from "node:fs";
import path from "node:path";
import { runBuild, type BuildResult } from "../build-atlas";
import { releaseBuildLock, tryAcquireBuildLock } from "./buildLock";
import { LIVE_CONFIG } from "./liveContent";

/** Pure staleness test: null atlasMtimeMs means the atlas file doesn't exist. */
export function isAtlasStale(atlasMtimeMs: number | null, newestSourceMtimeMs: number): boolean {
  if (atlasMtimeMs === null) return true;
  return newestSourceMtimeMs > atlasMtimeMs;
}

const mtime = (file: string): number | null =>
  fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? null;

function contentRoot(root: string): string {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, LIVE_CONFIG), "utf8")) as {
      contentRoot?: string;
    };
    return path.resolve(root, cfg.contentRoot ?? "content");
  } catch {
    return path.resolve(root, "content");
  }
}

/** The newest change to the live content. A folder counts too: deleting a note changes only that. */
export function newestSourceMtime(root: string): number {
  let newest = mtime(path.join(root, LIVE_CONFIG)) ?? 0;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    newest = Math.max(newest, mtime(dir) ?? 0);
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(md|yaml|yml|json)$/.test(entry.name))
        newest = Math.max(newest, mtime(full) ?? 0);
    }
  };
  walk(contentRoot(root));
  return newest;
}

const atlasFile = (root: string) => path.join(root, ".local-atlas", "atlas.json");

export const dmAtlasIsStale = (root: string): boolean =>
  isAtlasStale(mtime(atlasFile(root)), newestSourceMtime(root));

/** Per root: the newest change when this process last built, whether or not that build passed. */
const builtFrom = new Map<string, number>();
const running = new Map<string, Promise<void>>();
/** A save holds the build lock for a moment, a publish for minutes: wait for the first only. */
const LOCK_WAIT_MS = 5_000;

async function refresh(root: string): Promise<void> {
  const known = builtFrom.get(root);
  const stale = () =>
    known === undefined || mtime(atlasFile(root)) === null
      ? dmAtlasIsStale(root)
      : newestSourceMtime(root) !== known;
  if (!stale()) return;
  const giveUp = Date.now() + LOCK_WAIT_MS;
  while (!tryAcquireBuildLock()) {
    if (Date.now() > giveUp) {
      console.warn("[atlas] /atlas is not up to date: a publish or another build is still running");
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  try {
    // Read before the build: a file changed while it runs makes the next request build again.
    const newest = newestSourceMtime(root);
    const result: BuildResult = await runBuild({ player: false, strict: false }, root);
    builtFrom.set(root, newest);
    if (!result.ok) {
      console.warn(`[atlas] /atlas is not up to date, the build failed: ${result.error ?? ""}`);
    }
  } finally {
    releaseBuildLock();
  }
}

/**
 * Builds the DM's atlas again when the content changed since. Requests at the
 * same time share one build. When it can't, the last good atlas stays and the
 * terminal says why.
 */
export function refreshDmAtlas(root: string): Promise<void> {
  const now = running.get(root);
  if (now) return now;
  const job = refresh(root).finally(() => running.delete(root));
  running.set(root, job);
  return job;
}
