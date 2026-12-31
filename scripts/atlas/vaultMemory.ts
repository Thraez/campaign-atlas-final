/**
 * What the last Check saw in a world's vault (R-118): `.local-atlas/vault-memory.json`, which git
 * ignores. Two questions need it. Is a hidden folder gone, whatever hid it? It may be there under
 * another name. And is this the whole vault, so that the list of hidden names misses none?
 */
import fs from "node:fs";
import path from "node:path";
import { looseNameKey } from "../../src/atlas/content/looseNameKey";
import { lostSkips } from "../../src/atlas/import/ignoreRules";
import {
  folderKey,
  lostHidingChoices,
  vaultFolderRule,
  type FolderRule,
  type VaultNow,
} from "../../src/atlas/import/vaultFolders";
import type { OldNamesWhy, VaultNames } from "./vaultNames";

export const VAULT_MEMORY_FILE = ".local-atlas/vault-memory.json";

/** `unsure`: new inside a folder for players while a hidden one was gone, so hidden as well. */
type FolderWas = "players" | "hidden" | "unsure";

export interface VaultMemory {
  /** Every folder, and the hidden ones that are gone until the DM presses Forget. */
  folders: Record<string, FolderWas>;
  files: string[];
  /**
   * Every note, and those that are gone until the DM says that this is the whole vault. `renamed`:
   * Sync found it under another name. Its old names stay hidden, but nothing is asked about it.
   */
  notes: Record<string, { names: string[]; hidden?: true; renamed?: true }>;
  /** What is under Never read and was found once, or forgotten: its folders are in `folders`. */
  never: string[];
  /** There was a list of hidden names before this: nobody knows whether this is all of that vault. */
  unsure?: true;
}

interface MemoryFile {
  version: 1;
  worlds: Record<string, VaultMemory>;
}

/** Thrown on a damaged file: guessing would show a hidden folder that has another name. */
export class VaultMemoryUnreadableError extends Error {
  constructor() {
    super(
      `${VAULT_MEMORY_FILE} can't be read. It holds which folders of your vault were hidden. Delete it, check again, and look through what is for players.`,
    );
    this.name = "VaultMemoryUnreadableError";
  }
}

function readFile(root: string): MemoryFile {
  const file = path.join(root, VAULT_MEMORY_FILE);
  if (!fs.existsSync(file)) return { version: 1, worlds: {} };
  try {
    const f = JSON.parse(fs.readFileSync(file, "utf8")) as MemoryFile;
    const ok = (m: VaultMemory) =>
      [m.files, m.never].every(Array.isArray) &&
      Object.values(m.folders).every((was) => typeof was === "string") &&
      Object.values(m.notes).every((n) => Array.isArray(n.names));
    if (f.version === 1 && Object.values(f.worlds).every(ok)) return f;
  } catch {
    // Said below.
  }
  throw new VaultMemoryUnreadableError();
}

export function readVaultMemory(root: string, world: string): VaultMemory | null {
  const { worlds } = readFile(root);
  return Object.hasOwn(worlds, world) ? worlds[world] : null;
}

export function saveVaultMemory(root: string, world: string, memory: VaultMemory): void {
  const f = readFile(root);
  const worlds = Object.fromEntries([...Object.entries(f.worlds), [world, memory]]);
  const file = path.join(root, VAULT_MEMORY_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, worlds }), "utf8");
  fs.renameSync(tmp, file);
}

/** Whether an earlier check saw this folder, and it couldn't be a hidden one under another name. */
export function sawFolder(memory: VaultMemory | null): (folder: string) => boolean {
  const were = keysOf(
    Object.entries(memory?.folders ?? {}).flatMap(([f, was]) => (was === "unsure" ? [] : [f])),
  );
  return (folder) => were.has(folderKey(folder));
}

export interface VaultPaths {
  folders: string[];
  files: string[];
}

/** Every folder and file of a vault. Obsidian itself doesn't see what is in one like `.trash`. */
export function vaultPaths(vaultRoot: string): VaultPaths {
  const out: VaultPaths = { folders: [], files: [] };
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(vaultRoot, dir), { withFileTypes: true });
    } catch {
      return; // What was in it counts as gone.
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) {
        out.folders.push(rel);
        walk(rel);
      } else out.files.push(rel);
    }
  };
  walk("");
  return out;
}

const keysOf = (paths: readonly string[]) => new Set(paths.map(folderKey));
const isIn = (folder: string, other: string) =>
  `${folderKey(folder)}/`.startsWith(`${folderKey(other)}/`);
/** Any note in the folder, to ask a rule about the folder itself. */
const noteIn = (folder: string) => `${folder}/x.md`;

