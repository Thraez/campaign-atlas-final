/**
 * Build script: scans the content/ vault, parses Obsidian markdown,
 * resolves wikilinks, strips DM blocks, and writes
 * public/atlas/atlas.json + public/atlas/search-index.json.
 *
 * Run with: npm run atlas:build (which invokes via `tsx scripts/build-atlas.ts`).
 *
 * The leading `#!/usr/bin/env tsx` shebang was removed when A10 made this
 * file an ESM import target for the dev save plugin — vite/esbuild's
 * module loader trips on shebangs in imported files. Direct script
 * invocation now goes through `tsx`, never relying on file-execute bits.
 */
import fs from "node:fs";
import path from "node:path";
import { markdownToHtml } from "../src/atlas/content/markdownCore";
import { localBodyUrls } from "../src/atlas/content/bodyUrls";
import {
  resolveImageEmbeds,
  DEFAULT_RESOLVE_ASSET,
  extractImageEmbedFilenames,
} from "../src/atlas/content/renderEntityMarkdown";
import { parseNoteFields, type ParsedFile } from "./atlas/parseFrontmatter";
import { readContentFiles } from "./atlas/readContentFiles";
import { scanContentFolder } from "../src/atlas/content/scanContentFolder";
import {
  secretMarkerIds,
  stripDmBlocks,
  stripDmFromShippingString,
  stripSecretMarkers,
} from "../src/atlas/content/dmMarkup";
import { tokenizeWikilinks, renderLinkTokens } from "./atlas/parseWikilinks";
import {
  createProjectionContext,
  excludedTwinId,
  looseNameKey,
  projectEntityWithReport,
  redactPartLinks,
  redactSecretLinks,
  type ProjectionContext,
  type ProjectionReport,
} from "../src/atlas/content/projectEntityForPlayer";
import { withShownParts } from "../src/atlas/content/hiddenParts";
import { everyAlias, type Note } from "../src/atlas/content/readNote";
import { vaultNameOf, vaultNameTargets } from "../src/atlas/content/vaultFileName";
import { unknownVaultNames, worldsWithoutVaultNames } from "./atlas/vaultNames";
import { hasVaultSourceMarker } from "../src/atlas/import/vaultSourceMarker";
import { readHosting } from "./atlas/hosting";
import { isUnchecked } from "../src/atlas/import/vaultRecord";
import { isAttachment } from "../src/atlas/content/attachment";
import { linksIn, linksLeftIn } from "./atlas/noteLinks";
import { stripAudioMetadata } from "./atlas/audioMetadata";
import { hiddenPinLabels, shippingNames } from "./atlas/shippingNames";
import { archivedOnly, nameKey, spacedName, twinNames } from "./atlas/archivedNames";
import { MAP_SIZE_ERROR_BYTES } from "../src/atlas/assets/assetSize";
import { projectAssetCredits } from "./atlas/loadWorldConfig";
import { sanitizeAtlasHtml } from "../src/atlas/sanitizeHtml";
import { searchBodyText, withoutPictures } from "../src/atlas/search/search";
import {
  validateAsset,
  formatFinding,
  type AssetFinding,
  type SvgPolicy,
} from "./atlas/validateAsset";
import { parseAtlasDate } from "./atlas/calendarDate";
import { buildEntitySecrets } from "./atlas/buildSecrets";
import {
  CHARACTER_KEYS_VARIABLE,
  characterKeysPath,
  GithubKeysError,
  parseCharacterKeys,
  parseGithubKeys,
} from "../src/atlas/secrets/characterKeysFile";
import { PLAYER_VISIBLE_VISIBILITY, linkLeaksToPlayers, linkTargetLabel } from "./atlas/visibility";
import { redactLayer, FogRedactionError } from "./atlas/redactFogMap";
import { filterSoundscapeForPlayer } from "./atlas/filterSoundscape";
import {
  droppedRegionMessages,
  playerResolution,
  resolverFailure,
  type PlayerResolution,
} from "./atlas/playerResolution";
import { soundAreaIdProblems, soundAreaIdTrusted } from "../src/atlas/content/soundAreaIds";
import { AtlasModelError } from "../src/atlas/content/atlasModel";
import {
  campaignFog,
  oceanSoundShips,
  resolveCampaign,
  type MustNotShip,
} from "../src/atlas/content/resolveCampaign";
import { BuildStageError, loadBuildModel, type BuildModel } from "./atlas/build/loadBuildModel";
import { worldSources, type WorldSource } from "./atlas/build/worldSources";
import { withFormerAddresses } from "./atlas/build/formerAddresses";
import { notesShippingNowhere } from "./atlas/build/notesShippingNowhere";
import { MapBlender, type CanvasSea } from "./atlas/build/blendMaps";
import { KEPT_DIR, keptResults } from "./atlas/build/keptResults";
import { softEdge } from "./atlas/ocean/landEdge";
import { landRecipe } from "./atlas/ocean/recipe";
import {
  campaignStoreDir,
  fileInside,
  planMapImages,
  storeAudioFile,
  storeMapPicture,
  writeCampaignStores,
  type MustNotShipFile,
  type StoreFiles,
  type StoresRootGuard,
} from "./atlas/build/campaignStore";
import {
  readRevealedRecord,
  revealedJson,
  type RevealedRecord,
} from "./atlas/build/revealedRecord";
import {
  addShippedImage,
  noteImagePath,
  planNoteImages,
  refuseHiddenMapImages,
  rekeyAssetCredits,
  type ShippedImages,
} from "./atlas/build/noteImages";
import { foreignCampaignRefs, mustNotShipSecrets } from "./check-derived-secrets";
import { loadAtlasModel } from "./atlas/loadAtlasModel";
import {
  applyAudioPlan,
  planAudioAssets,
  rewriteAudioSrcs,
  writeAudioManifest,
  type AudioPlan,
} from "./atlas/hashAudioAssets";
import { compactProfile } from "../src/atlas/profiles/profileBuild";
import type {
  AssetCredit,
  AssetRef,
  AtlasProject,
  CreditsConfig,
  Entity,
  EntityVisibility,
  ExcludedNoteName,
  MapDocument,
  MapPlacement,
  Region,
  FogOverlay,
  OceanSound,
  ResolvedLink,
  Route,
  Point,
  SoundArea,
} from "../src/atlas/content/schema";
import type { CampaignId, OceanV2 } from "../src/atlas/content/schemaV2";
import { collectAssets } from "../src/atlas/assets/collectAssets";
import { HOSTING_VALUES, type Hosting } from "../src/atlas/sync/hosting";
import { textFindings } from "./atlas/secretSearch";

interface Config {
  contentRoot: string;
  outputDir: string;
  defaultWorld: string;
  include: string[];
  exclude: string[];
}

/** One entity assembled and awaiting link resolution + placement. */
type Pending = {
  entity: Entity;
  rawBody: string;
  /** Explicit multi-map placements from atlas.placements[]. */
  placements: Array<{
    mapId?: string;
    x: number;
    y: number;
    label?: string;
    pin?: import("../src/atlas/content/schema").PinPlacementStyle;
  }>;
  /** Legacy atlas.x / atlas.y, used only if `placements` is empty. */
  legacy?: { x: number; y: number };
};

/**
 * A file parsed in PASS 1, before any visibility filtering. Kept for EVERY
 * file (player-visible and DM/hidden) so the cross-reference index can detect
 * public-entry → DM-target spoiler leaks.
 */
type AllParsed = {
  rel: string;
  parsed: ParsedFile;
  title: string;
  id: string;
  visibility: EntityVisibility;
  isSecret: boolean;
  /** Its Obsidian file name, when Sync recorded one. */
  vaultName?: string;
};

/** Result of `buildEntity`: one source entity plus its per-file counters. */
interface BuiltEntity {
  pending: Pending;
  /** DM blocks found in the body (counted in every build mode). */
  detectedDmBlocks: number;
  /** Set when the body has an unbalanced %% / :::dm delimiter. */
  unbalancedError?: string;
}

/** The items under the map each is on, in their order. Looked up, not searched for each map (R-84). */
function byMapId<T extends { mapId: string }>(items: readonly T[]): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const item of items) {
    const there = by.get(item.mapId);
    if (there) there.push(item);
    else by.set(item.mapId, [item]);
  }
  return by;
}

