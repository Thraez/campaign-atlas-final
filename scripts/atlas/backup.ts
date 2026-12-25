/**
 * `npm run atlas:backup`: one zip with the whole atlas, pictures and sounds
 * included. "Make a full copy" in the editor calls `makeBackup` too.
 *
 * Includes (what is there of it):
 *   - content/, the content folder `atlas.config.json` names, and the one the
 *     editor works on while that is another (`liveContent.ts`)
 *   - public/atlas/assets/    every image and map asset the v1 build uses
 *   - the atlas config files  so a restore is reproducible
 *   - examples/seed-world/    so a restore stays self-sufficient
 *
 * Excludes what a build makes again (node_modules, dist, .local-atlas,
 * public/atlas/*.json) and .git (use `git bundle` for git history).
 *
 * Output: backups/<ISO timestamp>.zip, gitignored: it holds DM secrets.
 *
 * Retention: pass `--keep N` to delete the oldest .zip files in backups/
 * beyond the newest N after writing. Omit the flag to keep every backup.
 *
 * Restore: `npm run atlas:restore -- --restore <zip> --out <dir>` unpacks a
 * backup into a new folder, and says how to use what is in it. It writes
 * nothing if <dir> has files in it, and never touches the atlas itself. It
 * checks each file against its checksum, leaves out and names the ones that are
 * damaged, and checks their number against the backup's MANIFEST.md.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { crc32 } from "node:zlib";
import { diskWords } from "./diskWords";
import { editorConfigFile, LIVE_CONFIG } from "./liveContent";

const BACKUP_DIR = "backups";

const SKIP_BASENAMES = new Set([".DS_Store", "Thumbs.db"]);
/** Compressed already: packing them again only takes time. */
const PACKED = /\.(png|jpe?g|webp|gif|ogg|mp3|aac|m4a|zip)$/i;

/** The folder in the repo a config names as its content, or null. */
function contentRootOf(root: string, config: string): string | null {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, config), "utf8")) as {
      contentRoot?: unknown;
    };
    if (typeof cfg.contentRoot !== "string") return null;
    const rel = path.relative(root, path.resolve(root, cfg.contentRoot));
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    return rel.replace(/\\/g, "/");
  } catch {
    return null;
  }
}

/** What goes in a backup, as paths in the repo. */
export function backupPaths(root: string): string[] {
  const configs = [LIVE_CONFIG, editorConfigFile(root)];
  const roots = configs.flatMap((c) => contentRootOf(root, c) ?? []);
  const all = new Set([
    "content",
    ...roots,
    "public/atlas/assets",
    ...configs,
    "examples/seed-world",
  ]);
  // Not a folder inside another one on the list twice.
  return [...all].filter((p) => ![...all].some((other) => p.startsWith(`${other}/`)));
}

/** Recursively add a path (file or directory) to the zip under the same relative path. */
function addToZip(zip: JSZip, root: string, rel: string): void {
  const abs = path.resolve(root, rel);
  if (!fs.existsSync(abs)) return;
  const stat = fs.statSync(abs);
  if (stat.isFile()) addFile(zip, abs, rel);
  else if (stat.isDirectory()) walkDir(zip, abs, rel);
}

function addFile(zip: JSZip, abs: string, rel: string): void {
  if (SKIP_BASENAMES.has(path.basename(rel))) return;
  zip.file(rel.replace(/\\/g, "/"), fs.readFileSync(abs), {
    ...(PACKED.test(rel) && { compression: "STORE" }),
  });
}

function walkDir(zip: JSZip, abs: string, rel: string): void {
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const subAbs = path.join(abs, entry.name);
    const subRel = path.posix.join(rel.replace(/\\/g, "/"), entry.name);
    if (entry.isDirectory()) {
      walkDir(zip, subAbs, subRel);
    } else if (entry.isFile()) {
      addFile(zip, subAbs, subRel);
    }
  }
}

/**
 * Write a backup of the repo at `root`. Every file is read before the first
 * `await`, so no save of the dev server can come in between.
 */
