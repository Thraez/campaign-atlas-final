/**
 * Comparing two player builds of the same content (R-20 `--check`): a v1
 * build of the original and a v2 build of its migrated copy, or a v1 build of
 * the round trip. The migration must change nothing a player sees, so the
 * outputs must be equal apart from the differences listed here, in one place.
 *
 * Asset files are compared by their bytes, not their names: every string in
 * an output that names an asset file is replaced by `asset:<sha256>` of the
 * file it names (v1 reads them from `public/` and its fog masks and hashed
 * audio, v2 from the campaign's store). A name that resolves to no file is
 * kept as `asset-missing:<name>`, so it shows as a difference unless both
 * sides miss the same file. The migration removes metadata from the images it
 * copies (R-67) and a v2 build a sound file's tags (R-85), so a v1 file is
 * compared without its own.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { BuildAtlasResult } from "../../build-atlas";
import { decryptSecret, type SecretBlob } from "../../../src/atlas/secrets/secretCrypto";
import {
  DEFAULT_RESOLVE_ASSET,
  extractImageEmbedFilenames,
  renameImageEmbeds,
} from "../../../src/atlas/content/renderEntityMarkdown";
import { stripAudioMetadata } from "../audioMetadata";
import { withoutMetadata } from "./worldAssets";
import { V1_CAMPAIGN_ID } from "../../../src/atlas/content/v1Model";

/**
 * Everything a v2 build of migrated content may say differently from the v1
 * build of the original (ADR-0003 "Versions", R-20), each only in the form
 * `allowedViolations` checks. Nothing else may differ; v2's map nesting
 * (`parent`, `frame`, `enterZoom`) is compared like any key, so a migrated
 * map that has one is a difference.
 */
export const ALLOWED_DIFFERENCES = {
  /**
   * Top-level `atlas.json` keys: build stamps and the version; the ocean,
   * whose `onOcean` may place only maps the output ships; the campaign,
   * `main` with the name of the first world it ships (R-67).
   */
  atlas: ["version", "publishedAt", "schemaVersion", "ocean", "campaign"],
  /**
   * Per-map keys: the authored zoom range v2 emits (R-32), as `{ min, max }`
   * with finite numbers and `min <= max`. v1 output has none; the v1 viewer
   * gives every map the same range.
   */
  map: ["zoom"],
  /**
   * Per-layer keys: how many pixels wide the picture is, where that isn't the layer's width (R-125).
   * Only a v2 build measures it; the picture itself is compared by its bytes.
   */
  layer: ["pxWidth"],
} as const;

/**
 * What only v2 can say, and `--down` drops with a warning (R-100): the maps a
 * note is filed under, and the map a pin opens. Taken out of the original
 * alone: a migrated copy that says one the original doesn't is a difference.
 */
function withoutV2Only(project: unknown): unknown {
  const p = asWritten(project) as Record<string, unknown>;
  const drop = (list: unknown, key: string) => {
    for (const x of Array.isArray(list) ? (list as Record<string, unknown>[]) : []) delete x[key];
  };
  drop(p.entities, "inMapIds");
  drop(p.placements, "opensMapId");
  return p;
}

/** Where an output uses an allowed difference in a form it may not. */
export function allowedViolations(project: unknown, label: string): string[] {
  const p = asWritten(project) as Record<string, unknown>;
  const out: string[] = [];
  const world = (Array.isArray(p.worlds) ? p.worlds : [])[0] as { name?: unknown } | undefined;
  const campaign = { id: V1_CAMPAIGN_ID, name: world?.name };
  if (p.campaign !== undefined && !isDeepStrictEqual(p.campaign, campaign)) {
    out.push(
      `${label} atlas.json campaign: ${JSON.stringify(p.campaign)} is not ${JSON.stringify(campaign)}`,
    );
  }
  for (const m of Array.isArray(p.maps) ? (p.maps as Record<string, unknown>[]) : []) {
    const z = m?.zoom as { min?: unknown; max?: unknown } | undefined;
    if (z === undefined) continue;
    const ok =
      z !== null &&
      typeof z === "object" &&
      Object.keys(z).every((k) => k === "min" || k === "max") &&
      typeof z.min === "number" &&
      typeof z.max === "number" &&
      Number.isFinite(z.min) &&
      Number.isFinite(z.max) &&
      z.min <= z.max;
    if (!ok)
      out.push(
        `${label} atlas.json map ${String(m.id)} zoom: ${JSON.stringify(z)} is not a zoom range`,
      );
  }
  for (const m of Array.isArray(p.maps) ? (p.maps as Record<string, unknown>[]) : []) {
    for (const l of (Array.isArray(m?.layers) ? m.layers : []) as Record<string, unknown>[]) {
      const px = l.pxWidth;
      if (px !== undefined && !(Number.isInteger(px) && (px as number) > 0))
        out.push(
          `${label} atlas.json map ${String(m.id)} pxWidth: ${JSON.stringify(px)} is not a width`,
        );
    }
  }
  if (p.ocean !== undefined) {
    const shipped = new Set(
      (Array.isArray(p.maps) ? p.maps : []).map((m: { id?: unknown }) => m.id),
    );
    const ocean = p.ocean as { onOcean?: { map?: unknown }[] };
    if (!Array.isArray(ocean.onOcean)) out.push(`${label} atlas.json ocean.onOcean: missing`);
    for (const o of ocean.onOcean ?? []) {
      if (!shipped.has(o.map)) {
        out.push(`${label} atlas.json ocean.onOcean: "${String(o.map)}" is not a map it ships`);
      }
    }
  }
  return out;
}

