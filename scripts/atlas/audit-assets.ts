/**
 * Asset auditor for the atlas content vault.
 *
 * Walks every file in the assets directory (default: public/atlas/assets/)
 * and every asset reference in the content tree (markdown image syntax,
 * frontmatter `atlas.images`, and `world.yaml` `layers[].src`) and reports:
 *
 *   - oversize images    — > 1 MB warn, > 4 MB error; for a map's own picture
 *                          (`assets/maps/`) > 4 MB warn, > 25 MB error
 *   - orphaned files     — exist on disk but referenced by no content (warn)
 *   - broken references  — referenced by content but missing on disk (info;
 *                          build-atlas.ts already errors on this case)
 *   - total payload size — > 40 MB warn, > 80 MB error, across every asset
 *                          combined (map pictures apart, with a
 *                          budget of their own; catches death-by-a-thousand-cuts bloat
 *                          that no single oversize check would flag)
 *
 * The point is to catch the slow-bloat failure modes before the player build
 * ships them: hand-painted PNGs that should have been WEBPs, stale draft
 * exports left in the assets folder, typo'd map src paths, and a payload
 * that crept past a reasonable total one small asset at a time.
 *
 * Usage:
 *   tsx scripts/atlas/audit-assets.ts \
 *     [--assets-dir <path>] \
 *     [--content-dir <path>] \
 *     [--config <atlas.config.json>] \
 *     [--strict] \
 *     [--total-warn-bytes <n>] \
 *     [--total-error-bytes <n>]
 *
 * Exit codes:
 *   0   clean (or only warnings, unless --strict)
 *   1   bad invocation
 *   13  errors found (oversize > the hard cap, total payload > hard cap,
 *       or --strict with any warning)
 */
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import {
  SIZE_WARN_BYTES,
  SIZE_ERROR_BYTES,
  TOTAL_BUDGET_WARN_BYTES,
  TOTAL_BUDGET_ERROR_BYTES,
  MAP_SIZE_WARN_BYTES,
  MAP_SIZE_ERROR_BYTES,
  MAP_BUDGET_WARN_BYTES,
  MAP_BUDGET_ERROR_BYTES,
  HOST_FILE_LIMIT_BYTES,
  isMapAsset,
  formatBytes,
} from "../../src/atlas/assets/assetSize";
import { extractEmbedImageRefs, isExternalUrl, normalizeRefPath } from "./assetRefs";
import { isReferenced, readPlayerImageRefs } from "./playerImageRefs";
import { fileInside } from "./build/campaignStore";
import { noteImagePath } from "./build/noteImages";

export { SIZE_WARN_BYTES, SIZE_ERROR_BYTES, TOTAL_BUDGET_WARN_BYTES, TOTAL_BUDGET_ERROR_BYTES };
// Shared with the player-image rule (playerImageRefs.ts); re-exported for callers of this module.
export { extractEmbedImageRefs, isExternalUrl, normalizeRefPath };

/** Extensions that count as image/asset files when walking the assets dir. */
const ASSET_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".svg",
  ".avif",
  ".bmp",
]);

interface Config {
  contentRoot: string;
  outputDir: string;
  defaultWorld: string;
  include: string[];
  exclude: string[];
}

export interface AssetRecord {
  /** Absolute path on disk. */
  absPath: string;
  /** Path normalized for comparison with content references (POSIX,
   *  relative to the public/ root, no leading slash).
   *  e.g. "atlas/assets/maps/main.jpg" */
  refPath: string;
  /** File size in bytes. */
  size: number;
}

export interface AssetReference {
  /** Normalized path, relative to public/, POSIX-style. */
  refPath: string;
  /** Source file that contained the reference (for error reports). */
  source: string;
  /**
   * v2 world layers only (R-43): the source image on disk, under the world's
   * `_atlas/` folder. Such a reference is checked there, not against the
   * assets dir: a v2 store ships hash-named copies its atlas.json names.
   * `null` when the src leaves the `_atlas/` folder (always broken).
   */
  sourceFile?: string | null;
}

export interface SizeFinding {
  severity: "error" | "warning";
  refPath: string;
  size: number;
  /** The threshold it passed. */
  limit: number;
  /** v2: the map that shows it, since its file name is only a hash. */
  map?: string;
}

