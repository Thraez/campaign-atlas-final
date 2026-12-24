/**
 * The names of the vault's DM-only notes (R-79). Sync never writes those notes,
 * so without this list the build takes a link to one for a note not made yet
 * and ships its name as plain text.
 *
 * Only names are kept (file name, title, aliases), in `.local-atlas/`, which
 * git ignores: the repository is public. Every sync that writes replaces its
 * world's list. The build redacts links to these names, and the derived-names
 * scan searches for them. No file (another computer, CI): neither happens.
 */
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { looseNameKey } from "../../src/atlas/content/looseNameKey";
import { readNote, type Note } from "../../src/atlas/content/readNote";
import { fileStem, vaultNameOf } from "../../src/atlas/content/vaultFileName";
import { hasVaultSourceMarker } from "../../src/atlas/import/vaultSourceMarker";
import { defaultVisibilityForVaultPath, isIgnoredPath } from "../../src/atlas/import/inferType";

export const VAULT_NAMES_FILE = ".local-atlas/vault-names.json";

const MAX_NOTE_BYTES = 1024 * 1024;
/** Folders that hold no notes about the world: a template's name is no secret. */
const NOT_NOTES = /^(\..*|node_modules|(\d+_)?templates)$/i;

export interface VaultNames {
  names: string[];
  /** False when some folder or note couldn't be read: the old names are kept too. */
  complete: boolean;
}

/**
 * The names of every note in the vault that players may not know about,
 * whatever folders Sync was given: the skipped folders, and each note that is
 * neither tagged for players nor in a player folder. `hiddenInAtlas` are vault
 * paths whose atlas note is hidden, whatever the vault says. A name a note for
 * players has too is left out.
 */
export function collectVaultNames(
  vaultRoot: string,
  hiddenInAtlas: ReadonlySet<string> = new Set(),
): VaultNames {
  const root = fs.realpathSync(vaultRoot);
  const secret = new Map<string, string>();
  const open = new Set<string>();
  let complete = true;

  const add = (rel: string, raw: string) => {
    const note = readNote(raw, rel);
    const forPlayers =
      !isIgnoredPath(rel) && !hiddenInAtlas.has(rel) && note.parseError === undefined
        ? note.visibilityTagged
          ? !note.isSecret
          : note.atlas.publish !== false && defaultVisibilityForVaultPath(rel) === "player"
        : false;
    for (const name of [fileStem(rel), note.title, ...note.aliases]) {
      const key = looseNameKey(name);
      if (!key) continue;
      if (forPlayers) open.add(key);
      // Kept as written: the scan looks for the literal name.
      else secret.set(name.trim(), key);
    }
  };
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      complete = false;
      return;
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!NOT_NOTES.test(e.name)) walk(abs);
      } else if (/\.md$/i.test(e.name)) {
        const rel = path.relative(root, abs).split(path.sep).join("/");
        let raw = "";
        try {
          // A link, or a note too large to read, still has a file name.
          if (e.isFile() && fs.statSync(abs).size <= MAX_NOTE_BYTES) {
            raw = fs.readFileSync(abs, "utf8");
          }
        } catch {
          complete = false;
        }
        add(rel, raw);
      }
    }
  };
  walk(root);
  const names = [...secret].filter(([, key]) => !open.has(key)).map(([name]) => name);
  return { names: names.sort(), complete };
}

interface NamesFile {
  version: 1;
  worlds: Record<string, string[]>;
}

/** Null without a file. Throws on one that can't be read: guessing would let names through. */
function readFile(root: string): NamesFile | null {
  const file = path.join(root, VAULT_NAMES_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    const f = JSON.parse(fs.readFileSync(file, "utf8")) as NamesFile;
    const lists = Object.values(f.worlds);
    if (f.version === 1 && lists.every((l) => l.every((n) => typeof n === "string"))) return f;
  } catch {
    // Said below.
  }
  throw new Error(
    `${VAULT_NAMES_FILE} can't be read. Delete it and sync again: it holds the names of the vault's DM-only notes.`,
  );
}

/** Replaces one world's names. `onlyKnown`: only when the world has a list already. */
export function saveVaultNames(
  root: string,
  world: string,
  found: VaultNames,
  opts: { onlyKnown?: boolean } = {},
): void {
  let old: NamesFile | null = null;
  try {
    old = readFile(root);
  } catch {
    // Damaged: this writes a good one.
  }
  const had = new Map(Object.entries(old?.worlds ?? {}));
  if (opts.onlyKnown && !had.has(world)) return;
  const names = found.complete
    ? found.names
    : [...new Set([...(had.get(world) ?? []), ...found.names])].sort();
  const next: NamesFile = { version: 1, worlds: Object.fromEntries(had.set(world, names)) };
  const file = path.join(root, VAULT_NAMES_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

/**
 * The worlds with synced notes whose list this computer doesn't have, because
 * another one synced them. A link there to a DM-only vault note isn't known.
 */
export function worldsWithoutVaultNames(
  root: string,
  notes: readonly { world: string; note: Pick<Note, "atlas"> }[],
): string[] {
  const known = readFile(root)?.worlds ?? {};
  const synced = notes.filter((n) => hasVaultSourceMarker(n.note.atlas));
  const worlds = new Set(synced.map((n) => n.world));
  return [...worlds].filter((w) => !Object.hasOwn(known, w)).sort();
}

/** Every name, id and title in the `_atlas` YAML files: worlds, maps, regions, campaigns. */
function yamlNames(contentDir: string): string[] {
  const out: string[] = [];
  const collect = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") {
      for (const [k, child] of Object.entries(v)) {
        if (typeof child !== "string") collect(child);
        else if (k === "id" || k === "name" || k === "title" || k === "label") out.push(child);
      }
    }
  };
  if (!fs.existsSync(contentDir)) return out;
  for (const rel of fs.readdirSync(contentDir, { recursive: true, encoding: "utf8" })) {
    if (!/(^|[\\/])_atlas[\\/].*\.ya?ml$/i.test(rel)) continue;
    try {
      collect(yaml.load(fs.readFileSync(path.join(contentDir, rel), "utf8")));
    } catch {
      // The build reports it; here its names just don't count.
    }
  }
  return out;
}

/**
 * The vault's DM-only names that nothing in the atlas has. A name the atlas has
 * follows that note's or map's own visibility, which the build and the
 * campaign's must-not-ship list know.
 */
export function unknownVaultNames(
  root: string,
  contentDir: string,
  notes: readonly Pick<Note, "id" | "title" | "aliases" | "atlas">[],
): string[] {
  const file = readFile(root);
  if (!file) return [];
  return namesNotInAtlas(Object.values(file.worlds).flat(), contentDir, notes);
}

/** Of these names, those no note, map or place in the atlas has. */
export function namesNotInAtlas(
  found: readonly string[],
  contentDir: string,
  notes: readonly Pick<Note, "id" | "title" | "aliases" | "atlas">[],
): string[] {
  const held = new Set(
    [
      ...notes.flatMap((n) => [n.id, n.title, ...n.aliases, vaultNameOf(n.atlas) ?? ""]),
      ...yamlNames(contentDir),
    ].map(looseNameKey),
  );
  return [...new Set(found)].filter((n) => !held.has(looseNameKey(n)));
}
