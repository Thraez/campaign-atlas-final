/**
 * The schema v1 -> v2 migration and its down-migration (R-20, ADR-0003).
 *
 * Both directions plan a whole content tree in memory (`MigrationPlan`); only
 * `writeMigration` writes, and only to a fresh folder that is not the content
 * root, inside it or around it. Nothing here writes to the content root.
 *
 * Up (v1 -> v2) starts from the one v1 adapter (`v1Model`, through
 * `loadAtlasModel`), so the migrated files say what the build already reads:
 *   - `_atlas/atlas.yaml`: the ocean (sized to hold every map side by side),
 *     the world, campaign `main`, one `onOcean` entry per map;
 *   - `<world>/_atlas/world.yaml` at v2: maps top-level with their layers,
 *     regions, routes, pins and sound under their map, world-level
 *     settings, the world name written out;
 *   - `_atlas/campaigns/main.yaml`: named after the first world (the name
 *     players read on the site today), every map open, or fogged with its v1 fog;
 *     `notes: vault` (ADR-0004 question 5);
 *   - notes: `atlas.placements` (and legacy `atlas.x`/`y`) removed as text;
 *   - map images, note pictures and audio under `public/` copied to the
 *     world's `_atlas/images/` and `_atlas/audio/` without their metadata, and
 *     every `src` and credit key rewritten to match (`worldAssets.ts`, R-67).
 * Visibility (`upVisibility`): a value that ships (`player`, `rumor`) becomes
 * `{ main: <value> }`; `hidden` stays `hidden`; anything else (`dm`, missing,
 * invalid) becomes `dm`. Maps get `{ main: player }` (v1 maps always ship).
 *
 * Down (v2 -> v1) refuses anything v1 can't say (more than one campaign or
 * world, a campaign other than `main`, a child map, a campaign that reads
 * notes `hidden`, a map that doesn't ship to `main`) and otherwise writes the
 * inverse, pins back into their notes. What v2 hides and v1 can't say is hidden
 * in v1 too, and listed (R-100).
 */
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import yaml from "js-yaml";
import type {
  AtlasModel,
  MapModel,
  ModelNote,
  WorldModel,
} from "../../../src/atlas/content/atlasModel";
import type {
  AtlasFileV2,
  CampaignFileV2,
  MapV2,
  NoteOverride,
  PinV2,
  RegionV2,
  RouteV2,
  SoundAreaV2,
  VisibilityValue,
  WorldFileV2,
} from "../../../src/atlas/content/schemaV2";
import {
  validateAtlasFileV2,
  validateCampaignFileV2,
  validateWorldFileV2,
} from "../../../src/atlas/content/schemaV2";
import { V1_CAMPAIGN_ID, V1_ZOOM } from "../../../src/atlas/content/v1Model";
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import { parseFrontmatter, stringifyFrontmatter } from "../../../src/atlas/content/frontmatter";
import {
  redactSecretLinks,
  type ProjectionContext,
} from "../../../src/atlas/content/projectEntityForPlayer";
import { resolveCampaign } from "../../../src/atlas/content/resolveCampaign";
import { v1PinVisibility } from "../../../src/atlas/content/pinVisibility";
import {
  isValidVisibility,
  PLAYER_VISIBLE_VISIBILITY,
} from "../../../src/atlas/content/visibility";
import { AtlasModelError, loadAtlasModel, type LoadAtlasModelConfig } from "../loadAtlasModel";
import { DEFAULT_FOG_COLOR } from "../loadWorldConfig";
import { parseNoteFields } from "../parseFrontmatter";
import { isExternalUrl } from "../assetRefs";
import { takeOutLinks } from "../takeOutNames";
import { savedVaultPath } from "../vaultContent";
import {
  localAsset,
  notePictures,
  readPublicFile,
  v1AssetPaths,
  v2AssetPath,
  withoutMetadata,
  WorldAssets,
} from "./worldAssets";
import { addPlacements, hasPinFields, stripPinFields, type PlacementText } from "./notePins";

/** The campaign v1 content is (ADR-0003 "Versions"). */
export const MIGRATED_CAMPAIGN = V1_CAMPAIGN_ID;
/** The campaign's note default the migration writes (ADR-0004 question 5). */
export const MIGRATED_NOTES_MODE = "vault" as const;
/** The ocean's sea style for migrated content. */
export const MIGRATED_SEA = "default";

/** The migration can't go on; every reason is listed. Nothing was written. */
export class MigrationRefused extends Error {
  constructor(readonly reasons: string[]) {
    super(`migration refused:\n${reasons.map((r) => `  - ${r}`).join("\n")}\nNothing was written.`);
    this.name = "MigrationRefused";
  }
}

export interface MigrationPlan {
  direction: "up" | "down";
  /** The input is already the target version: the plan is empty, nothing to write. */
  alreadyDone: boolean;
  /** Every file of the migrated tree, by posix path relative to its root. */
  files: Map<string, Buffer>;
  /** Files new or different from the input (the rest are copied as they are). */
  changed: string[];
  warnings: string[];
  /** What the plan did, one line each, for the report. */
  summary: string[];
  /**
   * Items the v1 build reads and the migration leaves out on purpose (the
   * ticket's conversions), `kind:map/id`. The comparisons allow exactly these.
   * A pin's label and style carry over (ADR-0003 addendum), so no pin is one.
   */
  dropped: string[];
  /**
   * Down only: the files the v1 tree reads from `public/`, by v1 src, each
   * checked equal to the v2 copy under `<world>/_atlas/` (metadata aside).
   */
  publicAssets: Map<string, Buffer>;
  /** Down only: those of `publicAssets` that `public/` doesn't have yet. */
  toPublic: string[];
}

export interface MigrateOptions {
  /** The content root to read (never written). */
  contentRoot: string;
  /** `atlas.config.json`'s fields the loader needs. */
  config: LoadAtlasModelConfig;
  /** Paths in messages are relative to this. */
  root: string;
  /** v1's `public/` folder, where v1 map images and audio live (up: read; down: checked). */
  publicDir?: string;
}

// ---------------------------------------------------------------------------
// shared
// ---------------------------------------------------------------------------

const SHIPS = PLAYER_VISIBLE_VISIBILITY as ReadonlySet<string>;

function compact<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

/** Every regular file under `dir`, by posix path relative to it. Symlinks are refused. */
function readTree(dir: string, refuse: string[], rel = ""): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isSymbolicLink()) refuse.push(`${r} is a symlink; the migration copies real files only`);
    else if (d.isDirectory()) for (const [k, v] of readTree(dir, refuse, r)) out.set(k, v);
    else if (d.isFile()) out.set(r, fs.readFileSync(path.join(dir, r)));
  }
  return out;
}

