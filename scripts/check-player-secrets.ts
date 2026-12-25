/**
 * Player-secrets leak scan. Fails publish when a player artifact still carries
 * what the secret pipeline must remove:
 *   - a forbidden field (`reveal`, `password`, `for`) on any entity's secret in
 *     the player atlas.json, which may hold only the locked (ciphertext) form;
 *   - an unstripped `{{secret:id}}` marker in any text file under the dir,
 *     the player JSON included.
 *   - with `config`: a line of a secret's hidden text, or a player key, as
 *     written in the content folder (a key also as `ATLAS_CHARACTER_KEYS`
 *     gives it, R-105), anywhere in a text file. Lines under
 *     24 letters and passwords aren't searched for: a password is often the
 *     answer to a riddle, and so a word the players' text holds. What is found
 *     is named by note and secret, never quoted.
 *   - with `config`: a line of a `%%` part these players weren't given (R-118,
 *     `atlas/unshownParts.ts`), anywhere as above; a shorter one in the text of its own note.
 *
 * The dir is the built site (`dist`, JSON in `dist/atlas/`) or the source store
 * (`public/atlas`); see `atlas/playerArtifact.ts`. The scan registry passes
 * which one; run by hand, the layout is inferred from where atlas.json sits.
 *
 * Exit codes:
 *   0   clean, or no `<dir>` at all
 *   13  leak found, or something that cannot be checked: atlas.json or
 *       search-index.json not valid JSON, a built site (`layout: "built-site"`)
 *       with no `atlas/atlas.json`, a file or dir that cannot be read, an
 *       `ATLAS_CHARACTER_KEYS` that cannot be read
 */
import fs from "node:fs";
import path from "node:path";
import { hasSecretMarker } from "../src/atlas/content/dmMarkup";
import {
  CHARACTER_KEYS_VARIABLE,
  characterKeysPath,
  GithubKeysError,
  parseCharacterKeys,
  parseGithubKeys,
  type CharacterKeyEntry,
} from "../src/atlas/secrets/characterKeysFile";
import { readNote } from "../src/atlas/content/readNote";
import { parseSecrets } from "./atlas/parseFrontmatter";
import { readContentFiles } from "./atlas/readContentFiles";
import { decodeForSearch, kindOf, textSearch, type SecretEntry } from "./atlas/secretSearch";
import { unshownParts, type UnshownParts } from "./atlas/unshownParts";
import { listTextFiles, locatePlayerAtlas, type ArtifactLayout } from "./atlas/playerArtifact";

export interface RunOpts {
  dir: string;
  /** Where atlas.json must be; inferred when absent (a run by hand). */
  layout?: ArtifactLayout;
  /** `atlas.config.json`: its content folder says which texts must not be there. */
  config?: string;
  /**
   * Whose output it is: says which `%%` parts these players may read. Without it none, unless the
   * content has a single campaign.
   */
  campaign?: string;
}

/** Fields that must not appear on a PlayerSecret object in any player artifact. */
const FORBIDDEN_KEYS = ["reveal", "password", "for"];

interface PlayerSecret {
  id?: string;
  lockType?: string;
  reveal?: unknown;
  password?: unknown;
  for?: unknown;
  [k: string]: unknown;
}

const MIN_LINE = 24;
const MIN_KEY = 8;

/** Every hidden line and player key of the content folder, by where it is written. */
function hiddenTexts(
  config: string,
  campaign?: string,
): { texts: SecretEntry[]; parts: UnshownParts } {
  const { contentRoot } = JSON.parse(fs.readFileSync(config, "utf8")) as { contentRoot: string };
  const contentDir = path.resolve(path.dirname(config), contentRoot);
  const out: SecretEntry[] = [];
  const notes = readContentFiles(contentDir, path.dirname(config)).map((f) =>
    readNote(f.raw, f.relPath),
  );
  for (const f of notes) {
    for (const s of parseSecrets(f.atlas.secrets, f.relPath, []) ?? []) {
      for (const line of s.reveal.split(/\r?\n/)) {
        // Without its Markdown at the ends, as a rendered page would have it.
        const name = line.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
        if (name.length < MIN_LINE) continue;
        const source = `${f.relPath}, secret "${s.id}"`;
        // Also as a reader sees it: the search reads the players' text that way too.
        for (const n of new Set([name, decodeForSearch(name, false), decodeForSearch(name)])) {
          if (n.length >= MIN_LINE) out.push({ name: n, source, field: "title" });
        }
      }
    }
  }
  const parts = unshownParts(notes, config, contentDir, campaign);
  return { texts: [...out, ...parts.lines, ...playerKeys(contentDir)], parts };
}

/** A world's keys file, in whatever letter case: Linux tells `_DM` from `_dm`, and a key is a key. */
function keysFilesOf(contentDir: string, world: string): string[] {
  const named = (dir: string, name: string) =>
    fs
      .readdirSync(dir)
      .filter((n) => n.toLowerCase() === name)
      .map((n) => path.join(dir, n));
  const file = characterKeysPath(contentDir, world);
  return named(path.join(contentDir, world), path.basename(path.dirname(file)))
    .filter((dir) => fs.statSync(dir).isDirectory())
    .flatMap((dir) => named(dir, path.basename(file)));
}