/**
 * Forms that say the same thing to a player, made equal before comparing;
 * not differences, since each side renders the same:
 * - `secrets`: an encrypted secret's salt, iv and ciphertext are random per
 *   build, so the JSON comparison masks all three; `compareSecrets` decrypts
 *   both sides with the configured keys and compares the plaintext.
 * - `disabledFog`: a map fog that is off and reveals nothing (v1 ships it,
 *   v2 says "open") is no fog.
 * - `pinOrder`: placements are a set; v2 lists them by map, v1 by note.
 * - `credits`: v1 ships every credit line under the DM's own file name, so one
 *   for a file nothing shows is there too, and a fogged map's names the
 *   original instead of the masked image. v2 ships the credits of what it
 *   shows, by the name it ships under (R-61).
 */
export const EQUIVALENT_FORMS = ["secrets", "disabledFog", "pinOrder", "credits"] as const;

const sha = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

/** A string in an output that names an asset file. */
const isAssetRef = (s: string) => /^(?:atlas\/)?assets\/[^\s]+$/.test(s);

/** The same inside a note's text or HTML, as the build writes it. */
const ASSET_IN_TEXT = /\/atlas\/assets\/[^\s"'()<>]+/g;

/** Bytes for an asset name, from a build's planned output; undefined when none. */
export type AssetResolver = (ref: string) => Buffer | undefined;

/** v1 build: fog masks and hashed audio it plans, else the file in `public/`. */
export function v1Assets(build: BuildAtlasResult): AssetResolver {
  const pub = build.assets.publicDir;
  const planned = new Map<string, Buffer>();
  const withoutTags = (b: Buffer) => {
    const r = stripAudioMetadata(b);
    return r.ok ? r.bytes : b;
  };
  for (const f of build.assets.fog?.files ?? []) planned.set(path.resolve(f.path), f.bytes);
  for (const c of build.assets.audio?.copies ?? [])
    planned.set(path.resolve(c.path), withoutTags(c.bytes));
  return (ref) => {
    const clean = ref.replace(/[?#].*$/, "");
    const abs = path.resolve(pub, clean);
    if (path.relative(pub, abs).startsWith("..")) return undefined;
    const p = planned.get(abs);
    if (p) return p;
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return undefined;
    const bytes = fs.readFileSync(abs);
    const stripped = withoutMetadata(bytes, abs);
    return stripped.ok ? stripped.bytes : bytes;
  };
}

/** v2 player build: the campaign store's files (`atlas/` is the store's site path). */
export function v2Assets(build: BuildAtlasResult): AssetResolver {
  const files = build.store?.files ?? new Map<string, Buffer>();
  return (ref) => {
    const clean = ref.replace(/[?#].*$/, "");
    return files.get(clean) ?? files.get(clean.replace(/^atlas\//, ""));
  };
}

/** An asset's name as the hash of its bytes, or as `asset-missing:` with the name. */
function assetKey(ref: string, resolve: AssetResolver, used?: Set<string>): string {
  const bytes = resolve(ref);
  if (!bytes) return `asset-missing:${ref}`;
  const h = sha(bytes);
  used?.add(h);
  return `asset:${h}`;
}

type Credits = Record<string, unknown>;

/** Takes each world's credit registry out of a normalized `atlas.json`, by world id. */
function takeCredits(project: unknown): Map<string, Credits> {
  const out = new Map<string, Credits>();
  const { worlds } = project as { worlds?: { id?: unknown; assetCredits?: Credits }[] };
  for (const w of worlds ?? []) {
    out.set(String(w.id), w.assetCredits ?? {});
    delete w.assetCredits;
  }
  return out;
}

/**
 * Credits that differ, `EQUIVALENT_FORMS` `credits` apart: every credit of a
 * file the original shows must be there, and the migrated may only have the
 * original's credits.
 */
function creditDifferences(
  original: Map<string, Credits>,
  migrated: Map<string, Credits>,
  shown: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const id of new Set([...original.keys(), ...migrated.keys()])) {
    const a = original.get(id) ?? {};
    const b = migrated.get(id) ?? {};
    const at = `atlas.json world ${id} credit of`;
    for (const [k, credit] of Object.entries(a)) {
      if (!(k in b) && (!k.startsWith("asset") || shown.has(k.slice("asset:".length)))) {
        out.push(`${at} ${k}: only in the original`);
      } else if (k in b && !isDeepStrictEqual(credit, b[k])) out.push(`${at} ${k}: differs`);
    }
    for (const [k, credit] of Object.entries(b)) {
      if (!(k in a) && !Object.values(a).some((c) => isDeepStrictEqual(c, credit))) {
        out.push(`${at} ${k}: only in the migrated`);
      }
    }
  }
  return out;
}

/** `value` with every asset name replaced by its bytes' hash; `used` collects the hashes. */
export function normalizeAssets(
  value: unknown,
  resolve: AssetResolver,
  used: Set<string>,
): unknown {
  if (typeof value === "string") {
    if (isAssetRef(value)) return assetKey(value, resolve, used);
    const key = (ref: string) => assetKey(ref, resolve, used);
    const embeds = extractImageEmbedFilenames(value).map(
      (name) => [name, key(DEFAULT_RESOLVE_ASSET(name).slice(1))] as const,
    );
    return renameImageEmbeds(value, new Map(embeds)).replace(ASSET_IN_TEXT, (ref) =>
      key(ref.slice(1)),
    );
  }
  if (Array.isArray(value)) return value.map((v) => normalizeAssets(v, resolve, used));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] =
        k === "assetCredits" && v && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v).map(([src, credit]) => [
                isAssetRef(src) ? assetKey(src, resolve) : src,
                credit,
              ]),
            )
          : normalizeAssets(v, resolve, used);
    }
    return out;
  }
  return value;
}

/** As written to disk: JSON drops undefined keys. */
const asWritten = (v: unknown): unknown => JSON.parse(JSON.stringify(v)) as unknown;

/** Each secret's random fields as `<random>`, the ciphertext as its length. */
function maskSecrets(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(maskSecrets);
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if ((k === "salt" || k === "iv" || k === "ciphertext") && typeof x === "string") {
      out[k] = "<encrypted>";
    } else {
      out[k] = maskSecrets(x);
    }
  }
  return out;
}