function dumpYaml(header: string, value: unknown): Buffer {
  const body = yaml.dump(value, { lineWidth: -1, noRefs: true, sortKeys: false });
  return Buffer.from(`${header}${body}`, "utf8");
}

function load(opts: MigrateOptions) {
  try {
    return loadAtlasModel(opts.contentRoot, opts.config, { root: opts.root });
  } catch (e) {
    if (e instanceof AtlasModelError) {
      throw new MigrationRefused([`the content doesn't load: ${e.message}`]);
    }
    throw e;
  }
}

function hasAtlasFile(contentRoot: string): boolean {
  return fs.existsSync(path.join(contentRoot, "_atlas", "atlas.yaml"));
}

// ---------------------------------------------------------------------------
// up: v1 -> v2
// ---------------------------------------------------------------------------

/** A v1 value as v2 writes it for campaign `main` (see the file comment). */
export function upVisibility(v: VisibilityValue | undefined): VisibilityValue {
  if (typeof v === "string" && SHIPS.has(v)) return { [MIGRATED_CAMPAIGN]: v };
  if (v === "hidden") return "hidden";
  return "dm";
}

const isFinitePoint = (p: unknown) =>
  Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n));

function validPolygon(points: unknown): boolean {
  return Array.isArray(points) && points.length >= 3 && points.every(isFinitePoint);
}

/**
 * The comment and blank lines a YAML file starts with (its header), kept as
 * written, less any `yaml-language-server` line: it names the v1 schema, and
 * there is no v2 world schema to point it at (`dropped` says so).
 */
