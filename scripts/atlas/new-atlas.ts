#!/usr/bin/env tsx
/**
 * `npm run atlas:new -- --name "Friday Table"`: start an empty atlas in the
 * content folder `atlas.config.json` names (`--config <file>` for another).
 *
 * A folder with files in it is left alone. With `--replace` it is moved whole
 * to `backups/content-<time stamp>/`, a rename, so nothing is deleted; when
 * that fails everything stays as it was.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renameHeld } from "./build/renameHeld";
import { DEV_EDITOR_V2_PATHS } from "./devRoutes";
import { listNames } from "./editor-routes/contentRoot";
import { editorConfigFile, LIVE_CONFIG, newEditorOwnsLive, realEntries } from "./liveContent";
import { emptyAtlas, FIRST_CAMPAIGN, startAtlas, StartRefused } from "./startAtlas";

const EXAMPLE = 'npm run atlas:new -- --name "Friday Table"';

/** A reason to stop that the DM can act on; the message says all. */
class Stop extends Error {}

interface Args {
  name: string;
  config: string;
  replace: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { name: "", config: LIVE_CONFIG, replace: false };
  const rest = argv.flatMap((v) => {
    const m = /^(--(?:name|config))=(.*)$/s.exec(v);
    return m ? [m[1], m[2]] : [v];
  });
  while (rest.length > 0) {
    const v = rest.shift()!;
    if (v === "--replace") a.replace = true;
    else if (v === "--name" || v === "--config") {
      const value = rest.shift();
      if (!value || value.startsWith("--")) throw new Stop(`Write something after ${v}.`);
      if (v === "--name") a.name = value;
      else a.config = value;
    } else throw new Stop(`"${v}" is not something this command knows. Example:\n  ${EXAMPLE}`);
  }
  if (!a.name.trim()) throw new Stop(`Give your campaign a name. Example:\n  ${EXAMPLE}`);
  return a;
}

interface Target {
  /** The folder the config is in: the repo. */
  root: string;
  config: string;
  raw: Record<string, unknown>;
  folder: string;
}

function readTarget(config: string): Target {
  const file = path.resolve(config);
  const root = path.dirname(file);
  let raw: Record<string, unknown> | null;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown> | null;
  } catch {
    throw new Stop(`The settings file ${config} is missing or can't be read.`);
  }
  const folder = path.resolve(root, typeof raw?.contentRoot === "string" ? raw.contentRoot : "");
  if (!raw || !folder.startsWith(root + path.sep)) {
    throw new Stop(`"contentRoot" in ${config} must name a folder beside that file.`);
  }
  return { root, config: path.basename(file), raw, folder };
}

const rel = (t: Target, p: string) => path.relative(t.root, p).split(path.sep).join("/");

/** Move the whole content folder to `backups/`. Returns where it is now. */
function putAside(t: Target): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const aside = path.join(t.root, "backups", `content-${stamp}`);
  try {
    fs.mkdirSync(path.dirname(aside), { recursive: true });
    renameHeld(t.folder, aside);
  } catch {
    throw new Stop(
      `The folder ${rel(t, t.folder)} can't be moved while something is using it. ` +
        "Stop the dev server first (Ctrl+C in its window), close other programs that have the " +
        "folder open, and try again. Nothing was changed.",
    );
  }
  return aside;
}

/** Undo `putAside` when the new atlas couldn't be written. Removes only folders that are empty. */
function putBack(t: Target, aside: string): void {
  try {
    for (const dir of ["_atlas/campaigns", "_atlas", ""]) {
      const abs = path.join(t.folder, dir);
      if (fs.existsSync(abs)) fs.rmdirSync(abs);
    }
    renameHeld(aside, t.folder);
  } catch {
    throw new Stop(
      `The new atlas could not be written, and the old folder could not be moved back. ` +
        `It is safe in ${rel(t, aside)}.`,
    );
  }
}

/** What the config still needs before this atlas can be published. */
function missingSettings({ raw }: Target): string[] {
  const out: string[] = [];
  if (raw.outputDir !== ".atlas-campaigns") out.push('"outputDir": ".atlas-campaigns"');
  if (raw.pagesCampaign !== FIRST_CAMPAIGN) out.push(`"pagesCampaign": "${FIRST_CAMPAIGN}"`);
  return out;
}

function start(args: Args): string[] {
  const t = readTarget(args.config);
  const folder = rel(t, t.folder);
  emptyAtlas(args.name); // A name that can't be used stops it before anything moves.
  const found = realEntries(t.folder);
  if (found.length > 0 && !args.replace) {
    throw new Stop(
      `The folder ${folder} is not empty. It holds ${listNames(found)}. Nothing was changed.\n` +
        "To put it aside and start a new atlas, run the same command with --replace at the end. " +
        "The old folder moves to backups. Nothing is deleted.",
    );
  }
  const aside = found.length > 0 ? putAside(t) : null;
  try {
    startAtlas(t.folder, args.name);
  } catch (e) {
    if (aside) putBack(t, aside);
    throw e;
  }

  const out = [`Your new atlas is ready in the folder ${folder}.`];
  out.push(`Its first campaign is "${args.name.trim()}". Players see nothing yet.`);
  if (aside) {
    out.push(
      "",
      `The old folder is now ${rel(t, aside)}.`,
      `To put it back: stop the dev server, move the new ${folder} folder somewhere else, then ` +
        `move the old one back and name it ${path.basename(folder)}.`,
    );
  }
  const missing = missingSettings(t);
  if (missing.length > 0) {
    out.push(
      "",
      `Before you publish, ${t.config} needs ${missing.length === 1 ? "this line" : "these lines"}:`,
      ...missing.map((m) => `  ${m}`),
      "This command doesn't change that file. You can work on your atlas first.",
    );
  }
  out.push("", "What to do next:");
  if (editorConfigFile(t.root) === t.config) {
    const page = newEditorOwnsLive(t.root) ? "/atlas/edit" : DEV_EDITOR_V2_PATHS.page;
    out.push("  1. Run: npm run dev", `  2. Open: http://127.0.0.1:8080${page}`);
  } else {
    out.push(`  The editor opens the atlas ${LIVE_CONFIG} names, so it won't show this one.`);
  }
  return out;
}

/** The whole command. Returns the exit code. */
export function main(argv: string[]): number {
  try {
    console.log(start(parseArgs(argv)).join("\n"));
    return 0;
  } catch (e) {
    const known = e instanceof Stop || e instanceof StartRefused;
    const why = e instanceof Error ? e.message : String(e);
    console.error(known ? why : `The atlas could not be started. ${why}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
