/**
 * Who gets the notes of each vault folder (R-118): the DM's choices, saved with the
 * world (`vaultFolders` in world.yaml). Sync and the list of the vault's hidden names
 * (`scripts/atlas/vaultNames.ts`) both ask the rule made here, so they can't differ.
 *
 * Only a saved choice shows a note to players. A folder nobody chose for, one that got
 * another name and a value that means nothing are all DM only.
 *
 * Relative imports only: the dev server's config loads this file.
 */
import { isIgnoredPath, PLAYER_VAULT_FOLDERS } from "./inferType";

/** `skip`: Sync doesn't read it. Its notes' names still count as hidden. */
export type FolderSees = "players" | "dm" | "skip";

/** Folder, from the vault's root, to who gets its notes. */
export type VaultFolders = Record<string, FolderSees>;

/** Who gets a note, by its path in the vault. */
export type FolderRule = (relPath: string) => FolderSees;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const readSees = (v: unknown): FolderSees => (v === "players" || v === "skip" ? v : "dm");

/** One spelling for a folder: no letter case, slashes one way, accents written one way. */
export const folderKey = (folder: string): string =>
  folder.normalize("NFC").split(/[\\/]/).filter(Boolean).join("/").toLowerCase();

/** The choices by `folderKey`. Two for one folder: the one that shows least. */
function byKey(saved: unknown): Map<string, FolderSees> {
  const out = new Map<string, FolderSees>();
  if (!isRecord(saved)) return out;
  for (const [folder, value] of Object.entries(saved)) {
    const key = folderKey(folder);
    const sees = readSees(value);
    const had = out.get(key);
    if (!key || had === "skip" || (had === "dm" && sees === "players")) continue;
    out.set(key, sees);
  }
  return out;
}

/** The choice of the closest folder that has one; null when none has. */
function closestChoice(saved: unknown): (relPath: string) => FolderSees | null {
  const chosen = byKey(saved);
  return (relPath) => {
    // The DM's own folders (`_dm`, session notes) and templates are never read, whatever is chosen.
    if (isIgnoredPath(relPath)) return "skip";
    const folders = folderKey(relPath).split("/").slice(0, -1);
    // A file in no folder can't be chosen for.
    if (folders.length === 0) return "skip";
    for (let n = folders.length; n > 0; n--) {
      const sees = chosen.get(folders.slice(0, n).join("/"));
      if (sees !== undefined) return sees;
    }
    return null;
  };
}

/** The rule of these choices, as the file has them: anything may stand there. */
export function vaultFolderRule(saved: unknown): FolderRule {
  const closest = closestChoice(saved);
  return (relPath) => closest(relPath) ?? "dm";
}

/** Pictures Sync leaves out: also those in a folder nobody chose for, whoever's note shows them. */
export function pictureSkipped(saved: unknown): (relPath: string) => boolean {
  const closest = closestChoice(saved);
  return (relPath) => (closest(relPath) ?? "skip") === "skip";
}

/** What was chosen for this folder itself; undefined when it goes by the folder it is in. */
export const chosenFor = (saved: unknown, folder: string): FolderSees | undefined =>
  byKey(saved).get(folderKey(folder));

/** The choices with one changed. Null takes it away: the folder it is in decides. */
export function withFolderChoice(
  saved: VaultFolders,
  folder: string,
  sees: FolderSees | null,
): VaultFolders {
  const rest = Object.entries(saved).filter(([f]) => folderKey(f) !== folderKey(folder));
  return Object.fromEntries(sees === null ? rest : [...rest, [folder, sees]]);
}

/**
 * What the panel starts with in a world that has no choices yet: how Sync worked before
 * there were any. `read`: the top folders that were ticked.
 */
export const firstFolderChoices = (
  folders: readonly string[],
  read: (folder: string) => boolean,
): VaultFolders =>
  Object.fromEntries(
    folders.map((f) => [
      f,
      !read(f) ? "skip" : PLAYER_VAULT_FOLDERS.has(f.toLowerCase()) ? "players" : "dm",
    ]),
  );