function leadingComments(text: string): { header: string; dropped: string[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/(?<=\n)/);
  let out = "";
  const dropped: string[] = [];
  for (const l of lines) {
    if (!/^\s*(#.*)?\r?\n?$/.test(l) || l === "") break;
    if (/^\s*#\s*yaml-language-server:/.test(l)) {
      dropped.push(l.trim());
      continue;
    }
    out += l.endsWith("\n") ? l : `${l}\n`;
  }
  return { header: out.replace(/\s+$/, "") === "" ? "" : out, dropped };
}

/** A note's bytes read as text and written again would be other bytes. */
const isLossy = (bytes: Buffer, raw: string) => !Buffer.from(raw, "utf8").equals(bytes);
const NOT_UTF8 = "isn't saved as UTF-8 text; save it as UTF-8 in another program first";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Paths of keys in `src` that `dst` has no key for (null values and empty lists carry nothing). */
function missingKeys(src: unknown, dst: unknown, at: string, out: string[]): void {
  const empty = (v: unknown) => v === null || v === undefined || (Array.isArray(v) && !v.length);
  if (empty(src)) return;
  if (Array.isArray(src)) {
    if (!Array.isArray(dst)) {
      out.push(at);
      return;
    }
    src.forEach((s, i) => {
      // Items with an id are matched by it; one the migration left out is warned about already.
      if (isRecord(s) && typeof s.id === "string") {
        const d = dst.find((x) => isRecord(x) && x.id === s.id);
        if (d !== undefined) missingKeys(s, d, `${at}[${s.id}]`, out);
      } else if (i < dst.length) {
        missingKeys(s, dst[i], `${at}[${i}]`, out);
      }
    });
    return;
  }
  if (isRecord(src)) {
    if (!isRecord(dst)) {
      out.push(at);
      return;
    }
    for (const [k, v] of Object.entries(src)) {
      if (empty(v)) continue;
      const p = at ? `${at}.${k}` : k;
      if (!(k in dst)) out.push(p);
      else missingKeys(v, dst[k], p, out);
    }
  }
}

/**
 * Every key of the v1 world.yaml (`rawText`) the migrated files don't carry:
 * the v1 file is moved into v2's places (regions and routes under their map,
 * sound areas to `sound`, water to the world, fog to the campaign) and then
 * compared key by key, at every depth, with what was written.
 */
function uncarriedKeys(
  rawText: string,
  worldFile: WorldFileV2,
  campaign: CampaignFileV2,
): string[] {
  let raw: unknown;
  try {
    raw = yaml.load(rawText);
  } catch {
    return ["(the file)"];
  }
  if (!isRecord(raw)) return [];
  const out: string[] = [];
  const written = JSON.parse(JSON.stringify(worldFile)) as Record<string, unknown>;
  const states = JSON.parse(JSON.stringify(campaign.maps)) as Record<string, unknown>;
  const {
    schemaVersion: _v,
    name,
    id,
    maps,
    regions,
    routes,
    assetCredits,
    ...rest
  } = raw as Record<string, unknown>;
  const byMap = (list: unknown, mapId: unknown) =>
    (Array.isArray(list) ? list : [])
      .filter((x) => isRecord(x) && x.mapId === mapId)
      .map((x) => {
        const { mapId: _m, ...r } = x as Record<string, unknown>;
        return r;
      });
  const movedMaps = (Array.isArray(maps) ? maps : []).map((m) => {
    if (!isRecord(m)) return m;
    const { water, fog, soundscape, ...mm } = m;
    const moved: Record<string, unknown> = { ...mm };
    if (isRecord(soundscape)) {
      const { areas, ...ss } = soundscape;
      if (Object.keys(ss).length > 0) moved.soundscape = ss;
      moved.sound = areas;
    }
    moved.regions = byMap(regions, m.id);
    moved.routes = byMap(routes, m.id);
    const where = `maps[${String(m.id)}]`;
    missingKeys(water, written.water, `${where}.water`, out);
    if (isRecord(fog)) {
      // `enabled` is the state; `color` is warned about on its own.
      const { enabled: _e, color: _c, ...f } = fog;
      missingKeys(f, states[String(m.id)], `${where}.fog`, out);
    }
    return moved;
  });
  missingKeys({ name, id }, written.world, "", out);
  missingKeys(
    isRecord(assetCredits) ? v2Credits(assetCredits) : assetCredits,
    written.assetCredits,
    "assetCredits",
    out,
  );
  missingKeys({ ...rest, maps: movedMaps }, written, "", out);
  // Regions and routes naming no map that exists are not carried either.
  const mapIds = new Set<unknown>(
    (Array.isArray(maps) ? maps : []).map((m) => isRecord(m) && m.id),
  );
  for (const [k, list] of [
    ["regions", regions],
    ["routes", routes],
  ] as const) {
    for (const x of Array.isArray(list) ? list : []) {
      if (isRecord(x) && !mapIds.has(x.mapId as string)) out.push(`${k}[${String(x.id)}]`);
    }
  }
  return out;
}

/** A credit registry keyed by the v2 path of each file (a URL or unknown path keeps its key). */
function v2Credits<T>(registry: Record<string, T>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(registry).map(([src, credit]) => [v2AssetPath(src) ?? src, credit]),
  );
}

/** Plan the v1 -> v2 migration of `opts.contentRoot`. Throws `MigrationRefused`. */
export function planMigrateUp(opts: MigrateOptions): MigrationPlan {
  const plan: MigrationPlan = {
    direction: "up",
    alreadyDone: false,
    files: new Map(),
    changed: [],
    warnings: [],
    summary: [],
    dropped: [],
    publicAssets: new Map(),
    toPublic: [],
  };
  if (hasAtlasFile(opts.contentRoot)) {
    plan.alreadyDone = true;
    plan.summary.push("the content root has _atlas/atlas.yaml: already schema v2, nothing to do");
    return plan;
  }
  const refuse: string[] = [];
  const loaded = load(opts);
  const { model, notes, v1Source } = loaded;
  if (model.schemaVersion !== 1) throw new MigrationRefused(["the content is not schema v1"]);
  plan.warnings.push(...loaded.warnings);

  // Regions the v1 loader dropped: v1 fails the player build on one not marked
  // player (ADR-0004 rule 9), so there is no output to keep; refuse.
  for (const d of v1Source?.droppedRegions ?? []) {
    if (d.visibility === "player") {
      plan.warnings.push(
        `region "${d.id}" on map "${d.mapId}" (${d.why}) is dropped, as v1 drops it`,
      );
      plan.dropped.push(`region:${d.mapId}/${d.id}`);
    } else {
      refuse.push(
        `region "${d.id}" on map "${d.mapId}" (${d.why}) is not marked player: v1's player build ` +
          `fails on it (ADR-0004 rule 9); fix it in world.yaml first`,
      );
    }
  }
  for (const f of v1Source?.fogs ?? []) {
    if (f.color !== undefined && f.color !== DEFAULT_FOG_COLOR) {
      plan.warnings.push(
        `map "${f.mapId}": fog color "${f.color}" is dropped (v2 has no fog colour)`,
      );
    }
  }

  const tree = readTree(opts.contentRoot, refuse);
  const read = new Map(notes.map((n) => [n.file, n]));
  const contentRel = path.relative(opts.root, opts.contentRoot).replace(/\\/g, "/");
  const worldIds: string[] = [];
  const onOcean: AtlasFileV2["onOcean"] = [];
  let oceanWidth = 0;
  let oceanHeight = 0;
  const campaign: CampaignFileV2 = {
    id: MIGRATED_CAMPAIGN,
    name: model.worlds[0].world.name,
    notes: MIGRATED_NOTES_MODE,
    maps: {},
  };
  const v1Campaign = model.campaigns.find((c) => c.id === MIGRATED_CAMPAIGN);
  const counts = { maps: 0, layers: 0, regions: 0, routes: 0, pins: 0, sound: 0, assets: 0 };

  for (const world of model.worlds) {
    worldIds.push(world.world.id);
    const maps: MapV2[] = [];
    const inWorld = `${world.world.id}/_atlas`;
    const assets = new WorldAssets(opts.publicDir, (rel) => tree.get(`${inWorld}/${rel}`));
    for (const m of world.maps) {
      const onMap = `map "${m.id}"`;
      if (!m.scale) {
        refuse.push(
          `map "${m.id}" has no scale; v2 requires one, so add one to world.yaml first, e.g. scale: { unitsPerPixel: 0.5, unitLabel: mi }`,
        );
        continue;
      }
      const regions: RegionV2[] = [];
      for (const r of m.regions ?? []) {
        if (!validPolygon(r.points)) {
          if (r.visibility === "player") {
            plan.warnings.push(
              `region "${r.id}" needs at least 3 valid points; dropped, as v1 draws nothing`,
            );
            plan.dropped.push(`region:${m.id}/${r.id}`);
          } else {
            refuse.push(
              `region "${r.id}" needs at least 3 valid points and is not marked player: ` +
                `v1's player build fails on it (ADR-0004 rule 9)`,
            );
          }
          continue;
        }
        regions.push({ ...r, visibility: upVisibility(r.visibility) });
      }
      const routes: RouteV2[] = (m.routes ?? []).map((r) => ({
        ...r,
        visibility: upVisibility(r.visibility),
      }));
      const pins: PinV2[] = (m.pins ?? []).map((p) => ({
        ...p,
        visibility: upVisibility(p.visibility),
      }));
      // Sound areas the adapter dropped (no id, no bed, a sound-only one with
      // fewer than 3 points): v1's loader warned about each.
      const kept = new Set((m.sound ?? []).map((a) => a.id));
      const raw = v1Source?.maps.find((x) => x.id === m.id)?.soundscape?.areas ?? [];
      for (const a of raw) {
        if (!kept.has(a.id)) plan.dropped.push(`sound:${m.id}/${a.id ?? "?"}`);
      }
      // A ride-on area takes its region's verdict; one with no value keeps none.
      const sound: SoundAreaV2[] = (m.sound ?? []).map((a) => {
        const bed = { ...a.bed, src: assets.audio(a.bed.src, onMap) };
        if (bed.srcFallback) bed.srcFallback = assets.audio(bed.srcFallback, onMap);
        return a.regionId !== undefined && a.visibility === undefined
          ? { ...a, bed }
          : { ...a, bed, visibility: upVisibility(a.visibility) };
      });
      const layers = m.layers.map((l) => {
        if (l.tileSrc) {
          refuse.push(
            `${onMap} layer "${l.id}" has tiles (tileSrc); v2 doesn't publish tiled maps, ` +
              `so remove tileSrc from world.yaml first`,
          );
        }
        return { ...l, src: assets.layer(l.src, onMap) };
      });
      maps.push(
        compact<MapV2>({
          id: m.id,
          name: m.name,
          width: m.width,
          height: m.height,
          visibility: { [MIGRATED_CAMPAIGN]: "player" },
          layers,
          scale: m.scale,
          zoom: m.zoom ?? { ...V1_ZOOM },
          grid: m.grid,
          oceanColor: m.oceanColor,
          wrapX: m.wrapX,
          soundscape: m.soundscape,
          regions: regions.length > 0 ? regions : undefined,
          routes: routes.length > 0 ? routes : undefined,
          pins: pins.length > 0 ? pins : undefined,
          sound: sound.length > 0 ? sound : undefined,
        }),
      );
      onOcean.push({ map: m.id, x: oceanWidth, y: 0, scale: 1, rotation: 0 });
      oceanWidth += m.width;
      oceanHeight = Math.max(oceanHeight, m.height);
      const state = v1Campaign?.maps[m.id];
      if (state) campaign.maps[m.id] = state;
      else
        refuse.push(`map "${m.id}" has no state in v1's campaign "main"; nothing to migrate it to`);
      counts.maps++;
      counts.layers += m.layers.length;
      counts.regions += regions.length;
      counts.routes += routes.length;
      counts.pins += pins.length;
      counts.sound += sound.length;
    }
    for (const [rel, bytes] of tree) {
      if (!rel.endsWith(".md")) continue;
      const note = read.get(contentRel ? `${contentRel}/${rel}` : rel);
      if (note ? note.world === world.world.id : rel.startsWith(`${world.world.id}/`)) {
        planNotePictures(rel, bytes.toString("utf8"), !!note && shipsInV1(note), assets);
      }
    }
    refuse.push(...assets.refuse);
    plan.warnings.push(...assets.warnings);
    for (const [rel, bytes] of assets.files) {
      plan.files.set(`${inWorld}/${rel}`, bytes);
      plan.changed.push(`${inWorld}/${rel}`);
    }
    counts.assets += assets.files.size;
    const left = assets.leftBehind();
    if (left.length > 0) {
      plan.warnings.push(
        `${left.length} file(s) in public/ that no map or note uses are not copied: ${left.join(", ")}`,
      );
    }

    const worldFile: WorldFileV2 = compact<WorldFileV2>({
      schemaVersion: 2,
      world: { id: world.world.id, name: world.world.name },
      calendar: world.calendar,
      credits: world.credits,
      assetCredits: world.assetCredits && v2Credits(world.assetCredits),
      import: world.import,
      water: world.water,
      maps,
    });
    const checked = validateWorldFileV2(JSON.parse(JSON.stringify(worldFile)));
    if (!checked.ok) {
      for (const e of checked.errors)
        refuse.push(`world "${world.world.id}" ${e.path}: ${e.message}`);
    }
    const rel = `${world.world.id}/_atlas/world.yaml`;
    const rawText = tree.get(rel)?.toString("utf8");
    if (rawText === undefined) {
      plan.warnings.push(`${rel} not found as a file; its keys and comments weren't checked`);
    } else {
      for (const k of uncarriedKeys(rawText, worldFile, campaign)) {
        plan.warnings.push(`${rel}: ${k} is not carried over (the loader doesn't model it)`);
      }
    }
    const head = leadingComments(rawText ?? "");
    for (const l of head.dropped) {
      plan.warnings.push(
        `${rel}: header line "${l}" dropped (it names the v1 schema; there is no v2 world schema yet)`,
      );
    }
    plan.files.set(
      rel,
      dumpYaml(
        `${head.header}# Schema v2 (ADR-0003), written by atlas:migrate-v2 from the v1 world.yaml.\n`,
        worldFile,
      ),
    );
    plan.changed.push(rel);
  }

  const atlasFile: AtlasFileV2 = {
    schemaVersion: 2,
    ocean: { width: Math.max(oceanWidth, 1), height: Math.max(oceanHeight, 1), sea: MIGRATED_SEA },
    worlds: worldIds,
    campaigns: [MIGRATED_CAMPAIGN],
    onOcean,
  };
  const atlasChecked = validateAtlasFileV2(JSON.parse(JSON.stringify(atlasFile)));
  if (!atlasChecked.ok)
    for (const e of atlasChecked.errors) refuse.push(`atlas.yaml ${e.path}: ${e.message}`);
  const campaignChecked = validateCampaignFileV2(JSON.parse(JSON.stringify(campaign)));
  if (!campaignChecked.ok) {
    for (const e of campaignChecked.errors)
      refuse.push(`campaigns/main.yaml ${e.path}: ${e.message}`);
  }
  plan.files.set(
    "_atlas/atlas.yaml",
    dumpYaml("# Schema v2 (ADR-0003), written by atlas:migrate-v2.\n", atlasFile),
  );
  plan.files.set(
    `_atlas/campaigns/${MIGRATED_CAMPAIGN}.yaml`,
    dumpYaml(
      "# Campaign main (ADR-0004), written by atlas:migrate-v2: v1's one campaign.\n",
      campaign,
    ),
  );
  plan.changed.push("_atlas/atlas.yaml", `_atlas/campaigns/${MIGRATED_CAMPAIGN}.yaml`);

  // Notes: pins now live in world.yaml. Every note loses its pin fields, the
  // ones the build doesn't read too (v2 refuses a pin field on any note).
  let notesChanged = 0;
  for (const [rel, bytes] of tree) {
    if (plan.files.has(rel)) continue;
    if (!rel.endsWith(".md")) {
      plan.files.set(rel, bytes);
      continue;
    }
    const raw = bytes.toString("utf8");
    if (!hasPinFields(raw)) {
      plan.files.set(rel, bytes);
      continue;
    }
    const noteFile = contentRel ? `${contentRel}/${rel}` : rel;
    const note = read.get(noteFile);
    if (!note) {
      plan.warnings.push(
        `${rel}: pin fields removed; the build doesn't read this note, so its pins never shipped`,
      );
    } else {
      secretPinWarnings(note, rel, plan);
    }
    if (isLossy(bytes, raw)) {
      refuse.push(`${rel} ${NOT_UTF8}`);
      continue;
    }
    const edit = stripPinFields(raw);
    if (!edit.ok) {
      refuse.push(`${rel}: ${edit.reason}`);
      continue;
    }
    if (edit.droppedComments) {
      plan.warnings.push(
        `${rel}: ${edit.droppedComments} comment line(s) inside the removed pin fields are dropped`,
      );
    }
    plan.files.set(rel, Buffer.from(edit.raw, "utf8"));
    plan.changed.push(rel);
    notesChanged++;
  }
  if (refuse.length > 0) throw new MigrationRefused(refuse);

  plan.changed.sort();
  plan.summary.push(
    `worlds: ${worldIds.join(", ")}; campaign: ${MIGRATED_CAMPAIGN} (notes: ${MIGRATED_NOTES_MODE})`,
    `maps: ${counts.maps} (layers ${counts.layers}), regions ${counts.regions}, routes ${counts.routes}, ` +
      `pins ${counts.pins}, sound areas ${counts.sound}`,
    `fogged maps: ${Object.values(campaign.maps).filter((m) => m.state === "fogged").length}`,
    `notes with pins moved out: ${notesChanged}; assets copied from public/: ${counts.assets}`,
    `files: ${plan.files.size} (${plan.changed.length} new or changed)`,
  );
  return plan;
}

/** Whether players get this note in v1: its own value, and not a secret note. */
const shipsInV1 = (n: ModelNote) => !n.note.isSecret && SHIPS.has(n.note.visibility);

/** Copy every picture a note names; refuse the ones v2 can't show players. */
function planNotePictures(rel: string, raw: string, ships: boolean, assets: WorldAssets): void {
  const { images, unsupported } = notePictures(raw);
  for (const src of new Set(images)) assets.picture(src, rel, ships);
  for (const src of new Set(unsupported)) {
    (ships ? assets.refuse : assets.warnings).push(
      `${rel}: picture "${src}" is written as Markdown or HTML; v2 shows only ![[name]] and ` +
        `atlas.images, so change it in the vault first`,
    );
  }
}

/**
 * A placement behind a character secret can't ship in v2 (no secret locks):
 * the adapter loads it as dm. Its label and style carry over like any pin's.
 */
function secretPinWarnings(note: ModelNote, rel: string, plan: MigrationPlan): void {
  const placements = parseNoteFields(note.note).atlas.placements ?? [];
  placements.forEach((p, i) => {
    if (p.secretId !== undefined) {
      plan.warnings.push(
        `${rel}: atlas.placements[${i}] is behind secret "${p.secretId}"; its pin is written as dm, as the v1 adapter loads it`,
      );
    }
  });
}

// ---------------------------------------------------------------------------
// down: v2 -> v1
// ---------------------------------------------------------------------------

/** A v2 value as v1 writes it, or a reason it can't be. */
function downVisibility(v: VisibilityValue | undefined, where: string, refuse: string[]): string {
  if (v === undefined) return "dm";
  if (typeof v === "string") return v;
  const keys = Object.keys(v);
  const other = keys.filter((k) => k !== MIGRATED_CAMPAIGN);
  if (other.length > 0) {
    refuse.push(
      `${where} names campaign(s) ${other.map((k) => `"${k}"`).join(", ")}; v1 has only "main"`,
    );
    return "dm";
  }
  return v[MIGRATED_CAMPAIGN] ?? "dm";
}

/** Where `publicFiles` looks for a file, and whether it may be copied to `public/`. */
interface Wanted {
  /** The v1 paths it may have, likeliest first; default `v1AssetPaths`. */
  paths?: string[];
  /** Players don't see it: `public/` is no place for it, so it is only listed. */
  dmOnly?: boolean;
}

/**
 * v1 reads images and audio from `public/`: the v1 path of a v2 `src`, with
 * the file there checked to be the v2 copy (metadata aside) and listed in
 * `plan.publicAssets`. A picture only the world's folder has goes to
 * `plan.toPublic` too (R-100). Without `where` (a credit's key) a missing file is fine.
 */
function publicFiles(
  world: string,
  tree: ReadonlyMap<string, Buffer>,
  publicDir: string | undefined,
  plan: MigrationPlan,
  refuse: string[],
) {
  const bare = (bytes: Buffer, name: string) => {
    const clean = withoutMetadata(bytes, name);
    return clean.ok ? clean.bytes : bytes;
  };
  return (src: string, where?: string, wanted: Wanted = {}): string => {
    const candidates = wanted.paths ?? v1AssetPaths(src);
    const inAtlas = tree.get(`${world}/_atlas/${src}`);
    let differs = false;
    for (const rel of candidates) {
      const inPublic = readPublicFile(publicDir, rel) ?? plan.publicAssets.get(rel);
      if (!inPublic) continue;
      if (!inAtlas || bare(inPublic, rel).equals(bare(inAtlas, src))) {
        if (where) plan.publicAssets.set(rel, inPublic);
        return rel;
      }
      differs = true;
    }
    if (!where || candidates.length === 0) return candidates[0] ?? src;
    const [to] = candidates;
    if (wanted.dmOnly) {
      plan.warnings.push(
        `${where}: "${src}" is for you only, so it is not copied to public/, where v1 looks; it stays in ${world}/_atlas/`,
      );
    } else if (differs) {
      refuse.push(
        `${where}: "${src}" differs between ${world}/_atlas/ and public/; v1 would show public/'s. Give the picture another name in the editor first`,
      );
    } else if (!inAtlas) {
      plan.warnings.push(`${where}: "${src}" is in neither public/ nor the world's _atlas/`);
    } else if (!src.startsWith("images/")) {
      refuse.push(
        `${where}: "${src}" is only under ${world}/_atlas/, not in public/; v1 reads public/. Copy it to public/${to} first`,
      );
    } else if (publicDir && fs.existsSync(path.join(publicDir, to))) {
      refuse.push(
        `${where}: public/${to} is there with other capital letters in its name; rename that file first`,
      );
    } else {
      const clean = withoutMetadata(inAtlas, src);
      if (clean.ok === false) refuse.push(`${where}: "${src}": ${clean.reason}`);
      else {
        plan.publicAssets.set(to, clean.bytes);
        plan.toPublic.push(to);
      }
    }
    return to;
  };
}

/** What `--down` knows of a note besides its text. */
interface DownNote {
  /** Players get it in v2. */
  ships: boolean;
  entry: NoteOverride | undefined;
  /** What the v2 build's links lead to; without it none is taken out, and v1's build refuses them. */
  links: ProjectionContext | undefined;
}

/**
 * A note's text as v1 needs it, pins aside (R-100): `dm` when v2 hides the note
 * by its `notes:` entry, the entry's picture and every listed one under v1's
 * path, and no link to something hidden where players read it.
 */
function downNoteText(
  n: ModelNote,
  raw: string,
  { ships, entry, links }: DownNote,
  publicPath: ReturnType<typeof publicFiles>,
  plan: MigrationPlan,
  refuse: string[],
): string {
  const { data, content } = parseFrontmatter(raw);
  const atlas = isRecord(data.atlas) ? { ...data.atlas } : {};
  const { shown } = notePictures(raw);

  /** A picture's v1 path. An embed names a file, so v1 looks in one place only. */
  const place = (src: string, embed: boolean): string => {
    const rel = localAsset(src);
    const to = rel && v2AssetPath(rel);
    if (isExternalUrl(src) || !rel || !to) return src;
    const known = v1AssetPaths(to);
    const paths = embed || known.includes(rel) ? [rel] : known.reverse();
    return publicPath(to, n.file, { paths, dmOnly: !ships || (embed && !shown.has(src)) });
  };
  const own = [atlas.images].flat().filter((x): x is string => typeof x === "string");
  const picture = entry?.picture;
  const listed = picture
    ? [picture, ...own.filter((i) => v2AssetPath(i) !== v2AssetPath(picture))]
    : own;
  const images = [...new Set(listed)].map((src) => place(src, false));
  for (const src of new Set(notePictures(raw).images)) if (!own.includes(src)) place(src, true);

  let text = raw;
  const hide = shipsInV1(n) && !ships;
  if (hide || !isDeepStrictEqual(images, own)) {
    if (images.length > 0) atlas.images = images;
    if (hide) {
      atlas.visibility = "dm";
      plan.warnings.push(
        `${n.file}: players don't get this note, by the choice made for it in v2; v1 has only the note's own setting, so the copy says "dm"`,
      );
    }
    text = stringifyFrontmatter(content, { ...data, atlas });
  }
  if (entry?.belongsTo?.length) {
    plan.warnings.push(
      `${n.file}: belongs to the map(s) ${entry.belongsTo.join(", ")}; dropped (v1 can't say that)`,
    );
  }
  if (ships && links) {
    const taken = takeOutLinks(text, links, (l) => links.secretIds.has(l.resolvedId ?? ""));
    for (const target of new Set(taken.targets)) {
      if (text.includes(`![[${target}`)) {
        refuse.push(
          `${n.file}: shows "${target}", which players don't get, inside its text (![[${target}]]). Take that out of the note first`,
        );
      }
      plan.warnings.push(
        `${n.file}: the link to "${target}" is taken out of the copy ("…" stands there): players don't get what it names`,
      );
    }
    text = taken.text;
  }
  // Writing properties ends the file with a line break; players' text must not change by it.
  return text !== raw && !raw.endsWith("\n") ? text.replace(/\n$/, "") : text;
}

/**
 * The credits of files players see, by v1 path. v1 ships every credit line with
 * its file's name, so one for a file only the DM sees is left out (R-100).
 */
function downCredits(
  credits: NonNullable<WorldModel["assetCredits"]>,
  isShown: (src: string) => boolean,
  publicPath: ReturnType<typeof publicFiles>,
  plan: MigrationPlan,
): NonNullable<WorldModel["assetCredits"]> {
  return Object.fromEntries(
    Object.entries(credits).flatMap(([src, credit]) => {
      if (!isShown(src)) {
        plan.warnings.push(
          `the credit of "${src}" is left out: players don't see that file, and v1 would tell them its name`,
        );
        return [];
      }
      const used = v1AssetPaths(src).filter((p) => plan.publicAssets.has(p));
      return (used.length > 0 ? used : [publicPath(src)]).map((p) => [p, credit] as const);
    }),
  );
}

/**
 * Plan the v2 -> v1 down-migration of `opts.contentRoot`. Throws `MigrationRefused`.
 * `links`: the v2 player build's (`planDown` in `checkMigration.ts` runs it).
 */
export function planMigrateDown(opts: MigrateOptions, links?: ProjectionContext): MigrationPlan {
  const plan: MigrationPlan = {
    direction: "down",
    alreadyDone: false,
    files: new Map(),
    changed: [],
    warnings: [],
    summary: [],
    dropped: [],
    publicAssets: new Map(),
    toPublic: [],
  };
  if (!hasAtlasFile(opts.contentRoot)) {
    plan.alreadyDone = true;
    plan.summary.push(
      "the content root has no _atlas/atlas.yaml: already schema v1, nothing to do",
    );
    return plan;
  }
  const refuse: string[] = [];
  const { model, notes } = load(opts);
  if (model.schemaVersion !== 2) throw new MigrationRefused(["the content is not schema v2"]);

  if (model.campaigns.length !== 1 || model.campaigns.some((c) => c.id !== MIGRATED_CAMPAIGN)) {
    refuse.push(
      `the content has campaign(s) ${model.campaigns.map((c) => `"${c.id}"`).join(", ")}; v1 has exactly one, "main"`,
    );
  }
  if (model.worlds.length !== 1) {
    refuse.push(`the content has ${model.worlds.length} worlds; v1 has exactly one`);
  }
  const campaign = model.campaigns.find((c) => c.id === MIGRATED_CAMPAIGN);
  if (campaign && campaign.notes !== MIGRATED_NOTES_MODE) {
    refuse.push(
      `campaign "main" reads notes "${campaign.notes}"; v1 reads them as the vault says ("vault")`,
    );
  }
  const tree = readTree(opts.contentRoot, refuse);
  const resolved = campaign && resolveCampaign(model, notes, MIGRATED_CAMPAIGN);
  const shipping = new Set(resolved?.notes.filter((v) => v.ships).map((v) => v.id));
  /** Note texts changed for v1, by path in the content root. */
  const edited = new Map<string, string>();

  const counts = { maps: 0, regions: 0, routes: 0, pins: 0, sound: 0, notes: 0 };
  const pinsByNote = new Map<string, PlacementText[]>();
  const noteById = new Map<string, ModelNote>();
  for (const n of notes) {
    const first = noteById.get(n.note.id);
    if (first) {
      refuse.push(
        `notes ${first.file} and ${n.file} share the id "${n.note.id}"; a pin can't say which it belongs to`,
      );
    } else {
      noteById.set(n.note.id, n);
    }
  }
  if (!opts.publicDir)
    refuse.push("no public/ folder given; v1 reads map images and audio from it");

  for (const world of model.worlds) {
    const publicPath = publicFiles(world.world.id, tree, opts.publicDir, plan, refuse);
    const v1Maps: Record<string, unknown>[] = [];
    const v1Regions: Record<string, unknown>[] = [];
    const v1Routes: Record<string, unknown>[] = [];
    /** The v1 build stops on a link to something hidden in a name, and doesn't say where it is. */
    const linksInName = (what: string, name: string | undefined) => {
      if (!links || !name) return;
      for (const l of redactSecretLinks(name, links).links) {
        plan.warnings.push(
          `${what}: its name has a link to "${l.target}", which players don't get. Take the link out first`,
        );
      }
    };
    for (const m of world.maps) {
      const where = `map "${m.id}"`;
      linksInName(where, m.name);
      if (m.parent !== undefined || m.frame !== undefined || m.enterZoom !== undefined) {
        refuse.push(`${where} sits inside another map (parent/frame/enterZoom); v1 maps are flat`);
      }
      if (downVisibility(m.visibility, `${where} visibility`, refuse) !== "player") {
        refuse.push(`${where} doesn't ship to "main" as player; every v1 map ships`);
      }
      const state = campaign?.maps[m.id];
      if (!state || state.state === "unknown") {
        refuse.push(`${where} is unknown to "main"; every v1 map ships`);
      }
      if (m.zoom && (m.zoom.min !== V1_ZOOM.min || m.zoom.max !== V1_ZOOM.max)) {
        plan.warnings.push(
          `${where}: zoom ${m.zoom.min}..${m.zoom.max} is dropped (v1 maps all use ${V1_ZOOM.min}..${V1_ZOOM.max})`,
        );
      }
      const areas = (m.sound ?? []).map((a) =>
        compact({
          ...a,
          bed: compact({
            ...a.bed,
            src: publicPath(a.bed.src, where),
            srcFallback: a.bed.srcFallback && publicPath(a.bed.srcFallback, where),
          }),
          visibility:
            a.visibility === undefined
              ? undefined
              : downVisibility(a.visibility, `${where} sound area "${a.id}"`, refuse),
        }),
      );
      const soundscape =
        m.soundscape || areas.length > 0
          ? compact({ ...(m.soundscape ?? {}), areas: areas.length > 0 ? areas : undefined })
          : undefined;
      const fog =
        state?.state === "fogged"
          ? compact({
              enabled: true,
              reveals: state.reveals ?? [],
              conceals: state.conceals,
              featherPx: state.featherPx,
            })
          : undefined;
      v1Maps.push(
        compact({
          id: m.id,
          name: m.name,
          width: m.width,
          height: m.height,
          // A layer's name is the editor's own: v1 has none, and would ship it.
          layers: m.layers.map(({ name: _name, ...l }) => ({
            ...l,
            src: publicPath(l.src, where),
          })),
          scale: m.scale,
          grid: m.grid,
          oceanColor: m.oceanColor,
          wrapX: m.wrapX,
          water: world.water,
          soundscape,
          fog,
        }),
      );
      for (const r of m.regions ?? []) {
        if (SHIPS.has(downVisibility(r.visibility, "", []))) {
          linksInName(`${where} area "${r.id}"`, r.name);
        }
        v1Regions.push(
          compact({
            ...r,
            mapId: m.id,
            visibility: downVisibility(r.visibility, `region "${r.id}"`, refuse),
          }),
        );
      }
      for (const r of m.routes ?? []) {
        if (SHIPS.has(downVisibility(r.visibility, "", []))) {
          linksInName(`${where} route "${r.id}"`, r.name);
        }
        v1Routes.push(
          compact({
            ...r,
            mapId: m.id,
            visibility: downVisibility(r.visibility, `route "${r.id}"`, refuse),
          }),
        );
      }
      for (const p of m.pins ?? []) {
        const pinWhere = `${where} pin of note "${p.note}"`;
        const at = `(at ${p.x}, ${p.y})`;
        const value = downVisibility(p.visibility, pinWhere, refuse);
        const n = noteById.get(p.note);
        if (!n) {
          plan.warnings.push(`${pinWhere}: no such note; dropped (it never shipped)`);
          continue;
        }
        const noteShips = shipping.has(p.note);
        const v1Value = v1PinVisibility(!noteShips, n.note.visibility, undefined);
        if (!SHIPS.has(value) || !isValidVisibility(value)) {
          if (SHIPS.has(v1Value)) {
            plan.warnings.push(
              `${pinWhere} doesn't ship but its note does; dropped (v1 can't hide one pin) ${at}`,
            );
            continue;
          }
        } else if (!noteShips) {
          plan.warnings.push(
            `${pinWhere} is set to "${value}" but its note is hidden, so players don't get it in v2 or v1; ` +
              `hide the pin too and this line goes away ${at}`,
          );
        } else if (value !== v1Value) {
          refuse.push(
            `${pinWhere} is "${value}" but v1 would show it as "${v1Value}" (its note's value); ` +
              `set the pin to "${v1Value}", or hide it, first ${at}`,
          );
          continue;
        }
        if (p.opensMap !== undefined) {
          plan.warnings.push(
            `${pinWhere} opens the map "${p.opensMap}"; dropped (a v1 pin can't open a map)`,
          );
        }
        if (noteShips) linksInName(`${pinWhere} ${at}`, p.label);
        const list = pinsByNote.get(n.file) ?? [];
        list.push(compact({ mapId: m.id, x: p.x, y: p.y, label: p.label, pin: p.pin }));
        pinsByNote.set(n.file, list);
        counts.pins++;
      }
      counts.maps++;
      counts.regions += (m.regions ?? []).length;
      counts.routes += (m.routes ?? []).length;
      counts.sound += areas.length;
    }
    // Before the credits: they go by the pictures v1 needs.
    const shown = new Set(world.maps.flatMap((m) => m.layers.map((l) => l.src)));
    for (const m of world.maps) {
      for (const a of m.sound ?? []) {
        if (!resolved?.sound.some((v) => v.map === m.id && v.id === a.id && v.ships)) continue;
        for (const src of [a.bed.src, a.bed.srcFallback]) if (src) shown.add(src);
      }
    }
    const playerTexts: string[] = [];
    for (const n of notes.filter((x) => x.world === world.world.id)) {
      const rel = path.relative(opts.contentRoot, path.join(opts.root, n.file)).replace(/\\/g, "/");
      const bytes = tree.get(rel);
      if (!bytes) continue;
      const raw = bytes.toString("utf8");
      const ships = shipping.has(n.note.id);
      const entries = world.notes ?? {};
      const entry = Object.hasOwn(entries, n.note.id) ? entries[n.note.id] : undefined;
      if (n.note.parseError !== undefined) continue; // dm, and left as it is
      const text = downNoteText(n, raw, { ships, entry, links }, publicPath, plan, refuse);
      if (ships) {
        const seen = notePictures(text).shown;
        for (const src of seen) shown.add(v2AssetPath(src) ?? src);
        playerTexts.push(stripDmBlocks(n.note.body).text);
      }
      if (text === raw) continue;
      if (isLossy(bytes, raw)) refuse.push(`${rel} ${NOT_UTF8}`);
      edited.set(rel, text);
    }
    for (const id of Object.keys(world.notes ?? {})) {
      if (!noteById.has(id)) {
        plan.warnings.push(`the choices for note "${id}" are dropped: there is no such note`);
      }
    }
    const isShown = (src: string) =>
      shown.has(src) || (isExternalUrl(src) && playerTexts.some((t) => t.includes(src)));
    const v1World = compact({
      schemaVersion: 1,
      name: world.world.name,
      maps: v1Maps,
      regions: v1Regions.length > 0 ? v1Regions : undefined,
      routes: v1Routes.length > 0 ? v1Routes : undefined,
      calendar: world.calendar,
      credits: world.credits,
      assetCredits:
        world.assetCredits && downCredits(world.assetCredits, isShown, publicPath, plan),
      import: world.import,
    });
    const rel = `${world.world.id}/_atlas/world.yaml`;
    plan.files.set(rel, dumpYaml("# Schema v1, written by atlas:migrate-v2 --down.\n", v1World));
    plan.changed.push(rel);
  }

  const contentRel = path.relative(opts.root, opts.contentRoot).replace(/\\/g, "/");
  const consumed = new Set<string>();
  for (const [rel, bytes] of tree) {
    if (plan.files.has(rel)) continue;
    if (rel === "_atlas/atlas.yaml" || rel.startsWith("_atlas/campaigns/")) continue;
    const noteFile = contentRel ? `${contentRel}/${rel}` : rel;
    const pins = pinsByNote.get(noteFile);
    if (pins) consumed.add(noteFile);
    const text = edited.get(rel);
    if (!pins) {
      plan.files.set(rel, text === undefined ? bytes : Buffer.from(text, "utf8"));
      if (text !== undefined) plan.changed.push(rel);
      continue;
    }
    const raw = bytes.toString("utf8");
    if (isLossy(bytes, raw)) {
      refuse.push(`${rel} ${NOT_UTF8}`);
      continue;
    }
    const edit = addPlacements(text ?? raw, pins);
    if (!edit.ok) {
      refuse.push(`${rel}: ${edit.reason}`);
      continue;
    }
    plan.files.set(rel, Buffer.from(edit.raw, "utf8"));
    plan.changed.push(rel);
    counts.notes++;
  }
  for (const file of pinsByNote.keys()) {
    if (!consumed.has(file)) refuse.push(`${file}: has pins but no file to write them back into`);
  }
  if (refuse.length > 0) throw new MigrationRefused(refuse);

  plan.changed.sort();
  plan.summary.push(
    `world: ${model.worlds.map((w) => w.world.id).join(", ")} (set the config's world to it)`,
    `maps: ${counts.maps}, regions ${counts.regions}, routes ${counts.routes}, pins ${counts.pins}, sound areas ${counts.sound}`,
    `notes with pins written back: ${counts.notes}`,
    `files: ${plan.files.size} (${plan.changed.length} changed); v1 reads map images and audio from public/, not the world's _atlas/`,
  );
  if (plan.toPublic.length > 0) {
    plan.summary.push(`pictures v1 needs that public/ doesn't have: ${plan.toPublic.join(", ")}`);
  }
  return plan;
}

// ---------------------------------------------------------------------------
// writing
// ---------------------------------------------------------------------------

/** `a` is `b` or inside it. */
function atOrUnder(a: string, b: string): boolean {
  const rel = path.relative(b, a);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The real path of `p`, or of its nearest existing ancestor plus the rest. */
function realNearest(p: string): string {
  let existing = path.resolve(p);
  const rest: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(existing), ...rest.reverse());
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) return path.resolve(p);
      rest.push(path.basename(existing));
      existing = parent;
    }
  }
}

