/**
 * Sync from Obsidian without the editor.
 *
 *   npm run atlas:sync -- --dry-run <vault>   what a sync would do, per vault folder; writes nothing
 *   npm run atlas:sync -- --write <vault>     sync the notes Staging would tick by default
 *
 * `--write` refuses, listing them, when any note needs review (held in
 * Staging, a path collision, or a write that would show players something the
 * atlas keeps from them). `--skip-held` leaves held notes out and writes the
 * rest; a note that would lower secrecy still refuses the run.
 *
 * Options: --folder <name> (repeatable; the vault folders to read),
 * --ignore <glob> (repeatable), --world <id>, --repo <path> (default: cwd).
 * Folders and globs default to the editor's saved Sync settings.
 *
 * `--world` names the world to sync into; it is required when the DM build
 * has more than one world (the error lists them), and defaults to the only
 * world otherwise (R-14). Only that world's entities and sync map are used.
 *
 * `--write` refuses while `atlas.config.json` `hosting` is not "private"
 * (R-01: the repo is public; see H-04). `--dry-run` always works.
 *
 * On schema v2 content all of this runs through `atlas/syncV2Cli.ts` instead,
 * by the editor's own rules (R-73): no DM build is needed, atlas.config.json
 * must say "private", and the editor can undo the run. The rest of this file
 * is for v1 content.
 *
 * Needs the DM build (`npm run atlas:build`, `.local-atlas/atlas.json`) to
 * tell an update from a create, as the editor does. `--write` does not
 * rebuild: run `npm run atlas:build` afterwards.
 */
import path from "node:path";
import type { AtlasProject } from "../src/atlas/content/schema";
import {
  commitSync,
  planSync,
  syncWorldFromProject,
  unattendedRefusal,
  type FolderCounts,
} from "../src/atlas/sync/sync";
import type { SyncSettings } from "../src/atlas/sync/useSyncSettings";
import type { SyncSource } from "../src/atlas/sync/vaultPort";
import { createFsVaultPort, readLocalAtlasJson } from "./atlas/fsVaultPort";
import { syncWritesAllowed } from "./atlas/hosting";
import { liveContentIsV2 } from "./atlas/liveContent";
import { runSyncV2 } from "./atlas/syncV2Cli";
import { HostingPublicError } from "../src/atlas/sync/hosting";

export interface SyncCliArgs {
  mode: "dry-run" | "write";
  vaultRoot: string;
  repoRoot: string;
  worldId?: string;
  /** `--write` only: leave held notes out instead of refusing the whole run. */
  skipHeld?: boolean;
  folders?: string[];
  ignoreGlobs?: string[];
}

const USAGE =
  "Usage: npm run atlas:sync -- (--dry-run | --write [--skip-held]) <vault> [--folder <name>]... [--ignore <glob>]... [--world <id>] [--repo <path>]";