function loadConfig(configPath: string): Config {
  const raw = fs.readFileSync(configPath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${configPath}: not a valid atlas config (expected a JSON object).`);
  }
  const c = parsed as Record<string, unknown>;
  for (const key of ["contentRoot", "outputDir", "defaultWorld"] as const) {
    if (typeof c[key] !== "string") {
      throw new Error(`${configPath}: "${key}" must be a string.`);
    }
  }
  for (const key of ["include", "exclude"] as const) {
    if (!Array.isArray(c[key]) || (c[key] as unknown[]).some((x) => typeof x !== "string")) {
      throw new Error(`${configPath}: "${key}" must be an array of strings.`);
    }
  }
  // `hosting` (R-01) is read by `scripts/atlas/hosting.ts`, not the build. Warn
  // rather than stop the build: an unknown value reads as "public".
  if (c.hosting !== undefined && !HOSTING_VALUES.includes(c.hosting as Hosting)) {
    console.warn(
      `${configPath}: "hosting" must be one of ${HOSTING_VALUES.join(", ")}; treating ${JSON.stringify(c.hosting)} as "public".`,
    );
  }
  return parsed as Config;
}

function relImage(p: string): string {
  // Normalize "assets/..." paths to public output
  return p.replace(/^\/+/, "");
}

/** `value` with every string in it through `change`; keys stay. */
function mapStrings<T>(value: T, change: (s: string) => string): T {
  if (typeof value === "string") return change(value) as T;
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, change)) as T;
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, change)])) as T;
}

/** The id prefix of a hidden item registered as a link target; no note id has a space. */
const HIDDEN_ITEM_ID = "(hidden item) ";
/** A name only the vault's DM-only notes have. */
const VAULT_ITEM_ID = `${HIDDEN_ITEM_ID}vault:`;

/**
 * The ids and names the campaign's resolution says must not ship that no note
 * already owns (a hidden world, map, region, route, sound area or layer), each
 * as a secret link target, so a wikilink to one is redacted like a link to a
 * hidden note. Names a note owns are left to the note's own entry: it is
 * secret too (a shipped note can't share a hidden name: rule 8 fails the build).
 * So is a hidden note's file name (`vaultNames`); one of a player note is not:
 * a hidden item wins over it. `pinLabels`: the campaign's hidden ones. They are
 * often plain words ("Camp"), so only links to them are redacted, and a player
 * note's file name wins over them.
 */
function hiddenItemLinkTargets(
  mustNotShip: MustNotShip,
  pinLabels: readonly string[],
  notes: readonly AllParsed[],
  vaultNames: ReadonlyMap<string, string>,
  excluded: readonly ExcludedNoteName[],
): ExcludedNoteName[] {
  const owned = new Set<string>();
  const playerFiles = new Set<string>();
  for (const n of notes) {
    const file = vaultNames.get(n.id)?.toLowerCase();
    if (file !== undefined) (n.isSecret ? owned : playerFiles).add(file);
    for (const name of [n.id, n.title, ...(n.parsed.atlas.aliases ?? [])])
      owned.add(name.toLowerCase());
  }
  for (const n of excluded) {
    for (const name of [n.id, n.title, ...(n.aliases ?? [])]) owned.add(name.toLowerCase());
  }
  const out: ExcludedNoteName[] = [];
  const labels = pinLabels.filter((l) => !playerFiles.has(l.toLowerCase()));
  for (const value of new Set([...mustNotShip.ids, ...mustNotShip.names, ...labels])) {
    if (!value.trim() || owned.has(value.toLowerCase())) continue;
    owned.add(value.toLowerCase());
    out.push({ id: `${HIDDEN_ITEM_ID}${value}`, title: value, aliases: [] });
  }
  return out;
}

const stemOf = (rel: string) => path.basename(rel.replace(/\\/g, "/"), ".md");

/** The names a link can lead to these notes by: title, alias and recorded file name, not id. */
const linkNames = (notes: readonly AllParsed[]) =>
  new Set(
    notes
      .flatMap((n) => [n.title, ...(n.parsed.atlas.aliases ?? []), n.vaultName ?? ""])
      .map(looseNameKey),
  );

/**
 * What an archived note shares with notes that ship, by `nameKey`, and so is
 * not searched for in the output: its names (`twinNames`), and its file names,
 * which a note that ships may have as its own file's name too. A link by such
 * a name is still redacted when it leads to no note that ships (`linkNames`).
 */
type OpenNames = ReadonlyMap<Note, { names: ReadonlySet<string>; files: ReadonlySet<string> }>;

/**
 * The file names of the notes a player build hides, as link targets:
 * Obsidian links by file name, so `[[old-manor]]` can name a hidden note whose
 * title is something else. A name some note already answers to is left out: it
 * resolves to that note. No link leads to a player note by its id, so an id
 * doesn't count.
 */
function hiddenFileLinkTargets(
  notes: readonly AllParsed[],
  excluded: readonly Note[],
): ExcludedNoteName[] {
  const taken = linkNames(notes);
  for (const n of excluded) for (const x of [n.title, ...n.aliases]) taken.add(looseNameKey(x));
  const names = [
    ...notes.filter((n) => n.isSecret).map((n) => stemOf(n.rel)),
    // A synced note that was archived is still named by its Obsidian file name.
    ...excluded.flatMap((n) => [stemOf(n.relPath), vaultNameOf(n.atlas) ?? ""]),
  ];
  return [...new Set(names)]
    .filter((name) => !taken.has(looseNameKey(name)))
    .map((name) => ({ id: `${HIDDEN_ITEM_ID}file:${name}`, title: name, aliases: [] }));
}

/**
 * Every name of the hidden notes behind the links a player build took out: a
 * link to one no longer stops a v2 build (R-79), so what is left must not say
 * the name either. The resolver lists the titles of the notes it knows, but no
 * file name, and nothing of a folder-excluded note. A file name or an id counts
 * with spaces for its dashes too, as prose writes it. `redacted`: the ids the
 * links led to, and the names behind the ids that are no note's. `shipped`:
 * the names players get from maps, areas, routes and the like.
 */
function redactedNoteNames(
  redacted: { ids: ReadonlySet<string>; names: readonly string[] },
  notes: readonly AllParsed[],
  excluded: readonly Note[],
  open: OpenNames,
  shipped: readonly string[],
): string[] {
  const linked = new Set(redacted.names.map(looseNameKey));
  // Obsidian allows one file name in two folders: a player note's is no secret.
  // Nor is its id, which is in the atlas as written, nor what a map or area says.
  const shipping = notes.filter((n) => !n.isSecret);
  const shown = new Set([...linkNames(shipping), ...shipped.map(looseNameKey)]);
  const shownIds = new Set(shipping.map((n) => n.id.toLowerCase()));
  const isShown = (name: string) =>
    shown.has(looseNameKey(name)) || shownIds.has(name.toLowerCase());

  const hidden = [
    ...notes
      .filter((n) => n.isSecret)
      .map((n) => ({ ...n, file: n.rel, aliases: n.parsed.atlas.aliases ?? [], twin: undefined })),
    ...excluded.map((n) => ({
      ...n,
      file: n.relPath,
      vaultName: vaultNameOf(n.atlas),
      twin: open.get(n),
    })),
  ];
  return hidden.flatMap(({ id, title, aliases, file, vaultName, twin }) => {
    const titles = [title, ...aliases];
    const files = [stemOf(file), ...(vaultName ? [vaultName] : [])];
    const all = [...titles, id, ...files].map(looseNameKey);
    const isLinked = redacted.ids.has(id) || redacted.ids.has(excludedTwinId(id));
    if (!isLinked && !all.some((n) => linked.has(n))) return [];
    return [
      ...titles.filter((n) => !twin?.names.has(nameKey(n))),
      ...[id, ...files.filter((n) => !twin?.files.has(nameKey(n)))]
        .flatMap((n) => [n, spacedName(n)])
        .filter((n) => !isShown(n) && !twin?.names.has(nameKey(n))),
    ];
  });
}

export interface BuildFlags {
  player: boolean;
  strict: boolean;
  /**
   * Where the output goes instead of the default. v1 and DM builds: the dir
   * holding `atlas.json`. v2 player builds: the root of the campaign stores
   * (in place of the config's `outputDir`), each at `<outDir>/<id>/atlas`.
   */
  outDir?: string;
  configPath?: string;
  /**
   * The campaign a player build resolves. `runBuild` without one builds every
   * campaign of v2 content (R-17), and v1's only campaign, `main`.
   * `buildAtlas` builds one campaign: content with several needs it.
   */
  campaign?: string;
}

/**
 * Thrown when the build encounters a validation failure that the CLI would
 * have signaled via `process.exit(code)`. Carries the same exit code so
 * the CLI shim can preserve its exit-status contract, while programmatic
 * callers (the dev save plugin) can catch it and report structured
 * failure without losing the process.
 */
export class BuildError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.name = "BuildError";
    this.code = code;
  }
}

export interface BuildResult {
  ok: boolean;
  /** CLI exit code (0 on success, 1-11 or 22 on various failure modes; 10 and 11 are the resolver's gates). */
  exitCode: number;
  durationMs: number;
  /** Short error message — only set when ok is false. */
  error?: string;
}

/** CLI arguments → flags (`--player`, `--strict`, `--out <dir>`, `--config <file>`, `--campaign <id>`). */
export function parseFlags(args: string[] = process.argv.slice(2)): BuildFlags {
  const flags: BuildFlags = { player: false, strict: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--player") flags.player = true;
    else if (a === "--strict") flags.strict = true;
    else if (a === "--out") flags.outDir = args[++i];
    else if (a.startsWith("--out=")) flags.outDir = a.slice(6);
    else if (a === "--config") flags.configPath = args[++i];
    else if (a.startsWith("--config=")) flags.configPath = a.slice(9);
    else if (a === "--campaign") flags.campaign = args[++i];
    else if (a.startsWith("--campaign=")) flags.campaign = a.slice(11);
  }
  return flags;
}

/** One search-index row per shipped entity. */
export interface SearchIndexEntry {
  id: string;
  title: string;
  type: Entity["type"];
  aliases: string[];
  tags: string[];
  summary?: string;
  excerpt: string;
  bodyText: string;
  dateLabel?: string;
  dateValue?: number;
  dateYear?: number;
}

/** A gate the build failed: the CLI exit code and its one-line reason. */
export interface BuildFailure {
  exitCode: number;
  message: string;
}

/**
 * Everything the build counted, for the console report and the gates. The
 * `warnings` name DM entities, and the counts say how much is hidden: a player
 * atlas has no `buildReport`. Never ship this object.
 */
export interface BuildAtlasReport {
  player: boolean;
  strict: boolean;
  scanned: number;
  included: number;
  /** Where `writeBuildOutput` puts the files by default (absolute). */
  defaultOutDir: string;
  excludedByFolder: number;
  /** Folder-excluded notes, content-relative, sorted. */
  excludedPaths: string[];
  excludedByVisibility: number;
  detectedDmBlocks: number;
  strippedDmBlocks: number;
  secretPlacementsExcluded: number;
  regionsExcluded: number;
  routesExcluded: number;
  invalidVisibilityCount: number;
  maps: number;
  regions: number;
  routes: number;
  unresolvedLinks: number;
  duplicateSlugs: number;
  localAssets: number;
  externalAssets: number;
  missingAssets: number;
  badExtensionCount: number;
  strippedDmProfiles: number;
  strippedDmRelationships: number;
  relationshipLeaks: number;
  regionLeaks: number;
  routeLeaks: number;
  routeWaypointMisses: number;
  crossRefLeaks: number;
  /**
   * v2 player builds: links that a build without this computer's list of the
   * vault's DM-only names, as on GitHub, would ship, one line each (R-81). DM-only.
   */
  vaultLinkProblems: string[];
  /** Player builds: the resolver's rule-8 name collisions, one line each naming both items. DM-only. */
  nameCollisions: string[];
  /** Player builds: the resolver's orphan `notes:` entries, one line each naming world and key. DM-only. */
  orphanEntries: string[];
  /** Player builds: hidden regions too malformed to test (ADR-0004 rule 9), naming map and region. DM-only. */
  badHidingRegions: string[];
  /** Player builds: shipped notes whose every pin rule 9 hides, naming note and region. Warnings. DM-only. */
  hiddenPinNotes: string[];
  /**
   * Player builds: what the campaign's resolution says must never ship (rule
   * 5's hidden worlds and their notes, hidden notes, maps and pins), for the
   * output scans. DM-only: never written.
   */
  mustNotShip?: MustNotShip;
  /** Loader notes the build never reported in `warnings` (v1's adapter): console only. */
  consoleWarnings: string[];
  /** Player builds: sound areas with a missing or shared id on their map, one line each. DM-only. */
  soundAreaIdProblems: string[];
  unresolvedRelationships: number;
  warnings: string[];
  errors: string[];
  /** Asset findings of severity "error", formatted. */
  assetErrors: string[];
  /** Set when a gate fails; the atlas is still returned so callers can inspect it. */
  failure?: BuildFailure;
}

/** A file the core prepared for `writeBuildOutput` to write. */
export interface PlannedFile {
  path: string;
  bytes: Buffer;
}

/**
 * The asset files a build writes besides the atlas, prepared by `buildAtlas`
 * and written by `writeBuildOutput`, so the core touches no file.
 */
export interface BuildAssetWrites {
  /** Player fog masks (`<src>.fog.png`); every other `*.fog.png` in `pruneDir` is stale. */
  fog?: { files: PlannedFile[]; pruneDir: string };
  /** Player hashed audio copies. */
  audio?: AudioPlan;
  /** The `public/` folder whose audio picker manifest is refreshed (every build). */
  publicDir: string;
}

/**
 * A v2 player build's campaign store (R-17): the files its `atlas.json`
 * references, copied under hashed names, and the must-not-ship set written
 * beside it for the scans.
 */
export interface BuildCampaignStore {
  campaign: string;
  files: StoreFiles;
  mustNotShip: MustNotShipFile;
  /** What the content says is new since the last publish (R-73). */
  revealed: RevealedRecord;
  /** Where the stores root may not be (the repo, `public/`, source folders). */
  guard: StoresRootGuard;
}

export interface BuildAtlasResult {
  project: AtlasProject;
  searchIndex: SearchIndexEntry[];
  report: BuildAtlasReport;
  assets: BuildAssetWrites;
  /** v2 player builds only: written by `writeBuildOutput` as the campaign's store. */
  store?: BuildCampaignStore;
  /** What a link in a note leads to, hidden names included. DM-only: never written. */
  links: ProjectionContext;
}

/**
 * Programmatic entry. Same behavior as invoking `tsx scripts/build-atlas.ts`
 * with the equivalent flags from `root`, but never calls `process.exit`:
 * `buildAtlas`, the console report, then `writeBuildOutput` only when every
 * gate passed. A failed build, player or DM, writes nothing: no atlas, no
 * search index, no fog masks, no audio, so the last good output stays.
 * Validation failures come back as `{ ok: false, exitCode }`. The dev save
 * plugin uses this so an in-flight save can rebuild atlas.json without
 * spawning a child process.
 *
 * A v2 player build without `--campaign` builds every campaign (R-17), all
 * of them in memory first: if any campaign fails a gate, none is written.
 */
export async function runBuild(
  flags: BuildFlags = { player: false, strict: false },
  root: string = process.cwd(),
): Promise<BuildResult> {
  const started = Date.now();
  const results: BuildAtlasResult[] = [];
  const sanitized = new Map<string, string>();
  try {
    for (const campaign of campaignsToBuild(root, flags)) {
      const result = await buildAtlas(root, { ...flags, campaign }, sanitized);
      results.push(result);
      if (campaign !== undefined && flags.campaign === undefined) {
        console.log(`\n--- campaign ${campaign} ---`);
      }
      console.log(formatBuildReport(result.report));
      const failure = result.report.failure;
      if (failure) {
        const where =
          campaign !== undefined && flags.campaign === undefined ? `campaign ${campaign}: ` : "";
        console.error(
          where +
            (failure.exitCode === 1 ? "Build failed: validation errors above." : failure.message),
        );
        console.error("Nothing written.");
        return {
          ok: false,
          exitCode: failure.exitCode,
          durationMs: Date.now() - started,
          error: where + failure.message,
        };
      }
    }
  } catch (e) {
    // buildAtlas throws BuildError for the failures it can't build past
    // (missing config, bad world.yaml); anything else is exit 1.
    const exitCode = e instanceof BuildError ? e.code : 1;
    const error = e instanceof Error ? e.message : String(e);
    return { ok: false, exitCode, durationMs: Date.now() - started, error };
  }
  try {
    // v2 player builds: every campaign's store in one write, after every
    // campaign built and passed its gates; a build of every campaign also
    // removes stores of campaigns the content no longer has.
    const stores = results.flatMap((r) => (r.store ? [r] : []));
    if (stores.length > 0 && stores.length === results.length) {
      const dirs = writeCampaignStores(
        campaignStoresRoot(root, flags, stores[0]),
        stores[0].store!.guard,
        stores.map((r) => ({ campaign: r.store!.campaign, store: storeContent(r) })),
        { prune: flags.campaign === undefined },
      );
      for (const dir of dirs) {
        console.log(`\nWrote ${path.relative(root, path.join(dir, "atlas.json"))}`);
        console.log(`Wrote ${path.relative(root, path.join(dir, "search-index.json"))}\n`);
      }
      return { ok: true, exitCode: 0, durationMs: Date.now() - started };
    }
    for (const result of results) {
      const outDir = writeBuildOutput(root, flags, result);
      console.log(`\nWrote ${path.relative(root, path.join(outDir, "atlas.json"))}`);
      console.log(`Wrote ${path.relative(root, path.join(outDir, "search-index.json"))}\n`);
    }
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(error);
    return { ok: false, exitCode: 1, durationMs: Date.now() - started, error };
  }
  return { ok: true, exitCode: 0, durationMs: Date.now() - started };
}

/**
 * The campaigns one run builds: the one `--campaign` names; for a v2 player
 * build without it, every campaign of the content, in `atlas.yaml` order;
 * otherwise one build with the content's default (v1's `main`, a DM build's
 * none). A config or content that can't be read leaves the error to
 * `buildAtlas`, which reports it.
 */
function campaignsToBuild(root: string, flags: BuildFlags): (string | undefined)[] {
  if (!flags.player || flags.campaign !== undefined) return [flags.campaign];
  let cfg: Config;
  try {
    cfg = loadConfig(path.resolve(root, flags.configPath ?? "atlas.config.json"));
  } catch {
    return [undefined];
  }
  const configPath = path.resolve(root, flags.configPath ?? "atlas.config.json");
  const contentDir = path.resolve(path.dirname(configPath), cfg.contentRoot);
  let loaded: ReturnType<typeof loadAtlasModel>;
  try {
    loaded = loadAtlasModel(
      contentDir,
      { ...cfg, include: cfg.include ?? [], exclude: cfg.exclude ?? [] },
      { root: path.resolve(root) },
    );
  } catch {
    return [undefined];
  }
  if (loaded.model.schemaVersion !== 2 || loaded.model.campaigns.length === 0) return [undefined];
  return loaded.model.campaigns.map((c) => c.id);
}

/**
 * The thin file adapter: writes the asset files the core prepared (fog
 * masks, hashed audio, the audio manifest), then `atlas.json` and
 * `search-index.json`, and returns the directory. Player builds go to
 * `cfg.outputDir` (public/atlas, committed and served); DM builds to the
 * gitignored `.local-atlas`, so spoilers never land in the committed
 * atlas.json by accident. `--out` wins. Refuses a result whose gates failed.
 * A v2 player build writes its campaign's store instead (`writeCampaignStore`):
 * `<outputDir or --out>/<campaign>/atlas`, with its assets and, beside it,
 * the must-not-ship file.
 */
export function writeBuildOutput(
  root: string,
  flags: BuildFlags,
  { project, searchIndex, report, assets, store }: BuildAtlasResult,
): string {
  if (report.failure) {
    throw new Error(`writeBuildOutput: refusing a failed build (${report.failure.message})`);
  }
  if (store) {
    const [storeDir] = writeCampaignStores(
      campaignStoresRoot(root, flags, { report }),
      store.guard,
      [{ campaign: store.campaign, store: storeContent({ project, searchIndex, store }) }],
      { prune: false },
    );
    // Nothing goes to public/: v1's fog masks and audio folder aren't this store's.
    return storeDir;
  }
  if (assets.fog) {
    for (const f of assets.fog.files) fs.writeFileSync(f.path, f.bytes);
    const keep = new Set(assets.fog.files.map((f) => f.path));
    pruneStaleFogOutputs(assets.fog.pruneDir, keep);
  }
  // Hashed audio first, then the manifest that lists the folder's sources.
  if (assets.audio) applyAudioPlan(assets.audio);
  writeAudioManifest(assets.publicDir);

  const outDir = flags.outDir ? path.resolve(root, flags.outDir) : report.defaultOutDir;
  fs.mkdirSync(outDir, { recursive: true });
  // Player builds ship minified (smaller payload for players); DM/.local-atlas
  // builds stay 2-space-indented so human diffs against them are readable.
  const jsonIndent = flags.player ? undefined : 2;
  fs.writeFileSync(path.join(outDir, "atlas.json"), JSON.stringify(project, null, jsonIndent));
  fs.writeFileSync(
    path.join(outDir, "search-index.json"),
    JSON.stringify(searchIndex, null, jsonIndent),
  );
  return outDir;
}

/** The root of the campaign stores: `--out`, else the config's `outputDir`. */
function campaignStoresRoot(
  root: string,
  flags: BuildFlags,
  { report }: Pick<BuildAtlasResult, "report">,
): string {
  return flags.outDir
    ? path.resolve(root, flags.outDir)
    : path.dirname(path.dirname(report.defaultOutDir));
}

/** A built campaign's store as written: the JSON exactly as the must-not-ship check read it. */
function storeContent({
  project,
  searchIndex,
  store,
}: Pick<BuildAtlasResult, "project" | "searchIndex" | "store">) {
  return {
    atlasJson: JSON.stringify(project),
    searchIndexJson: JSON.stringify(searchIndex),
    revealedJson: revealedJson(store!.revealed, store!.campaign, project),
    files: store!.files,
    mustNotShip: store!.mustNotShip,
  };
}

/** The console build report, as the CLI prints it. */
export function formatBuildReport(r: BuildAtlasReport): string {
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);
  log(`\n=== Atlas build report (${r.player ? "PLAYER" : "DM"}${r.strict ? ", strict" : ""}) ===`);
  log(`Scanned:                 ${r.scanned}`);
  log(`Included entities:       ${r.included}`);
  log(`Excluded by folder:      ${r.excludedByFolder}`);
  if (!r.player && r.excludedPaths.length > 0) {
    for (const f of r.excludedPaths.slice(0, 20)) log(`  – ${f}`);
    if (r.excludedPaths.length > 20) log(`  – …and ${r.excludedPaths.length - 20} more`);
  }
  log(`Excluded by visibility:  ${r.excludedByVisibility}`);
  log(
    `Stripped DM blocks:      ${r.strippedDmBlocks}${r.player ? "" : ` (DM build keeps ${r.detectedDmBlocks} block${r.detectedDmBlocks === 1 ? "" : "s"} in body)`}`,
  );
  log(`Excluded secret pins:    ${r.secretPlacementsExcluded}`);
  log(`Excluded secret regions: ${r.regionsExcluded}`);
  log(`Excluded secret routes:  ${r.routesExcluded}`);
  log(`Invalid visibility (→dm):${r.invalidVisibilityCount}`);
  log(`Maps:                    ${r.maps}`);
  log(`Regions:                 ${r.regions}`);
  log(`Routes:                  ${r.routes}`);
  log(`Unresolved wikilinks:    ${r.unresolvedLinks} (allowed — not-yet-created notes)`);
  log(`Duplicate slugs:         ${r.duplicateSlugs}`);
  log(`Local assets:            ${r.localAssets}`);
  log(`External assets:         ${r.externalAssets}`);
  log(`Missing local assets:    ${r.missingAssets}`);
  log(`Stripped DM profiles:    ${r.strippedDmProfiles}`);
  log(`Stripped DM rels:        ${r.strippedDmRelationships}`);
  log(`Relationship leaks:      ${r.relationshipLeaks}`);
  log(`Region leaks:            ${r.regionLeaks}`);
  log(`Route leaks:             ${r.routeLeaks}`);
  log(`Route waypoint misses:   ${r.routeWaypointMisses}`);
  log(`Cross-ref leaks:         ${r.crossRefLeaks}`);
  log(`Unresolved relationships:${r.unresolvedRelationships}`);
  log(`Warnings:                ${r.warnings.length}`);
  log(`Errors:                  ${r.errors.length}`);
  for (const e of r.errors) log(`  ✗ ${e}`);
  for (const w of r.warnings) log(`  ! ${w}`);
  for (const w of r.consoleWarnings) log(`  · ${w}`);
  // DM-side only: these name sound areas, so they never go in the shipped buildReport.
  for (const l of r.soundAreaIdProblems) log(`  ! sound area dropped: ${l}`);
  for (const a of r.assetErrors) log(`  ${a}`);
  return lines.join("\n");
}

/**
 * Build the atlas in memory from the project at `root`: `{ project,
 * searchIndex, report }`. Writes nothing but the build's asset side effects
 * under `root/public` (player fog-redacted map layers, hashed audio, the
 * audio picker manifest). Gate failures land in `report.failure`; an
 * unreadable world config or a fog-on-tiled-layer map throws.
 */
export async function buildAtlas(
  root: string,
  flags: BuildFlags,
  /** Shared by the campaigns of one run (`ProjectionContext.sanitized`). */
  sanitized?: Map<string, string>,
): Promise<BuildAtlasResult> {
  const ROOT = path.resolve(root);
  const configPath = path.resolve(ROOT, flags.configPath ?? "atlas.config.json");
  const cfg = loadConfig(configPath);
  const contentDir = path.resolve(path.dirname(configPath), cfg.contentRoot);

  // GitHub has no keys files: there the keys come from a secret (R-105).
  let githubKeys: ReturnType<typeof parseGithubKeys>;
  try {
    githubKeys = parseGithubKeys(process.env[CHARACTER_KEYS_VARIABLE]);
  } catch (e) {
    if (!(e instanceof GithubKeysError)) throw e;
    console.error(`\n✗ ${e.message}\n`);
    throw new BuildError(1, e.message);
  }

  // One content-folder scan, shared with the derived-secrets scan: `files`
  // are the notes the build reads, `scan.excluded` the ones it only knows by
  // name (`_dm/`, `_drafts/`, ...).
  const scan = scanContentFolder(readContentFiles(contentDir, ROOT), {
    include: cfg.include ?? [],
    exclude: cfg.exclude ?? [],
  });
  const files = scan.notes;
  const scanInfo = {
    excludedFiles: scan.excluded.length,
    excludedPaths: scan.excluded.map((n) => path.resolve(ROOT, n.relPath)),
  };

  // Stage: load model. Every world, v1 or v2, through R-12's loader; the
  // build never picks a world of its own.
  let bm: BuildModel;
  try {
    bm = loadBuildModel(
      contentDir,
      { defaultWorld: cfg.defaultWorld, include: cfg.include ?? [], exclude: cfg.exclude ?? [] },
      ROOT,
      { player: flags.player, campaign: flags.campaign },
    );
  } catch (e) {
    if (!(e instanceof AtlasModelError) && !(e instanceof BuildStageError)) throw e;
    console.error(`\n✗ ${e.message}\n`);
    throw new BuildError(1, e.message);
  }
  const { model } = bm;
  const v2 = model.schemaVersion === 2;
  const sources: WorldSource[] = worldSources(bm, contentDir, ROOT, bm.campaign);
  const sourceById = new Map(sources.map((w) => [w.id, w]));
  // The world of each note: its folder's (v2), the one world (v1).
  const noteWorld = new Map(bm.notes.map((n) => [n.file, n.world]));

  const warnings: string[] = [];
  const errors: string[] = [];

  // Character keys (DM-only; used at encrypt time, never in any output) live
  // where the editor saves them, the world's `_dm/character-keys.yaml`, and
  // are read with the editor's parser: `Bob: 12345` is key "12345"; entries
  // that aren't a name and a key are left out, so their secrets take the
  // missing-key warning in the encrypt pass. Warnings name files, never keys.
  // Keys are per world (R-13): a note's secrets use its own world's file only.
  const charKeysByWorld = new Map<string, Map<string, string>>();
  const configRel = (p: string) => path.relative(path.dirname(configPath), p).replace(/\\/g, "/");
  const keysPaths = sources.map((w) => characterKeysPath(contentDir, w.id));
  sources.forEach((w, i) => {
    const keysPath = keysPaths[i]!;
    if (!fs.existsSync(keysPath)) return;
    let text: string | null = null;
    try {
      text = fs.readFileSync(keysPath, "utf8");
    } catch {
      const line = `${configRel(keysPath)}: couldn't be read — character secrets skipped`;
      warnings.push(line);
    }
    if (text !== null) {
      const parsed = parseCharacterKeys(text);
      if (parsed.ok) {
        const keys = new Map<string, string>();
        for (const { name, key } of parsed.entries) keys.set(name, key);
        charKeysByWorld.set(w.id, keys);
      } else {
        // `brief`, not `error`: the parser's reason can quote a key, and
        // the build log may be public.
        const line = `${configRel(keysPath)}: ${parsed.brief} — character secrets skipped`;
        warnings.push(line);
      }
    }
  });
  // A name keyed in two worlds is two characters: each world's secrets use
  // its own key. Said DM-side, since it names the character.
  const keyedIn = new Map<string, string[]>();
  for (const [world, keys] of charKeysByWorld) {
    for (const name of keys.keys()) keyedIn.set(name, [...(keyedIn.get(name) ?? []), world]);
  }
  // A world without its own file takes the keys GitHub gave. They stay out of
  // `keyedIn`, whose warning quotes names: the variable is never quoted.
  sources.forEach((w, i) => {
    const given = githubKeys.get(w.id);
    if (!given || fs.existsSync(keysPaths[i]!)) return;
    charKeysByWorld.set(w.id, new Map(given.map((e) => [e.name, e.key])));
  });
  for (const [name, worlds] of keyedIn) {
    if (worlds.length < 2) continue;
    const line = `character key "${name}" is set in worlds ${worlds.map((x) => `"${x}"`).join(", ")} — each world's secrets use its own key`;
    warnings.push(line);
  }
  // The build once read `<contentRoot>/_dm/character-keys.yaml`, which the
  // editor never wrote. A file left there is not read: say so, so the DM
  // moves its keys rather than wondering why secrets are skipped.
  const legacyKeysPath = path.join(contentDir, "_dm", "character-keys.yaml");
  if (fs.existsSync(legacyKeysPath)) {
    const line = `${configRel(legacyKeysPath)} is ignored: character keys belong in ${keysPaths.map(configRel).join(" or ")} (where the editor's Character Keys panel saves them)`;
    warnings.push(line);
  }
  let strippedDmBlocks = 0;
  let detectedDmBlocks = 0;
  let duplicateSlugs = 0;
  let unresolvedLinks = 0;
  let visibilityExcluded = 0;
  let secretPlacementsExcluded = 0;
  let invalidVisibilityCount = 0;
  let localAssets = 0;
  let externalAssets = 0;
  let missingAssets = 0;
  // Inline `![[image.png]]` embeds in entity bodies, collected alongside
  // resolveImageEmbeds() below and validated once runAssetCheck exists
  // further down — see the "Asset validation" section.
  const embeddedAssetRefs: { raw: string; owner: string; world: string }[] = [];
  // v2 player builds: markdown and HTML image refs in note bodies (R-17).
  // They have no per-campaign copy yet, so each one fails the build.
  const bodyImageRefs: { raw: string; owner: string }[] = [];

  const pending: Pending[] = [];
  const slugSeen = new Map<string, string>();
  const secretSpecsByEntity = new Map<
    string,
    import("./atlas/parseFrontmatter").AtlasSecretSpec[]
  >();
  const secretLockType = new Map<string, "password" | "character">();

  // PASS 1: parse every file regardless of visibility, so that we can build a
  // full name index for cross-reference leak detection. A `[[Vampire Lord]]`
  // wikilink in a public entry that resolves to a DM-only entity is a spoiler
  // leak even if the target entity is later excluded from the player build —
  // the display TEXT inside the link still ships and reveals the name.
  const allParsed: AllParsed[] = [];
  for (const note of files) {
    const rel = note.relPath;
    const parsed = parseNoteFields(note);
    for (const w of parsed.warnings) {
      if (w.includes("invalid atlas.visibility")) invalidVisibilityCount += 1;
    }
    warnings.push(...parsed.warnings);

    const { title, id, visibility, isSecret } = note;
    if (!title || !id) {
      errors.push(`${rel}: missing title`);
      continue;
    }
    if (slugSeen.has(id)) {
      duplicateSlugs += 1;
      errors.push(`${rel}: duplicate slug "${id}" also produced by ${slugSeen.get(id)} — skipping`);
      continue;
    }
    slugSeen.set(id, rel);

    const vaultName = vaultNameOf(note.atlas);
    allParsed.push({ rel, parsed, title, id, visibility, isSecret, vaultName });
  }

  // Stage: resolve campaign. Player builds ship what the per-campaign
  // resolver (ADR-0004) decides for the build's campaign (v1: `main`): worlds,
  // notes, maps, regions, pins, routes and sound below ask it, never a
  // visibility or fog rule of the build's own. Anything it has no verdict for
  // doesn't ship. Its findings name DM-only items: the console keeps them,
  // the shipped report doesn't (R-06).
  let res: PlayerResolution | null = null;
  if (bm.campaign !== null) {
    res = playerResolution(model, resolveCampaign(model, bm.notes, bm.campaign));
    const resolverWarnings = v2 ? res.resolution.warnings : [];
    for (const w of [
      ...res.collisionMessages,
      ...res.orphanMessages,
      ...res.badHidingRegionMessages,
      ...res.hiddenPinNoteMessages,
      ...resolverWarnings,
    ]) {
      warnings.push(w);
    }
  }
  // v1: regions the world loader dropped before the resolver saw them fail
  // the player build unless marked player (rule 9; exit 12 below).
  const droppedRegions = flags.player ? droppedRegionMessages(bm.v1Source?.droppedRegions) : [];
  for (const w of droppedRegions) {
    warnings.push(w);
  }
  // v2: a note whose frontmatter ships but that no campaign ships says why.
  for (const w of notesShippingNowhere(
    model,
    bm.notes,
    res ? new Map([[res.resolution.campaign, res.resolution]]) : undefined,
  )) {
    warnings.push(w);
  }
  // In player builds a note is secret when the resolver doesn't ship it (an
  // unknown id included), so link redaction below follows the resolver, not
  // frontmatter alone.
  if (res) {
    for (const p of allParsed) {
      p.isSecret = !res.noteShips(p.id);
      if (!p.isSecret) continue;
      const aliases = everyAlias(p.parsed.note);
      p.parsed = { ...p.parsed, atlas: { ...p.parsed.atlas, aliases } };
    }
  }

  // Folder-excluded notes (`_dm/`, `_drafts/`, ...) are never read into
  // entities and never ship, but a public-entry wikilink to their title would
  // still leak the display text, so the cross-ref index treats them as secret
  // targets. One with the id of a parsed note (deleted, then written again)
  // keeps the names no parsed note has. An archived note gives up the names
  // links know a note that ships to this v2 campaign by, so they lead there.
  const openNames = new Map<Note, { names: Set<string>; files: Set<string> }>();
  if (res && v2) {
    const shipping = files.filter((n) => res.noteShips(n.id));
    const stems = shipping.map((n) => nameKey(stemOf(n.relPath)));
    const rules = { include: cfg.include ?? [], exclude: cfg.exclude ?? [] };
    for (const n of scan.excluded.filter(archivedOnly(contentDir, ROOT, rules))) {
      const names = twinNames(n, shipping);
      openNames.set(n, { names, files: new Set([...names, ...stems]) });
    }
  }
  const parsedNames = linkNames(allParsed);
  const shippingLinkNames = linkNames(allParsed.filter((p) => !p.isSecret));
  const excludedNotes: ExcludedNoteName[] = scan.excluded
    .filter((n) => n.title)
    .map((n) => {
      const open = openNames.get(n)?.names;
      const givesUp = (x: string) =>
        slugSeen.has(n.id)
          ? parsedNames.has(looseNameKey(x))
          : open?.has(nameKey(x)) && shippingLinkNames.has(looseNameKey(x));
      const names = [n.title, ...n.aliases].filter((x) => !givesUp(x));
      return { id: n.id, title: names[0] ?? "", aliases: names.slice(1) };
    });

  // Cross-reference index: title + aliases → id over EVERY parsed note
  // (shipped or secret) plus the folder-excluded ones. The same function
  // builds the editor preview's context, so build and preview resolve and
  // redact links alike. Loose and basename matching: see createProjectionContext.
  // Player builds add every other item the campaign doesn't ship (a hidden
  // world, map, region, route or sound area: R-17), by id and name, as secret
  // link targets: a `[[Hookhaven]]` in a shipped note is redacted like a link
  // to a hidden note, and counts as a cross-ref leak (checkBuildGates).
  // Obsidian links by file name, so a synced note answers to that too, and a
  // name only the vault's DM notes have is a secret target (R-79).
  const vaultNames = vaultNameTargets(
    allParsed.map((p) => ({ ...p, aliases: p.parsed.atlas.aliases })),
  );
  const shippedNames = res ? shippingNames(model, res.resolution).names : [];
  const dmVaultNames = res
    ? unknownVaultNames(
        path.dirname(configPath),
        contentDir,
        [...scan.notes, ...scan.excluded],
        () => shippedNames,
      )
    : [];
  const hiddenTargets: ExcludedNoteName[] = [
    // v2 only: v1 names no hidden map, region or route here.
    ...(res && v2
      ? hiddenItemLinkTargets(
          res.resolution.mustNotShip,
          hiddenPinLabels(model, res.resolution),
          allParsed,
          vaultNames,
          excludedNotes,
        )
      : []),
    ...(res ? hiddenFileLinkTargets(allParsed, scan.excluded) : []),
    ...dmVaultNames.map((name) => ({ id: `${VAULT_ITEM_ID}${name}`, title: name })),
  ];
  const projectionCtx = createProjectionContext(
    allParsed.map((p) => ({
      id: p.id,
      title: p.title,
      aliases: [
        ...(p.parsed.atlas.aliases ?? []),
        ...(vaultNames.has(p.id) ? [vaultNames.get(p.id)!] : []),
      ],
      visibility: p.visibility,
      isSecret: p.isSecret,
    })),
    [...excludedNotes, ...hiddenTargets],
  );
  projectionCtx.sanitized = sanitized;

  // Warnings only: each note's visibility label (folder-excluded notes show
  // their own tag, or dm).
  const allEntityVisibility = new Map<string, EntityVisibility>(
    allParsed.map((p) => [p.id, p.visibility]),
  );
  const excludedById = new Map(scan.excluded.map((n) => [n.id, n]));
  for (const { id } of excludedNotes) {
    const note = excludedById.get(id)!;
    allEntityVisibility.set(
      slugSeen.has(id) ? excludedTwinId(id) : id,
      typeof note.atlas.visibility === "string" ? note.visibility : "dm",
    );
  }

  // The `%%` parts the DM shows players (R-118) lose their marks here, before anything is stripped.
  const partChoices = new Map(v2 ? model.worlds.map((w) => [w.world.id, w.hiddenParts]) : []);
  const isPublic = readHosting(ROOT, configPath) === "public";
  const withParts = ({ parsed, rel }: AllParsed): AllParsed["parsed"] => {
    const fromVault = hasVaultSourceMarker(parsed.note.atlas);
    const { body, locked } = withShownParts(
      parsed.note,
      partChoices.get(noteWorld.get(rel) ?? ""),
      isPublic,
      (text, to) =>
        redactPartLinks(text, projectionCtx, {
          fromVault,
          locked: to !== "everyone",
          isVaultName: (id) => id.startsWith(VAULT_ITEM_ID),
        }),
    );
    if (body === parsed.note.body) return parsed;
    const secrets = [...(parsed.atlas.secrets ?? []), ...locked];
    return {
      ...parsed,
      body,
      atlas: { ...parsed.atlas, ...(secrets.length > 0 && { secrets }) },
    };
  };

  // PASS 2: build the DM-side entity for every note that ships (secrets
  // drop out of player builds here).
  let crossRefLeaks = 0;
  const redactedIds = new Set<string>();
  for (const item of allParsed) {
    if (res && !res.noteShips(item.id)) {
      visibilityExcluded += 1;
      continue;
    }
    if (flags.player) item.parsed = withParts(item);
    // Entities carry the world of their folder; `atlas.world` can't move one.
    const world = noteWorld.get(item.rel) ?? "";
    const written = item.parsed.atlas.world;
    if (written !== undefined && written !== world) {
      const w = `${item.rel}: atlas.world "${written}" disagrees with its folder's world "${world}" — the folder wins`;
      warnings.push(w);
    }
    const built = buildEntity(item, {
      player: flags.player,
      world,
      calendar: sourceById.get(world)?.calendar,
    });
    detectedDmBlocks += built.detectedDmBlocks;
    if (flags.player) strippedDmBlocks += built.detectedDmBlocks;
    if (built.unbalancedError) errors.push(built.unbalancedError);
    pending.push(built.pending);

    // Capture secret specs for the async encrypt pass below.
    const entitySpecs = item.parsed.atlas.secrets ?? [];
    if (entitySpecs.length > 0) {
      secretSpecsByEntity.set(item.id, entitySpecs);
      // Check the RAW body (before marker stripping) so we correctly detect
      // secrets that have no placement marker in the authored text.
      const markerIds = new Set(secretMarkerIds(item.parsed.body));
      for (const s of entitySpecs) {
        if (!markerIds.has(s.id)) {
          const w = `${item.rel} (entity "${item.id}"): secret "${s.id}" has no inline marker in the body — it will only appear in the secrets tab`;
          warnings.push(w);
        }
        secretLockType.set(`${item.id}::${s.id}`, s.for ? "character" : "password");
      }
    }
  }

  // v2 player builds: the files the campaign's store holds (R-17), by path
  // relative to the store: note pictures here, audio and map images later.
  const storeFiles: StoreFiles = new Map();
  const shippedImages: ShippedImages = new Map();
  const assetDirOf = (id: string) => sourceById.get(id)?.assetDir;
  // v2: a picture chosen in world.yaml comes before the note's own (R-63).
  for (const w of v2 ? model.worlds : []) {
    for (const { entity } of pending) {
      if (entity.world !== w.world.id || !w.notes || !Object.hasOwn(w.notes, entity.id)) continue;
      const { picture } = w.notes[entity.id];
      if (picture === undefined) continue;
      const own = entity.images.filter((i) => noteImagePath(i) !== picture);
      entity.images = [picture, ...own];
    }
  }
  if (flags.player && v2) {
    // Before the projection renders the bodies, so the HTML has the new names.
    await planNoteImages(pending, assetDirOf, storeFiles, shippedImages, errors);
  }

  // Entity → visibility for the entities this build ships. Relationship,
  // region and route leak detection all read it.
  const entityVisibility = new Map<string, EntityVisibility>();
  for (const { entity } of pending) entityVisibility.set(entity.id, entity.visibility);

  // Async encrypt pass: convert raw AtlasSecretSpec entries into ciphertext blobs.
  // Character secrets whose keys are missing are warned and dropped here.
  // Before the player projection: it keeps the place in the text of each secret
  // the entity has, so a sealed box shows there, and drops every other marker.
  // All at once: each takes most of a second of one core (R-84).
  const sealed = await Promise.all(
    pending.flatMap(({ entity }) => {
      const specs = secretSpecsByEntity.get(entity.id);
      if (!specs || specs.length === 0) return [];
      const keys = charKeysByWorld.get(entity.world ?? "") ?? new Map<string, string>();
      return [buildEntitySecrets(entity.id, specs, keys).then((r) => ({ entity, ...r }))];
    }),
  );
  for (const { entity, secrets, warnings: secWarn } of sealed) {
    if (secrets.length > 0) entity.secrets = secrets;
    for (const w of secWarn) {
      warnings.push(w);
    }
  }

  // Player builds: every entity goes through the one player projection
  // (src/atlas/content/projectEntityForPlayer.ts). Its report feeds the counters below.
  const projectionReports = new Map<string, ProjectionReport>();
  const vaultLinkProblems = new Set<string>();
  const uncheckedNotes = new Set(
    allParsed.filter((p) => isUnchecked(p.parsed.note.atlas)).map((p) => p.id),
  );
  let unknownNoteLinks = 0;
  const leadsNowhere = (l: ResolvedLink) => l.broken && !isAttachment(l.target);

  const backlinkMap = new Map<string, Map<string, string>>();
  for (const item of pending) {
    const { rawBody } = item;
    for (const filename of extractImageEmbedFilenames(rawBody)) {
      embeddedAssetRefs.push({
        raw: DEFAULT_RESOLVE_ASSET(filename),
        owner: `entity ${item.entity.id} (embedded image)`,
        world: item.entity.world ?? "",
      });
    }
    if (flags.player && v2) {
      for (const raw of localBodyUrls(rawBody)) {
        bodyImageRefs.push({ raw, owner: `entity ${item.entity.id} (link or image URL)` });
      }
    }
    if (flags.player) {
      const projected = projectEntityWithReport(item.entity, projectionCtx);
      item.entity = projected.entity;
      projectionReports.set(item.entity.id, projected.report);
      const namesVaultNote = (target: string) =>
        vaultLinkProblems.add(
          `entity "${item.entity.id}": The link to "${target}" names a note that is DM only in your vault. Take the link out here, or tick this note in Sync if it is listed there.`,
        );
      // Cross-reference spoiler leaks: a link from a shipped entry to a
      // secret note. The projection already redacted it; count and warn.
      for (const l of projected.report.redactedLinks) {
        crossRefLeaks += 1;
        redactedIds.add(l.resolvedId);
        if (v2 && l.resolvedId.startsWith(VAULT_ITEM_ID)) namesVaultNote(l.target);
        const targetVis = allEntityVisibility.get(l.resolvedId) ?? "dm";
        const w = `entity "${item.entity.id}": wikilink "${l.target}" resolves to ${targetVis} entity "${l.resolvedId}" — spoiler leak, redacted from player output`;
        warnings.push(w);
      }
      // What is left leads to a shipped note or to none. A field the projection
      // forgets is still read here.
      const left = v2 ? linksLeftIn(item.entity, projectionCtx) : [];
      for (const l of left) {
        if (l.resolvedId?.startsWith(VAULT_ITEM_ID)) namesVaultNote(l.target);
      }
      const unknown = left.filter(leadsNowhere).length;
      unknownNoteLinks += unknown;
      if (unknown > 0 && uncheckedNotes.has(item.entity.id)) {
        vaultLinkProblems.add(
          `entity "${item.entity.id}": This note came from your vault, and Sync hasn't checked its links for DM-only names. Tick it in Sync, or take out its links to notes that don't exist.`,
        );
      }
    } else {
      const { entity } = item;
      const resolvedBody = resolveImageEmbeds(rawBody, DEFAULT_RESOLVE_ASSET);
      const { tokenized, links } = tokenizeWikilinks(resolvedBody, {
        resolveByName: projectionCtx.resolveByName,
        resolveByBasename: projectionCtx.resolveByBasename,
      });
      entity.links = links;
      // Sanitize rendered markdown HTML BEFORE shipping it in atlas.json:
      // defense-in-depth against HTML/script injection in lore content.
      const html = markdownToHtml(tokenized);
      entity.bodyHtml = sanitizeAtlasHtml(renderLinkTokens(html, links, { hideBroken: false }));
    }
    const { entity } = item;
    for (const l of entity.links) {
      if (l.broken) {
        // Unresolved wikilinks are normal "not created yet" — count, don't warn.
        unresolvedLinks += 1;
      } else if (l.resolvedId) {
        if (!backlinkMap.has(l.resolvedId)) backlinkMap.set(l.resolvedId, new Map());
        backlinkMap.get(l.resolvedId)!.set(entity.id, entity.title);
      }
    }
  }
  for (const { entity } of pending) {
    const m = backlinkMap.get(entity.id);
    if (m)
      entity.backlinks = Array.from(m.entries())
        .filter(([id]) => id !== entity.id)
        .map(([id, title]) => ({ id, title }));
  }

  // Stage: assemble maps and items per world.
  /** Maps this campaign doesn't get, a hidden world's too: no note may show their image. */
  const hiddenMaps = res ? sources.flatMap((w) => w.maps).filter((m) => !res.mapShips(m.id)) : [];
  warnings.push(...bm.worldWarnings);

  // A world ships when the resolver says so (rule 5: a world with no map that
  // ships ships nothing, not even its name). DM builds keep every world.
  const worldShips = (id: string) =>
    !res || res.resolution.worlds.some((v) => v.id === id && v.ships);
  const shippedWorlds = sources.filter((w) => worldShips(w.id));
  const campaignFile = bm.campaign ? model.campaigns.find((c) => c.id === bm.campaign) : undefined;

  let maps: MapDocument[] = [];
  const regions: Region[] = [];
  const fogs: FogOverlay[] = [];
  let regionsExcluded = 0;
  // Regions the region-leak check reads: every one in the DM build; in the
  // player build, the ones the resolver refused only for linking a note that
  // doesn't ship, plus the shipped ones (the leak still warns and fails strict).
  const leakCheckRegions: Region[] = [];
  // Each world's first top-level map that ships: its `defaultMapId`, and the
  // map a v1 placement without a `mapId` lands on.
  const defaultMapIds = new Map<string, string>();

  // Sound-area ids are checked on every map of every world, shipped or not,
  // before hidden maps go (the Publish Check checks them all too). See the
  // soundscape strip.
  const soundIdLines: string[] = [];
  if (flags.player) {
    for (const m of sources.flatMap((w) => w.maps)) {
      for (const p of soundAreaIdProblems(m.soundscape?.areas ?? [])) {
        soundIdLines.push(
          p.kind === "missing-id"
            ? `map "${m.id}": ${p.count} sound area(s) with no id — give each one`
            : `map "${m.id}": ${p.count} sound areas share the id "${p.id}" — rename all but one`,
        );
      }
    }
  }

  for (const w of shippedWorlds) {
    let wMaps = w.maps;
    let wRegions = w.regions;
    let wLeak = w.regions;
    let wFogs = w.fogs;

    // v1 soft warning: if the maps assets directory has uploaded image files
    // but every map has empty layers, the user almost certainly forgot to
    // wire them into world.yaml ("uploaded map.jpg but it never shows up").
    if (w.pins === null) {
      try {
        const mapsAssetsDir = path.join(w.assetDir, "atlas/assets/maps");
        const allEmpty = wMaps.every((m) => !m.layers || m.layers.length === 0);
        if (allEmpty && fs.existsSync(mapsAssetsDir)) {
          const imgs = fs
            .readdirSync(mapsAssetsDir)
            .filter((f) => /\.(png|jpe?g|webp|gif|svg)$/i.test(f));
          if (imgs.length > 0) {
            warnings.push(
              `world.yaml: every map has layers: [] but ${imgs.length} image file(s) are present in public/atlas/assets/maps/ (${imgs.slice(0, 3).join(", ")}${imgs.length > 3 ? ", …" : ""}). Add a layers: entry referencing them.`,
            );
          }
        }
      } catch {
        /* ignore */
      }
    }

    if (res) {
      // A map the resolver doesn't ship takes everything on it along.
      wMaps = wMaps.filter((m) => res.mapShips(m.id));
      const verdict = (r: Region) => (r.mapId ? res.regionVerdict(r.mapId, r.id) : undefined);
      wLeak = wRegions.filter((r) => {
        const reason = verdict(r)?.reason;
        return reason === "ships" || reason === "link-hidden";
      });
      wRegions = wRegions
        .filter((r) => {
          const v = verdict(r);
          if (v?.ships) return true;
          if (v?.reason !== "fogged" && v?.reason !== "ground-fogged") regionsExcluded += 1;
          return false;
        })
        // Region names ship to players; strip any %% blocks the DM left behind.
        .map((r) => ({ ...r, name: stripDmFromShippingString(r.name) ?? r.name }));
      // Map names ship to players too; sanitize before attaching overlays below.
      wMaps = wMaps.map((m) => ({
        ...m,
        name: stripDmFromShippingString(m.name) ?? m.name,
      }));
      // v2: each map fogged in this campaign carries the campaign's fog
      // (reveals, conceals, feather) until the store is planned, which bakes
      // it into the map's images and strips it to the marker (R-18).
      if (w.pins !== null) {
        wFogs = wMaps.flatMap((m) => (campaignFile ? (campaignFog(m.id, campaignFile) ?? []) : []));
      }
    } else if (w.pins !== null) {
      // A v2 DM build has no campaign, so no campaign's fog.
      wFogs = [];
    }

    maps.push(...wMaps);
    regions.push(...wRegions);
    leakCheckRegions.push(...wLeak);
    fogs.push(...wFogs);
    const first = wMaps.find((m) => m.parent === undefined) ?? wMaps.find(() => true);
    defaultMapIds.set(w.id, first?.id ?? w.fallbackMapId);
  }
  const validMapIds = new Set(maps.map((m) => m.id));
  const placements: MapPlacement[] = [];

  // v1 placements: note frontmatter, defaulting to the world's first map.
  for (const item of v2 ? [] : pending) {
    const { entity } = item;
    const world = entity.world ?? "";
    const primaryMapId = defaultMapIds.get(world) ?? `${world}-overview`;
    // Build the effective list: explicit placements win; legacy x/y only as fallback.
    const list =
      item.placements.length > 0
        ? item.placements
        : item.legacy
          ? [{ mapId: undefined, x: item.legacy.x, y: item.legacy.y }]
          : [];
    if (list.length === 0) continue;
    for (const p of list) {
      const mapId = p.mapId ?? primaryMapId;
      if (!validMapIds.has(mapId)) {
        warnings.push(
          `entity "${entity.id}": placement references unknown mapId "${mapId}" — skipped`,
        );
        continue;
      }
      // The resolver's pin verdict: its note, visibility, map and fog.
      if (res && !res.takePin(entity.id, mapId, p.x, p.y)) {
        secretPlacementsExcluded += 1;
        continue;
      }
      const secId = (p as { secretId?: string }).secretId;
      if (flags.player && secId && secretLockType.get(`${entity.id}::${secId}`) === "character") {
        secretPlacementsExcluded += 1;
        continue;
      }
      const rawLabel = (p as { label?: string }).label;
      const cleanLabel = flags.player ? stripDmFromShippingString(rawLabel) : rawLabel;
      placements.push({
        id: `${entity.id}@${mapId}`,
        entityId: entity.id,
        mapId,
        x: p.x,
        y: p.y,
        label: cleanLabel || entity.title,
        visibility: entity.visibility,
        pin: (p as { pin?: import("../src/atlas/content/schema").PinPlacementStyle }).pin,
        secretId: secId,
      });
    }
  }

  // v2 placements: the pins under each map in world.yaml.
  const pendingById = new Map(pending.map((p) => [p.entity.id, p]));
  /** `<map>\0<note>` where the note has a pin or a region the campaign doesn't get. */
  const hiddenSpots = new Set<string>();
  for (const w of shippedWorlds) {
    for (const r of res && v2 ? w.regions : []) {
      if (r.entityId && r.mapId && !res!.regionVerdict(r.mapId, r.id)?.ships) {
        hiddenSpots.add(`${r.mapId}\0${r.entityId}`);
      }
    }
    for (const pin of w.pins ?? []) {
      // The resolver's pin verdict: its note, visibility, map and fog.
      if (res && !res.takePin(pin.note, pin.mapId, pin.x, pin.y)) {
        hiddenSpots.add(`${pin.mapId}\0${pin.note}`);
        secretPlacementsExcluded += 1;
        continue;
      }
      const item = pendingById.get(pin.note);
      if (!item || !validMapIds.has(pin.mapId)) {
        const note = `map "${pin.mapId}": pin of note "${pin.note}", which isn't an entity of this build — skipped`;
        warnings.push(note);
        continue;
      }
      // Label and style as v1 ships them (ADR-0003 addendum): a DM block in
      // the label is stripped from a player build, and a label left empty
      // falls back to the note's title.
      const label = (flags.player ? stripDmFromShippingString(pin.label) : pin.label) || undefined;
      placements.push({
        id: `${pin.note}@${pin.mapId}`,
        entityId: pin.note,
        mapId: pin.mapId,
        x: pin.x,
        y: pin.y,
        label: label ?? item.entity.title,
        visibility: item.entity.visibility,
        // A map this campaign doesn't get leaves a plain pin, and no word of it anywhere:
        // no warning, no count.
        ...(pin.opensMap && validMapIds.has(pin.opensMap) ? { opensMapId: pin.opensMap } : {}),
        ...(pin.pin ? { pin: pin.pin } : {}),
      });
    }
  }

  // v2: the maps the DM filed a note under (`belongsTo`). One where the note's
  // own pin or region is hidden is left out: naming it would say where it is.
  for (const w of v2 ? model.worlds : []) {
    for (const { entity } of pending) {
      if (entity.world !== w.world.id || !w.notes || !Object.hasOwn(w.notes, entity.id)) continue;
      const inMapIds = (w.notes[entity.id].belongsTo ?? []).filter(
        (m) => !res || (res.mapShips(m) && !hiddenSpots.has(`${m}\0${entity.id}`)),
      );
      if (inMapIds.length > 0) entity.inMapIds = inMapIds;
    }
  }

  // Resolve route waypoints (entity ids → coordinates) and filter for player.
  let routesExcluded = 0;
  // Routes must resolve waypoints using a placement on the SAME map. Using a
  // global entityId→placement map silently let a route on map B resolve via a
  // pin on map A (regional-map spoiler bug). The note's first pin on the map
  // is its waypoint, as the resolver reads it.
  const placementByMapEntity = new Map<string, MapPlacement>();
  for (const p of placements) {
    const k = `${p.mapId}:${p.entityId}`;
    if (!placementByMapEntity.has(k)) placementByMapEntity.set(k, p);
  }
  let regionLeaks = 0;
  let routeLeaks = 0;
  let routeWaypointMisses = 0;
  const routes: Route[] = [];
  for (const r of shippedWorlds.flatMap((w) => w.routes)) {
    // The resolver's verdict: visibility, map, waypoint pins, geometry and fog.
    const routeVerdict = res?.routeVerdict(r.mapId, r.id);
    if (
      res &&
      (!routeVerdict ||
        routeVerdict.reason === "visibility" ||
        routeVerdict.reason === "map-hidden")
    ) {
      routesExcluded += 1;
      continue;
    }
    // Spoiler-leak: player-visible route mentions a DM/hidden/unknown entity.
    if (PLAYER_VISIBLE_VISIBILITY.has(r.visibility)) {
      for (const w of r.waypoints) {
        if (Array.isArray(w)) continue;
        const targetVis = entityVisibility.get(w.entityId);
        if (linkLeaksToPlayers(r.visibility, targetVis)) {
          routeLeaks += 1;
          warnings.push(
            `route "${r.id}": player-visible route routes through ${linkTargetLabel(targetVis)} "${w.entityId}" — spoiler leak`,
          );
        }
      }
    }
    const resolved: Point[] = [];
    let dropped = false;
    for (const w of r.waypoints) {
      if (Array.isArray(w)) {
        resolved.push([w[0], w[1]]);
      } else {
        const p = placementByMapEntity.get(`${r.mapId}:${w.entityId}`);
        if (!p) {
          routeWaypointMisses += 1;
          warnings.push(
            `route "${r.id}": waypoint entity "${w.entityId}" has no placement on map "${r.mapId}" — route skipped`,
          );
          dropped = true;
          break;
        }
        resolved.push([p.x, p.y]);
      }
    }
    if (dropped || resolved.length < 2) {
      continue;
    }
    if (res && !routeVerdict?.ships) {
      routesExcluded += 1;
      continue;
    }
    // Route names ship to players; strip any %% blocks the DM left behind.
    const routeName = flags.player ? (stripDmFromShippingString(r.name) ?? r.name) : r.name;
    routes.push({
      id: r.id,
      mapId: r.mapId,
      name: routeName,
      mode: r.mode,
      speed: r.speed,
      color: r.color,
      weight: r.weight,
      dashed: r.dashed,
      visibility: r.visibility,
      waypoints: r.waypoints,
      resolvedPoints: resolved,
    });
  }

  // Attach regions + fog + routes to their owning maps.
  const [regionsOn, fogsOn, routesOn] = [byMapId(regions), byMapId(fogs), byMapId(routes)];
  maps = maps.map((m) => ({
    ...m,
    regions: regionsOn.get(m.id) ?? [],
    fog: fogsOn.get(m.id)?.[0],
    routes: routesOn.get(m.id) ?? [],
  }));

  // -------- Player-mode fog redaction --------
  // For each fog-enabled map, redact every raster layer to a feathered alpha
  // mask PNG, write <name>.fog.png next to the source, rewrite the layer src
  // in the player atlas, and strip fog geometry so reveal polygons never ship.
  // (See docs/superpowers/specs/2026-05-19-fog-player-mechanic-design.md.)
  // v1 only: v2 maps never write into public/ (their fog is baked into the
  // campaign's store, `planMapImages`), and the prune must never touch v1's
  // masks for them.
  let fogWrites: BuildAssetWrites["fog"];
  if (flags.player && !v2) {
    const redacted = await redactMapsForPlayer(maps, ROOT, warnings);
    maps = redacted.maps;
    fogWrites = {
      files: redacted.files,
      pruneDir: path.join(ROOT, "public", "atlas", "assets", "maps"),
    };
  }

  // -------- Soundscape player-strip --------
  // Keep the areas the resolver ships (a sound-only area with any point under
  // fog doesn't, arch-02), neutralise area IDs, strip names so DM location
  // labels never reach the player artifact. Then content-hash audio filenames
  // so the original DM file paths never appear in the player build. Runs
  // unconditionally (even with zero areas) so a build that removes all sound
  // still prunes previously-hashed files instead of leaving them orphaned.
  // The copies and the prune are planned here and written by writeBuildOutput.
  // An area plays only on its own verdict: a missing or shared id could
  // borrow another area's (the adapter skips malformed areas), so every area
  // such an id names is dropped, and a strict build fails on it (exit 22).
  let audioPlan: AudioPlan | undefined;
  const oceanSound = v2OceanSound(
    model.ocean,
    flags.player ? (campaignFile?.id ?? "") : null,
    sourceById,
    warnings,
    errors,
    storeFiles,
  );
  if (flags.player && v2) {
    maps = maps.map((m) => {
      if (!m.soundscape) return m;
      const problems = soundAreaIdProblems(m.soundscape.areas ?? []);
      const sc = filterSoundscapeForPlayer(
        m.soundscape,
        (a) => soundAreaIdTrusted(a, problems) && !!res?.soundShips(m.id, a.id),
      );
      const heard = v2PlayerAudio(m, sc, sourceById, warnings, errors, storeFiles);
      // With no area to hear, players' data doesn't say there are hidden ones.
      const { soundscape: _none, ...silent } = m;
      return heard?.areas?.length ? { ...m, soundscape: heard } : silent;
    });
  } else if (flags.player) {
    maps = maps.map((m) => {
      if (!m.soundscape) return m;
      const problems = soundAreaIdProblems(m.soundscape.areas ?? []);
      return {
        ...m,
        soundscape: filterSoundscapeForPlayer(
          m.soundscape,
          (a) => soundAreaIdTrusted(a, problems) && !!res?.soundShips(m.id, a.id),
        ),
      };
    });
    const allAreas = maps.flatMap((m) => m.soundscape?.areas ?? []);
    // Hashed audio always lands in public/atlas/assets/audio, but only a
    // build writing its atlas to the default output location owns that
    // directory. A build redirected with --out (the scanner fixtures in
    // src/test do exactly this, from the repo root) publishes its atlas
    // elsewhere; if it also pruned, it would delete the hashed files the
    // live public/atlas/atlas.json still references — silently 404ing
    // player ambience. Copy always, prune only when we own the tree.
    audioPlan = planAudioAssets(allAreas, path.join(ROOT, "public"), {
      prune: !flags.outDir,
    });
    const rewrite = audioPlan.rewrite;
    maps = maps.map((m) => {
      if (!m.soundscape?.areas?.length) return m;
      return {
        ...m,
        soundscape: { ...m.soundscape, areas: rewriteAudioSrcs(m.soundscape.areas, rewrite) },
      };
    });
  }

  // -------- Audio picker manifest --------
  // writeBuildOutput refreshes the static listing the editor's sound panel
  // reads, in every build mode, so the picker sees files the DM drops in
  // before any area exists; hashed copies are excluded.

  // -------- Profile + relationship player-strip --------
  // The DM half of `profile` and DM-only relationships must NEVER reach a
  // player build. Relationships pointing at DM-only entities are SPOILER
  // LEAKS and warn here (and fail strict-player builds).
  //
  // Region leak detection: player-visible region linked to DM/hidden/unknown entity.
  for (const r of leakCheckRegions) {
    if (!r.entityId) continue;
    const targetVis = entityVisibility.get(r.entityId);
    if (linkLeaksToPlayers(r.visibility, targetVis)) {
      regionLeaks += 1;
      const w = `region "${r.id}": player-visible region links to ${linkTargetLabel(targetVis)} "${r.entityId}" — spoiler leak`;
      warnings.push(w);
    }
  }

  let strippedDmProfiles = 0;
  let strippedDmRelationships = 0;
  let relationshipLeaks = 0;
  let unresolvedRelationships = 0;
  for (const { entity } of pending) {
    if (flags.player) {
      // The projection already dropped profile.dm and filtered relationships;
      // its report says what went, for the counters and the strict gate.
      const report = projectionReports.get(entity.id);
      if (report?.strippedDmProfile) strippedDmProfiles += 1;
      const res = report?.relationships;
      if (!res) continue;
      strippedDmRelationships += res.droppedByVisibility.length;
      relationshipLeaks += res.droppedByLeak.length;
      unresolvedRelationships += res.unresolved.length;
      for (const r of res.droppedByLeak) {
        warnings.push(
          `entity "${entity.id}": relationship → "${r.entity}" (visibility=${r.visibility}) ` +
            `would leak a DM-only target — dropped from player build`,
        );
      }
      for (const r of res.unresolved) {
        warnings.push(
          `entity "${entity.id}": relationship → "${r.entity}" points at unknown entity — dropped`,
        );
      }
    } else {
      // DM build: only check for unresolved targets so the editor can flag them.
      for (const r of entity.relationships ?? []) {
        if (!entityVisibility.has(r.entity)) {
          unresolvedRelationships += 1;
          warnings.push(
            `entity "${entity.id}": relationship → "${r.entity}" points at unknown entity`,
          );
        }
      }
    }
  }

  // -------- Asset validation --------
  // Walk every entity image and every map layer src through the centralized
  // validator (scripts/atlas/validateAsset.ts). Each finding includes the
  // referring owner id, the offending path, and an actionable suggestion.
  const PUBLIC_DIR = path.join(ROOT, "public");
  const assetFindings: AssetFinding[] = [];
  // SVG policy is centralized in validateAsset.ts; expose hook here for future
  // per-project overrides via atlas.config.json.
  const svgPolicy: SvgPolicy | undefined = undefined;
  // Fog masks are written by writeBuildOutput, after this check.
  const planned = new Map((fogWrites?.files ?? []).map((f) => [f.path, f.bytes.length]));

  const runAssetCheck = (
    raw: string,
    owner: string,
    publicDir: string = PUBLIC_DIR,
    sizeBudgetBytes?: number,
  ) => {
    if (!raw) return;
    if (/^(https?:|data:|blob:)/i.test(raw)) externalAssets += 1;
    else localAssets += 1;
    const found = validateAsset(raw, owner, { publicDir, svgPolicy, planned, sizeBudgetBytes });
    for (const f of found) {
      assetFindings.push(f);
      if (f.category === "missing") missingAssets += 1;
    }
  };

  // A v2 note's pictures are in its world's folder. The player build copied
  // and checked them already (planNoteImages).
  if (v2 && !flags.player) {
    for (const { entity } of pending) {
      const dir = assetDirOf(entity.world ?? "") ?? PUBLIC_DIR;
      for (const img of entity.images)
        runAssetCheck(noteImagePath(img), `entity ${entity.id}`, dir);
    }
  } else if (!v2) {
    for (const { entity } of pending) {
      for (const img of entity.images) runAssetCheck(img, `entity ${entity.id}`);
    }
  }
  for (const m of maps) {
    const dir = sourceById.get(m.worldId)?.assetDir ?? PUBLIC_DIR;
    for (const layer of m.layers ?? []) {
      runAssetCheck(layer.src, `map ${m.id} layer ${layer.id}`, dir, MAP_SIZE_ERROR_BYTES);
    }
  }
  // Inline Obsidian embeds (`![[image.png]]` in a note body) render to real
  // <img> tags via resolveImageEmbeds() above but, unlike entity.images and
  // map layers, were never walked through validateAsset() — so a missing
  // embed target shipped silently (missingAssets: 0) while the player build
  // carried a broken <img>. Collected during the per-entity loop above;
  // checked here now that runAssetCheck exists.
  for (const ref of embeddedAssetRefs) {
    if (!v2) runAssetCheck(ref.raw, ref.owner);
    else if (!flags.player) {
      runAssetCheck(noteImagePath(ref.raw), ref.owner, assetDirOf(ref.world) ?? PUBLIC_DIR);
    }
  }

  // Strict-player gate for unsupported extensions: ship-blocking because the
  // browser will refuse to render the file. Counted separately from missing
  // assets (which already have exit code 4).
  const badExtensionCount = assetFindings.filter((f) => f.category === "bad-extension").length;
  // Non-fatal categories surface as warnings in the standard build log.
  for (const f of assetFindings) {
    if (f.severity === "warning") warnings.push(`${f.owner}: ${f.message} — ${f.suggestion}`);
  }

  // v2 player builds: the campaign's store holds a copy of every file its
  // atlas.json names (R-17). Map images are copied from their world's
  // `_atlas/` under hashed names; note pictures already were (R-61).
  // A picture with a blend recipe ships blended, and the canvases that show
  // such pictures get their sea's colour (R-122): made from what ships only.
  let oceanSea: CanvasSea | null = null;
  const onOcean = model.onOcean.filter((p) => validMapIds.has(p.map)).map((p) => ({ ...p }));
  if (flags.player && v2) {
    const storeErrors: string[] = [];
    await refuseHiddenMapImages(hiddenMaps, assetDirOf, storeFiles, storeErrors);
    const blender = new MapBlender(model, keptResults(path.join(ROOT, KEPT_DIR)));
    maps = await planMapImages(
      maps,
      assetDirOf,
      storeFiles,
      storeErrors,
      (world, src, shipped) => addShippedImage(shippedImages, world, src, shipped),
      blender,
    );
    const put = (bytes: Buffer, name: string) => storeMapPicture(storeFiles, bytes, name);
    oceanSea = await blender.oceanSea(maps, onOcean, put);
    maps = await Promise.all(
      maps.map(async (m) => {
        const sea = await blender.mapSea(m, put);
        if (!sea) return m;
        return { ...m, oceanColor: sea.color, ...(sea.tint && { tint: sea.tint }) };
      }),
    );
    for (const ref of bodyImageRefs) {
      storeErrors.push(
        `${ref.owner}: a note may link only to the web or an atlas note; local files aren't published per campaign yet (${ref.raw})`,
      );
    }
    // Validation errors fail the build (exit 1), so nothing is written.
    errors.push(...storeErrors);
  } else if (v2) {
    // The DM's own atlas has the originals: one that is to fade into the land gets a soft edge there (R-125).
    const drawn = model.worlds.flatMap((w) => w.maps);
    maps = maps.map((m) => {
      const own = drawn.find((d) => d.id === m.id);
      const layers = m.layers.map((l) => {
        const blend = own?.layers.find((o) => o.id === l.id)?.blend;
        const land = blend && landRecipe(blend);
        return land ? { ...l, blended: true, softEdge: softEdge(m, l, land) } : l;
      });
      return { ...m, layers };
    });
  }

  // Live asset inventory: every entity image + map layer src, deduped.
  const assetList: AssetRef[] = collectAssets({
    entities: pending.map((p) => p.entity),
    maps,
  }).map((a, i) => ({ id: `asset-${i}`, src: a.src, type: "image" as const }));

  // Whether anything that ships shows this web picture (credits, below).
  const externalShips = (src: string) => {
    const attr = `="${src.replace(/&/g, "&amp;")}"`;
    return (
      assetList.some((a) => a.src === src) ||
      pending.some(({ entity }) => entity.bodyHtml.includes(attr))
    );
  };

  const assembled: AtlasProject = {
    version: new Date().toISOString().replace(/[:.]/g, "-"),
    schemaVersion: bm.v1Source?.schemaVersion ?? model.schemaVersion,
    publishedAt: new Date().toISOString(),
    worlds: shippedWorlds.map((w) => {
      // Per-asset credit registry. In player builds, strip disabled/empty
      // entries so a DM-typed-but-disabled attribution never ships.
      const assetCredits: Record<string, AssetCredit> | undefined = projectAssetCredits(
        flags.player && v2
          ? rekeyAssetCredits(w.assetCredits, shippedImages.get(w.id), externalShips)
          : w.assetCredits,
        flags.player,
      );
      return {
        id: w.id,
        name: w.name,
        defaultMapId: defaultMapIds.get(w.id) ?? w.fallbackMapId,
        ...(flags.player ? {} : { importFolders: w.importConfig }),
        credits: w.credits satisfies CreditsConfig,
        ...(assetCredits ? { assetCredits } : {}),
        // With one world, `project.calendar` already says it.
        ...(v2 && w.calendar && shippedWorlds.length > 1 ? { calendar: w.calendar } : {}),
      };
    }),
    // v2: the ocean, with the placements of the top-level maps that ship.
    ...(model.ocean
      ? {
          ocean: {
            width: model.ocean.width,
            height: model.ocean.height,
            sea: model.ocean.sea,
            ...oceanSea,
            onOcean,
            ...(oceanSound ? { sound: oceanSound } : {}),
          },
        }
      : {}),
    // v2 (ADR-0004 question 8): a player build names its own campaign only;
    // the DM build, never published, holds every campaign's file.
    ...(v2 && flags.player && campaignFile
      ? { campaign: { id: campaignFile.id, name: campaignFile.name } }
      : {}),
    ...(v2 && !flags.player ? { campaigns: model.campaigns.map((c) => structuredClone(c)) } : {}),
    maps,
    entities: pending.map((p) => p.entity),
    placements,
    assets: assetList,
    calendar: shippedWorlds.find((w) => w.calendar !== undefined)?.calendar,
    // DM builds only: what is hidden, how much of it, and why a build complained
    // are no player's business, and warnings name notes, files and secrets.
    ...(flags.player
      ? {}
      : {
          buildReport: {
            scanned: files.length + scanInfo.excludedFiles,
            included: pending.length,
            excluded: scanInfo.excludedFiles + visibilityExcluded,
            // Split the bare `excluded` count so the DM can see *what* was left
            // out and *why*.
            excludedByFolder: scanInfo.excludedFiles,
            excludedByVisibility: visibilityExcluded,
            excludedPaths: [...scanInfo.excludedPaths]
              .map((f) => path.relative(contentDir, f).replace(/\\/g, "/"))
              .sort(),
            excludedNotes,
            warnings,
            brokenLinks: unresolvedLinks, // back-compat alias
            unresolvedLinks,
            duplicateSlugs,
            strippedDmBlocks,
            localAssets,
            externalAssets,
            missingAssets,
          },
        }),
  };

  // The notes' links to hidden things went in the projection. What the maps,
  // pins and worlds say in plain text goes here, whatever field it is in.
  const redactLinks = (text: string) => {
    const { text: out, links } = redactSecretLinks(text, projectionCtx);
    for (const l of links) {
      crossRefLeaks += 1;
      redactedIds.add(l.resolvedId);
      // GitHub's build doesn't know this name, so it would ship it (R-81).
      if (v2 && l.resolvedId.startsWith(VAULT_ITEM_ID)) {
        vaultLinkProblems.add(
          `map text: The link to "${l.target}" names a note that is DM only in your vault. Take it out of the name or label on the map.`,
        );
      }
      const targetVis = allEntityVisibility.get(l.resolvedId) ?? "dm";
      warnings.push(
        `map text: wikilink "${l.target}" resolves to ${targetVis} entity "${l.resolvedId}" — spoiler leak, redacted from player output`,
      );
    }
    if (v2) unknownNoteLinks += linksIn(out, projectionCtx).filter(leadsNowhere).length;
    return out;
  };
  const redacted: AtlasProject = flags.player
    ? {
        ...assembled,
        worlds: mapStrings(assembled.worlds, redactLinks),
        maps: mapStrings(assembled.maps, redactLinks),
        placements: mapStrings(assembled.placements, redactLinks),
        ...(assembled.calendar ? { calendar: mapStrings(assembled.calendar, redactLinks) } : {}),
        ...(assembled.campaign ? { campaign: mapStrings(assembled.campaign, redactLinks) } : {}),
      }
    : assembled;
  // Links from before a note or map got another id (R-107).
  const former = await withFormerAddresses(redacted, {
    model,
    notes: bm.notes,
    excluded: excludedNotes,
    hidden: res?.resolution.mustNotShip ?? null,
  });
  const project = former.project;
  for (const w of former.warnings) {
    warnings.push(w);
  }

  // Said, never passed over: nothing here can look for a DM-only name the DM wrote
  // into a note after its sync. No names: GitHub's build log may be public.
  const noList =
    flags.player && v2 && unknownNoteLinks > 0
      ? worldsWithoutVaultNames(path.dirname(configPath), bm.notes)
      : [];
  if (noList.length > 0) {
    const w =
      `${unknownNoteLinks} link(s) to notes that don't exist ship as plain text, and this computer has no list of the vault's DM-only names ` +
      "to compare them with. Sync took those names out of the notes it wrote; the publish check on the computer that syncs looks at the rest";
    warnings.push(w);
  }

  const searchIndex = buildSearchIndex(pending);
  const report: BuildAtlasReport = {
    player: flags.player,
    strict: flags.strict,
    // v2 player builds go to `<outputDir>/<campaign>/atlas` (R-17's layout).
    defaultOutDir:
      flags.player && v2
        ? path.resolve(ROOT, cfg.outputDir, bm.campaign!, "atlas")
        : path.resolve(ROOT, flags.player ? cfg.outputDir : ".local-atlas"),
    scanned: files.length + scanInfo.excludedFiles,
    included: pending.length,
    excludedByFolder: scanInfo.excludedFiles,
    excludedPaths: [...scanInfo.excludedPaths]
      .map((f) => path.relative(contentDir, f).replace(/\\/g, "/"))
      .sort(),
    excludedByVisibility: visibilityExcluded,
    detectedDmBlocks,
    strippedDmBlocks,
    secretPlacementsExcluded,
    regionsExcluded,
    routesExcluded,
    invalidVisibilityCount,
    maps: maps.length,
    regions: regions.length,
    routes: routes.length,
    unresolvedLinks,
    duplicateSlugs,
    localAssets,
    externalAssets,
    missingAssets,
    badExtensionCount,
    strippedDmProfiles,
    strippedDmRelationships,
    relationshipLeaks,
    regionLeaks,
    routeLeaks,
    routeWaypointMisses,
    crossRefLeaks,
    vaultLinkProblems: [...vaultLinkProblems],
    nameCollisions: res?.collisionMessages ?? [],
    orphanEntries: res?.orphanMessages ?? [],
    badHidingRegions: [...(res?.badHidingRegionMessages ?? []), ...droppedRegions],
    hiddenPinNotes: res?.hiddenPinNoteMessages ?? [],
    ...(res ? { mustNotShip: res.resolution.mustNotShip } : {}),
    consoleWarnings: bm.consoleWarnings,
    soundAreaIdProblems: soundIdLines,
    unresolvedRelationships,
    warnings,
    errors,
    assetErrors: assetFindings.filter((f) => f.severity === "error").map(formatFinding),
  };
  report.failure = checkBuildGates(flags, report, v2);
  const assets: BuildAssetWrites = {
    fog: fogWrites,
    audio: audioPlan,
    publicDir: path.join(ROOT, "public"),
  };
  const store: BuildCampaignStore | undefined =
    flags.player && v2 && campaignFile && res
      ? {
          campaign: campaignFile.id,
          files: storeFiles,
          mustNotShip: {
            campaign: campaignFile.id,
            ...res.resolution.mustNotShip,
            otherCampaigns: model.campaigns
              .filter((c) => c.id !== campaignFile.id)
              .map((c) => ({ id: c.id, name: c.name })),
          },
          revealed: readRevealedRecord(contentDir),
          guard: {
            repoRoot: ROOT,
            publicDir: path.join(ROOT, "public"),
            protectedDirs: [path.join(ROOT, "src"), path.join(ROOT, "scripts"), contentDir],
          },
        }
      : undefined;
  // Every v2 player store, strict or not: nothing the campaign's must-not-ship
  // set names (or another campaign's name) may be in its atlas.json or search
  // index, as text or as a path, and no campaign field may name another
  // campaign. The same checks as check-derived-secrets --must-not-ship, on the
  // exact JSON to be written. Only this search looks for the names behind
  // removed links: the must-not-ship file has to equal the resolver's set
  // (check-campaign-isolation).
  if (store && !report.failure) {
    const { names } = store.mustNotShip;
    const behindLinks = redactedNoteNames(
      {
        ids: redactedIds,
        names: hiddenTargets.filter((t) => redactedIds.has(t.id)).map((t) => t.title),
      },
      allParsed,
      scan.excluded,
      openNames,
      shippedNames,
    );
    const secrets = mustNotShipSecrets(
      { ...store.mustNotShip, names: [...names, ...behindLinks] },
      "must-not-ship",
    );
    const otherIds = store.mustNotShip.otherCampaigns.map((c) => c.id);
    const hits = [
      ...foreignCampaignRefs(project, otherIds, store.campaign).map((h) => `atlas.json: ${h}`),
      ...foreignCampaignRefs(searchIndex, otherIds).map((h) => `search-index.json: ${h}`),
      ...textFindings(JSON.stringify(project), secrets, true).map(
        (s) => `atlas.json: ${s.field} "${s.name}"`,
      ),
      ...textFindings(JSON.stringify(searchIndex), secrets, true).map(
        (s) => `search-index.json: ${s.field} "${s.name}"`,
      ),
    ];
    if (hits.length > 0) {
      report.failure = {
        exitCode: 12,
        message:
          `Player build: campaign "${store.campaign}" would ship ${hits.length} name(s) or path(s) it hides. Failing build.\n` +
          hits.map((h) => `  ${h}`).join("\n"),
      };
    }
  }
  return {
    project,
    searchIndex,
    report,
    assets,
    links: projectionCtx,
    ...(store ? { store } : {}),
  };
}