export async function makeBackup(
  root: string,
): Promise<{ file: string; bytes: number; files: number; included: string[] }> {
  const zip = new JSZip();
  const included = backupPaths(root).filter((p) => fs.existsSync(path.resolve(root, p)));
  for (const p of included) addToZip(zip, root, p);
  const fileNames = Object.keys(zip.files)
    .filter((n) => !zip.files[n].dir)
    .sort();
  const at = new Date().toISOString();
  const stamp = at.replace(/[:.]/g, "-");
  // A readable record of what's in this zip, and the count a restore checks.
  const manifest = [
    `# Atlas backup ${stamp}`,
    ``,
    `Files: ${fileNames.length}`,
    `Created: ${at}`,
    ``,
    `## Contents`,
    ...fileNames.map((f) => `- ${f}`),
  ].join("\n");
  zip.file("MANIFEST.md", manifest);

  const blob = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  const dir = path.resolve(root, BACKUP_DIR);
  const file = path.join(dir, `${stamp}.zip`);
  const tmp = `${file}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmp, blob, { flush: true });
    fs.renameSync(tmp, file);
  } catch (e) {
    throw new Error(`No backup was made. ${diskWords(e)}`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return { file, bytes: blob.length, files: fileNames.length, included };
}

/** Parse `--keep N` out of CLI args. Returns undefined when the flag is absent
 *  or its value isn't a valid non-negative integer. */
export function parseKeepFlag(argv: string[]): number | undefined {
  const i = argv.indexOf("--keep");
  if (i === -1) return undefined;
  const n = Number(argv[i + 1]);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

/** Given a directory listing, return the `.zip` filenames to delete so only
 *  the newest `keep` remain. ISO-timestamp filenames sort lexicographically
 *  in chronological order, so a plain string sort orders oldest-first.
 *  Non-.zip entries are ignored (never selected for pruning). */
export function zipsToPrune(filenames: string[], keep: number): string[] {
  const zips = filenames.filter((f) => f.endsWith(".zip")).sort();
  if (keep >= zips.length) return [];
  return zips.slice(0, zips.length - Math.max(keep, 0));
}

/** Delete the oldest .zip files in `dir` beyond the newest `keep`. Only ever
 *  unlinks files inside `dir` that `zipsToPrune` selected. */
function pruneOldBackups(dir: string, keep: number): void {
  const toPrune = zipsToPrune(fs.readdirSync(dir), keep);
  for (const name of toPrune) {
    fs.unlinkSync(path.join(dir, name));
    console.log(`  Deleted the older backup ${name} (--keep ${keep})`);
  }
}

/** Parse `--restore <zip> --out <dir>` out of CLI args. Returns undefined
 *  unless both flags are present with a value (neither flag alone triggers
 *  restore mode — falls through to the normal backup path). */
export function parseRestoreFlag(argv: string[]): { zip: string; out: string } | undefined {
  const ri = argv.indexOf("--restore");
  const oi = argv.indexOf("--out");
  if (ri === -1 || oi === -1) return undefined;
  const zip = argv[ri + 1];
  const out = argv[oi + 1];
  if (!zip || zip.startsWith("--") || !out || out.startsWith("--")) return undefined;
  return { zip, out };
}

/** Extract the "Files: N" count out of a backup's MANIFEST.md text. Returns
 *  undefined if the line is missing or not a valid integer. */
export function parseManifestFileCount(manifestText: string): number | undefined {
  const m = manifestText.match(/^Files:\s*(\d+)\s*$/m);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isInteger(n) ? n : undefined;
}

/** Extract a backup zip into `outAbsDir`. Refuses (throws, writes nothing)
 *  if the zip doesn't exist or can't be opened, or `outAbsDir` exists and
 *  already has entries. `damaged`: files left out, as they aren't what was packed.
 *  Returns the extracted file count (MANIFEST.md itself excluded, matching
 *  how backup.ts counts `Files:` when writing the manifest) alongside the
 *  manifest's own expected count for the caller to compare. */
export async function restoreBackup(
  zipAbsPath: string,
  outAbsDir: string,
): Promise<{ extracted: number; expected: number | undefined; damaged: string[] }> {
  if (!fs.existsSync(zipAbsPath)) {
    throw new Error(`There is no backup at ${zipAbsPath} (not found). Check the name.`);
  }
  if (fs.existsSync(outAbsDir) && fs.readdirSync(outAbsDir).length > 0) {
    throw new Error(
      `${outAbsDir} is not empty. Nothing was unpacked. Give the name of a new folder after --out.`,
    );
  }
  const data = fs.readFileSync(zipAbsPath);
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error(
      `${zipAbsPath} is damaged or isn't a backup, so nothing was unpacked. Try an older one: "npm run atlas:restore" lists them.`,
    );
  }

  let extracted = 0;
  const damaged: string[] = [];
  for (const [relPath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const destPath = path.join(outAbsDir, relPath);
    const inside = destPath.startsWith(path.resolve(outAbsDir) + path.sep);
    const content = inside ? await wholeFile(entry) : null;
    if (content === null) {
      damaged.push(relPath);
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, content);
    } catch (e) {
      throw new Error(
        `Only part of the backup was unpacked, so don't use what is in ${outAbsDir}: delete it. ${diskWords(e)}`,
      );
    }
    if (relPath !== "MANIFEST.md") extracted++;
  }

  const manifestPath = path.join(outAbsDir, "MANIFEST.md");
  const manifestText = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, "utf8") : "";
  const expected = parseManifestFileCount(manifestText);
  return { extracted, expected, damaged };
}

