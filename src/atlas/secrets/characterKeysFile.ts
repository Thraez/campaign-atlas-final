import yaml from "js-yaml";

/**
 * The one reader and writer for `content/<world>/_dm/character-keys.yaml`
 * (DM-only: character name -> secret key). Used by the Character Keys panel,
 * the entity panel's "for:" dropdown and the build (`scripts/build-atlas.ts`),
 * which all find the file with `characterKeysPath` and read it with
 * `parseCharacterKeys`. Pure (js-yaml only), so the build script can import it.
 *
 * Nothing here logs. A parse failure's `error` keeps js-yaml's reason for the
 * DM's panel, and that reason can quote an alias or tag (so a key); `brief`
 * never quotes the file and is what the build may print or report.
 */

/**
 * Where a world's character keys live: `<contentRoot>/<world>/_dm/character-keys.yaml`.
 * `contentRoot` is a path as the caller uses it (`content` in the editor, the
 * absolute content folder in the build); joined with `/`, which Node accepts
 * on Windows too.
 */
export function characterKeysPath(contentRoot: string, world: string): string {
  return `${contentRoot.replace(/[\\/]+$/, "")}/${world}/_dm/character-keys.yaml`;
}

export interface CharacterKeyEntry {
  name: string;
  key: string;
}

export type CharacterKeysParse =
  | {
      ok: true;
      /** Entries that are a name and a key, in file order. */
      entries: CharacterKeyEntry[];
      /** Names whose value isn't a single key (empty, nested map, list). */
      unsupported: string[];
    }
  | {
      ok: false;
      /**
       * For the DM in the editor. May quote the file (js-yaml's reason can
       * name an alias or tag, which can be a key): never put it in a build
       * log or report.
       */
      error: string;
      /** Same failure without the parser's reason: at most a line number. */
      brief: string;
    };

const isScalar = (v: unknown) =>
  typeof v === "number" || typeof v === "boolean" || v instanceof Date;

export function parseCharacterKeys(text: string): CharacterKeysParse {
  let typed: unknown;
  let literal: unknown;
  try {
    typed = yaml.load(text);
    // Failsafe keeps every scalar as the text that was typed, so a hand-edited
    // `Bob: 0123` stays "0123" rather than becoming the number 123.
    literal = yaml.load(text, { schema: yaml.FAILSAFE_SCHEMA });
  } catch (e) {
    if (e instanceof yaml.YAMLException) {
      const line = e.mark ? ` on line ${e.mark.line + 1}` : "";
      return {
        ok: false,
        error: `it isn't valid YAML (${e.reason}${line})`,
        brief: `it isn't valid YAML${line}`,
      };
    }
    return { ok: false, error: "it isn't valid YAML", brief: "it isn't valid YAML" };
  }
  if (typed === null || typed === undefined) return { ok: true, entries: [], unsupported: [] };
  if (typeof typed !== "object" || Array.isArray(typed)) {
    const error = "it isn't a list of names and keys";
    return { ok: false, error, brief: error };
  }
  const literalMap =
    literal && typeof literal === "object" && !Array.isArray(literal)
      ? (literal as Record<string, unknown>)
      : {};
  const entries: CharacterKeyEntry[] = [];
  const unsupported: string[] = [];
  for (const [name, value] of Object.entries(typed as Record<string, unknown>)) {
    if (typeof value === "string") {
      entries.push({ name, key: value });
    } else if (isScalar(value)) {
      const text = literalMap[name];
      entries.push({ name, key: typeof text === "string" ? text : String(value) });
    } else {
      unsupported.push(name);
    }
  }
  return { ok: true, entries, unsupported };
}

/** YAML for the given rows. Blank names are skipped; names are trimmed. */
export function serializeCharacterKeys(entries: readonly CharacterKeyEntry[]): string {
  const obj: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const { name, key } of entries) {
    const trimmed = name.trim();
    if (trimmed) obj[trimmed] = key;
  }
  return yaml.dump(obj);
}

/** The environment variable, and the GitHub secret, a build without the files takes the keys from (R-105). */
export const CHARACTER_KEYS_VARIABLE = "ATLAS_CHARACTER_KEYS";