/**
 * Assemble the DM-side entity for one parsed file, every field as authored,
 * and the `rawBody` the later passes scan (embedded images, search index).
 * Body preparation lives only here:
 * - DM builds: `entity.body` and `rawBody` lose the secret markers
 *   ({{secret:id}}); the secrets tab carries that content. DM blocks stay.
 * - Player builds: `entity.body` stays as authored, because
 *   `projectEntityWithReport` (the one player projection) strips DM blocks
 *   and markers itself; `rawBody` is the body with both already stripped.
 * Title-duplicate aliases are dropped in both. Counters are returned, not
 * mutated.
 */
function buildEntity(
  item: AllParsed,
  opts: {
    player: boolean;
    world: string;
    calendar: Parameters<typeof parseAtlasDate>[1];
  },
): BuiltEntity {
  const { parsed, title, id, visibility, rel } = item;

  // Unbalanced %% is a build error in either mode: it indicates an unclosed
  // comment block, which can silently leak everything after it.
  const { count: detectedDmBlocks, unbalanced } = stripDmBlocks(parsed.body);
  let unbalancedError: string | undefined;
  if (unbalanced) {
    unbalancedError = `${rel}: body has an unbalanced DM delimiter — likely an unclosed %%...%% block or an unclosed :::dm...::: callout. Add the closing fence, with at least as many colons as the opener (or remove a stray one). Two hidden parts may not overlap, a comment ([//]: # (...), <!-- ... -->) must be closed, and <!--, <? or <! shown as an example, in code too, stops the build.`;
  }

  // Drop aliases that duplicate the title (case-insensitive). The vault
  // convention of `aliases: [TitleString, ...]` is common and harmless on
  // disk, but rendering "aka {title}" alongside the title itself looks like
  // a bug.
  const tl = title.toLowerCase();
  const aliases = (parsed.atlas.aliases ?? []).filter((a) => a.trim().toLowerCase() !== tl);

  const entity: Entity = {
    id,
    title,
    type: parsed.atlas.type ?? "note",
    world: opts.world,
    visibility,
    canon: (parsed.atlas.canon as Entity["canon"]) ?? "canon",
    aliases,
    tags: parsed.atlas.tags ?? [],
    summary: parsed.atlas.summary,
    race: parsed.atlas.race,
    credit: parsed.atlas.credit,
    images: (parsed.atlas.images ?? []).map(relImage),
    body: opts.player ? parsed.body : stripSecretMarkers(parsed.body),
    bodyHtml: "",
    frontmatter: parsed.data,
    sourcePath: rel,
    links: [],
    backlinks: [],
    profile: compactProfile(parsed.atlas.profile),
    relationships: parsed.atlas.relationships,
  };

  // Date / timeline support.
  const parsedDate = parseAtlasDate(parsed.atlas.date, opts.calendar);
  if (parsedDate) {
    entity.dateLabel = parsedDate.label;
    entity.dateValue = parsed.atlas.dateValue ?? parsedDate.value;
    entity.dateYear = parsedDate.year;
  } else if (typeof parsed.atlas.dateValue === "number") {
    entity.dateValue = parsed.atlas.dateValue;
    entity.dateLabel = parsed.atlas.date;
  }

  const fmAtlas = (parsed.data.atlas as Record<string, unknown>) ?? {};
  const cx = typeof fmAtlas.x === "number" ? fmAtlas.x : undefined;
  const cy = typeof fmAtlas.y === "number" ? fmAtlas.y : undefined;
  const legacy = cx !== undefined && cy !== undefined ? { x: cx, y: cy } : undefined;
  const explicitPlacements = parsed.atlas.placements ?? [];

  return {
    pending: {
      entity,
      rawBody: opts.player ? stripSecretMarkers(stripDmBlocks(parsed.body).text) : entity.body,
      placements: explicitPlacements,
      legacy,
    },
    detectedDmBlocks,
    unbalancedError,
  };
}

