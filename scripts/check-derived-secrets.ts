/**
 * Derived-secret leak scanner.
 *
 * Complements check-no-secrets.ts. Sentinels catch test fixtures, but a real
 * DM secret named "The Drowned Temple of Nepheth" would not be in the static
 * sentinel list — so a regression that accidentally included a hidden
 * entity's title or alias in the search index would still ship.
 *
 * This script derives a list of "must-not-appear" strings from the source
 * vault itself:
 *
 *   - any note the build reads and treats as secret (`readNote`'s `isSecret`:
 *     dm or hidden, no visibility at all (ADR-0001), or atlas.publish: false)
 *   - every note the build never reads (an excluded folder such as `_dm/` or
 *     `_drafts/`, or missed by `include`), whatever its tag, as the build's
 *     cross-reference check treats them: player notes can still name them
 *
 * Both lists come from the build's own scan (`scanContentFolder`). For each
 * such note, the title and id (exactly as the build works them out, via
 * `readNote`), the title with dashes read as spaces, and every alias are
 * added to the secret list. The target directory is then scanned for whole-word occurrences in
 * any letter case. Names that are too short or too generic to
 * meaningfully flag (single common words) are excluded to keep false
 * positives manageable — a DM who names a secret "Door" or "The North"
 * is on their own.
 *
 * Also searched for (R-79): the Obsidian file name Sync recorded in a secret
 * note (`atlas.vaultName`), and the names of the vault's DM-only notes, which
 * are in no content folder: `.local-atlas/vault-names.json` beside the config,
 * written by Sync. Without that file (another computer, CI) the latter are not
 * searched for.
 * One exception, per v2 campaign: a name of a note in a world's `archive/`
 * (deleted in the editor) is let through where a note that ships to that
 * campaign has the same title or id (`twinNames`). `_dm/`, `_drafts/` and
 * everything else stay secret, and so does an archived name in a run that
 * names no v2 campaign.
 *
 * A v2 campaign store (R-17) also has a must-not-ship file beside it, the
 * resolver's list of what that campaign hides: `--must-not-ship <file>` adds
 * its ids and names (same whole-word rule) and its image paths. A path is a
 * hit when it appears in a file's text, lower-cased with `\\` read as `/`,
 * whole (not inside a longer file name) and after start, a quote, a space or
 * a `/`; both sides compare through the resolver's `normalizePath`.
 *
 * Usage:
 *   tsx scripts/check-derived-secrets.ts <artifact-dir> [--must-not-ship <file>]
 *
 * Exit codes:
 *   0   clean
 *   1   bad invocation
 *   12  derived secret leak detected
 */
import fs from "node:fs";
import path from "node:path";
import { listTextFiles } from "./atlas/playerArtifact";
import { readContentFiles } from "./atlas/readContentFiles";
import { loadAtlasModel } from "./atlas/loadAtlasModel";
import { unknownVaultNames, VAULT_NAMES_FILE } from "./atlas/vaultNames";
import { looseNameKey } from "../src/atlas/content/looseNameKey";
import type { Note } from "../src/atlas/content/readNote";
import { vaultNameOf } from "../src/atlas/content/vaultFileName";
import { contentFilter, scanContentFolder } from "../src/atlas/content/scanContentFolder";
import { normalizePath, resolveCampaign } from "../src/atlas/content/resolveCampaign";
import { readMustNotShip, type MustNotShipFile } from "./atlas/build/campaignStore";

interface Config {
  contentRoot: string;
  outputDir: string;
  defaultWorld: string;
  include: string[];
  exclude: string[];
}

/** Names below this length are skipped to avoid noisy generic matches. */
const MIN_NAME_LENGTH = 4;

/** Common English words / very generic short strings that are not useful as
 *  secret names — if a DM uses one, the static sentinel test still applies. */
const GENERIC_NAMES = new Set([
  "the",
  "and",
  "for",
  "from",
  "into",
  "with",
  "this",
  "that",
  "north",
  "south",
  "east",
  "west",
  "city",
  "town",
  "lake",
  "river",
  "wood",
  "hill",
  "mountain",
  "road",
  "path",
  "door",
  "gate",
  "tower",
  "keep",
  "ruin",
  "ruins",
  "temple",
  "shrine",
  "cave",
  "caves",
  "draft",
  "dm",
  // eslint-disable-next-line no-restricted-syntax -- English words too common to flag, not a visibility list
  "hidden",
  "secret",
  "note",
  "notes",
]);

