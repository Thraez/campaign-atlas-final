/**
 * Who gets the notes of each vault folder (R-118): the DM's choices, saved with the
 * world (`vaultFolders` in world.yaml). Sync and the list of the vault's hidden names
 * (`scripts/atlas/vaultNames.ts`) both ask the rule made here, so they can't differ.
 *
 * Only a saved choice shows a note to players. A folder in none that was chosen for, and
 * a value that means nothing, are DM only. A folder inside one for players goes by that
 * one, but not while a hiding choice names a folder that is gone: it may be that folder
 * under another name (`VaultNow`).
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

/** What the rule has to know of the vault as it is now. */
export interface VaultNow {
  /** Every folder in it, with or without notes, by its path. */
  folders: readonly string[];
  /** The notes still in it that their folder showed to players at the last sync. */
  shown: readonly string[];
  /** What is under Never read and names nothing in it any more (`lostSkips`). */
  lostSkips?: readonly string[];
}

/**
 * The choices that hide something and name no folder in the vault now. Renamed, moved or
 * deleted: nothing says which, so a folder that wasn't there before may be this one.
 */
export function lostHidingChoices(saved: unknown, folders: readonly string[]): string[] {
  const there = new Set(folders.map(folderKey));
  const chosen = byKey(saved);
  return isRecord(saved)
    ? Object.keys(saved).filter((f) => {
        const key = folderKey(f);
        return chosen.has(key) && chosen.get(key) !== "players" && !there.has(key);
      })
    : [];
}

/** The choice of the closest folder that has one; null when none has. */
function closestChoice(saved: unknown, now?: VaultNow): (relPath: string) => FolderSees | null {
  const chosen = byKey(saved);
  const unsure =
    now !== undefined &&
    lostHidingChoices(saved, now.folders).length + (now.lostSkips?.length ?? 0) > 0;
  /** The folders the last sync knew as ones for players, though they have no choice themselves. */
  const known = new Set<string>();
  for (const note of unsure ? now.shown : []) {
    const folders = folderKey(note).split("/").slice(0, -1);
    for (let n = folders.length; n > 0; n--) {
      const folder = folders.slice(0, n).join("/");
      if (chosen.has(folder)) break;
      known.add(folder);
    }
  }
  return (relPath) => {
    // The DM's own folders (`_dm`, session notes) and templates are never read, whatever is chosen.
    if (isIgnoredPath(relPath)) return "skip";
    const folders = folderKey(relPath).split("/").slice(0, -1);
    // A file in no folder can't be chosen for.
    if (folders.length === 0) return "skip";
    for (let n = folders.length; n > 0; n--) {
      const sees = chosen.get(folders.slice(0, n).join("/"));
      if (sees === undefined) continue;
      const guessed = n < folders.length && !known.has(folders.join("/"));
      return sees === "players" && unsure && guessed ? "dm" : sees;
    }
    return null;
  };
}

/** The rule of these choices, as the file has them: anything may stand there. Sync gives `now`. */
export function vaultFolderRule(saved: unknown, now?: VaultNow): FolderRule {
  const closest = closestChoice(saved, now);
  return (relPath) => closest(relPath) ?? "dm";
}

/** Of two rules, for each note the one that shows less. */
export const stricterRule =
  (a: FolderRule, b: FolderRule): FolderRule =>
  (relPath) => {
    const both = [a(relPath), b(relPath)];
    return both.includes("skip") ? "skip" : both.includes("dm") ? "dm" : "players";
  };

/** One text for choices that mean the same; "" when nobody chose yet. */
export const choicesKey = (saved: unknown): string =>
  saved === undefined ? "" : JSON.stringify([...byKey(saved)].sort(([a], [b]) => (a < b ? -1 : 1)));

/** `unsure`: its folder is inside one for players, but may be a hidden one under another name. */
export type PictureFolder = FolderSees | "unsure";

/** Whose folder a picture is in. One in a folder nobody chose for is skipped, whoever's note shows it. */
export function pictureFolder(saved: unknown, now?: VaultNow): (relPath: string) => PictureFolder {
  const closest = closestChoice(saved);
  const rule = vaultFolderRule(saved, now);
  return (relPath) => {
    const sees = closest(relPath) ?? "skip";
    return sees === "players" && rule(relPath) !== "players" ? "unsure" : sees;
  };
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
 * there were any. `read`: the top folders that were ticked, on this computer and for any world.
 * `synced`: what the world's synced notes remember of their top folders, which goes first.
 */
export const firstFolderChoices = (
  folders: readonly string[],
  read: (folder: string) => boolean,
  synced: VaultFolders = {},
): VaultFolders =>
  Object.fromEntries(
    folders.map((f) => [
      f,
      chosenFor(synced, f) ??
        (!read(f) ? "skip" : PLAYER_VAULT_FOLDERS.has(f.toLowerCase()) ? "players" : "dm"),
    ]),
  );