/**
 * Delete any `*.fog.png` file in `dir` that isn't in `keep` (absolute paths).
 * Scoped strictly to the `.fog.png` output naming so a source map image can
 * never be touched, even if `keep` is wrong or empty.
 */
function pruneStaleFogOutputs(dir: string, keep: ReadonlySet<string>): void {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (!/\.fog\.png$/i.test(name)) continue;
    const fullPath = path.join(dir, name);
    if (!keep.has(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  }
}

/**
 * Player-mode fog redaction. For each fog-enabled map, redact every raster
 * layer to a feathered alpha-mask PNG (to be written as <name>.fog.png next
 * to the source), rewrite the layer src to the redacted file, and strip fog
 * geometry so reveal polygons never ship. Returns the new maps and the files
 * to write; pushes a warning for any layer whose source image is missing.
 * Writes nothing: writeBuildOutput writes the files and then prunes stale
 * `.fog.png` outputs from prior builds (a renamed/removed layer or map, or
 * fog disabled, would otherwise orphan its old redacted file forever).
 * (See docs/superpowers/specs/2026-05-19-fog-player-mechanic-design.md.)
 */
async function redactMapsForPlayer(
  maps: MapDocument[],
  ROOT: string,
  warnings: string[],
): Promise<{ maps: MapDocument[]; files: PlannedFile[] }> {
  const redactedMaps: MapDocument[] = [];
  const files: PlannedFile[] = [];
  for (const m of maps) {
    if (!m.fog?.enabled) {
      redactedMaps.push(m);
      continue;
    }

    const fog = m.fog;
    const newLayers: typeof m.layers = [];
    for (const layer of m.layers ?? []) {
      if (layer.tileSrc) {
        throw new FogRedactionError(
          `Map "${m.id}" layer "${layer.id}" is tiled (tileSrc set) — fog is not supported for tiled layers. ` +
            `Either remove fog.enabled on this map or convert the layer to a raster image.`,
        );
      }
      const srcPath = path.resolve(ROOT, "public", layer.src);
      if (!fs.existsSync(srcPath)) {
        warnings.push(
          `map "${m.id}" layer "${layer.id}": source image missing at ${path.relative(ROOT, srcPath)} — skipped fog redaction (layer will not render)`,
        );
        continue;
      }
      const imageBuffer = fs.readFileSync(srcPath);
      const redacted = await redactLayer(imageBuffer, { width: m.width, height: m.height }, fog, {
        x: layer.x,
        y: layer.y,
        width: layer.width,
        height: layer.height,
        rotation: layer.rotation,
      });
      // Output path: insert ".fog" before the extension. Strip any query/hash.
      const cleanSrc = layer.src.replace(/[?#].*$/, "");
      const ext = path.extname(cleanSrc); // ".png", ".jpg", etc.
      const srcAbs = path.resolve(ROOT, "public", cleanSrc);
      const base = srcAbs.slice(0, -ext.length);
      const outPath = `${base}.fog.png`;
      files.push({ path: outPath, bytes: redacted });
      // Rewrite the layer src to the redacted file (relative to public/, forward slashes).
      const newSrcRel = path
        .relative(path.resolve(ROOT, "public"), outPath)
        .split(path.sep)
        .join("/");
      newLayers.push({ ...layer, src: newSrcRel });
    }
    // Strip fog geometry — only mapId + enabled remain in the player atlas.
    // The cast intentionally drops reveals/conceals/featherPx/color so the
    // player atlas never ships reveal polygon coordinates.
    const playerFog = { mapId: fog.mapId, enabled: true } as FogOverlay;
    redactedMaps.push({ ...m, layers: newLayers, fog: playerFog });
  }
  return { maps: redactedMaps, files };
}

/**
 * v2 player audio: the shipped areas with content-hashed srcs, so DM file
 * names never ship, and their files copied into the campaign's store
 * (`files`, as `assets/audio/<hash>.<ext>`), never into `public/`. Read from
 * the map's world folder (`_atlas/`). An area whose file isn't found there,
 * or whose src leaves the folder, keeps no src to rewrite, so it doesn't ship
 * (fail closed).
 */
function v2PlayerAudio(
  m: MapDocument,
  sc: MapDocument["soundscape"],
  sourceById: ReadonlyMap<string, WorldSource>,
  warnings: string[],
  errors: string[],
  files: StoreFiles,
): MapDocument["soundscape"] {
  if (!sc?.areas?.length) return sc;
  const dir = sourceById.get(m.worldId)?.assetDir;
  if (!dir) return { ...sc, areas: [] };
  const kept = storePlayerAudio(sc.areas, dir, `map "${m.id}"`, errors, files);
  if (kept.length < sc.areas.length) {
    const w = `map "${m.id}": ${sc.areas.length - kept.length} sound area(s) with an audio file not in ${path.basename(path.dirname(dir))}/_atlas — dropped`;
    warnings.push(w);
  }
  return { ...sc, areas: kept };
}

/**
 * The ocean's sound for a build (R-123). Players get the bed alone, by its
 * hashed name, and only in a campaign it ships to; for any other it is as if
 * there were none, and nothing reads or names its file. The DM build keeps the
 * world, whose folder the file is in.
 */
function v2OceanSound(
  ocean: OceanV2 | null,
  player: CampaignId | null,
  sourceById: ReadonlyMap<string, WorldSource>,
  warnings: string[],
  errors: string[],
  files: StoreFiles,
): OceanSound | undefined {
  const sound = ocean?.sound;
  if (!sound) return undefined;
  if (player === null) return { world: sound.world, bed: { ...sound.bed } };
  if (!oceanSoundShips(ocean, player)) return undefined;
  const dir = sourceById.get(sound.world)?.assetDir;
  // A world that isn't there has its own warning (assembleV2Model).
  if (!dir) return undefined;
  const area = { id: "ocean", bed: sound.bed };
  const [kept] = storePlayerAudio([area], dir, "the ocean", errors, files);
  if (kept) return { bed: kept.bed };
  warnings.push(`the ocean: its sound has an audio file not in ${sound.world}/_atlas — dropped`);
  return undefined;
}

/** The areas whose files are in `dir`, with hashed srcs; those files go into `files`. */
function storePlayerAudio(
  areas: SoundArea[],
  dir: string,
  what: string,
  errors: string[],
  files: StoreFiles,
): SoundArea[] {
  const inside = areas.filter((a) =>
    [a.bed.src, a.bed.srcFallback].every(
      (src) => src === undefined || /^https?:\/\//i.test(src) || fileInside(dir, src) !== null,
    ),
  );
  // A sound file's tags (title, artist, comment, cover) never ship either.
  const plan = planAudioAssets(inside, dir, {
    prune: false,
    clean: (src, bytes) => {
      const stripped = stripAudioMetadata(bytes);
      if (stripped.ok) return stripped.bytes;
      errors.push(`${what}: sound file "${src}" can't ship: ${stripped.reason}`);
      return null;
    },
  });
  const rewrite = plan.rewrite;
  const found = (src: string | undefined) =>
    src === undefined || /^https?:\/\//i.test(src) || rewrite.has(src);
  const kept = inside.filter((a) => found(a.bed.src) && found(a.bed.srcFallback));
  // Copy only the files a kept area plays (a dropped area's file stays out).
  const played = new Set(
    kept.flatMap((a) => [a.bed.src, a.bed.srcFallback]).flatMap((s) => (s ? [rewrite.get(s)] : [])),
  );
  for (const c of plan.copies) {
    if (played.has(`atlas/assets/audio/${path.basename(c.path)}`)) {
      storeAudioFile(files, c.path, c.bytes);
    }
  }
  return rewriteAudioSrcs(kept, rewrite);
}

/**
 * Build the client-side search index. Strips markdown from each entity body
 * (keeping it small enough for an in-browser full-text scan without shipping
 * a wasm search engine) and emits the original-case `bodyText` for display;
 * the lowercased `body` used for matching is derived client-side on load
 * (loader.ts) rather than duplicated here.
 */
function buildSearchIndex(pending: Pending[]): SearchIndexEntry[] {
  return pending.map(({ entity }) => {
    // Shared with Browse/Timeline (src/atlas/search/search.ts) so every page
    // searches the same text. Original case, used for snippets too.
    const stripped = searchBodyText(entity.body);
    return {
      id: entity.id,
      title: entity.title,
      type: entity.type,
      aliases: entity.aliases,
      tags: entity.tags,
      summary: entity.summary,
      excerpt: withoutPictures(stripSecretMarkers(entity.body))
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 240),
      bodyText: stripped,
      dateLabel: entity.dateLabel,
      dateValue: entity.dateValue,
      dateYear: entity.dateYear,
    };
  });
}

/**
 * The build's fail-fast gates, in the exact order and with the exact exit
 * codes the CLI contract depends on. Any validation error fails the build
 * (exit 1); strict / strict-player builds additionally fail on invalid
 * visibility (3), missing assets (4), bad extensions (9), duplicate slugs (2),
 * relationship leaks (5), region leaks (6), route leaks (7), cross-ref
 * leaks (8; v2: only names of DM-only vault notes), and sound areas with a missing or shared id (22); every player
 * build, strict or not, fails on the resolver's gates: name collisions (10),
 * orphan `notes:` entries (11) and malformed hidden regions (12). Returns the
 * first failure, or undefined when every gate passes.
 */
function checkBuildGates(
  flags: BuildFlags,
  d: BuildAtlasReport,
  v2: boolean,
): BuildFailure | undefined {
  if (d.errors.length > 0) return { exitCode: 1, message: "validation errors" };
  const strictPlayer = flags.player && flags.strict;
  // Strict + player must NEVER ship a build with invalid visibility values,
  // because the parser silently coerces them to "dm" and the spoiler risk
  // demands authoring discipline.
  if (strictPlayer && d.invalidVisibilityCount > 0) {
    return {
      exitCode: 3,
      message: `Strict player mode: ${d.invalidVisibilityCount} invalid visibility value(s). Failing build.`,
    };
  }
  // Missing local assets in a strict player build must fail — players would
  // see broken images. External URLs only warn.
  if (strictPlayer && d.missingAssets > 0) {
    return {
      exitCode: 4,
      message: `Strict player mode: ${d.missingAssets} missing local asset(s). Failing build.`,
    };
  }
  // Unsupported asset extensions are unrenderable in browsers — block strict
  // player builds before they ship 404s or broken images.
  if (strictPlayer && d.badExtensionCount > 0) {
    return {
      exitCode: 9,
      message: `Strict player mode: ${d.badExtensionCount} asset(s) with unsupported extension. Failing build.`,
    };
  }
  // Strict mode (non-asset, non-link) still fails on duplicate slugs etc.
  // Unresolved wikilinks are explicitly allowed and do NOT fail strict.
  if (flags.strict && d.duplicateSlugs > 0) {
    return { exitCode: 2, message: "Strict mode: duplicate slugs present. Failing build." };
  }
  // Strict + player must never ship a relationship that points at a DM-only
  // entity — that's a direct spoiler leak via the public relationship graph.
  if (strictPlayer && d.relationshipLeaks > 0) {
    return {
      exitCode: 5,
      message: `Strict player mode: ${d.relationshipLeaks} relationship leak(s) to DM-only entities. Failing build.`,
    };
  }
  // Strict + player must never ship player-visible region/route geometry that
  // names DM-only or unknown entities — these leak DM map prep to players.
  if (strictPlayer && d.regionLeaks > 0) {
    return {
      exitCode: 6,
      message: `Strict player mode: ${d.regionLeaks} region leak(s) to DM-only/unknown entities. Failing build.`,
    };
  }
  if (strictPlayer && d.routeLeaks > 0) {
    return {
      exitCode: 7,
      message: `Strict player mode: ${d.routeLeaks} route leak(s) to DM-only/unknown entities. Failing build.`,
    };
  }
  // A wikilink from a public entry to a DM/hidden entity. The projection has
  // already put "…" in place of the whole link, text and all, so v2 only warns
  // (the DM's decision, 2026-12-23, R-79): Publish lists them, and the search
  // for hidden names in what ships (exit 12) and every scan still run. v1
  // fails, so that the DM rewrites the sentence.
  if (strictPlayer && !v2 && d.crossRefLeaks > 0) {
    return {
      exitCode: 8,
      message: `Strict player mode: ${d.crossRefLeaks} cross-reference leak(s): wikilinks from player-visible entries to DM/hidden entities. Failing build.`,
    };
  }
  // Such a name has to be out of the note itself: this build takes the link out,
  // but only because this computer has the list. The site is built on GitHub.
  if (strictPlayer && d.vaultLinkProblems.length > 0) {
    return {
      exitCode: 8,
      message: `Strict player mode: ${d.vaultLinkProblems.length} link(s) could ship a DM-only name of your vault. Failing build.\n  ${d.vaultLinkProblems.join("\n  ")}`,
    };
  }
  // A sound area's id must name it alone on its map: the player build looks
  // verdicts up by id, so a missing or shared one could ship a DM area.
  if (strictPlayer && d.soundAreaIdProblems.length > 0) {
    return {
      exitCode: 22,
      message: `Strict player mode: ${d.soundAreaIdProblems.length} sound-area id problem(s). Failing build.\n  ${d.soundAreaIdProblems.join("\n  ")}`,
    };
  }
  // The per-campaign resolver's own gates (ADR-0004), on every player build,
  // strict or not: a DM-only item and a shipped one sharing a name (rule 8,
  // 10), an orphan `notes:` entry (11), a hidden region too malformed to test
  // what lies inside it (rule 9, 12). Rule 8 used to fail only strict builds;
  // a non-strict player build shipping the hidden name is still a leak.
  if (flags.player) {
    return resolverFailure({
      collisionMessages: d.nameCollisions,
      orphanMessages: d.orphanEntries,
      badHidingRegionMessages: d.badHidingRegions,
    });
  }
  return undefined;
}

/**
 * Detect whether this module is the process entry point. tsx invokes the
 * script with `process.argv[1]` set to its absolute path; ESM gives us
 * `import.meta.url` as a file:// URL. Both are normalized for comparison so
 * the CLI shim only runs when invoked directly, never on programmatic
 * import from the dev save plugin or a test file.
 */
function isMainModule(): boolean {
  if (typeof process === "undefined" || !process.argv?.[1]) return false;
  try {
    const argvUrl = new URL(`file://${path.resolve(process.argv[1])}`).href;
    return import.meta.url === argvUrl;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const flags = parseFlags();
  runBuild(flags)
    .then((result) => {
      if (!result.ok) process.exit(result.exitCode);
    })
    .catch((e: unknown) => {
      // runBuild itself shouldn't throw, but belt + suspenders.
      console.error(e);
      process.exit(1);
    });
}