export function parseSyncArgs(argv: string[]): SyncCliArgs {
  let mode: SyncCliArgs["mode"] | undefined;
  let vaultRoot: string | undefined;
  let repoRoot = process.cwd();
  let worldId: string | undefined;
  let skipHeld = false;
  const folders: string[] = [];
  const ignoreGlobs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value\n${USAGE}`);
      return v;
    };
    if (a === "--dry-run") mode = "dry-run";
    else if (a === "--write") mode = "write";
    else if (a === "--skip-held") skipHeld = true;
    else if (a === "--folder") folders.push(value());
    else if (a === "--ignore") ignoreGlobs.push(value());
    else if (a === "--world") worldId = value();
    else if (a === "--repo") repoRoot = value();
    else if (a.startsWith("--")) throw new Error(`Unknown option ${a}\n${USAGE}`);
    else if (vaultRoot === undefined) vaultRoot = a;
    else throw new Error(`One vault only\n${USAGE}`);
  }
  if (!mode) throw new Error(`Say --dry-run or --write\n${USAGE}`);
  if (!vaultRoot) throw new Error(`Which vault?\n${USAGE}`);
  return {
    mode,
    vaultRoot: path.resolve(vaultRoot),
    repoRoot: path.resolve(repoRoot),
    worldId,
    skipHeld,
    folders: folders.length > 0 ? folders : undefined,
    ignoreGlobs: ignoreGlobs.length > 0 ? ignoreGlobs : undefined,
  };
}

export function formatCounts(counts: FolderCounts[]): string {
  const total: FolderCounts = {
    folder: "total",
    create: 0,
    update: 0,
    unchanged: 0,
    held: 0,
    skipped: 0,
  };
  for (const c of counts) {
    total.create += c.create;
    total.update += c.update;
    total.unchanged += c.unchanged;
    total.held += c.held;
    total.skipped += c.skipped;
  }
  const rows = [...counts, total];
  const width = Math.max(6, ...rows.map((r) => r.folder.length));
  const line = (f: string, ...cols: (string | number)[]) =>
    [f.padEnd(width), ...cols.map((c) => String(c).padStart(9))].join("  ");
  return [
    line("folder", "create", "update", "unchanged", "held", "skipped"),
    ...rows.map((r) => line(r.folder, r.create, r.update, r.unchanged, r.held, r.skipped)),
  ].join("\n");
}

/**
 * Runs one sync and returns what to print. Throws on refusal: no DM build,
 * a corrupt `.local-atlas/` file, a scan failure, a conflict, or (with
 * `--write`) any note that needs a person to look at it.
 */
export async function runSyncCli(args: SyncCliArgs): Promise<string> {
  if (liveContentIsV2(args.repoRoot)) return runSyncV2(args);
  // R-01: a real sync is refused while the repo is public; the port refuses too.
  if (args.mode === "write" && !syncWritesAllowed(args.repoRoot)) throw new HostingPublicError();
  const project = await readLocalAtlasJson<AtlasProject | null>(args.repoRoot, "atlas.json", null);
  if (!project) throw new Error("No DM build in .local-atlas/ — run `npm run atlas:build` first.");
  const saved = await readLocalAtlasJson<SyncSettings>(args.repoRoot, "editor-settings.json", {});
  const source: SyncSource = {
    vaultRoot: args.vaultRoot,
    candidateFolders: args.folders ?? saved.candidateFolders ?? [],
    ignoreGlobs: args.ignoreGlobs ?? saved.ignoreGlobs ?? [],
  };
  const dryRun = args.mode === "dry-run";
  const port = createFsVaultPort({ repoRoot: args.repoRoot, dryRun });
  const world = syncWorldFromProject(project, args.worldId);
  const plan = await planSync(port, world, source, { dryRun });
  // Hiding a note is ticked by itself in the panel only (R-118): unattended, nobody would see it.
  for (const row of plan.rows) {
    if (row.needsReview?.reason === "vault-more-secret") row.included = false;
  }

  const scope =
    source.candidateFolders.length > 0 ? source.candidateFolders.join(", ") : "the whole vault";
  const head = dryRun
    ? `Dry run: ${args.vaultRoot} (${scope}) into ${world.worldId}. Nothing written.`
    : `Sync: ${args.vaultRoot} (${scope}) into ${world.worldId}.`;
  const out = [head, "", formatCounts(plan.counts)];

  // A note whose vault copy is as last synced writes nothing, so only the
  // rest can need a person.
  const refusals = plan.rows.flatMap((row) => {
    if (row.vaultState === "unchanged") return [];
    const r = unattendedRefusal(row, world);
    return r ? [{ row, ...r }] : [];
  });
  const list = (rs: typeof refusals) =>
    rs.map((r) => `  ${r.row.vaultRelPath ?? r.row.filename}: ${r.reason}`);
  if (dryRun) {
    if (refusals.length > 0) {
      out.push(
        "",
        `${refusals.length} note(s) need review in the editor's Sync:`,
        ...list(refusals),
      );
    }
    return out.join("\n");
  }

  // Unattended, nothing may lower secrecy; held notes stop the run unless
  // the DM said to leave them out (they stay unticked, so nothing writes them).
  const blocking = refusals.filter(
    (r) => !args.skipHeld || r.kind === "lowers-secrecy" || r.row.included,
  );
  if (blocking.length > 0) {
    throw new Error(
      [
        `Refused: ${blocking.length} note(s) need review. Open Sync in the editor` +
          (blocking.every((r) => r.kind === "held") ? ", or rerun with --skip-held." : "."),
        ...list(blocking),
      ].join("\n"),
    );
  }
  if (refusals.length > 0) {
    out.push("", `Left out ${refusals.length} held note(s):`, ...list(refusals));
  }

  if (!plan.rows.some((r) => r.included)) return [...out, "", "Nothing to write."].join("\n");
  const result = await commitSync(port, world, plan.rows, source);
  out.push("", `Wrote ${result.saved} file(s). Run \`npm run atlas:build\` to rebuild.`);
  if (result.skippedImages > 0) out.push(`${result.skippedImages} image(s) skipped.`);
  return out.join("\n");
}

function isMainModule(): boolean {
  try {
    return import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  try {
    const args = parseSyncArgs(process.argv.slice(2));
    runSyncCli(args)
      .then((text) => console.log(text))
      .catch((e: unknown) => {
        console.error(e instanceof Error ? e.message : e);
        process.exit(1);
      });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(2);
  }
}