/** A packed file, or null when it isn't what was packed. JSZip itself only looks at the checksum of all or none. */
async function wholeFile(entry: JSZip.JSZipObject): Promise<Buffer | null> {
  try {
    const content = await entry.async("nodebuffer");
    const { crc32: packed } = (entry as unknown as { _data: { crc32: number } })._data;
    return crc32(content) >>> 0 === packed >>> 0 ? content : null;
  } catch {
    return null;
  }
}

/** What to do after unpacking, in words for the DM. */
export function restoreSteps(root: string, outAbs: string): string[] {
  const rel = (p: string) => path.relative(root, p) || ".";
  const folder =
    contentRootOf(outAbs, LIVE_CONFIG) ??
    (fs.existsSync(path.join(outAbs, "content")) ? "content" : null);
  if (folder === null || !fs.existsSync(path.join(outAbs, folder))) {
    return [`The files are in ${outAbs}. Your atlas itself has not changed.`];
  }
  const old = path.join(outAbs, folder);
  const isV2 = (dir: string) => fs.existsSync(path.join(dir, "_atlas", "atlas.yaml"));
  const mine = contentRootOf(root, LIVE_CONFIG) ?? folder;
  // From before the switch to schema v2 (R-67): as it is, today's editor can't open it.
  if (!isV2(old) && isV2(path.join(root, mine))) {
    const config = `${rel(outAbs)}/${LIVE_CONFIG}`.replace(/\\/g, "/");
    return [
      `Your atlas as it was is in ${old}`,
      `Your atlas itself has not changed.`,
      ``,
      `This backup is from before the new editor, so its files look different.`,
      `Don't put that folder in the place of your own: the editor couldn't open it.`,
      ``,
      `To get one note or picture back:`,
      `  Open it there in a text editor, and copy the text or the picture into the editor.`,
      ``,
      `To go back to all of it, turn it into the new form first:`,
      `  npm run atlas:migrate-v2 -- --config ${config} --out ${BACKUP_DIR}/as-new`,
      `  Then stop the editor, move your "${mine}" folder into "${BACKUP_DIR}",`,
      `  and copy "${BACKUP_DIR}/as-new" to where it was, with the name "${mine}".`,
      ``,
      `These files hold your DM secrets. Don't publish them or put them in git.`,
    ];
  }
  return [
    `Your atlas as it was is in ${old}`,
    `Your atlas itself has not changed.`,
    ``,
    `To get one note or picture back:`,
    `  Copy it from there to the same place in your own "${mine}" folder.`,
    ``,
    `To go back to all of it:`,
    `  1. Stop the editor.`,
    `  2. Move your "${mine}" folder into "${BACKUP_DIR}", so you still have it.`,
    `  3. Copy "${rel(old)}" to where your "${mine}" folder was${mine === folder ? "" : `, with the name "${mine}"`}.`,
    `  4. Start the editor again and look around.`,
    ``,
    `These files hold your DM secrets. Don't publish them or put them in git.`,
  ];
}