/** Every folder these files are in, however deep. */
const foldersOf = (files: readonly string[]) => [
  ...new Set(
    files.flatMap((f) => {
      const parts = f.split("/").slice(0, -1);
      return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    }),
  ),
];

/** The DM looked: this folder, or this entry under Never read, is gone for good. */
export function forgetLost(memory: VaultMemory | null, names: readonly string[]) {
  return (
    memory && {
      ...memory,
      folders: Object.fromEntries(
        Object.entries(memory.folders).filter(([f]) => !names.some((n) => isIn(f, n))),
      ),
      never: [...new Set([...memory.never, ...names])],
    }
  );
}

/** What the DM decided, before anybody looks at who sees what. */
export interface VaultRules {
  /** The choices per folder, as saved. */
  saved: unknown;
  /** The Never read list, and what it matches. */
  never: readonly string[];
  ignored: (relPath: string) => boolean;
}

/** The remembered folders that are gone and were hidden, or would be now. */
function goneHidden(memory: VaultMemory | null, { folders }: VaultPaths, rules: VaultRules) {
  const there = keysOf(folders);
  const rule = vaultFolderRule(rules.saved);
  return Object.entries(memory?.folders ?? {}).flatMap(([f, was]) => {
    const hides = was !== "players" || rule(noteIn(f)) !== "players" || rules.ignored(noteIn(f));
    return hides && !there.has(folderKey(f)) ? [f] : [];
  });
}

/** What the folder rule asks of the vault. `shown`: the notes there that players have for their folder. */
export function vaultNow(
  memory: VaultMemory | null,
  vault: VaultPaths,
  rules: VaultRules,
  shown: readonly string[],
): VaultNow {
  const gone = [
    ...goneHidden(memory, vault, rules),
    ...lostHidingChoices(rules.saved, vault.folders),
  ];
  // Only the highest of them, once.
  const lost = gone.filter(
    (f, i) => !gone.some((g, j) => isIn(f, g) && (folderKey(f) !== folderKey(g) || j < i)),
  );
  // One that never matched anything here: nothing says which folder it was.
  const entries = rules.never.filter(
    (e) => !memory?.never.includes(e) && lostSkips([e], gone).length > 0,
  );
  const there = keysOf(vault.files);
  const unsure = keysOf(
    Object.entries(memory?.folders ?? {}).flatMap(([f, was]) => (was === "unsure" ? [f] : [])),
  );
  return {
    lost: [...lost, ...lostSkips(entries, [...vault.folders, ...vault.files])],
    known: [
      ...foldersOf(shown),
      ...foldersOf((memory?.files ?? []).filter((f) => there.has(folderKey(f)))).filter(
        (f) => !unsure.has(folderKey(f)),
      ),
    ],
  };
}

export interface VaultLook {
  /** What to remember of the vault from now on. */
  memory: VaultMemory | null;
  /** Null when this is known to be the whole vault, and all of it could be opened. */
  why: OldNamesWhy | null;
  /** The names of hidden notes that aren't in the vault now. */
  goneNames: string[];
  /** Of those, the old names of notes that only have another name now, by their old path. */
  renamed: Record<string, string[]>;
}

/**
 * Whether this is the whole vault the last check saw, and what to remember of it.
 *
 * Every hidden note a check ever saw is remembered, also one of a vault that may be another. Its
 * names stay hidden until one of these, and nothing else lets one go (R-132):
 * - the note is there, can be read, and doesn't have the name any more;
 * - a note for players has the name;
 * - the note is missing and the DM says so: `isWhole`, of the notes in `saidGone`, or without that
 *   of all that are missing but the renamed ones.
 *
 * `rule`: who gets each folder now. `hadNames`: there is a list of hidden names already.
 * `followed`: the notes that Sync found under another name; `sure`: not by a guess.
 */