/** Its message never quotes the value, and it has no `cause`: JSON.parse's own error does quote it. */
export class GithubKeysError extends Error {
  constructor() {
    super(
      `${CHARACTER_KEYS_VARIABLE} can't be read. Copy the value again in the editor (Player keys, Copy for GitHub), and replace the whole secret on GitHub.`,
    );
    this.name = "GithubKeysError";
  }
}

/** Every world's keys as one line of JSON, `{ world: { name: key } }`. Names without a key are left out. */
export function githubKeysValue(
  byWorld: ReadonlyMap<string, readonly CharacterKeyEntry[]>,
): string {
  const worlds = [...byWorld].flatMap(([world, entries]) => {
    const keyed = entries.filter((e) => e.key);
    return keyed.length > 0
      ? [[world, Object.fromEntries(keyed.map((e) => [e.name, e.key]))] as const]
      : [];
  });
  return JSON.stringify(Object.fromEntries(worlds));
}

/** The keys in `value`, by world. Nothing given is no keys; anything else it can't read throws `GithubKeysError`. */
export function parseGithubKeys(value: string | undefined): Map<string, CharacterKeyEntry[]> {
  if (!value?.trim()) return new Map();
  const entriesOf = (v: unknown): [string, unknown][] => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new GithubKeysError();
    return Object.entries(v);
  };
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new GithubKeysError();
  }
  return new Map(
    entriesOf(parsed).map(([world, keys]) => [
      world,
      entriesOf(keys).map(([name, key]) => {
        // A player types it without spaces around it: one with them could never be entered.
        if (typeof key !== "string" || !key || key.trim() !== key) throw new GithubKeysError();
        return { name, key };
      }),
    ]),
  );
}

export interface CharacterKeysRebase {
  /** The DM's rows moved onto the file as it is now. */
  rows: CharacterKeyEntry[];
  /** Names added, removed or given another key on disk since `base` was read. */
  added: string[];
  removed: string[];
  changed: string[];
  /** Of those, the names where the DM's rows win, so a save overwrites the disk. */
  overwritten: string[];
}

/**
 * Move unsaved rows onto a file that changed on disk (a save conflict). `base`
 * is the file as last read, `mine` the rows on screen, `theirs` the file now.
 * A row the DM didn't touch follows the disk (new key, or gone); a row the DM
 * edited, added or removed keeps the DM's version; names added on disk that
 * the DM doesn't have are appended. Blank-name rows are kept as they are.
 */
export function rebaseCharacterKeys(
  base: readonly CharacterKeyEntry[],
  mine: readonly CharacterKeyEntry[],
  theirs: readonly CharacterKeyEntry[],
): CharacterKeysRebase {
  const baseMap = new Map(base.map((e) => [e.name, e.key]));
  const theirsMap = new Map(theirs.map((e) => [e.name, e.key]));
  const mineNames = new Set(mine.map((r) => r.name.trim()).filter(Boolean));

  const rows: CharacterKeyEntry[] = [];
  for (const row of mine) {
    const name = row.name.trim();
    const untouched = name !== "" && baseMap.get(name) === row.key;
    if (!untouched) {
      rows.push(row);
    } else if (theirsMap.has(name)) {
      rows.push({ ...row, key: theirsMap.get(name)! });
    }
  }
  for (const e of theirs) {
    if (!baseMap.has(e.name) && !mineNames.has(e.name)) rows.push(e);
  }

  const added = theirs.filter((e) => !baseMap.has(e.name)).map((e) => e.name);
  const removed = base.filter((e) => !theirsMap.has(e.name)).map((e) => e.name);
  const changed = base
    .filter((e) => theirsMap.has(e.name) && theirsMap.get(e.name) !== e.key)
    .map((e) => e.name);

  const finalMap = new Map<string, string>();
  for (const r of rows) if (r.name.trim()) finalMap.set(r.name.trim(), r.key);
  const overwritten = [...added, ...removed, ...changed].filter(
    (n) => finalMap.get(n) !== theirsMap.get(n),
  );
  return { rows, added, removed, changed, overwritten };
}
