/**
 * One build after another for the table (R-123, part 5): the same build and the same scans as the
 * player preview, each in a folder and on a port of its own.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import type { Finding } from "../../../src/editor/publish/types";
import { Stopped } from "../editor-publish/child";
import { fileInside } from "../build/campaignStore";
import { noteImagePath } from "../../../src/atlas/content/noteSource";
import { extractImageEmbedFilenames } from "../../../src/atlas/content/renderEntityMarkdown";
import { hiddenParts, shownTo } from "../../../src/atlas/content/hiddenParts";
import { configPathOf, readContent } from "../editor-publish/content";
import { isPublic, playersText } from "../editor-publish/hiddenParts";
import { JobFailure } from "../editor-publish/jobs";
import { previewDirOf } from "../editor-publish/preview";
import { buildPlayerSite, closeServer, servePlayerSite } from "../editor-publish/playerSite";
import { EditorRouteError, readEditorConfig } from "../editor-routes/contentRoot";
import { contentDigest, siteDigest } from "../scansStamp";
import { getsOf, type Gets } from "./hidSomething";
import type { Version } from "./state";
import { readTableAtlas } from "./whatTableGets";

export interface Generation extends Version {
  campaign: string;
  name: string;
  /** What it was built from (`contentDigest`). */
  content: string;
  /** Its whole site as one hash, but for when it was made. */
  site: string;
  /** What its players get. */
  gets: Gets;
  dir: string;
  server: http.Server;
  /** While it says true, nothing that may hold a note's text is served. */
  withheld: { now: boolean };
}

export interface Places {
  root: string;
  /** Holds the app, shared with the preview. */
  appDir: string;
  /** Holds a folder per run of the table with one per build in it, and nothing else. */
  dir: string;
}

export const placesOf = (root: string): Places => ({
  root,
  appDir: previewDirOf(root),
  dir: path.join(previewDirOf(root), "table"),
});

/** A save is several files, one after another: a build that saw only some of them is thrown away. */
const TRY_AGAIN_MS = 150;
/** So many times nothing could be read: that is no save under way. */
const TRIES = 20;

const digestOf = (root: string) =>
  contentDigest(readEditorConfig(root).contentRoot, configPathOf(root));

const pictures = new Map<string, string>();
/** A picture file by what it holds; read again only when it was written again. */
function pictureHash(file: string): string {
  const { size, mtimeMs, ctimeMs } = fs.statSync(file);
  const key = `${file}\0${size}\0${mtimeMs}\0${ctimeMs}`;
  const hash =
    pictures.get(key) ?? createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  pictures.set(key, hash);
  return hash;
}

/** The same for a picture a note names, which may not be there: then the build says so. */
function notePictureHash(assetDir: string, src: string): string | null {
  const file = fileInside(assetDir, noteImagePath(src));
  try {
    return file && pictureHash(file);
  } catch {
    return null;
  }
}

/** Two builds of the same differ only in the time that the atlas itself says. */
const withoutTime = (file: string, bytes: Buffer): Buffer => {
  if (file !== "atlas/atlas.json") return bytes;
  const atlas = JSON.parse(bytes.toString("utf8")) as Record<string, unknown>;
  return Buffer.from(JSON.stringify({ ...atlas, version: 0, publishedAt: 0 }));
};