export interface SecretEntry {
  /** The literal string that must not appear. */
  name: string;
  /** Source file that produced this entry. Used for the offender report. */
  source: string;
  /** Field that produced this entry (title/alias/id; path from a must-not-ship file). */
  field: "title" | "alias" | "id" | "path";
  /**
   * Search only what the atlas says, not the site's own code or JSON keys: a
   * vault's DM notes have names like "Timeline", which are words of the app.
   */
  textOnly?: true;
}

export interface DerivedScanHit {
  file: string;
  match: SecretEntry;
}

export interface DerivedScanResult {
  /** Number of secret-name candidates derived from the vault. */
  derivedCount: number;
  /** Number of files scanned in the target directory. */
  filesScanned: number;
  hits: DerivedScanHit[];
}

/** Default content config locations to try if no --config is given. */
const CONFIG_CANDIDATES = ["atlas.config.json"];

function loadConfig(configPath: string): Config {
  return JSON.parse(fs.readFileSync(configPath, "utf8")) as Config;
}

/** Should the candidate name be included in the must-not-appear list? */
export function isReportableName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < MIN_NAME_LENGTH) return false;
  if (GENERIC_NAMES.has(trimmed.toLowerCase())) return false;
  return true;
}

/** A title with dashes and underscores read as spaces, as prose often writes it. */
const spacedTitle = (title: string) => title.replace(/[-_]+/g, " ").trim();

/** The form two names are the same in: the one the scan compares them in. */
const nameKey = (name: string) => comparable(name.trim()).toLowerCase();

/** The notes that ship to a v2 campaign; none for v1 content or a campaign it doesn't list. */
function shippingNotes(cfg: Config, configPath: string, campaign: string): Note[] {
  const root = path.dirname(configPath);
  const { model, notes } = loadAtlasModel(path.resolve(root, cfg.contentRoot), cfg, { root });
  if (model.schemaVersion !== 2 || !model.campaigns.some((c) => c.id === campaign)) return [];
  // As the build decides: an id ships only when every note with that id does.
  const hidden = new Set(
    resolveCampaign(model, notes, campaign).notes.flatMap((v) => (v.ships ? [] : [v.id])),
  );
  return notes.map((n) => n.note).filter((n) => !hidden.has(n.id));
}

/**
 * Which names of an archived note are no secret, given the notes that ship: a
 * shipping note's own title or id, and an alias it shares with a shipping note
 * of the same title or id. Any other name it had stays secret.
 */
function twinNames(archived: Note, shipping: readonly Note[]): Set<string> {
  const own = new Set([nameKey(archived.title), nameKey(archived.id)]);
  return new Set(
    shipping.flatMap((n) => {
      const names = [n.title, spacedTitle(n.title), n.id];
      const isTwin = own.has(nameKey(n.title)) || own.has(nameKey(n.id));
      return [...names, ...(isTwin ? n.aliases : [])].map(nameKey);
    }),
  );
}

/**
 * Every name the vault keeps from players. `campaign`: the v2 campaign whose
 * output is scanned; without one, no archived name is let through.
 */
