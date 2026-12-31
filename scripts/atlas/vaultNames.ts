/**
 * The names of the vault's DM-only notes (R-79). Sync never writes those notes,
 * so without this list the build takes a link to one for a note not made yet
 * and ships its name as plain text.
 *
 * Only names are kept (file name, title, aliases), in `.local-atlas/`, which
 * git ignores: the repository is public. Every sync that writes replaces its
 * world's list. The build redacts links to these names, and the derived-names
 * scan searches for them. No file (another computer, CI): neither happens, so
 * Sync takes such links out of the atlas's copies (`takeOutNames.ts`, R-81) and
 * a build that has the list stops on one that is left.
 */
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { looseNameKey } from "../../src/atlas/content/looseNameKey";
import { readNote, type Note } from "../../src/atlas/content/readNote";
import { noteIsSecret } from "../../src/atlas/content/visibility";
import { fileStem, vaultNameOf } from "../../src/atlas/content/vaultFileName";
import { hasVaultSourceMarker } from "../../src/atlas/import/vaultSourceMarker";
import { defaultVisibilityForVaultPath } from "../../src/atlas/import/inferType";
import { choicesKey, wholeVaultButton, type FolderRule } from "../../src/atlas/import/vaultFolders";

export const VAULT_NAMES_FILE = ".local-atlas/vault-names.json";

const MAX_NOTE_BYTES = 1024 * 1024;
/** Folders that hold no notes about the world: a template's name is no secret. */
const NOT_NOTES = /^(\..*|node_modules|(\d+_)?templates)$/i;

export interface VaultNames {
  names: string[];
  /** The names of the notes players may know about. */
  open: string[];
  /** False when some folder or note couldn't be read: the old names are kept too. */
  complete: boolean;
  /** The folders and files that couldn't even be opened: a name may be missing. */
  unopened?: string[];
  /** Each note by its path. */
  notes: Record<string, FoundNote>;
}

export interface FoundNote {
  names: string[];
  /** Players may not know them. */
  hidden?: true;
  /** It may have more names, and be hidden: too large or a link (`all`), or only its properties can't be read. */
  unread?: "all" | "properties";
  /** A file without anything in it, as one that is still downloading. */
  empty?: true;
}

/** The names players may not know, and those they may. A name a note for players has too is no secret. */
export function splitNames(
  notes: Record<string, Pick<FoundNote, "names" | "hidden">>,
): Pick<VaultNames, "names" | "open"> {
  const secret = new Map<string, string>();
  const open = new Map<string, string>();
  for (const { names, hidden } of Object.values(notes)) {
    for (const name of names) {
      const key = looseNameKey(name);
      if (!key) continue;
      if (!hidden) open.set(key, name.trim());
      // Kept as written: the scan looks for the literal name.
      else secret.set(name.trim(), key);
    }
  }
  const names = [...secret].filter(([, key]) => !open.has(key)).map(([name]) => name);
  return { names: names.sort(), open: [...open.values()].sort() };
}

/**
 * The names of every note in the vault that players may not know about,
 * whatever folders Sync was given: the skipped folders, and each note that is
 * neither tagged for players nor in a folder for players. `rule`: the world's
 * choices per folder, the same rule Sync reads by (R-118). `hiddenInAtlas` are vault
 * paths whose atlas note is hidden, whatever the vault says. A name a note for
 * players has too is left out.
 */
export function collectVaultNames(
  vaultRoot: string,
  rule: FolderRule,
  hiddenInAtlas: ReadonlySet<string> = new Set(),
): VaultNames {
  const root = fs.realpathSync(vaultRoot);
  let complete = true;
  const unopened: string[] = [];
  const notes: VaultNames["notes"] = {};
  const relOf = (abs: string) => path.relative(root, abs).split(path.sep).join("/");

  /** `raw`: null for a note that isn't read. */
  const add = (rel: string, raw: string | null) => {
    const note = readNote(raw ?? "", rel);
    // Its title or aliases may be missing, so what was known of it stays (`vaultMemory.ts`).
    const unread = raw === null || note.parseError !== undefined;
    if (unread) complete = false;
    const forPlayers =
      rule(rel) !== "skip" && !hiddenInAtlas.has(rel) && note.parseError === undefined
        ? note.visibilityTagged
          ? !note.isSecret
          : !noteIsSecret("player", note.atlas) &&
            defaultVisibilityForVaultPath(rel, rule) === "player"
        : false;
    const names = [fileStem(rel), note.title, ...note.aliases];
    if (note.parseError !== undefined) {
      names.push(...namesInRawText(raw ?? ""));
    }
    notes[rel] = {
      names: [...new Set(names)],
      ...(!forPlayers && { hidden: true }),
      ...(unread && { unread: raw === null ? "all" : "properties" }),
      ...(raw === "" && { empty: true }),
    };
  };
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      complete = false;
      unopened.push(relOf(dir));
      return;
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!NOT_NOTES.test(e.name)) walk(abs);
      } else if (/\.md$/i.test(e.name)) {
        const rel = relOf(abs);
        let raw: string | null = null;
        try {
          // A link, or a note too large to read, still has a file name.
          if (e.isFile() && fs.statSync(abs).size <= MAX_NOTE_BYTES) {
            raw = fs.readFileSync(abs, "utf8");
          }
        } catch {
          complete = false;
          unopened.push(rel);
        }
        add(rel, raw);
      }
    }
  };
  walk(root);
  return {
    ...splitNames(notes),
    complete,
    ...(unopened.length > 0 && { unopened }),
    notes,
  };
}

