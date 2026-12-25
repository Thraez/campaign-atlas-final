import picomatch from "picomatch";
import { isAttachment } from "../content/attachment";
import { isIgnoredPath } from "./inferType";

const isPattern = (entry: string) => /[*?[\]{}!]/.test(entry);

/** `path` is the folder or file `name`, or inside it, wherever in the vault that is. */
function isNamed(path: string, name: string): boolean {
  const p = `/${path}/`;
  return p.includes(`/${name}/`) || p.endsWith(`/${name}.md/`);
}

const plainName = (entry: string) =>
  entry
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();

/**
 * The folder an entry names: a plain name, or what stands before `/**`. Null for another
 * pattern and for a file. A plain name can be a note's too: only the vault knows.
 */
function folderNamed(entry: string): string | null {
  const name = plainName(entry.replace(/^(\*\*\/)+/, "").replace(/\/\*.*$/, ""));
  return !name || isPattern(name) || name.endsWith(".md") || isAttachment(name) ? null : name;
}

/**
 * The entries that name a folder and match nothing in the vault now: it may be there under
 * another name (R-118). `paths`: every folder and file in it.
 */
export function lostSkips(entries: readonly string[], paths: readonly string[]): string[] {
  const lower = paths.map((p) => p.toLowerCase());
  return entries.filter((e) => {
    const name = folderNamed(e);
    return name !== null && !lower.some((p) => isNamed(p, name));
  });
}

/**
 * Returns a predicate that returns true for vault-relative POSIX paths that
 * should be skipped during a vault scan. Combines:
 *   1. Built-in IGNORED_FOLDERS segments (via inferType.isIgnoredPath).
 *   2. DM-configured picomatch globs (case-insensitive).
 *   3. DM-configured plain names (R-73): a folder or file, with or without its
 *      parents and `.md`.
 */
export function makeIgnore(entries: string[]): (relPath: string) => boolean {
  const globs = entries.filter(isPattern);
  const names = entries
    .filter((e) => !isPattern(e))
    .map(plainName)
    .filter(Boolean);
  const match = picomatch(globs.length ? globs : ["__never__"], { nocase: true, dot: true });
  return (relPath) =>
    isIgnoredPath(relPath) ||
    match(relPath) ||
    names.some((n) => isNamed(relPath.toLowerCase(), n));
}
