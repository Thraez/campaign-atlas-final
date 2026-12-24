/**
 * The v2 source files as one set (ADR-0005): path -> text, parsed and checked
 * by the rules the build's loader uses (`schemaV2.ts` for each file,
 * `assembleV2Model` across files). The new editor runs it on every command and
 * the write route runs it again on what would land on disk, so neither can
 * save a set the build refuses.
 *
 * Paths are relative to the content root, POSIX: `_atlas/atlas.yaml`,
 * `_atlas/campaigns/<id>.yaml`, `<world>/_atlas/world.yaml`.
 *
 * Browser-safe: no node imports.
 */
import yaml from "js-yaml";
import type { AtlasModel, ModelIssue } from "./atlasModel";
import { WHOLE_FILE } from "./atlasModel";
import { damageIn } from "./damagedText";
import {
  validateAtlasFileV2,
  validateCampaignFileV2,
  validateWorldFileV2,
  type AtlasFileV2,
  type CampaignFileV2,
  type SchemaV2Result,
  type WorldFileV2,
} from "./schemaV2";
import { assembleV2Model } from "./v2Model";
import { serializeWorldYaml } from "../yaml/worldYamlSerialize";

export const ATLAS_FILE = "_atlas/atlas.yaml";
export const worldFile = (id: string) => `${id}/_atlas/world.yaml`;
export const campaignFile = (id: string) => `_atlas/campaigns/${id}.yaml`;

/** As `loadAtlasModel.ts` SAFE_ID: an id that may be a folder or file name. */
const SAFE_ID = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?$/;
const IMAGE_NAME = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?\.(png|jpg|jpeg|webp)$/;
const AUDIO_NAME = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?\.(ogg|mp3|aac|m4a|wav)$/;

/** `_atlas` is the atlas's own folder; the rest are folders the build never reads. */
export function isSafeWorldId(id: string): boolean {
  return SAFE_ID.test(id) && !/^(_atlas|_dm|_drafts|archive|deprecated)$/i.test(id);
}

export type SourcePath =
  { kind: "atlas" } | { kind: "world"; id: string } | { kind: "campaign"; id: string };

/** What a source path is, or null when the editor may not touch it. */
export function readSourcePath(path: string): SourcePath | null {
  if (path === ATLAS_FILE) return { kind: "atlas" };
  const parts = path.split("/");
  if (parts.length !== 3) return null;
  if (parts[0] === "_atlas" && parts[1] === "campaigns" && parts[2].endsWith(".yaml")) {
    const id = parts[2].slice(0, -".yaml".length);
    return SAFE_ID.test(id) ? { kind: "campaign", id } : null;
  }
  if (parts[1] === "_atlas" && parts[2] === "world.yaml" && isSafeWorldId(parts[0])) {
    return { kind: "world", id: parts[0] };
  }
  return null;
}

type AssetPath = { world: string; file: string };

function readAssetPath(path: string, folder: string, name: RegExp): AssetPath | null {
  const parts = path.split("/");
  if (parts.length !== 4 || parts[1] !== "_atlas" || parts[2] !== folder) return null;
  if (!isSafeWorldId(parts[0]) || !name.test(parts[3])) return null;
  return { world: parts[0], file: parts[3] };
}

/** `<world>/_atlas/images/<file>`: the world and file name, or null. */
export const readMapImagePath = (path: string) => readAssetPath(path, "images", IMAGE_NAME);

/** `<world>/_atlas/audio/<file>`, the same way. */
export const readAudioPath = (path: string) => readAssetPath(path, "audio", AUDIO_NAME);

/** The parsed files, by id. */
export interface SourceSet {
  atlas: AtlasFileV2;
  worlds: ReadonlyMap<string, WorldFileV2>;
  campaigns: ReadonlyMap<string, CampaignFileV2>;
}

export type SourceCheck =
  | { ok: true; set: SourceSet; model: AtlasModel; warnings: string[] }
  | { ok: false; issues: ModelIssue[] };

function readFile<T>(
  path: string,
  text: string,
  validate: (raw: unknown) => SchemaV2Result<T>,
  issues: ModelIssue[],
): T | undefined {
  const damage = damageIn(text);
  if (damage || !text.trim()) {
    const message = damage ? `${damage.why} (${damage.line}:1)` : "the file is empty";
    issues.push({ file: path, path: WHOLE_FILE, message });
    return undefined;
  }
  if (/^\s*```/m.test(text)) {
    issues.push({
      file: path,
      path: WHOLE_FILE,
      message: "contains markdown code fences (```); it must be pure YAML",
    });
    return undefined;
  }
  let raw: unknown;
  try {
    raw = yaml.load(text) ?? {};
  } catch (e) {
    const why = e instanceof Error ? e.message.split("\n")[0] : String(e);
    issues.push({ file: path, path: WHOLE_FILE, message: `invalid YAML: ${why}` });
    return undefined;
  }
  const r = validate(raw);
  if (r.ok) return r.value;
  for (const e of r.errors) issues.push({ file: path, path: e.path, message: e.message });
  return undefined;
}

/** One parsed source file. */
export type SourceValue =
  | { kind: "atlas"; file: AtlasFileV2 }
  | { kind: "world"; file: WorldFileV2 }
  | { kind: "campaign"; file: CampaignFileV2 };