/** One name as YAML writes it: quoted or not, with an anchor before it or a comment after it. */
function plainName(text: string): string {
  const t = text.trim().replace(/^&\S+\s+/, "");
  const double = /^"((?:[^"\\]|\\.)*)"/.exec(t);
  if (double) return double[1].replace(/\\(.)/g, "$1").trim();
  const single = /^'((?:[^']|'')*)'/.exec(t);
  if (single) return single[1].replace(/''/g, "'").trim();
  const comment = t.search(/\s#/);
  return (comment === -1 ? t : t.slice(0, comment)).replace(/^["']|["']$/g, "").trim();
}

/** `[The Crow, "Varn, the Old"]` at its commas, but not at one inside quotes. */
const listParts = (text: string): string[] =>
  text.replace(/^\s*\[/, "").match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[^,\]]*|[^,\]]+/g) ?? [];

const NAME_KEY = /^\s*["']?(title|alias|aliases)["']?\s*:(?=\s|$)(.*)$/i;
const ANY_KEY = /^\s*["']?[\w-][\w -]*["']?\s*:(?:\s|$)/;
const MERGE_MARK = /^(?:<{7}|={7}|>{7}|\|{7})(?:\s|$)/;

/**
 * The titles and aliases that stand in properties YAML can't read: both sides of a git merge, a line
 * with a stray quote. Taken from the text line by line, so a name may come with something extra or in
 * two forms; it is only ever added to the names to keep back. A list ends at the next property:
 * an ordinary word on it would stop every Publish.
 */
export function namesInRawText(raw: string): string[] {
  const names: string[] = [];
  const add = (text: string) => {
    const name = plainName(text);
    // A sign or two is no name: the build would search every page for it.
    if (looseNameKey(name).length > 2) names.push(name);
  };
  const all = raw.split(/\r?\n/);
  const start = all.findIndex((l) => l.replace(/^\uFEFF/, "").trim() === "---");
  if (start === -1) return [];
  // A merge of two whole notes has the properties of both, each between its own lines.
  const merged = all.some((l) => MERGE_MARK.test(l));
  const lines = all.slice(start + 1).filter((l) => !MERGE_MARK.test(l));

  /** The lines that belong to the property before them, from `at`. */
  const below = (at: number, belongs: (line: string) => boolean): string[] => {
    let end = at;
    while (end < lines.length && lines[end].trim() !== "---" && belongs(lines[end])) end++;
    return lines.slice(at, end);
  };
  const isItem = (l: string) => /^\s*-\s/.test(l);
  const isText = (l: string) => /^\s+\S/.test(l) && !ANY_KEY.test(l);

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      if (merged) continue;
      break;
    }
    // `atlas: { title: Old Varn, aliases: [The Crow] }`
    const inBraces = /^\s*[\w-]+\s*:\s*\{(.*)$/.exec(lines[i]);
    if (inBraces) {
      for (const m of inBraces[1].matchAll(
        /\b(?:title|alias|aliases)\s*:\s*(\[[^\]]*|"[^"]*"|'[^']*'|[^,}]*)/gi,
      )) {
        listParts(m[1]).forEach(add);
      }
      continue;
    }
    const key = NAME_KEY.exec(lines[i]);
    if (!key) continue;
    const value = key[2].trim();
    if (key[1].toLowerCase() === "title") {
      // `title: >-`, or nothing, has the title on the lines below.
      if (/^(?:[>|][-+\d]*)?(?:\s*#.*)?$/.test(value)) {
        add(
          below(i + 1, isText)
            .map((l) => l.trim())
            .join(" "),
        );
      } else add(value);
    } else if (value.startsWith("[")) {
      const rest = value.includes("]")
        ? []
        : below(i + 1, (l) => l.trim() !== "" && !ANY_KEY.test(l) && !isItem(l));
      listParts([value, ...rest].join(" ")).forEach(add);
    } else if (value === "" || value.startsWith("#") || value.startsWith("&")) {
      // An empty line or a comment doesn't end the list when another name follows it.
      const list = below(i + 1, (l) => isItem(l) || /^\s*(?:#.*)?$/.test(l));
      if (!lines.slice(i + 1).some((l) => l.trim() === "---")) {
        // Without an end to the properties, what comes after an empty line may be the note's text.
        const empty = list.findIndex((l) => l.trim() === "");
        if (empty !== -1) list.length = empty;
      }
      for (const l of list.filter(isItem)) add(l.replace(/^\s*-\s+/, ""));
    } else {
      // `aliases: Varn, the Old` is one name or two.
      add(value);
      if (value.includes(",")) listParts(value).forEach(add);
    }
  }
  return names;
}

interface NamesFile {
  version: 1;
  worlds: Record<string, string[]>;
  /**
   * The folder choices each world's list was made with (`choicesKey`). A world that isn't here
   * has a list from before there were any. With other choices the list may miss a name.
   */
  madeWith?: Record<string, string>;
  /** Why the last check of a world's vault couldn't note its choices down (`OldNamesWhy`). */
  waits?: Record<string, OldNamesWhy>;
}

/**
 * Why a check may not have seen every name in the vault: these couldn't be opened, these notes
 * were there before (`deleted`: a few, and the rest is there), or nothing remembers what was there (`vaultMemory.ts`).
 */
export type OldNamesWhy =
  { unopened: string[] } | { missing: string[]; deleted?: boolean } | "unsure";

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

type FoundNames = Pick<VaultNames, "names" | "complete"> & Partial<VaultNames>;

const NO_FILE: NamesFile = { version: 1, worlds: {} };

/** What the file has; nothing from a damaged one, which the next sync replaces. */
function savedFile(root: string): NamesFile {
  try {
    return readFile(root) ?? NO_FILE;
  } catch {
    return NO_FILE;
  }
}

/** Whether there is a list for this world, or one that can't be read. */
export function hasVaultNames(root: string, world: string): boolean {
  try {
    return Object.hasOwn(readFile(root)?.worlds ?? {}, world);
  } catch {
    return true;
  }
}

/** One world's names: the old ones stay when the vault may not be all there, but for one players may know. */
function worldNames(old: readonly string[] = [], found: FoundNames, isWhole: boolean): string[] {
  if (found.complete && isWhole) return found.names;
  const open = new Set(found.open?.map(looseNameKey));
  const kept = old.filter((n) => !open.has(looseNameKey(n)));
  return [...new Set([...kept, ...found.names])].sort();
}

/** Every world's names as the list will have them once `saveVaultNames` ran with these. */
export function vaultNamesWith(
  root: string,
  world: string,
  found: FoundNames,
  isWhole: boolean,
): string[] {
  const { [world]: old, ...others } = savedFile(root).worlds;
  return [...worldNames(old, found, isWhole), ...Object.values(others).flat()];
}

/**
 * Replaces one world's names. `seenBefore` false: the folder holds none of the
 * notes synced before, so it may be the wrong one, or not downloaded yet. Then
 * no list is made, which would end Publish's warning. `why`: see `OldNamesWhy`; null when
 * this is known to be the whole vault. Only then a name is taken off, and only then the world's
 * folder `choices`, as its file has them, are noted down: Publish stops until they are.
 */
export function saveVaultNames(
  root: string,
  world: string,
  found: FoundNames,
  {
    seenBefore = true,
    why = null,
    choices,
  }: { seenBefore?: boolean; why?: OldNamesWhy | null; choices?: unknown } = {},
): void {
  const saved = savedFile(root);
  const had = new Map(Object.entries(saved.worlds));
  if (!seenBefore && !had.has(world)) return;
  const names = worldNames(had.get(world), found, why === null);
  const madeWith = new Map(Object.entries(saved.madeWith ?? {}));
  const waits = new Map(Object.entries(saved.waits ?? {}));
  if (why === null) madeWith.set(world, choicesKey(choices));
  if (why === null) waits.delete(world);
  else waits.set(world, why);
  const next: NamesFile = {
    version: 1,
    worlds: Object.fromEntries(had.set(world, names)),
    madeWith: Object.fromEntries(madeWith),
    ...(waits.size > 0 && { waits: Object.fromEntries(waits) }),
  };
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

/** A world's folder choices as its file has them now. */
function choicesNow(contentRoot: string, world: string): unknown {
  const file = path.join(contentRoot, world, "_atlas", "world.yaml");
  if (!fs.existsSync(file)) return undefined;
  const data = yaml.load(fs.readFileSync(file, "utf8")) as { vaultFolders?: unknown } | null;
  return data?.vaultFolders;
}

/**
 * The worlds whose list was made with other folder choices than they have now (R-118). It may miss
 * the name of a note that is DM only by the present ones, so nothing may be published by it.
 */
export function worldsWithOldVaultNames(root: string, contentRoot: string): string[] {
  const file = readFile(root) ?? NO_FILE;
  const was = (w: string) =>
    file.madeWith && Object.hasOwn(file.madeWith, w) ? file.madeWith[w] : "";
  return Object.keys(file.worlds).filter((w) => was(w) !== choicesKey(choicesNow(contentRoot, w)));
}

const some = (paths: readonly string[]) =>
  paths.slice(0, 5).join(", ") + (paths.length > 5 ? ` and ${paths.length - 5} more` : "");

/** What a check missed, and what the DM can do about it. `inSync`: it is said there. */
export function notWholeText(why: OldNamesWhy, inSync = false): string {
  const there = inSync ? "" : " in Sync";
  if (typeof why === "string") {
    return `The atlas doesn't know whether the last check saw your whole vault. If it is the right folder and it has finished downloading, press "${wholeVaultButton()}"${there}.`;
  }
  if ("missing" in why) {
    const { missing } = why;
    const one = missing.length === 1;
    const elsewhere = `${one ? "It" : "They"} may also come from another folder you checked before.`;
    const press = `press "${wholeVaultButton(why.deleted ? missing : undefined)}"${there}.`;
    return why.deleted
      ? `${missing.map(fileStem).join(", ")} ${one ? "isn't" : "aren't"} in your vault any more, or ${one ? "is" : "are"} empty. ${elsewhere} If you deleted, renamed or emptied ${one ? "it" : "them"}, or ${one ? "it is" : "they are"} from there, ${press}`
      : `The last check didn't find ${some(missing)}. Is it the right vault folder, and has it finished downloading? ${elsewhere} If you deleted, renamed or emptied those notes, or they are from there, ${press}`;
  }
  return `The last check couldn't open ${some(why.unopened)}. Make sure you can open ${why.unopened.length === 1 ? "it" : "them"}, then check again.`;
}

/** `name`: the world as the DM calls it. */
export function oldVaultNamesText(root: string, world: string, name = world): string {
  const waits = readFile(root)?.waits ?? {};
  const why = Object.hasOwn(waits, world) ? waits[world] : undefined;
  const first = why === undefined ? "" : ` ${notWholeText(why)}`;
  return `Who gets your vault's folders was changed for ${name} since the last full check of the vault.${first} Open Sync and press Check, then publish again: until then the atlas can't tell which names in your vault are DM only.`;
}

/**
 * The vault's DM-only names that no note of the atlas has as its title, alias
 * or file name, and that players don't get otherwise. A name a note has
 * follows that note's own visibility. `shipping`: the names of what players
 * get besides notes (`shippingNames.ts`), read only when there is a list. A
 * hidden map's, area's or pin's name is not among them: it stays secret.
 * `contentRoot`: throws when a list is older than the folder choices there. Null for
 * what publishes nothing.
 */
export function unknownVaultNames(
  root: string,
  contentRoot: string | null,
  notes: readonly Pick<Note, "title" | "aliases" | "atlas">[],
  shipping: () => readonly string[],
): string[] {
  const old = contentRoot === null ? [] : worldsWithOldVaultNames(root, contentRoot);
  if (old.length > 0) throw new Error(old.map((w) => oldVaultNamesText(root, w)).join(" "));
  const names = Object.values(readFile(root)?.worlds ?? {}).flat();
  return namesNotInAtlas(names, notes, shipping);
}

/** Of these names of DM-only vault notes, those `unknownVaultNames` means. */
export function namesNotInAtlas(
  found: readonly string[],
  notes: readonly Pick<Note, "title" | "aliases" | "atlas">[],
  shipping: () => readonly string[],
): string[] {
  const names = new Set(found);
  if (names.size === 0) return [];
  const held = new Set(
    [
      ...notes.flatMap((n) => [n.title, ...n.aliases, vaultNameOf(n.atlas) ?? ""]),
      ...shipping(),
    ].map(looseNameKey),
  );
  return [...names].filter((n) => !held.has(looseNameKey(n)));
}