export function deriveSecretsFromVault(configPath: string, campaign?: string): SecretEntry[] {
  const cfg = loadConfig(configPath);
  const contentDir = path.resolve(path.dirname(configPath), cfg.contentRoot);
  // The build's own content-folder scan: every note it reads that is secret,
  // plus every note it never reads (folder-excluded), whatever its tag.
  const scan = scanContentFolder(readContentFiles(contentDir, path.dirname(configPath)), {
    include: cfg.include ?? [],
    exclude: cfg.exclude ?? [],
  });
  // The content root's own README.md, with no frontmatter, is the folder's
  // readme, not a note: its derived title ("README") is in every site bundle
  // (R-19 review). Any other excluded file, a hidden note titled "Readme" or a
  // README.md with frontmatter included, still counts.
  const rootReadme = path
    .relative(path.dirname(configPath), path.join(contentDir, "README.md"))
    .replace(/\\/g, "/")
    .toLowerCase();
  const secretNotes = [
    ...scan.notes.filter((n) => n.isSecret),
    ...scan.excluded.filter(
      (n) => n.relPath.toLowerCase() !== rootReadme || Object.keys(n.data).length > 0,
    ),
  ];
  // Obsidian allows one file name in two folders: a player note's is no secret.
  const openNames = new Set(
    scan.notes
      .filter((n) => !n.isSecret)
      .flatMap((n) => [n.id, n.title, ...n.aliases, vaultNameOf(n.atlas) ?? ""])
      .map(looseNameKey),
  );
  // `<world>/archive/...`, where the editor moves a deleted note, and only when
  // the archive folder is all that keeps it out: `_dm/` anywhere on its path
  // (or any other excluded folder) keeps it secret.
  const reads = contentFilter({ include: cfg.include ?? [], exclude: cfg.exclude ?? [] });
  const excluded = new Set(scan.excluded);
  const isArchived = (note: Note) => {
    if (!excluded.has(note)) return false;
    const [world, folder, ...rest] = path
      .relative(contentDir, path.resolve(path.dirname(configPath), note.relPath))
      .split(path.sep);
    return folder?.toLowerCase() === "archive" && reads([world, ...rest].join("/"));
  };
  const archived = new Set(campaign === undefined ? [] : secretNotes.filter(isArchived));
  // Loading the whole model is only worth it when there is an archived note.
  const shipping =
    campaign !== undefined && archived.size > 0 ? shippingNotes(cfg, configPath, campaign) : [];

  const secrets: SecretEntry[] = [];
  for (const note of secretNotes) {
    const rel = note.relPath;
    const { title, id } = note;
    const open = archived.has(note) ? twinNames(note, shipping) : new Set<string>();
    const isReportable = (name: string) => isReportableName(name) && !open.has(nameKey(name));
    if (isReportable(title)) {
      secrets.push({ name: title, source: rel, field: "title" });
    }
    // Also a frontmatter title with dashes and underscores read as spaces,
    // as prose often writes such a name ("Khal-Azum Rift" / "Khal Azum Rift").
    const spaced = spacedTitle(title);
    if (spaced !== title && isReportable(spaced)) {
      secrets.push({ name: spaced, source: rel, field: "title" });
    }
    if (isReportable(id)) {
      secrets.push({ name: id, source: rel, field: "id" });
    }
    for (const alias of note.aliases) {
      if (isReportable(alias)) {
        secrets.push({ name: alias, source: rel, field: "alias" });
      }
    }
    const vaultName = vaultNameOf(note.atlas);
    if (vaultName && isReportableName(vaultName) && !openNames.has(looseNameKey(vaultName))) {
      secrets.push({ name: vaultName, source: rel, field: "alias" });
    }
  }
  const all = [...scan.notes, ...scan.excluded];
  for (const name of unknownVaultNames(path.dirname(configPath), contentDir, all)) {
    if (isReportableName(name)) {
      secrets.push({ name, source: VAULT_NAMES_FILE, field: "title", textOnly: true });
    }
  }
  // De-duplicate ignoring case (the scan does); keep the first source for the report.
  const seen = new Set<string>();
  return secrets.filter((s) => {
    const key = s.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * What a campaign's must-not-ship file adds (R-17): its ids and names, as the
 * vault's secret names are filtered, and every image path. Throws when the
 * file is missing or malformed.
 */
export function secretsFromMustNotShip(file: string): SecretEntry[] {
  return mustNotShipSecrets(readMustNotShip(file), path.basename(file));
}

/**
 * A must-not-ship set as secret entries: its ids and names and every other
 * campaign's name (each as the vault's secret names are filtered), and its
 * paths through `normalizePath`. Other campaigns' ids aren't words to look
 * for ("main" is too common): `foreignCampaignRefs` checks them by structure.
 * The build checks every campaign store with these before writing it; the
 * scan, from the file.
 */
export function mustNotShipSecrets(m: MustNotShipFile, source: string): SecretEntry[] {
  const others = m.otherCampaigns;
  const out: SecretEntry[] = [
    ...m.ids.filter(isReportableName).map((name) => ({ name, source, field: "id" as const })),
    ...[...m.names, ...others.map((c) => c.name)]
      .filter(isReportableName)
      .map((name) => ({ name, source, field: "title" as const })),
    ...m.paths
      .map(normalizePath)
      .filter((p) => p.length > 0)
      .map((name) => ({ name, source, field: "path" as const })),
  ];
  const seen = new Set<string>();
  return out.filter((s) => {
    const key = `${s.field === "path" ? "p" : "n"}:${s.name.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The entries of `secrets` found in `text`. Any letter case, but whole words
 * only: "isle de marque" is a hit for "Isle De Marque", while a name inside a
 * longer word ("Mira" in "miracle") is not. Paths match on the text read as a
 * path (`pathPattern`): `\` (JSON-escaped or not) as `/`, `//` collapsed,
 * lower case, as `normalizePath` reads one.
 */
export function findSecretsInText(text: string, secrets: SecretEntry[]): SecretEntry[] {
  return findWith(text, secretPatterns(secrets));
}

/**
 * Text and names are compared in one form: NFC, so a decomposed `é` matches,
 * and plain quotes and hyphens, since a phone or Word types `’` and `–` where
 * the hidden note's title has `'` and `-`.
 */
const comparable = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\u2018\u2019\u201B\u02BC]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-");

/** `words`: the name's runs of letters and digits, folded (`wordsOf`); none for a path. */
type SecretPattern = { s: SecretEntry; name: string; words: string[] };

/**
 * The runs of letters and digits in `text`, folded so that two runs a
 * case-blind pattern reads as equal are equal. `wholeWordPattern` matches a
 * name only where each of its runs is a whole run of the text, so a name with
 * a run the text lacks can't be in it. That spares a search of the whole text
 * for nearly every name; a name that passes still gets its pattern.
 */
function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  // Lower case first, then upper: `ẞ`, `ß`, `ſ`, `ς` and the Kelvin sign fold with their kin.
  for (const [run] of text.matchAll(/[\p{L}\p{N}]+/giu)) out.add(run.toLowerCase().toUpperCase());
  return out;
}

/**
 * One pattern per entry, and for a name holding `"` or `\` a second one for
 * its JSON-escaped form, as it reads inside a JSON string.
 */
function secretPatterns(secrets: SecretEntry[]): SecretPattern[] {
  return secrets.flatMap((s) => {
    const name = comparable(s.name);
    if (s.field === "path") return [{ s, name, words: [] }];
    const escaped = JSON.stringify(name).slice(1, -1);
    return (escaped === name ? [name] : [name, escaped]).map((n) => ({
      s,
      name: n,
      words: [...wordsOf(n)],
    }));
  });
}

function findWith(raw: string, patterns: SecretPattern[]): SecretEntry[] {
  const text = comparable(raw);
  const asPath = text
    .replace(/\\\\/g, "/")
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .toLowerCase();
  const words = wordsOf(text);
  const found = ({ s, name, words: own }: SecretPattern) =>
    s.field === "path"
      ? asPath.includes(name) && pathPattern(name).test(asPath)
      : own.every((w) => words.has(w)) && wholeWordPattern(name).test(text);
  return [...new Set(patterns.filter(found).map((p) => p.s))];
}

const CAMPAIGN_FIELD = /^campaign(s|_?ids?)?$/i;
const PER_CAMPAIGN_MAP = /visib|campaign/i;

/**
 * Campaign isolation by structure (R-17; R-17b's isolation scan goes further).
 * Another campaign's id must not be the value of a campaign field (`campaign`,
 * `campaigns`, `campaignId`, `campaignIds`; a string, a list, or an object's
 * `id`) or a key of a per-campaign map (one under a key naming visibility or
 * campaigns), anywhere in the JSON. With `own`, the top-level `campaign` must
 * be that campaign. Returns one line per problem.
 */
export function foreignCampaignRefs(
  json: unknown,
  others: readonly string[],
  own?: string,
): string[] {
  const foreign = new Set(others.map((o) => o.toLowerCase()));
  const hits: string[] = [];
  if (own !== undefined) {
    const top = (json as { campaign?: unknown } | null)?.campaign;
    const id = typeof top === "string" ? top : (top as { id?: unknown } | undefined)?.id;
    if (id !== own) hits.push(`campaign: is ${JSON.stringify(id ?? null)}, not "${own}"`);
  }
  const idsIn = (v: unknown): string[] => {
    if (typeof v === "string") return [v];
    if (Array.isArray(v)) return v.flatMap(idsIn);
    if (v && typeof v === "object") {
      const id = (v as { id?: unknown }).id;
      return typeof id === "string" ? [id] : [];
    }
    return [];
  };
  const walk = (v: unknown, at: string, parentKey: string) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${at}[${i}]`, parentKey));
      return;
    }
    if (!v || typeof v !== "object") return;
    for (const [k, child] of Object.entries(v)) {
      const here = at ? `${at}.${k}` : k;
      if (foreign.has(k.toLowerCase()) && PER_CAMPAIGN_MAP.test(parentKey)) {
        hits.push(`${here}: another campaign's id as a key`);
      }
      if (CAMPAIGN_FIELD.test(k)) {
        for (const id of idsIn(child)) {
          if (foreign.has(id.toLowerCase())) hits.push(`${here}: another campaign's id "${id}"`);
        }
      }
      walk(child, here, k);
    }
  };
  walk(json, "", "");
  return hits;
}

export function scanArtifactForSecrets(dir: string, secrets: SecretEntry[]): DerivedScanResult {
  const hits: DerivedScanHit[] = [];
  const patterns = secretPatterns(secrets.filter((s) => !s.textOnly));
  const textPatterns = secretPatterns(secrets.filter((s) => s.textOnly));
  const files = listTextFiles(dir, "check-derived-secrets").files;
  for (const full of files) {
    let text: string;
    try {
      text = fs.readFileSync(full, "utf8");
    } catch (err) {
      // utf8 reads substitute U+FFFD for undecodable bytes rather than
      // throwing, so this only fires on genuine OS-level I/O errors. Log the
      // skip instead of swallowing it; the exit code is unaffected.
      console.warn(
        `check-derived-secrets: skipped unreadable file ${full}: ${(err as Error).message}`,
      );
      continue;
    }
    for (const match of findWith(text, patterns)) hits.push({ file: full, match });
    if (textPatterns.length === 0 || CODE_FILE.test(full)) continue;
    const said = full.endsWith(".json") ? jsonStrings(text) : text;
    for (const match of findWith(said, textPatterns)) hits.push({ file: full, match });
  }
  return { derivedCount: secrets.length, filesScanned: files.length, hits };
}

const CODE_FILE = /\.(?:[mc]?js|css|map)$/i;

/** Every string value in a JSON file, one per line, without the keys; the raw text when it doesn't parse. */
function jsonStrings(text: string): string {
  const out: string[] = [];
  try {
    JSON.parse(text, (_key, v: unknown) => {
      if (typeof v === "string") out.push(v);
      return v;
    });
  } catch {
    return text;
  }
  return out.join("\n");
}

function wholeWordPattern(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");
}

/**
 * A normalised path, whole: not inside a longer name (no letter, digit, `.`,
 * `_` or `-` on either side), but after anything else (a quote, space, `/`,
 * `(`, `=`, `<`, `>`, `;` of an HTML entity, `:`, `,`, `[`), so a longer
 * path ending in it is a hit too.
 */
function pathPattern(normalized: string): RegExp {
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}._-])${escaped}(?![\\p{L}\\p{N}._-])`, "u");
}

/** `foreignCampaignRefs` on every JSON file of a store; its atlas.json must name its own campaign. */
function campaignStructureHits(dir: string, m: MustNotShipFile): string[] {
  const others = m.otherCampaigns.map((c) => c.id);
  const hits: string[] = [];
  for (const full of listTextFiles(dir, "check-derived-secrets").files) {
    if (!full.endsWith(".json")) continue;
    const rel = path.relative(process.cwd(), full);
    let json: unknown;
    try {
      json = JSON.parse(fs.readFileSync(full, "utf8"));
    } catch {
      hits.push(`${rel}: not valid JSON, so its campaign fields can't be checked`);
      continue;
    }
    const own = path.basename(full) === "atlas.json" ? m.campaign : undefined;
    for (const h of foreignCampaignRefs(json, others, own)) hits.push(`${rel}: ${h}`);
  }
  return hits;
}

