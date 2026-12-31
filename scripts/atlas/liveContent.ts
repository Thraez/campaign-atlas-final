/**
 * Which content the editor works on (R-67). `atlas.config.json` names the live
 * content. Once that is schema v2 the editor owns it, and every write through
 * the old editor's routes is refused. While it is schema v1 the editor works on
 * the test world: the page that edited v1 is gone (R-70), so going back to v1
 * also means bringing that page back. Live content that isn't there yet is an
 * atlas waiting to be started, and the editor's too.
 *
 * Node builtins only: `vite.config.ts` loads it, through the save plugin.
 */
import fs from "node:fs";
import path from "node:path";

export const LIVE_CONFIG = "atlas.config.json";
export const TEST_WORLD_CONFIG = "atlas.next.config.json";
/** Set to 1 by `npm run dev:test-world`: the new editor opens the test world whatever is live. */
export const TEST_WORLD_ENV = "ATLAS_TEST_WORLD";

/**
 * What `dir` holds at its top: each entry that is a file or has one in it. A
 * README.md, names that start with a dot and empty folders don't count, so a
 * folder that isn't there and one kept by a `.gitkeep` are both empty.
 */
export function realEntries(dir: string): string[] {
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })) return [];
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [path.basename(dir)];
  const holdsFile = (parent: string, d: fs.Dirent): boolean => {
    if (d.name.startsWith(".")) return false;
    if (!d.isDirectory()) return true;
    const sub = path.join(parent, d.name);
    return fs.readdirSync(sub, { withFileTypes: true }).some((x) => holdsFile(sub, x));
  };
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => !/^readme\.md$/i.test(d.name) && holdsFile(dir, d))
    .map((d) => d.name)
    .sort();
}

/** The live content folder, or null when its config names none or can't be read. */
function liveFolder(root: string): string | null {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, LIVE_CONFIG), "utf8")) as {
      contentRoot?: unknown;
    };
    if (typeof cfg.contentRoot !== "string" || cfg.contentRoot.trim() === "") return null;
    return path.resolve(root, cfg.contentRoot);
  } catch {
    return null;
  }
}

/** Whether the live content is schema v2. False when its config can't be read. */
export function liveContentIsV2(root: string): boolean {
  const dir = liveFolder(root);
  return dir !== null && fs.existsSync(path.join(dir, "_atlas", "atlas.yaml"));
}

/** Whether the live content is the new editor's: it is v2, or there is none yet (`realEntries`). */
export function newEditorOwnsLive(root: string): boolean {
  const dir = liveFolder(root);
  return dir !== null && (liveContentIsV2(root) || realEntries(dir).length === 0);
}

/** The config the new editor and its canvas read: the live one once that content is the new editor's. */
export const editorConfigFile = (root: string): string =>
  newEditorOwnsLive(root) && process.env[TEST_WORLD_ENV] !== "1" ? LIVE_CONFIG : TEST_WORLD_CONFIG;