/** Parse one file by its own rules, without the ones that span files. */
export function readSourceFile(
  path: string,
  text: string,
): { ok: true; value: SourceValue } | { ok: false; issue: ModelIssue } {
  const issues: ModelIssue[] = [];
  const kind = readSourcePath(path)?.kind;
  if (kind === "atlas") {
    const file = readFile(path, text, validateAtlasFileV2, issues);
    if (file) return { ok: true, value: { kind, file } };
  } else if (kind === "world") {
    const file = readFile(path, text, validateWorldFileV2, issues);
    if (file) return { ok: true, value: { kind, file } };
  } else if (kind === "campaign") {
    const file = readFile(path, text, validateCampaignFileV2, issues);
    if (file) return { ok: true, value: { kind, file } };
  }
  const issue = { file: path, path: WHOLE_FILE, message: "is not an atlas source file" };
  return { ok: false, issue: issues[0] ?? issue };
}

/** One file by its own rules, or null when it can't be read. */
export function parseSourceText(
  path: string,
  text: string,
): AtlasFileV2 | WorldFileV2 | CampaignFileV2 | null {
  const read = readSourceFile(path, text);
  return read.ok ? read.value.file : null;
}

/** Parse and check a whole set of files. */
export function checkSourceTexts(files: ReadonlyMap<string, string>): SourceCheck {
  const issues: ModelIssue[] = [];
  const atlasText = files.get(ATLAS_FILE);
  if (atlasText === undefined) {
    return { ok: false, issues: [{ file: ATLAS_FILE, path: WHOLE_FILE, message: "is missing" }] };
  }
  const atlas = readFile(ATLAS_FILE, atlasText, validateAtlasFileV2, issues);
  const worlds = new Map<string, WorldFileV2>();
  const campaigns = new Map<string, CampaignFileV2>();
  for (const [path, text] of files) {
    const p = readSourcePath(path);
    if (!p) {
      issues.push({ file: path, path: WHOLE_FILE, message: "is not an atlas source file" });
    } else if (p.kind === "world") {
      const w = readFile(path, text, validateWorldFileV2, issues);
      if (w) worlds.set(p.id, w);
    } else if (p.kind === "campaign") {
      const c = readFile(path, text, validateCampaignFileV2, issues);
      if (c) campaigns.set(p.id, c);
    }
  }
  if (issues.length > 0 || !atlas) return { ok: false, issues };
  return checkSourceSet({ atlas, worlds, campaigns });
}

/** The rules that span files, on already valid files. */
export function checkSourceSet(set: SourceSet): SourceCheck {
  const issues: ModelIssue[] = [];
  const { atlas } = set;
  const listed = (
    ids: readonly string[],
    have: ReadonlyMap<string, unknown>,
    key: string,
    what: string,
    fileOf: (id: string) => string,
  ) => {
    ids.forEach((id, i) => {
      if (!have.has(id)) {
        issues.push({
          file: ATLAS_FILE,
          path: `${key}[${i}]`,
          message: `${what} "${id}" has no file (${fileOf(id)})`,
        });
      }
    });
    for (const id of have.keys()) {
      if (!ids.includes(id)) {
        issues.push({
          file: fileOf(id),
          path: WHOLE_FILE,
          message: `${what} "${id}" is not listed in atlas.yaml ${key}`,
        });
      }
    }
  };
  listed(atlas.worlds, set.worlds, "worlds", "world", worldFile);
  listed(atlas.campaigns, set.campaigns, "campaigns", "campaign", campaignFile);
  if (issues.length > 0) return { ok: false, issues };
  const r = assembleV2Model({
    atlas: { file: ATLAS_FILE, value: atlas },
    worlds: atlas.worlds.map((id) => ({
      file: worldFile(id),
      folder: id,
      value: set.worlds.get(id)!,
    })),
    campaigns: atlas.campaigns.map((id) => ({
      file: campaignFile(id),
      fileId: id,
      value: set.campaigns.get(id)!,
      notesMissing: false,
    })),
  });
  return r.issues.length > 0
    ? { ok: false, issues: r.issues }
    : { ok: true, set, model: r.model, warnings: r.warnings };
}

/**
 * One file's own rules (`schemaV2.ts`) on a value that didn't come from text:
 * what `checkSourceSet` takes for granted. Null when the file is fine.
 */
export function checkSourceValue(
  path: string,
  value: AtlasFileV2 | WorldFileV2 | CampaignFileV2,
): ModelIssue | null {
  const kind = readSourcePath(path)?.kind;
  if (!kind) return { file: path, path: WHOLE_FILE, message: "is not an atlas source file" };
  const r =
    kind === "atlas"
      ? validateAtlasFileV2(value)
      : kind === "world"
        ? validateWorldFileV2(value)
        : validateCampaignFileV2(value);
  if (r.ok === true) return null;
  const { path: at, message } = (r as { errors: { path: string; message: string }[] }).errors[0];
  return { file: path, path: at, message };
}

/** Coordinates and small per-campaign maps go on one line; the rest is one key per line. */
const FLOW_LEVEL: Record<SourcePath["kind"], number> = { atlas: 2, world: 5, campaign: 4 };

/** A file's text for its value, keeping the old text's leading comment block. */
export function sourceText(
  path: string,
  value: AtlasFileV2 | WorldFileV2 | CampaignFileV2,
  existing: string | null,
): string {
  const kind = readSourcePath(path)?.kind;
  if (!kind) throw new Error(`${path} is not an atlas source file`);
  // Through JSON: a key set to undefined is left out, as the schema readers expect.
  const body = yaml.dump(JSON.parse(JSON.stringify(value)), {
    lineWidth: 100,
    noRefs: true,
    flowLevel: FLOW_LEVEL[kind],
  });
  return existing === null && kind !== "world" ? body : serializeWorldYaml(body, existing);
}