/**
 * The folders `--out` must stay out of besides the content root: the DM's
 * vault, when this machine's editor saved one (`savedVaultPath`, read as it
 * is, no `~` expansion). A saved path that isn't absolute is refused: it can't
 * be told where it points. With no saved path, `checkOutDir`'s `.obsidian`
 * rule still keeps `--out` out of any vault.
 */
export function guardedFolders(root: string): string[] {
  const vault = savedVaultPath(root);
  if (vault === null) return [];
  if (!path.isAbsolute(vault)) {
    throw new MigrationRefused([
      `.local-atlas/editor-settings.json vaultPath "${vault}" isn't absolute; ` +
        `set the full path in the editor's Sync panel first`,
    ]);
  }
  return [vault];
}

/** The folder (`dir` or a parent of it) that holds a `.obsidian` folder: a vault. */
function obsidianVaultAround(dir: string): string | null {
  let at = path.resolve(dir);
  for (;;) {
    try {
      if (fs.statSync(path.join(at, ".obsidian")).isDirectory()) return at;
    } catch {
      // none here
    }
    const parent = path.dirname(at);
    if (parent === at) return null;
    at = parent;
  }
}

/**
 * Refuse an output folder that is the content root (or another folder that
 * must never be written, such as the vault: `guarded`), inside one, holds one
 * (any ancestor), or already has files: the migration only writes a fresh copy.
 * Whatever the settings say, a folder that holds `.obsidian`, or sits under a
 * folder that does, is a vault and refused.
 */