/** `npm run atlas:restore` with something missing: what to type, with the newest backup filled in. */
export function restoreHelp(root: string): string[] {
  const dir = path.resolve(root, BACKUP_DIR);
  const zips = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith(".zip"))
        .sort()
        .reverse()
    : [];
  if (zips.length === 0) {
    return [`There are no backups yet. Make one with: npm run atlas:backup`];
  }
  return [
    `This unpacks a backup into a new folder. It doesn't change your atlas.`,
    ``,
    `Your backups, newest first:`,
    ...zips.map((z) => `  ${BACKUP_DIR}/${z}`),
    ``,
    `To unpack the newest one, type:`,
    `  npm run atlas:restore -- --restore ${BACKUP_DIR}/${zips[0]} --out ${BACKUP_DIR}/unpacked`,
  ];
}

async function runRestoreCli(root: string, zipArg: string, outArg: string): Promise<void> {
  const outAbs = path.resolve(root, outArg);
  console.log(`Unpacking ${zipArg} ...`);
  const { extracted, expected, damaged } = await restoreBackup(path.resolve(root, zipArg), outAbs);
  if (damaged.length > 0) {
    console.warn(
      [
        `This backup is damaged. These files can't be read from it, and were left out:`,
        ...damaged.map((f) => `  ${f}`),
        `Look for them in an older backup.`,
      ].join("\n"),
    );
    process.exitCode = 1;
  }
  if (expected === undefined) {
    console.warn(`Unpacked ${extracted} files. This zip doesn't say how many there should be.`);
  } else if (expected === extracted) {
    console.log(`Unpacked all ${extracted} files.`);
  } else {
    console.warn(
      `Unpacked ${extracted} files, but the backup should have ${expected}. ` +
        `Something is missing: try an older backup too.`,
    );
  }
  console.log(["", ...restoreSteps(root, outAbs)].join("\n"));
}

async function main(): Promise<void> {
  const root = process.cwd();
  const argv = process.argv.slice(2);
  const restoreArgs = parseRestoreFlag(argv);
  if (restoreArgs) {
    await runRestoreCli(root, restoreArgs.zip, restoreArgs.out);
    return;
  }
  // Both commands run this file: a restore with something missing must not make a backup instead.
  const asked = process.env.npm_lifecycle_event === "atlas:restore";
  if (asked || argv.includes("--restore") || argv.includes("--out")) {
    console.log(restoreHelp(root).join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log("Making a full copy of your atlas ...");
  const { file, bytes, files, included } = await makeBackup(root);
  for (const p of included) console.log(`  ${p}`);
  const sizeMb = (bytes / 1024 / 1024).toFixed(2);
  console.log(`\nDone: ${path.relative(root, file)} (${sizeMb} MB, ${files} files)`);
  console.log(`To unpack it later: npm run atlas:restore`);

  const keep = parseKeepFlag(argv);
  if (keep !== undefined) {
    pruneOldBackups(path.dirname(file), keep);
  }
}

// CLI shim: only runs when invoked directly, never on import (so tests can
// and the dev server can import from here without triggering a real backup).
const isMainModule = process.argv[1] === fileURLToPath(import.meta.url);
if (isMainModule) {
  main().catch((e) => {
    console.error(`That didn't work. ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