/** `atlas.json` as written, without the allowed differences, in its equivalent forms. */
function withoutAllowed(project: unknown): unknown {
  const p = maskSecrets(asWritten(project)) as Record<string, unknown>;
  for (const k of ALLOWED_DIFFERENCES.atlas) delete p[k];
  if (Array.isArray(p.maps)) {
    p.maps = p.maps.map((m: Record<string, unknown>) => {
      const c = { ...m };
      for (const k of ALLOWED_DIFFERENCES.map) delete c[k];
      if (Array.isArray(c.layers))
        c.layers = c.layers.map((l: Record<string, unknown>) => {
          const layer = { ...l };
          for (const k of ALLOWED_DIFFERENCES.layer) delete layer[k];
          return layer;
        });
      const fog = c.fog as { enabled?: unknown; reveals?: unknown[] } | undefined;
      if (fog && fog.enabled === false && (fog.reveals ?? []).length === 0) delete c.fog;
      return c;
    });
  }
  if (Array.isArray(p.placements)) {
    p.placements = p.placements
      .map((x: unknown) => [JSON.stringify(x), x] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, x]) => x);
  }
  return p;
}

/** Paths where `a` and `b` differ, at most `cap` of them. */
export function diffPaths(a: unknown, b: unknown, at = "", out: string[] = [], cap = 40): string[] {
  if (out.length >= cap || isDeepStrictEqual(a, b)) return out;
  const isObj = (v: unknown) => v !== null && typeof v === "object";
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${at || "."}: length ${a.length} -> ${b.length}`);
    for (let i = 0; i < Math.min(a.length, b.length); i++)
      diffPaths(a[i], b[i], `${at}[${i}]`, out, cap);
    return out;
  }
  if (isObj(a) && isObj(b) && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    for (const k of new Set([...Object.keys(ao), ...Object.keys(bo)])) {
      const p = at ? `${at}.${k}` : k;
      if (!(k in bo)) out.push(`${p}: only in the original`);
      else if (!(k in ao)) out.push(`${p}: only in the migrated`);
      else diffPaths(ao[k], bo[k], p, out, cap);
    }
    return out;
  }
  const show = (v: unknown) => {
    const s = JSON.stringify(v) ?? String(v);
    return s.length > 80 ? `${s.slice(0, 77)}...` : s;
  };
  out.push(`${at || "."}: ${show(a)} -> ${show(b)}`);
  return out;
}

export interface OutputComparison {
  /** Empty when the outputs match apart from `ALLOWED_DIFFERENCES`. */
  differences: string[];
}

/**
 * Compare two player builds: `atlas.json` (less the allowed differences),
 * `search-index.json`, and the set and bytes of the asset files each ships.
 */
export function comparePlayerOutputs(
  original: BuildAtlasResult,
  originalAssets: AssetResolver,
  migrated: BuildAtlasResult,
  migratedAssets: AssetResolver,
  /** Every asset file the migrated build ships (v2: the store); default: the ones it names. */
  migratedShipped?: Iterable<Buffer>,
): OutputComparison {
  const usedA = new Set<string>();
  const usedB = new Set<string>();
  const differences = [
    ...allowedViolations(original.project, "original"),
    ...allowedViolations(migrated.project, "migrated"),
  ];
  const a = normalizeAssets(withoutAllowed(withoutV2Only(original.project)), originalAssets, usedA);
  const b = normalizeAssets(withoutAllowed(migrated.project), migratedAssets, usedB);
  differences.push(...creditDifferences(takeCredits(a), takeCredits(b), usedA));
  differences.push(...diffPaths(a, b).map((d) => `atlas.json ${d}`));
  const sa = normalizeAssets(asWritten(original.searchIndex), originalAssets, usedA);
  const sb = normalizeAssets(asWritten(migrated.searchIndex), migratedAssets, usedB);
  differences.push(...diffPaths(sa, sb).map((d) => `search-index.json ${d}`));
  const shipped = migratedShipped ? new Set([...migratedShipped].map(sha)) : usedB;
  const onlyA = [...usedA].filter((h) => !shipped.has(h));
  const onlyB = [...shipped].filter((h) => !usedA.has(h));
  for (const h of onlyA) differences.push(`asset ${h.slice(0, 16)}: only in the original`);
  for (const h of onlyB) differences.push(`asset ${h.slice(0, 16)}: only in the migrated`);
  return { differences };
}

/** The passphrase for a secret, by `<entity id>/<secret id>`; undefined when none is configured. */
export type SecretKeys = (entityId: string, secretId: string) => string | undefined;

/**
 * Each shipped secret, decrypted on both sides with its configured key and
 * the plaintexts compared. Reports only match or mismatch per secret, never a
 * key or a plaintext. A secret on one side only is the JSON comparison's.
 */
export async function compareSecrets(
  original: BuildAtlasResult,
  migrated: BuildAtlasResult,
  keyFor: SecretKeys,
): Promise<string[]> {
  type Ent = { id: string; secrets?: SecretBlob[] };
  const index = (b: BuildAtlasResult) => {
    const m = new Map<string, SecretBlob>();
    for (const e of (b.project as unknown as { entities?: Ent[] }).entities ?? []) {
      for (const s of e.secrets ?? []) m.set(`${e.id}/${s.id}`, s);
    }
    return m;
  };
  const a = index(original);
  const b = index(migrated);
  const out: string[] = [];
  for (const [k, sa] of a) {
    const sb = b.get(k);
    if (!sb) continue;
    const [entity, secret] = [k.slice(0, k.indexOf("/")), k.slice(k.indexOf("/") + 1)];
    const key = keyFor(entity, secret);
    if (key === undefined) {
      out.push(`secret ${k}: no configured key, can't compare (fails closed)`);
      continue;
    }
    const [pa, pb] = await Promise.all([decryptSecret(sa, key), decryptSecret(sb, key)]);
    if (pa === null) out.push(`secret ${k}: the original doesn't decrypt with its key`);
    if (pb === null) out.push(`secret ${k}: the migrated doesn't decrypt with its key`);
    if (pa !== null && pb !== null && pa !== pb) out.push(`secret ${k}: plaintext mismatch`);
  }
  return out;
}

/** Ids of everything a DM build holds, one `kind:id` each. */
export function dmItems(build: BuildAtlasResult): Set<string> {
  const out = new Set<string>();
  const p = build.project as unknown as {
    entities?: { id: string }[];
    maps?: {
      id: string;
      regions?: { id: string }[];
      routes?: { id: string }[];
      soundscape?: { areas?: { id?: string }[] };
    }[];
    placements?: { entityId: string; mapId: string; x: number; y: number }[];
  };
  for (const e of p.entities ?? []) out.add(`entity:${e.id}`);
  for (const m of p.maps ?? []) {
    out.add(`map:${m.id}`);
    for (const r of m.regions ?? []) out.add(`region:${m.id}/${r.id}`);
    for (const r of m.routes ?? []) out.add(`route:${m.id}/${r.id}`);
    for (const a of m.soundscape?.areas ?? []) out.add(`sound:${m.id}/${a.id ?? "?"}`);
  }
  for (const pl of p.placements ?? []) out.add(`pin:${pl.entityId}@${pl.mapId}:${pl.x},${pl.y}`);
  return out;
}