export function checkOutDir(outDir: string, contentRoot: string, guarded: string[] = []): void {
  const fold = (p: string) =>
    process.platform === "darwin" || process.platform === "win32" ? p.toLowerCase() : p;
  const real = realNearest(outDir);
  const out = fold(real);
  const reasons: string[] = [];
  const vault = obsidianVaultAround(real);
  if (vault) reasons.push(`--out ${outDir} is in an Obsidian vault (${vault} has .obsidian/)`);
  for (const [what, dir] of [
    ["the content root", contentRoot],
    ...guarded.map((g) => ["the vault", g] as const),
  ] as const) {
    const g = fold(realNearest(dir));
    if (atOrUnder(out, g)) reasons.push(`--out ${outDir} is ${what} or inside it (${dir})`);
    else if (atOrUnder(g, out)) reasons.push(`--out ${outDir} holds ${what} (${dir})`);
  }
  if (reasons.length > 0) throw new MigrationRefused([...reasons, "write the copy elsewhere"]);
  if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) {
    throw new MigrationRefused([`--out ${outDir} is not empty; give an empty or new folder`]);
  }
}

/**
 * Write a plan's tree to `outDir` (checked by `checkOutDir` first): into a
 * sibling temp folder, renamed into place once every file is written, so a
 * failure never leaves half a tree at `outDir`.
 */