export interface OrphanFinding {
  refPath: string;
  size: number;
}

export interface BrokenRefFinding {
  refPath: string;
  source: string;
}

/** Where the total shipped payload sits relative to the two budget thresholds. */
export type TotalBudgetSeverity = "ok" | "warning" | "error";

export interface TotalBudgetFinding {
  severity: TotalBudgetSeverity;
  totalBytes: number;
  warnBytes: number;
  errorBytes: number;
}

export interface AuditReport {
  assets: AssetRecord[];
  references: AssetReference[];
  oversize: SizeFinding[];
  orphans: OrphanFinding[];
  brokenRefs: BrokenRefFinding[];
  /** Every asset but the map pictures. */
  totalBudget: TotalBudgetFinding;
  mapBudget: TotalBudgetFinding;
  totals: {
    assetCount: number;
    totalBytes: number;
    oversizeCount: number;
    orphanCount: number;
    brokenRefCount: number;
  };
}

/** Recursively walk a directory and collect every asset file with its size. */
export function collectAssets(assetsDir: string, publicDir: string): AssetRecord[] {
  const out: AssetRecord[] = [];
  if (!fs.existsSync(assetsDir)) return out;
  function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full);
        continue;
      }
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (!ASSET_EXTENSIONS.has(ext)) continue;
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        continue;
      }
      const refPath = path.relative(publicDir, full).replace(/\\/g, "/");
      out.push({ absPath: full, refPath, size });
    }
  }
  walk(assetsDir);
  return out;
}

/**
 * Extract markdown image references: `![alt](path)`.
 * Returns the raw path captures (not normalized).
 */
export function extractMarkdownImageRefs(markdown: string): string[] {
  const out: string[] = [];
  const re = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown)) !== null) {
    if (m[1]) out.push(m[1]);
  }
  return out;
}

/**
 * Extract `atlas.images: [...]` from a frontmatter YAML block.
 * Returns the raw path strings (not normalized). Best-effort: a missing or
 * malformed frontmatter block returns an empty array.
 */
export function extractFrontmatterImageRefs(markdown: string): string[] {
  if (!markdown.startsWith("---")) return [];
  const end = markdown.indexOf("\n---", 3);
  if (end === -1) return [];
  const fmBlock = markdown.slice(3, end);
  let doc: unknown;
  try {
    doc = yaml.load(fmBlock);
  } catch {
    return [];
  }
  if (!doc || typeof doc !== "object") return [];
  const atlas = (doc as Record<string, unknown>).atlas;
  if (!atlas || typeof atlas !== "object") return [];
  const images = (atlas as Record<string, unknown>).images;
  if (!Array.isArray(images)) return [];
  return images.filter((v): v is string => typeof v === "string");
}

/**
 * Extract `layers[].src` paths from a parsed world.yaml document.
 * Returns the raw path strings (not normalized).
 */
export function extractWorldYamlLayerSrcs(doc: unknown): string[] {
  const out: string[] = [];
  if (!doc || typeof doc !== "object") return out;
  const maps = (doc as Record<string, unknown>).maps;
  if (!Array.isArray(maps)) return out;
  for (const m of maps) {
    if (!m || typeof m !== "object") continue;
    const layers = (m as Record<string, unknown>).layers;
    if (!Array.isArray(layers)) continue;
    for (const l of layers) {
      if (!l || typeof l !== "object") continue;
      const src = (l as Record<string, unknown>).src;
      if (typeof src === "string") out.push(src);
    }
  }
  return out;
}

/** Recursively walk a directory and collect all .md files plus _atlas/world.yaml. */
function walkContent(contentDir: string): { mdFiles: string[]; yamlFiles: string[] } {
  const mdFiles: string[] = [];
  const yamlFiles: string[] = [];
  if (!fs.existsSync(contentDir)) return { mdFiles, yamlFiles };
  function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full);
      } else if (e.isFile()) {
        if (e.name.endsWith(".md")) {
          mdFiles.push(full);
        } else if (e.name === "world.yaml" && path.basename(dir) === "_atlas") {
          yamlFiles.push(full);
        }
      }
    }
  }
  walk(contentDir);
  return { mdFiles, yamlFiles };
}