function resolveConfig(configHint?: string): string | null {
  if (configHint) return path.resolve(process.cwd(), configHint);
  for (const c of CONFIG_CANDIDATES) {
    const abs = path.resolve(process.cwd(), c);
    if (fs.existsSync(abs)) return abs;
  }
  return null;
}

function parseArgs(): { target: string; config: string; mustNotShip?: string } | null {
  const args = process.argv.slice(2);
  let target: string | undefined;
  let configHint: string | undefined;
  let mustNotShip: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--config") configHint = args[++i];
    else if (a.startsWith("--config=")) configHint = a.slice(9);
    else if (a === "--must-not-ship") mustNotShip = args[++i];
    else if (a.startsWith("--must-not-ship=")) mustNotShip = a.slice(16);
    else if (!target) target = a;
  }
  if (!target) return null;
  const config = resolveConfig(configHint);
  if (!config) return null;
  return { target, config, ...(mustNotShip ? { mustNotShip } : {}) };
}

export interface RunOpts {
  dir: string;
  config?: string;
  /** A v2 campaign store's must-not-ship file (R-17): its ids, names and paths are scanned for too. */
  mustNotShip?: string;
}

export function run(opts: RunOpts): number {
  const configAbs = resolveConfig(opts.config);
  if (!configAbs) {
    console.error(
      "atlas:check-derived-secrets: config not found (place atlas.config.json in cwd or pass --config)",
    );
    return 1;
  }
  const targetAbs = path.resolve(process.cwd(), opts.dir);
  if (!fs.existsSync(targetAbs)) {
    console.log(`atlas:check-derived-secrets: target "${opts.dir}" does not exist, skipping`);
    return 0;
  }
  if (!fs.existsSync(configAbs)) {
    console.error(`atlas:check-derived-secrets: config "${configAbs}" does not exist`);
    return 1;
  }
  const secrets: SecretEntry[] = [];
  const structural: string[] = [];
  if (!opts.mustNotShip) {
    secrets.push(...deriveSecretsFromVault(configAbs));
  } else {
    // Fail closed: a store whose must-not-ship file can't be read isn't checked.
    try {
      const m = readMustNotShip(path.resolve(process.cwd(), opts.mustNotShip));
      secrets.push(...deriveSecretsFromVault(configAbs, m.campaign));
      secrets.push(...mustNotShipSecrets(m, path.basename(opts.mustNotShip)));
      structural.push(...campaignStructureHits(targetAbs, m));
    } catch (err) {
      console.error(`atlas:check-derived-secrets: ${(err as Error).message}`);
      return 1;
    }
  }
  if (structural.length > 0) {
    for (const h of structural) console.error(`  CAMPAIGN LEAK ${h}`);
    return 12;
  }
  if (secrets.length === 0) {
    console.log("atlas:check-derived-secrets: vault has no dm/hidden notes — nothing to check");
    return 0;
  }
  const result = scanArtifactForSecrets(targetAbs, secrets);
  console.log(
    `atlas:check-derived-secrets: derived ${result.derivedCount} secret name(s); ` +
      `scanned ${result.filesScanned} file(s) in ${opts.dir}`,
  );
  if (result.hits.length === 0) {
    console.log("atlas:check-derived-secrets: clean");
    return 0;
  }
  for (const h of result.hits) {
    const rel = path.relative(process.cwd(), h.file);
    console.error(
      `  DERIVED LEAK ${rel}  :: "${h.match.name}" ` + `(${h.match.field} of ${h.match.source})`,
    );
  }
  return 12;
}

function main(): number {
  const args = parseArgs();
  if (!args) {
    console.error(
      "Usage: tsx scripts/check-derived-secrets.ts <artifact-dir> [--config atlas.config.json] [--must-not-ship <file>]",
    );
    return 1;
  }
  return run(
    args.mustNotShip
      ? { dir: args.target, config: args.config, mustNotShip: args.mustNotShip }
      : { dir: args.target, config: args.config },
  );
}

const invokedAsScript = (() => {
  const arg1 = process.argv[1] ?? "";
  return arg1.endsWith("check-derived-secrets.ts") || arg1.endsWith("check-derived-secrets.js");
})();
if (invokedAsScript) {
  process.exit(main());
}