export function writeMigration(
  plan: MigrationPlan,
  outDir: string,
  contentRoot: string,
  guarded: string[] = [],
): void {
  checkOutDir(outDir, contentRoot, guarded);
  const target = path.resolve(outDir);
  // The first folder this created, if any: removed again on a failure.
  const created = fs.mkdirSync(path.dirname(target), { recursive: true });
  let staging: string | null = null;
  try {
    staging = fs.mkdtempSync(path.join(path.dirname(target), `.${path.basename(target)}-`));
    for (const [rel, bytes] of plan.files) {
      const to = path.join(staging, ...rel.split("/"));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
    }
    if (fs.existsSync(target)) fs.rmdirSync(target); // empty, as checked
    fs.renameSync(staging, target);
  } catch (e) {
    if (staging) fs.rmSync(staging, { recursive: true, force: true });
    if (created) {
      // Empty folders only, from the target's parent up to the first one created.
      for (let d = path.dirname(target); ; d = path.dirname(d)) {
        try {
          fs.rmdirSync(d);
        } catch {
          break;
        }
        if (path.resolve(d) === path.resolve(created)) break;
      }
    }
    throw e;
  }
}

/** Put the pictures v1 needs into `public/`. Never over a file that is there. */
export function writeToPublic(plan: MigrationPlan, publicDir: string): void {
  for (const rel of plan.toPublic) {
    const to = path.join(publicDir, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, plan.publicAssets.get(rel)!, { flag: "wx" });
  }
}

export type { AtlasModel, MapModel, WorldModel };