/** What a campaign's players get of the content as it is on disk. Throws when it can't be read. */
export function getsNow(root: string, campaign: string): Gets {
  const content = readContent(root);
  const { cfg, loaded, resolved } = content;
  const gets = resolved.find((r) => r.campaign === campaign);
  const file = loaded.model.campaigns.find((c) => c.id === campaign);
  if (!gets || !file) throw new Error("there is no such campaign");
  const assets = (world: string) => path.join(cfg.contentRoot, world, "_atlas");
  const notes = new Map(loaded.notes.map((n) => [`${n.world}\0${n.note.id}`, n]));
  const worlds = new Map(loaded.model.worlds.map((w) => [w.world.id, w]));
  return getsOf(
    gets,
    loaded.model,
    file,
    (world, src) => pictureHash(path.join(assets(world), src)),
    (world, id) => {
      const it = notes.get(`${world}\0${id}`)!;
      const { note } = it;
      const { notes: entries, hiddenParts: choices } = worlds.get(world)!;
      const entry = entries?.[id];
      const own = Array.isArray(note.atlas.images) ? note.atlas.images : [];
      const pictures = [
        ...(entry?.picture ? [entry.picture] : []),
        ...own.filter((x): x is string => typeof x === "string"),
        ...extractImageEmbedFilenames(playersText(content, it)).map((f) => `images/${f}`),
      ].map((src) => [src, notePictureHash(assets(world), src)]);
      // One that isn't there was never shown.
      const there = pictures.filter(([, hash]) => hash !== null);
      return {
        // Its kind too: that is how its pin looks.
        name: [note.title, note.type],
        all: [
          note.data,
          note.body,
          entry,
          pictures,
          (choices as Record<string, unknown> | null | undefined)?.[id],
        ],
        shows: [
          ...there,
          // Its card shows the first.
          ...there.slice(0, 1).map((first) => ["card", first]),
          ...hiddenParts(note)
            .map((part) => [part.print, shownTo(part, id, choices, isPublic(content))])
            .filter(([, to]) => to !== null),
        ],
      };
    },
  );
}

/** What the content is now; null while a save is under way. */
export function contentNow(root: string): string | null {
  try {
    return digestOf(root);
  } catch {
    return null;
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Build, scan and serve. Throws `Stopped`, or `JobFailure` when the build or a scan says no. */
export async function buildGeneration(
  signal: AbortSignal,
  { root, appDir, dir }: Places,
  campaign: string,
  n: number,
  build = buildPlayerSite,
): Promise<Generation> {
  const own = path.join(dir, String(n));
  const step = () => {
    if (signal.aborted) throw new Stopped();
  };
  try {
    for (let unread = 0; ;) {
      step();
      const content = contentNow(root);
      if (content === null) {
        // This throws, and so says what is wrong.
        if (++unread > TRIES) digestOf(root);
        await pause(TRY_AGAIN_MS);
        continue;
      }
      unread = 0;
      let made: Awaited<ReturnType<typeof build>>;
      let gets: Gets;
      try {
        gets = getsNow(root, campaign);
        made = await build({ signal, step, detail: () => {} }, { root, campaign, appDir, own });
      } catch (e) {
        // What was wrong may have been the half of a save.
        if (!signal.aborted && contentNow(root) !== content) continue;
        throw e;
      }
      if (contentNow(root) !== content) continue;
      const atlas = readTableAtlas(
        fs.readFileSync(path.join(made.site, "atlas", "atlas.json"), "utf8"),
      );
      const site = siteDigest(made.site, withoutTime);
      const withheld = { now: false };
      const { server, origin } = await servePlayerSite(made.site, campaign, () => withheld.now);
      const it: Generation = {
        n,
        url: `${origin}/atlas/table`,
        builtAt: new Date().toISOString(),
        atlas,
        campaign,
        name: made.name,
        content,
        site,
        gets,
        dir: own,
        server,
        withheld,
      };
      if (signal.aborted) {
        discard(it);
        throw new Stopped();
      }
      return it;
    }
  } catch (e) {
    fs.rmSync(own, { recursive: true, force: true });
    if (signal.aborted) throw new Stopped();
    throw e;
  }
}

/** Off its port and off the disk. */
export function discard(g: Generation | null): void {
  if (!g) return;
  closeServer(g.server);
  fs.rmSync(g.dir, { recursive: true, force: true });
}

export const explain = (e: unknown): Finding[] =>
  e instanceof JobFailure
    ? e.findings
    : e instanceof EditorRouteError
      ? [{ message: e.message }]
      : [
          {
            message: "It stopped with an error.",
            detail: e instanceof Error ? e.message : String(e),
          },
        ];
