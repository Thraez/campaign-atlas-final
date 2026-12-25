import picomatch from "picomatch";
import { isIgnoredPath } from "./inferType";

const isPattern = (entry: string) => /[*?[\]{}!]/.test(entry);

/** `path` is the folder or file `name`, or inside it, wherever in the vault that is. */
function isNamed(path: string, name: string): boolean {
  const p = `/${path}/`;
  return p.includes(`/${name}/`) || p.endsWith(`/${name}.md/`);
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
    .map((e) =>
      e
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, "")
        .toLowerCase(),
    )
    .filter(Boolean);
  const match = picomatch(globs.length ? globs : ["__never__"], { nocase: true, dot: true });
  return (relPath) =>
    isIgnoredPath(relPath) ||
    match(relPath) ||
    names.some((n) => isNamed(relPath.toLowerCase(), n));
}