/** A v2 `world.yaml` (`schemaVersion: 2`); v1 has none, or `1`. */
function isV2World(doc: unknown): boolean {
  return !!doc && typeof doc === "object" && (doc as Record<string, unknown>).schemaVersion === 2;
}

function isV2WorldDir(atlasDir: string): boolean {
  try {
    return isV2World(yaml.load(fs.readFileSync(path.join(atlasDir, "world.yaml"), "utf8")));
  } catch {
    return false;
  }
}

/**
 * Walk content/ and gather every asset reference along with its source file.
 * Skips external URLs.
 */
export function collectReferences(contentDir: string): AssetReference[] {
  const out: AssetReference[] = [];
  const { mdFiles, yamlFiles } = walkContent(contentDir);
  /** Read once per world, not once per note: a big world.yaml takes a moment. */
  const v2Worlds = new Map<string, boolean>();
  for (const file of mdFiles) {
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
    const raws = [
      ...extractMarkdownImageRefs(text),
      ...extractFrontmatterImageRefs(text),
      ...extractEmbedImageRefs(text),
    ];
    // v2: a note's pictures are in its world's `_atlas/images/` (R-61).
    const world = path.relative(contentDir, file).split(path.sep)[0];
    const atlasDir = path.join(contentDir, world, "_atlas");
    const v2 = v2Worlds.get(atlasDir) ?? isV2WorldDir(atlasDir);
    v2Worlds.set(atlasDir, v2);
    for (const r of raws) {
      const norm = normalizeRefPath(r);
      if (!norm) continue;
      if (!v2) {
        out.push({ refPath: norm, source: rel });
        continue;
      }
      const abs = fileInside(atlasDir, noteImagePath(r));
      out.push({
        refPath: abs ? path.relative(contentDir, abs).split(path.sep).join("/") : norm,
        source: rel,
        sourceFile: abs,
      });
    }
  }
  for (const file of yamlFiles) {
    let doc: unknown;
    try {
      doc = yaml.load(fs.readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    const rel = path.relative(process.cwd(), file).replace(/\\/g, "/");
    const v2 = isV2World(doc);
    const atlasDir = path.dirname(file);
    for (const src of extractWorldYamlLayerSrcs(doc)) {
      const norm = normalizeRefPath(src);
      if (!norm) continue;
      if (!v2) {
        out.push({ refPath: norm, source: rel });
        continue;
      }
      // v2: relative to the world's _atlas/ folder, as the build reads it
      // (`fileInside`): an absolute src or one leaving _atlas/ is broken.
      const abs = fileInside(atlasDir, src.replace(/\\/g, "/"));
      out.push({
        refPath: abs ? path.relative(contentDir, abs).split(path.sep).join("/") : norm,
        source: rel,
        sourceFile: abs,
      });
    }
  }
  return out;
}

const isFile = (p: string) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() === true;

export interface AuditOptions {
  /** Absolute path to the directory of assets to audit. */
  assetsDir: string;
  /** Absolute path to the public/ root (used to relativize asset paths
   *  for comparison with content references). Typically the parent of
   *  `atlas/assets/`. */
  publicDir: string;
  /** Absolute path to the content/ directory. */
  contentDir: string;
  /**
   * A v2 campaign store (the dir holding its `atlas.json`), R-43: its assets
   * are hash-named copies, so one its player JSON names is referenced too.
   * Left out for v1, whose output is unchanged.
   */
  storeDir?: string;
  /** Override soft size threshold (default SIZE_WARN_BYTES). */
  warnBytes?: number;
  /** Override hard size threshold (default SIZE_ERROR_BYTES). */
  errorBytes?: number;
  /** Override soft total-payload threshold (default TOTAL_BUDGET_WARN_BYTES). */
  totalWarnBytes?: number;
  /** Override hard total-payload threshold (default TOTAL_BUDGET_ERROR_BYTES). */
  totalErrorBytes?: number;
  /** The same two for the map pictures (defaults MAP_BUDGET_*_BYTES). */
  mapWarnBytes?: number;
  mapErrorBytes?: number;
}

const filesUnder = (dir: string): string[] =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .flatMap((e) => (e.isFile() ? [path.join(e.parentPath, e.name)] : []));

/** Which map shows each picture of a v2 store, by its path in the store's `atlas.json`. */
function mapsByImage(storeDir: string): Map<string, string> {
  const out = new Map<string, string>();
  try {
    const doc = JSON.parse(fs.readFileSync(path.join(storeDir, "atlas.json"), "utf8")) as {
      maps?: { id: string; layers?: { src?: string }[] }[];
    };
    for (const m of doc.maps ?? []) {
      for (const l of m.layers ?? []) if (l.src) out.set(normalizeRefPath(l.src) ?? l.src, m.id);
    }
  } catch {
    // Only the message loses the map's name.
  }
  return out;
}

function budgetOf(totalBytes: number, warnBytes: number, errorBytes: number): TotalBudgetFinding {
  const severity: TotalBudgetSeverity =
    totalBytes > errorBytes ? "error" : totalBytes > warnBytes ? "warning" : "ok";
  return { severity, totalBytes, warnBytes, errorBytes };
}

/**
 * Run the asset audit. Pure over filesystem reads; emits a structured report
 * but does not log or exit.
 */
export function auditAssets(opts: AuditOptions): AuditReport {
  const warnBytes = opts.warnBytes ?? SIZE_WARN_BYTES;
  const errorBytes = opts.errorBytes ?? SIZE_ERROR_BYTES;
  const totalWarnBytes = opts.totalWarnBytes ?? TOTAL_BUDGET_WARN_BYTES;
  const totalErrorBytes = opts.totalErrorBytes ?? TOTAL_BUDGET_ERROR_BYTES;

  const assets = collectAssets(opts.assetsDir, opts.publicDir);
  const references = collectReferences(opts.contentDir);

  // Build sets for cheap lookups in both directions.
  const assetByRefPath = new Map<string, AssetRecord>();
  for (const a of assets) assetByRefPath.set(a.refPath, a);
  const referencedRefPaths = new Set<string>();
  for (const r of references) if (r.sourceFile === undefined) referencedRefPaths.add(r.refPath);
  const storeRefs = opts.storeDir ? readPlayerImageRefs(opts.storeDir) : null;
  const isUsed = (a: AssetRecord) =>
    referencedRefPaths.has(a.refPath) ||
    (storeRefs !== null && isReferenced(path.relative(opts.storeDir!, a.absPath), storeRefs));

  const oversize: SizeFinding[] = [];
  const shownBy = opts.storeDir ? mapsByImage(opts.storeDir) : null;
  for (const a of assets) {
    const isMap = isMapAsset(a.refPath);
    const hard = isMap ? (opts.errorBytes ?? MAP_SIZE_ERROR_BYTES) : errorBytes;
    const soft = isMap ? (opts.warnBytes ?? MAP_SIZE_WARN_BYTES) : warnBytes;
    if (a.size <= soft && a.size <= hard) continue;
    const over = a.size > hard;
    const map = shownBy?.get(a.refPath);
    oversize.push({
      severity: over ? "error" : "warning",
      refPath: a.refPath,
      size: a.size,
      limit: over ? hard : soft,
      ...(map ? { map } : {}),
    });
  }

  // Not a picture (a sound): only what the private host refuses.
  for (const abs of opts.storeDir ? filesUnder(opts.storeDir) : []) {
    const { size } = fs.statSync(abs);
    if (ASSET_EXTENSIONS.has(path.extname(abs).toLowerCase()) || size <= HOST_FILE_LIMIT_BYTES) {
      continue;
    }
    const refPath = path.relative(opts.publicDir, abs).split(path.sep).join("/");
    oversize.push({ severity: "error", refPath, size, limit: HOST_FILE_LIMIT_BYTES });
  }

  const orphans: OrphanFinding[] = [];
  for (const a of assets) {
    if (!isUsed(a)) {
      orphans.push({ refPath: a.refPath, size: a.size });
    }
  }

  const brokenRefs: BrokenRefFinding[] = [];
  for (const r of references) {
    const missing =
      r.sourceFile === undefined
        ? !assetByRefPath.has(r.refPath)
        : r.sourceFile === null || !isFile(r.sourceFile);
    if (missing) {
      brokenRefs.push({ refPath: r.refPath, source: r.source });
    }
  }

  const totalBytes = assets.reduce((acc, a) => acc + a.size, 0);
  const mapBytes = assets.reduce((acc, a) => acc + (isMapAsset(a.refPath) ? a.size : 0), 0);

  return {
    assets,
    references,
    oversize,
    orphans,
    brokenRefs,
    totalBudget: budgetOf(totalBytes - mapBytes, totalWarnBytes, totalErrorBytes),
    mapBudget: budgetOf(
      mapBytes,
      opts.mapWarnBytes ?? MAP_BUDGET_WARN_BYTES,
      opts.mapErrorBytes ?? MAP_BUDGET_ERROR_BYTES,
    ),
    totals: {
      assetCount: assets.length,
      totalBytes,
      oversizeCount: oversize.length,
      orphanCount: orphans.length,
      brokenRefCount: brokenRefs.length,
    },
  };
}

interface CliFlags {
  assetsDir?: string;
  contentDir?: string;
  configPath?: string;
  strict: boolean;
  totalWarnBytes?: number;
  totalErrorBytes?: number;
  /** Captures parse errors so main() can short-circuit with exit 1. */
  parseError?: string;
}

function parseFlags(argv: string[]): CliFlags {
  const flags: CliFlags = { strict: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--strict") flags.strict = true;
    else if (a === "--assets-dir") flags.assetsDir = argv[++i];
    else if (a.startsWith("--assets-dir=")) flags.assetsDir = a.slice("--assets-dir=".length);
    else if (a === "--content-dir") flags.contentDir = argv[++i];
    else if (a.startsWith("--content-dir=")) flags.contentDir = a.slice("--content-dir=".length);
    else if (a === "--config") flags.configPath = argv[++i];
    else if (a.startsWith("--config=")) flags.configPath = a.slice("--config=".length);
    else if (a === "--total-warn-bytes") flags.totalWarnBytes = Number(argv[++i]);
    else if (a.startsWith("--total-warn-bytes="))
      flags.totalWarnBytes = Number(a.slice("--total-warn-bytes=".length));
    else if (a === "--total-error-bytes") flags.totalErrorBytes = Number(argv[++i]);
    else if (a.startsWith("--total-error-bytes="))
      flags.totalErrorBytes = Number(a.slice("--total-error-bytes=".length));
    else {
      flags.parseError = `unknown argument: ${a}`;
    }
  }
  return flags;
}

function loadConfig(configPath: string): Config {
  return JSON.parse(fs.readFileSync(configPath, "utf8")) as Config;
}

export interface RunOpts {
  assetsDir: string;
  publicDir: string;
  contentDir: string;
  /** v2 campaign store (R-43); see `AuditOptions.storeDir`. */
  storeDir?: string;
  strict?: boolean;
  totalWarnBytes?: number;
  totalErrorBytes?: number;
}

export function run(opts: RunOpts): number {
  if (!fs.existsSync(opts.assetsDir)) {
    console.log(`atlas:audit-assets: assets dir "${opts.assetsDir}" does not exist, skipping`);
    return 0;
  }
  if (!fs.existsSync(opts.contentDir)) {
    console.log(`atlas:audit-assets: content dir "${opts.contentDir}" does not exist, skipping`);
    return 0;
  }

  const report = auditAssets({
    assetsDir: opts.assetsDir,
    publicDir: opts.publicDir,
    contentDir: opts.contentDir,
    storeDir: opts.storeDir,
    totalWarnBytes: opts.totalWarnBytes,
    totalErrorBytes: opts.totalErrorBytes,
  });

  const totalsMb = (report.totals.totalBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `atlas:audit-assets: scanned ${report.totals.assetCount} asset(s) (${totalsMb} MB total), ` +
      `${report.references.length} reference(s) in content`,
  );

  // Size findings: errors first, then warnings.
  const sizeErrors = report.oversize.filter((f) => f.severity === "error");
  const sizeWarns = report.oversize.filter((f) => f.severity === "warning");
  const sizeText = (f: SizeFinding) =>
    `${f.refPath} :: ${formatBytes(f.size)} > ${formatBytes(f.limit)}` +
    (f.map ? ` :: map "${f.map}"` : "");
  for (const f of sizeErrors) console.error(`  OVERSIZE (error)   ${sizeText(f)}`);
  for (const f of sizeWarns) console.log(`  OVERSIZE (warn)    ${sizeText(f)}`);

  // Orphans: warn-only.
  for (const o of report.orphans) {
    console.log(`  ORPHAN             ${o.refPath} :: ${formatBytes(o.size)}`);
  }

  // Broken refs: info line only — build-atlas.ts is the authority and will
  // already fail strict-player builds on missing assets.
  for (const b of report.brokenRefs) {
    console.log(
      `  BROKEN REF (info)  ${b.refPath} :: referenced by ${b.source} (build-atlas reports this as an error)`,
    );
  }

  // Total payload budget: warns near the soft cap, fails past the hard cap.
  const budgets = [report.totalBudget, report.mapBudget];
  for (const budget of budgets) {
    const line =
      `  BUDGET             ${formatBytes(budget.totalBytes)} ` +
      `${budget === report.mapBudget ? "of map pictures" : "total"} ` +
      `(warn > ${formatBytes(budget.warnBytes)}, fail > ${formatBytes(budget.errorBytes)})`;
    if (budget.severity === "error") console.error(`${line} :: FAIL`);
    else console.log(`${line} :: ${budget.severity === "warning" ? "WARN" : "PASS"}`);
  }

  console.log(
    `atlas:audit-assets: ${report.totals.assetCount} assets, ${totalsMb} MB total, ` +
      `${report.totals.oversizeCount} oversized, ${report.totals.orphanCount} orphan` +
      (report.totals.brokenRefCount > 0 ? `, ${report.totals.brokenRefCount} broken ref(s)` : ""),
  );

  if (sizeErrors.length > 0 || budgets.some((b) => b.severity === "error")) return 13;
  if (
    opts.strict &&
    (sizeWarns.length > 0 ||
      report.orphans.length > 0 ||
      report.brokenRefs.length > 0 ||
      budgets.some((b) => b.severity === "warning"))
  ) {
    console.error("atlas:audit-assets: --strict failed because warnings/info findings are present");
    return 13;
  }
  console.log("atlas:audit-assets: clean");
  return 0;
}

/** The script as a function: its arguments in, its exit code out. */
export function main(argv: string[]): number {
  const flags = parseFlags(argv);
  if (flags.parseError) {
    console.error(`atlas:audit-assets: ${flags.parseError}`);
    console.error(
      "Usage: tsx scripts/atlas/audit-assets.ts [--assets-dir <path>] [--content-dir <path>] " +
        "[--config <atlas.config.json>] [--strict] [--total-warn-bytes <n>] [--total-error-bytes <n>]",
    );
    return 1;
  }

  const cwd = process.cwd();
  const configPath = path.resolve(cwd, flags.configPath ?? "atlas.config.json");

  let contentDir: string;
  if (flags.contentDir) {
    contentDir = path.resolve(cwd, flags.contentDir);
  } else {
    if (!fs.existsSync(configPath)) {
      console.error(
        `atlas:audit-assets: config "${configPath}" does not exist (use --content-dir to override)`,
      );
      return 1;
    }
    let cfg: Config;
    try {
      cfg = loadConfig(configPath);
    } catch (e) {
      console.error(
        `atlas:audit-assets: failed to parse config "${configPath}": ${(e as Error).message}`,
      );
      return 1;
    }
    contentDir = path.resolve(path.dirname(configPath), cfg.contentRoot);
  }

  const assetsDir = flags.assetsDir
    ? path.resolve(cwd, flags.assetsDir)
    : path.resolve(cwd, "public/atlas/assets");
  const publicDir = flags.assetsDir ? path.dirname(assetsDir) : path.resolve(cwd, "public");

  return run({
    assetsDir,
    publicDir,
    contentDir,
    strict: flags.strict,
    totalWarnBytes: flags.totalWarnBytes,
    totalErrorBytes: flags.totalErrorBytes,
  });
}

// Run only when invoked as a script (not when imported by tests).
const invokedAsScript = (() => {
  const arg1 = process.argv[1] ?? "";
  return arg1.endsWith("audit-assets.ts") || arg1.endsWith("audit-assets.js");
})();
if (invokedAsScript) {
  process.exit(main(process.argv.slice(2)));
}
