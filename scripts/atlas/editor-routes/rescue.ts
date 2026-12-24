/**
 * The atlas's own files when they can't be read (R-97): half written, empty, or
 * with a git merge in them. The editor can't open then, and with it "Earlier
 * versions".
 *
 *   GET   which files, the line and why, and the newest earlier version that
 *         makes the atlas readable with as few files put back as can be
 *   POST  put those back
 *
 * What was in the files is copied to `PUT_ASIDE` first. Notes are never touched.
 */
import fs from "node:fs";
import path from "node:path";
import { checkSourceTexts } from "../../../src/atlas/content/v2SourceSet";
import type { RescueReply } from "../../../src/editor/start/rescueApi";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { diskWords } from "../diskWords";
import { noteSaved, pastSources } from "../editor-history/versions";
import {
  editorReply,
  EditorRouteError,
  hashOf,
  insideRoot,
  readEditorConfig,
  readSourceFiles,
  type EditorConfig,
} from "./contentRoot";
import { replaceFiles } from "./write";

/** Git ignores it, and no build reads it. */
export const PUT_ASIDE = ".atlas-backups/put-aside";

interface Plan {
  reply: RescueReply;
  now: Map<string, string>;
  /** The files as they would be; null for one that goes. */
  next: Map<string, string | null>;
}

async function look(root: string, cfg: EditorConfig): Promise<Plan> {
  const now = readSourceFiles(cfg.contentRoot);
  const check = checkSourceTexts(now);
  if (check.ok) return { reply: { broken: [], back: null }, now, next: new Map() };
  // Loaded when needed: it pulls in the build.
  const { lineOfPath } = await import("../editor-publish/content");
  const broken: RescueReply["broken"] = [];
  for (const { file, path: at, message } of check.issues) {
    if (broken.some((b) => b.file === file)) continue;
    const line = lineOfPath(now.get(file) ?? "", at, message);
    const why = message.replace(/ ?\(\d+:\d+\)$/, "");
    broken.push({ file, ...(line && { line }), why: at.startsWith("(") ? why : `${at}: ${why}` });
  }
  const bad = new Set(broken.map((b) => b.file));
  const readable = (next: Plan["next"]) => {
    const all = new Map<string, string | null>([...now, ...next]);
    return checkSourceTexts(new Map([...all].filter((f): f is [string, string] => f[1] !== null)))
      .ok;
  };
  const back = (v: { id: string; at: string }, next: Plan["next"]): Plan => ({
    reply: {
      broken,
      back: {
        id: v.id,
        at: v.at,
        files: [...next].map(([p, text]) => {
          const text0 = now.get(p);
          return {
            path: p,
            was: text0 === undefined ? null : hashOf(text0),
            goes: text === null,
          };
        }),
      },
    },
    now,
    next,
  });
  // Only what can't be read, and what is missing beside it.
  for (const v of pastSources(root, cfg)) {
    const next = new Map([...v.files].filter(([p]) => bad.has(p) || (!v.part && !now.has(p))));
    if (next.size > 0 && readable(next)) return back(v, next);
  }
  // Else every file of a version, together.
  for (const v of pastSources(root, cfg)) {
    if (v.part) continue;
    const next = new Map<string, string | null>(
      [...v.files].filter(([p, text]) => now.get(p) !== text),
    );
    for (const p of now.keys()) if (!v.files.has(p)) next.set(p, null);
    if (readable(next)) return back(v, next);
  }
  return { reply: { broken, back: null }, now, next: new Map() };
}

async function putBack(root: string, body: unknown): Promise<{ aside: string }> {
  const cfg = readEditorConfig(root);
  const { reply, now, next } = await look(root, cfg);
  const asked = (body as { back?: unknown } | null)?.back;
  if (!reply.back || JSON.stringify(asked) !== JSON.stringify(reply.back)) {
    throw new EditorRouteError(409, "Changed", "The files changed meanwhile. Look again.");
  }
  const aside = `${PUT_ASIDE}/${new Date().toISOString().replace(/[:.]/g, "-")}`;
  try {
    for (const p of next.keys()) {
      // As it is on disk, byte for byte.
      const from = insideRoot(cfg.contentRoot, p);
      if (!fs.existsSync(from)) continue;
      const to = path.join(root, aside, p);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  } catch (e) {
    throw new EditorRouteError(500, "WriteFailed", `Nothing was put back. ${diskWords(e)}`);
  }
  const targets = [...next].map(([p, text]) => ({
    path: p,
    text,
    abs: insideRoot(cfg.contentRoot, p),
  }));
  replaceFiles(targets, now);
  noteSaved(cfg, targets);
  return { aside };
}

export const RESCUE_ROUTES: readonly DevRoute[] = [
  {
    method: "GET",
    path: DEV_EDITOR_V2_PATHS.rescue,
    takesBuildLock: false,
    body: null,
    handle: ({ root }) =>
      editorReply(async () => ({
        status: 200,
        json: { ...(await look(root, readEditorConfig(root))).reply },
      })),
  },
  {
    method: "POST",
    path: DEV_EDITOR_V2_PATHS.rescue,
    takesBuildLock: true,
    body: { maxBytes: 1024 * 1024 },
    handle: ({ root, body }) =>
      editorReply(async () => ({ status: 200, json: await putBack(root, body) })),
  },
];