/** Every player key of the content folder and of `ATLAS_CHARACTER_KEYS`, as a text to look for. */
export function playerKeys(contentDir: string): SecretEntry[] {
  const out: SecretEntry[] = [];
  const lookFor = (entries: CharacterKeyEntry[], source: string) => {
    for (const { key } of entries) {
      if (key.length >= MIN_KEY) out.push({ name: key, source, field: "title" });
    }
  };
  // Also of a world with its own file: a key is a key. The world isn't named, as the value isn't quoted.
  for (const given of parseGithubKeys(process.env[CHARACTER_KEYS_VARIABLE]).values()) {
    lookFor(given, `the player keys in ${CHARACTER_KEYS_VARIABLE}`);
  }
  const worlds = fs.readdirSync(contentDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const { name: world } of worlds) {
    for (const file of keysFilesOf(contentDir, world)) {
      const keys = parseCharacterKeys(fs.readFileSync(file, "utf8"));
      if (keys.ok) lookFor(keys.entries, `the player keys of ${world}`);
    }
  }
  return out;
}

function scanEntity(entity: Record<string, unknown>): string[] {
  const hits: string[] = [];
  const secrets = entity.secrets;
  if (!Array.isArray(secrets)) return hits;
  for (const s of secrets as PlayerSecret[]) {
    if (typeof s !== "object" || s === null) continue;
    for (const key of FORBIDDEN_KEYS) {
      if (key in s)
        hits.push(`entity "${entity.id}": secret "${s.id}" has forbidden field "${key}"`);
    }
  }
  return hits;
}

function scanAtlasJson(parsed: { entities?: unknown[] }, parts?: UnshownParts): string[] {
  const inText = (e: Record<string, unknown>) =>
    (
      parts?.inNote(String(e.id), `${String(e.body)}\n${decodeForSearch(String(e.bodyHtml))}`) ?? []
    ).map((file) => `entity "${String(e.id)}": its text holds a hidden part of ${file}`);
  return ((parsed.entities ?? []) as Record<string, unknown>[]).flatMap((e) => [
    ...scanEntity(e),
    ...inText(e),
  ]);
}

/** Parse a player JSON file and scan it, or a hit naming the file when it is not valid JSON. */
function scanJson<T>(file: string, scan: (parsed: T) => string[]): string[] {
  let parsed: T;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch (err) {
    return [`${file}: not valid JSON, so it cannot be checked (${(err as Error).message})`];
  }
  return scan(parsed);
}

export function run(opts: RunOpts): number {
  const { dir } = opts;
  if (!fs.existsSync(dir)) return 0;

  const allHits: string[] = [];
  let hidden: SecretEntry[] = [];
  let parts: UnshownParts | undefined;
  try {
    if (opts.config) {
      ({ texts: hidden, parts } = hiddenTexts(path.resolve(opts.config), opts.campaign));
    }
  } catch (err) {
    if (!(err instanceof GithubKeysError)) throw err;
    allHits.push(err.message);
  }

  const located = locatePlayerAtlas(dir, opts.layout);
  if (located) {
    allHits.push(
      ...scanJson(located.atlasJson, (a: { entities?: unknown[] }) => scanAtlasJson(a, parts)),
    );
    const searchIndex = path.join(located.atlasDir, "search-index.json");
    // Parsed for validity only: its markers are found by the text scan below.
    if (fs.existsSync(searchIndex)) allHits.push(...scanJson(searchIndex, () => []));
  } else if (opts.layout === "built-site") {
    allHits.push(`${dir}: no atlas/atlas.json, so the built site cannot be checked`);
  }

  // Every text file, the player JSON included, for unstripped markers. What
  // cannot be read cannot be certified.
  const search = textSearch(hidden);
  const { files, unreadable } = listTextFiles(dir, "check-player-secrets");
  for (const d of unreadable) allHits.push(`${d}: dir could not be read`);
  for (const file of files) {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (err) {
      allHits.push(`${file}: could not be read (${(err as Error).message})`);
      continue;
    }
    if (hasSecretMarker(text)) allHits.push(`${file}: contains unstripped {{secret:}} marker`);
    for (const source of new Set(search(text, kindOf(file)).map((h) => h.source))) {
      allHits.push(`${file}: holds hidden text in the clear, from ${source}`);
    }
  }

  if (allHits.length > 0) {
    console.error("\ncheck-player-secrets: LEAK DETECTED");
    for (const h of allHits) console.error(`  ✗ ${h}`);
    return 13;
  }
  return 0;
}

if (
  process.argv[1]?.endsWith("check-player-secrets.ts") ||
  process.argv[1]?.endsWith("check-player-secrets.js")
) {
  const dirArg = process.argv[2] ?? "public/atlas";
  process.exit(run({ dir: dirArg }));
}