export function lookAtVault(
  memory: VaultMemory | null,
  vault: VaultPaths,
  rules: VaultRules,
  now: VaultNow,
  found: VaultNames,
  {
    rule,
    hadNames,
    isWhole,
    saidGone,
    followed,
    sure,
  }: {
    rule: FolderRule;
    hadNames: boolean;
    isWhole: boolean;
    saidGone?: readonly string[];
    followed: readonly string[];
    sure: readonly string[];
  },
): VaultLook {
  const seen = new Map(Object.entries(found.notes));
  // An empty folder is nobody's whole vault.
  const said = isWhole && seen.size > 0;
  const saidAll = said && saidGone === undefined;
  const moved = keysOf(sure);
  const all = Object.entries(memory?.notes ?? {}).map(
    ([p, n]) => [p, moved.has(folderKey(p)) ? { ...n, renamed: true as const } : n] as const,
  );
  const there = keysOf(vault.files);
  const names = new Set([...found.names, ...found.open].map(looseNameKey));
  // Not while all its names are in the vault: it may only have moved.
  const isGone = ([p, n]: (typeof all)[number]) =>
    !there.has(folderKey(p)) && !n.names.every((name) => names.has(looseNameKey(name)));
  const forgotten = keysOf(saidGone ?? []);
  // Only what the DM answered for is let go.
  const before = all.filter(([p, n]) => {
    const answered = saidGone ? forgotten.has(folderKey(p)) : !n.renamed;
    return !(said && answered && isGone([p, n]));
  });
  const gone = before.filter(isGone);
  // Other notes have all its names now, so it is asked about once they don't. Not when players may
  // know them, or when one of the same file name has them all: then that is the note.
  const open = new Set(found.open.map(looseNameKey));
  const fileOf = (p: string) => folderKey(path.posix.basename(p));
  const elsewhere = before.filter(([p, n]) => {
    if (there.has(folderKey(p)) || isGone([p, n])) return false;
    const allIn = (names: ReadonlySet<string>) => n.names.every((x) => names.has(looseNameKey(x)));
    const isMoved = ([q, s]: [string, { names: string[]; hidden?: true }]) =>
      s.hidden && fileOf(q) === fileOf(p) && allIn(new Set(s.names.map(looseNameKey)));
    return !allIn(open) && ![...seen].some(isMoved);
  });
  // Another vault, or one that hardly started to download: it says nothing about this one.
  // Only what the last check saw counts: every old name stays in `notes`, so those add up.
  const last = keysOf(memory?.files ?? []);
  const known = keysOf(followed);
  const wasThere = all.filter(([p]) => last.has(folderKey(p)));
  const left = gone.filter(
    ([p, n]) => last.has(folderKey(p)) && !known.has(folderKey(p)) && !n.renamed,
  );
  const isOther = !saidAll && left.length * 2 > wasThere.length;
  const hidden = gone.filter(([p, n]) => n.hidden || rule(p) !== "players");
  const missing = (isOther ? gone : hidden).filter(([, n]) => !n.renamed);
  const unsure = !saidAll && (memory ? memory.unsure === true : hadNames);
  const why: OldNamesWhy | null = found.unopened
    ? { unopened: found.unopened }
    : missing.length > 0
      ? {
          missing: missing.map(([p]) => p).sort(),
          // More of them, or most of the vault, may be one that is still downloading.
          ...(!isOther && missing.length <= 5 && { deleted: true }),
        }
      : unsure
        ? "unsure"
        : null;
  const goneNames = hidden.flatMap(([, n]) => n.names);
  const renamed = Object.fromEntries(
    hidden.flatMap(([p, n]) => (n.renamed ? [[p, n.names] as const] : [])),
  );
  const asChosen = vaultFolderRule(rules.saved);
  const byNow = vaultFolderRule(rules.saved, now);
  const partly = new Set(
    vault.files.filter(rules.ignored).map((f) => folderKey(path.posix.dirname(f))),
  );
  const was = (f: string): FolderWas =>
    asChosen(noteIn(f)) !== "players" || rules.ignored(noteIn(f))
      ? "hidden"
      : byNow(noteIn(f)) !== "players"
        ? "unsure"
        : partly.has(folderKey(f))
          ? "hidden"
          : "players";
  if (isOther && memory) {
    // It may still be this one, so what it hides is remembered too: the next check asks about it.
    const hiding = vault.folders
      .map((f) => [f, was(f)] as const)
      .filter(([, w]) => w !== "players");
    const folders = { ...memory.folders, ...Object.fromEntries(hiding) };
    const notes = Object.fromEntries(before);
    for (const [p, n] of seen) {
      if (!n.hidden) continue;
      const old = Object.hasOwn(notes, p) ? notes[p].names : [];
      notes[p] = { names: [...new Set([...n.names, ...old])], hidden: true };
    }
    return { memory: { ...memory, folders, notes }, why, goneNames, renamed };
  }
  const old = new Map(before);
  return {
    why,
    goneNames,
    renamed,
    memory: {
      folders: Object.fromEntries([
        ...goneHidden(memory, vault, rules).map((f) => [f, "hidden"] as const),
        ...vault.folders.map((f) => [f, was(f)] as const),
      ]),
      files: vault.files,
      notes: Object.fromEntries([
        ...gone,
        ...elsewhere,
        // Some of its names may be missing when it can't be read.
        ...[...seen].map(([p, n]) => [
          p,
          found.complete
            ? n
            : { ...n, names: [...new Set([...n.names, ...(old.get(p)?.names ?? [])])] },
        ]),
      ]),
      never: [
        ...new Set([...(memory?.never ?? []), ...rules.never.filter((e) => !now.lost.includes(e))]),
      ],
      ...(unsure && { unsure }),
    },
  };
}
