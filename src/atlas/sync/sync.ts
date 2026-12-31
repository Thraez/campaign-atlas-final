/**
 * Sync from Obsidian as one module: `planSync` reads the vault and decides
 * what each note would do (Staging's rows), `commitSync` writes the rows the
 * DM kept. Both talk to the world only through a `VaultPort` (`./vaultPort.ts`),
 * so the editor, the tests and `npm run atlas:sync` run the same steps.
 *
 * planSync, in order:
 *   1. refuses without the DM build (`DmBuildRequiredError`);
 *      the `SyncWorld` holds only the target world's entities and sync map
 *      (`syncWorldFromProject`, R-14);
 *   2. scans the vault (`VaultScanError` from the port);
 *   3. classifies each note against the sync map: a note with no entry at its
 *      path whose bytes match an entry elsewhere has moved, so it counts as
 *      unchanged and, unless `dryRun`, its entry is re-keyed and saved (a copy,
 *      whose original is still in the vault, moves nothing, and is a new note
 *      when its filename gives it another title). A moved note that takes its
 *      title from its filename has a new title, so it counts as changed; one
 *      that keeps its id is followed even when its text changed too;
 *   4. builds Staging rows (`stagingState.ts`), with the sync map for identity;
 *   5. holds a changed update for review when the atlas copy differs from what
 *      the last sync wrote (the DM edited it in the editor), and on schema v2
 *      an update of a note that was written in the atlas;
 *   6. lists the synced notes that are gone from the vault (`gone`). Nothing
 *      here removes them.
 * A dry run reads only.
 *
 * commitSync, in order:
 *   1. builds the file changes, refuses any outside `content/<world>/`
 *      (`ImportCommitError`), and checks every create target is still free,
 *      so a commit the save will refuse copies no image (`ConflictError`),
 *      and that the sync map can be saved (`SyncMapNotWritableError`, R-49);
 *   2. copies embedded images and rewrites the embeds (a refused one is
 *      dropped and counted in `skippedImages`; a `HostingPublicError` from the
 *      port stops the commit, R-01);
 *   3. writes the files, marked `origin: "sync"` when they came from a vault;
 *   4. records every written vault note in the world's sync map, whether or not the
 *      rebuild worked, and stamps the sync time.
 * Errors: `ImportCommitError` (nothing to commit, unreadable atlas file),
 * `ConflictError`, and whatever the port's write throws (`SaveBusyError`).
 */
import type { AtlasProject, EntityVisibility, ImportFolderConfig } from "../content/schema";
import { buildImportChanges, ImportCommitError } from "../import/buildImportChanges";
import { makeIgnore } from "../import/ignoreRules";
import { rewriteEmbeds } from "../import/resolveVaultImage";
import {
  buildStagingRows,
  isHeldForOtherWorld,
  otherWorldMessage,
  type RawImportFile,
  type StagingContext,
  type StagingRow,
} from "../import/stagingState";
import {
  classifyVaultNote,
  findPathByApprovedHash,
  hasLocalEdits,
  moveSyncEntry,
  recordSync,
  type SyncMap,
} from "../import/syncMap";
import { withVaultRecord } from "../import/vaultRecord";
import type { FolderRule } from "../import/vaultFolders";
import { hasVaultSourceMarker } from "../import/vaultSourceMarker";
import { stripDmBlocks } from "../content/dmMarkup";
import { cleanV2Note } from "../import/v2Note";
import { readNote } from "../content/readNote";
import { ConflictError, hashContent } from "../save/localFsSave";
import { isWritableSourcePath } from "../save/sourcePathAllowlist";
import { isAttachment } from "../content/attachment";
import { looseNameKey } from "../content/looseNameKey";
import { isPlayerVisible, isValidVisibility } from "../content/visibility";
import type { LeftOutPicture } from "./importLine";
import type { SyncSource, VaultPort } from "./vaultPort";

/** The atlas side a sync works against, taken from the DM build. */
/** What a link can call a note: its title, or its file's name. */
export interface NoteName {
  title: string;
  /** Its file in the vault, with or without folders. */
  file?: string;
}

export interface SyncWorld {
  worldId: string;
  importConfig: ImportFolderConfig;
  /** Entity id → its content path: this world's entities only (R-14). */
  existingById: ReadonlyMap<string, string>;
  entityMeta?: StagingContext["entityMeta"];
  /**
   * Entity id → world, for ids other worlds already hold. Note ids are global
   * across worlds, so a new note with one of them is held, never created (R-14).
   */
  idsInOtherWorlds?: ReadonlyMap<string, string>;
  /**
   * Entities with a source file in the whole DM build, every world's. Zero
   * means no DM build is loaded (or it has no notes), so a world with nothing
   * in it yet can still be synced into while other worlds have notes. When
   * absent, `planSync` falls back to `existingById.size`, the target world's
   * own count.
   */
  dmBuildSize?: number;
  /**
   * Set for schema v2 content (R-65): a note may carry no pin (pins live in
   * `world.yaml`), its pictures sit in its world's `_atlas/images/`, and a note
   * written in the atlas is never replaced without asking. `folders` are the
   * world's own note folders, which may be written beside the import ones.
   */
  v2?: {
    /** Who gets the notes of each vault folder, as the world has it saved (R-118). */
    folderRule: FolderRule;
    /** Whether a note has settings of its own in world.yaml. */
    hasSettings: (id: string) => boolean;
    hasPicture: (file: string) => boolean;
    folders: readonly string[];
    /** Takes the names of DM-only vault notes out of a text that is written (R-81). */
    takeOut?: (text: string) => string;
    /** Notes in the vault and the atlas, beside those being written (R-106). */
    otherNotes?: readonly NoteName[];
  };
}

/** A synced note that isn't in the vault any more. */
export interface GoneNote {
  vaultRelPath: string;
  id: string;
  /** Its atlas file. */
  path: string;
}

/** What a plan would do in one top-level vault folder. */
export interface FolderCounts {
  /** Top-level vault folder, or "(vault root)" for notes at the top. */
  folder: string;
  /** New entities. */
  create: number;
  /** Notes that would rewrite an existing entity. */
  update: number;
  /** Notes the sync map says are as last synced. */
  unchanged: number;
  /** Notes Staging won't tick by default: held for review, or a path collision. */
  held: number;
  /** Notes that can't be synced: unreadable frontmatter or a target outside the import folders. */
  skipped: number;
}

export interface SyncPlan {
  /** Null for rows that didn't come from a vault (dropped or pasted files). */
  source: SyncSource | null;
  rows: StagingRow[];
  counts: FolderCounts[];
  /** Sync-map entries whose note has moved: old path, new path. */
  moves: [from: string, to: string][];
  /** The new paths of those where several notes had one text, so which was which is a guess. */
  guessed: ReadonlySet<string>;
  gone: GoneNote[];
}

export interface SyncCommitResult {
  saved: number;
  rebuilt?: boolean;
  rebuildError?: string;
  /** Embedded images refused (outside the picked folders, missing, too large...). */
  skippedImages: number;
  /** Those, by note. */
  leftOut: LeftOutPicture[];
}

/** Thrown when the DM atlas has not been built: Sync needs every entity to tell update from create. */
export class DmBuildRequiredError extends Error {
  constructor() {
    super("Rebuild in DM mode first — Sync needs the full DM atlas loaded.");
    this.name = "DmBuildRequiredError";
  }
}

export function assertDmBuildLoaded(existingById: ReadonlyMap<string, string>): void {
  if (existingById.size === 0) throw new DmBuildRequiredError();
}

/**
 * Thrown when a sync wrote its notes but then couldn't record them in the sync
 * map (for example, the DM rebuild failed and the map route found no build).
 * The notes are on disk; the next sync after fixing the build records them.
 */
export class SyncMapNotSavedError extends Error {
  readonly saved: number;
  /** Why the map save failed (the cause's message). */
  readonly reason: string;
  /** The DM rebuild's stderr when it failed too; can quote note text. */
  readonly rebuildError?: string;
  constructor(saved: number, cause: unknown, rebuildError?: string) {
    const why = cause instanceof Error ? cause.message : String(cause);
    super(
      `${saved} note(s) were saved, but the sync map wasn't (${why}).` +
        (rebuildError ? ` The DM rebuild failed: ${rebuildError}.` : "") +
        " Fix the DM build (npm run atlas:build) and sync again.",
    );
    this.name = "SyncMapNotSavedError";
    this.saved = saved;
    this.reason = why;
    this.rebuildError = rebuildError;
  }
}

/** Thrown before anything is written: the sync map couldn't be saved afterwards (R-49 item 3). */
export class SyncMapNotWritableError extends Error {
  constructor(cause: unknown) {
    super(
      `Nothing was saved: the sync map can't be written (${cause instanceof Error ? cause.message : String(cause)}).`,
    );
    this.name = "SyncMapNotWritableError";
  }
}

/** Thrown when a sync names no world, or one the DM build doesn't have (R-14). */
export class SyncWorldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncWorldError";
  }
}

/**
 * One world's entities in a DM build: id → source path, and the meta Staging
 * reads. An entity of another world is left out, so a vault note can never
 * match, update or overwrite it (R-14); its id goes into `idsInOtherWorlds`
 * instead, because note ids are global across worlds (the build refuses a
 * duplicate) and a new note with that id must be held, not created. An
 * entity with no `world` counts only when the build has a single world (an
 * older build).
 */
export function worldEntities(
  project: Pick<AtlasProject, "worlds" | "entities">,
  worldId: string,
): {
  existingById: Map<string, string>;
  entityMeta: NonNullable<SyncWorld["entityMeta"]>;
  idsInOtherWorlds: Map<string, string>;
} {
  const oneWorld = project.worlds.length === 1 && project.worlds.some((w) => w.id === worldId);
  const existingById = new Map<string, string>();
  const entityMeta = new Map<
    string,
    { visibility: EntityVisibility; type: string; sourcePath: string }
  >();
  const idsInOtherWorlds = new Map<string, string>();
  for (const e of project.entities) {
    if (!e.id || !e.sourcePath) continue;
    if (e.world !== undefined && e.world !== "" ? e.world !== worldId : !oneWorld) {
      if (!idsInOtherWorlds.has(e.id)) idsInOtherWorlds.set(e.id, e.world || "(no world)");
      continue;
    }
    existingById.set(e.id, e.sourcePath);
    entityMeta.set(e.id, { visibility: e.visibility, type: e.type, sourcePath: e.sourcePath });
  }
  // An id this world holds updates here; it is only "elsewhere" when it isn't.
  for (const id of existingById.keys()) idsInOtherWorlds.delete(id);
  return { existingById, entityMeta, idsInOtherWorlds };
}

/**
 * The sync world from a DM build: the target world's entities with a source
 * file (`worldEntities`) and its import folders. With more than one world the
 * caller must name one; with exactly one, it is the default.
 */
export function syncWorldFromProject(project: AtlasProject, worldId?: string): SyncWorld {
  const ids = project.worlds.map((x) => x.id);
  // With exactly one world, naming it is optional.
  const target = worldId || (ids.length === 1 ? ids[0] : undefined);
  let w: AtlasProject["worlds"][number] | undefined;
  if (target) {
    w = project.worlds.find((x) => x.id === target);
    if (!w) {
      throw new SyncWorldError(
        `No world "${target}" in the DM build. Worlds: ${ids.join(", ") || "(none)"}.`,
      );
    }
  } else if (ids.length === 0) {
    throw new SyncWorldError("The DM build has no world.");
  } else {
    throw new SyncWorldError(
      `The DM build has ${ids.length} worlds; name the one to sync into. Worlds: ${ids.join(", ")}.`,
    );
  }
  return {
    worldId: w.id,
    importConfig: w.importFolders ?? { folders: {}, defaultFolder: "imports" },
    ...worldEntities(project, w.id),
    dmBuildSize: project.entities.filter((e) => e.id && e.sourcePath).length,
  };
}

/** Staging's context for a world; pass the sync map for a vault sync. */
export function stagingContext(world: SyncWorld, syncMap?: SyncMap): StagingContext {
  return {
    worldId: world.worldId,
    importConfig: world.importConfig,
    allowedFolders: new Set([
      ...Object.values(world.importConfig.folders),
      world.importConfig.defaultFolder,
      ...(world.v2?.folders ?? []),
    ]),
    existingById: world.existingById,
    existingPaths: new Set(world.existingById.values()),
    typeFromVaultFolder: world.v2 !== undefined,
    folderRule: world.v2?.folderRule,
    hasSettings: world.v2?.hasSettings,
    entityMeta: world.entityMeta,
    idsInOtherWorlds: world.idsInOtherWorlds,
    syncMap,
  };
}

export async function planSync(
  port: VaultPort,
  world: SyncWorld,
  source: SyncSource,
  /** `recheck`: ids of notes that count as changed though their text is as it was (R-81). */
  opts: { dryRun?: boolean; recheck?: ReadonlySet<string> } = {},
): Promise<SyncPlan> {
  if ((world.dmBuildSize ?? world.existingById.size) === 0) throw new DmBuildRequiredError();
  const files = await port.scanVault(source);
  let syncMap = await port.loadSyncMap(world.worldId);

  // A sync-map path this scan could have seen. An entry outside it isn't
  // "gone from the vault", only unscanned, so nothing may move away from it.
  const ignored = makeIgnore(source.ignoreGlobs);
  const scanned = (p: string) =>
    !ignored(p) &&
    !source.skips?.(p) &&
    (source.candidateFolders.length === 0 ||
      source.candidateFolders.some((f) => p === f || p.startsWith(`${f}/`)));
  const left = (p: string) => !Object.hasOwn(files, p) && scanned(p);
  // Out of the vault for sure, though the scan wouldn't have seen it.
  const goneUnseen = (p: string) => !Object.hasOwn(files, p) && source.isThere?.(p) === false;
  const moves: [from: string, to: string][] = [];
  const inputs: (RawImportFile & { vaultRelPath: string; vaultHash: string })[] = [];
  for (const [relPath, raw] of Object.entries(files)) {
    const vaultHash = await hashContent(raw);
    const vaultState = classifyVaultNote(syncMap, relPath, vaultHash);
    const filename = relPath.split("/").pop() ?? relPath;
    inputs.push({ filename, raw, vaultRelPath: relPath, vaultState, vaultHash });
  }
  // Which note each new path was. The ones that kept their filename choose first.
  const free = (p: string) => (left(p) || goneUnseen(p)) && !moves.some(([from]) => from === p);
  let fresh = inputs.filter((i) => i.vaultState === "new");
  const follow = (ok: (from: string, to: string) => boolean) => {
    fresh = fresh.filter((i) => {
      const to = i.vaultRelPath;
      const from = findPathByApprovedHash(syncMap, i.vaultHash, (p) => free(p) && ok(p, to));
      if (from === undefined) return true;
      moves.push([from, to]);
      i.vaultState = titleFollowsFilename(i.raw, from, to) ? "changed" : "unchanged";
      return false;
    });
  };
  follow((from, to) => nameOf(from) === nameOf(to));
  // Several left with one text: which was which is a guess, so the DM looks.
  const guessed = new Set(
    fresh.flatMap(({ vaultHash, vaultRelPath }) => {
      const was = Object.keys(syncMap).filter(
        (p) => syncMap[p].approvedHash === vaultHash && free(p),
      );
      const now = fresh.filter((i) => i.vaultHash === vaultHash);
      return was.length > 1 || now.length > 1 ? [vaultRelPath] : [];
    }),
  );
  follow(() => true);
  for (const i of fresh) {
    const to = i.vaultRelPath;
    if (findPathByApprovedHash(syncMap, i.vaultHash, (p) => !titleFollowsFilename(i.raw, p, to))) {
      i.vaultState = "unchanged"; // A copy of a note that is still there.
      continue;
    }
    const was = pathOfSameId(syncMap, i.raw, to, free);
    if (was !== undefined) {
      moves.push([was, to]);
      i.vaultState = "changed";
    }
  }
  const cameFrom = new Map(moves.map(([from, to]) => [to, from]));
  // The same text may still show a picture that was redrawn.
  const redrawn = new Set<string>();
  for (const i of inputs) {
    const to = i.vaultRelPath;
    const entry = syncMap[cameFrom.get(to) ?? to];
    if (entry?.approvedHash !== i.vaultHash) continue;
    if (await pictureChanged(port, source, to, i.raw, entry.pictures)) {
      redrawn.add(to);
      i.vaultState = "changed";
    }
    if (opts.recheck?.has(entry.id)) i.vaultState = "changed";
  }
  // Moves that change nothing else: these are recorded right away.
  const stayed = new Set(
    inputs.flatMap((i) => (i.vaultState === "unchanged" ? [i.vaultRelPath] : [])),
  );
  const plainMoves = moves.filter(([, to]) => stayed.has(to));
  if (plainMoves.length > 0 && !opts.dryRun) {
    let recorded = syncMap;
    for (const [from, to] of plainMoves) recorded = moveSyncEntry(recorded, from, to);
    await port.saveSyncMap(world.worldId, recorded);
  }
  for (const [from, to] of moves) syncMap = moveSyncEntry(syncMap, from, to);

  const staged = buildStagingRows(inputs, stagingContext(world, syncMap));
  const rows: StagingRow[] = [];
  for (const row of staged) {
    const other = source.isThere && noteItReplaces(syncMap, files, row);
    const held = other
      ? await holdOtherNote(port, syncMap, row, other)
      : await holdWrittenHere(port, world, await holdLocalEdits(port, syncMap, row));
    const renamedFrom = cameFrom.get(row.vaultRelPath ?? "");
    const needsReview =
      renamedFrom !== undefined && row.vaultState === "changed" && guessed.has(row.vaultRelPath!)
        ? (held.needsReview ?? { reason: "rename-link" as const })
        : undefined;
    rows.push({
      ...held,
      ...(renamedFrom === undefined ? {} : { renamedFrom }),
      ...(needsReview ? { needsReview, included: false } : {}),
      ...(redrawn.has(row.vaultRelPath ?? "") ? { pictureChanged: true } : {}),
      hadPictures: await hadPictures(port, world, row),
    });
  }

  const inVault = new Set(rows.map((r) => r.resolvedId));
  const gone = Object.entries(syncMap).flatMap(([vaultRelPath, { id }]): GoneNote[] => {
    const path = world.existingById.get(id);
    return path !== undefined && left(vaultRelPath) && !inVault.has(id)
      ? [{ vaultRelPath, id, path }]
      : [];
  });
  return { source, rows, counts: countByFolder(rows), moves, guessed, gone };
}

/** See `StagingRow.hadPictures`. */
async function hadPictures(
  port: VaultPort,
  world: SyncWorld,
  row: StagingRow,
): Promise<string[] | undefined> {
  const was = world.entityMeta?.get(row.resolvedId)?.visibility;
  const at = world.existingById.get(row.resolvedId);
  if (!world.v2 || was === undefined || at === undefined) return undefined;
  if (imageEmbeds(row.rawContent).length === 0) return undefined;
  const text = await port.readAtlasFile(at);
  if (text === null) return undefined;
  const { body } = readNote(text, at);
  if (!mayReachPlayers(world.v2, row)) return imageEmbeds(body);
  // With settings of its own nobody knows here which players have it.
  if (!isPlayerVisible(was) || world.v2.hasSettings(row.resolvedId)) return undefined;
  const open = stripDmBlocks(body);
  return open.unbalanced ? undefined : imageEmbeds(open.text);
}

/** Players may get the note as this row writes it; one with settings of its own may show to some. */
export const mayReachPlayers = (
  v2: SyncWorld["v2"],
  row: Pick<StagingRow, "resolvedId" | "resolvedVisibility">,
): boolean =>
  isPlayerVisible(row.resolvedVisibility as EntityVisibility) ||
  v2?.hasSettings(row.resolvedId) === true;

/** The pictures a note embeds, as written there. */
export const imageEmbeds = (raw: string) =>
  [...raw.matchAll(/!\[\[([^\]]+)\]\]/g)].map((m) => m[1].split("|")[0].trim());

/** A link's target or a file's path as a bare name: `03_Entities/Mr.Vane.md#Past` is `mr.vane`. */
const bareName = (target: string) =>
  looseNameKey(target.split("#")[0].split("/").pop()!.trim().replace(/\.md$/i, ""));

/**
 * `![[Low Quay#Harbour]]` as `[[Low Quay#Harbour]]`. An embed of a file stays as it is, to be copied
 * or taken out: a link would show players the file's name. What ends like a file is one, unless a
 * note has that name ("Mr.Vane"). A drawing (`.excalidraw`, kept as a note) always is.
 */
const noteEmbedsAsLinks = (raw: string, notes: ReadonlySet<string>) =>
  raw.replace(/!(\[\[([^\]]+)\]\])/g, (whole, link: string, inner: string) => {
    const target = inner.split("|")[0].replace(/\\$/, "");
    const name = bareName(target);
    const endsLikeFile =
      /\.[^.\s/]+$/.test(target.split("#")[0].trim().replace(/\.md$/i, "")) && !notes.has(name);
    const file = isAttachment(target) || name.endsWith(".excalidraw") || endsLikeFile;
    return file ? whole : link;
  });

/** Why a picture stays out, from what the port said; it finds only pictures. */
function whyLeft(picture: string, reason = "not-found"): LeftOutPicture["why"] {
  if (reason === "too-large" || reason === "unreadable") return reason;
  if (reason === "outside-candidates") return "folder";
  if (reason === "several" || reason === "unsure") return reason;
  if (reason === "unsupported" || !/\.(png|jpe?g|webp)$/i.test(picture)) return "kind";
  return reason === "write-failed" ? "unreadable" : "missing";
}

/** Each embedded picture Sync can read, with the hash of what the vault has now. */
async function pictureHashes(
  port: VaultPort,
  { vaultRoot, candidateFolders }: SyncSource,
  noteRelPath: string,
  raw: string,
  had?: readonly string[],
): Promise<Record<string, string>> {
  const out: [string, string][] = [];
  for (const rawSrc of port.hashVaultImage ? new Set(imageEmbeds(raw)) : []) {
    const hash = await port.hashVaultImage!({
      vaultRoot,
      candidateFolders,
      noteRelPath,
      rawSrc,
      had,
    });
    if (hash !== null) out.push([rawSrc, hash]);
  }
  return Object.fromEntries(out);
}

/** A picture is redrawn, or is there now and wasn't. One that is gone changes nothing here. */
async function pictureChanged(
  port: VaultPort,
  source: SyncSource,
  relPath: string,
  raw: string,
  synced: Record<string, string> = {},
): Promise<boolean> {
  const now = await pictureHashes(port, source, relPath, raw);
  return Object.entries(now).some(([src, hash]) => synced[src] !== hash);
}

const nameOf = (p: string) => p.split("/").pop();

/** The note has no title of its own, and its new filename gives it another one. */
function titleFollowsFilename(raw: string, from: string, to: string): boolean {
  if (nameOf(from) === nameOf(to)) return false;
  const { data } = readNote(raw, to);
  return !(typeof data.title === "string" && data.title.trim());
}

/** The one path that left the vault and was last synced as the id this note has. */
function pathOfSameId(
  syncMap: SyncMap,
  raw: string,
  relPath: string,
  left: (path: string) => boolean,
): string | undefined {
  const note = readNote(raw, relPath);
  const paths = Object.keys(syncMap).filter((p) => syncMap[p].id === note.id && left(p));
  return paths.length === 1 ? paths[0] : undefined;
}

/**
 * Schema v2: a note that never came from the vault belongs to the atlas, so a
 * vault note (or a pasted one) with its id doesn't replace it unasked.
 */
async function holdWrittenHere(
  port: VaultPort,
  world: SyncWorld,
  row: StagingRow,
): Promise<StagingRow> {
  if (!world.v2 || row.rowKind !== "update" || row.baseType !== undefined) return row;
  if (row.vaultRelPath !== undefined) {
    const text = await port.readAtlasFile(row.targetPath);
    if (text !== null && hasVaultSourceMarker(readNote(text, row.targetPath).atlas)) return row;
  }
  return {
    ...row,
    localEdits: true,
    needsReview: row.needsReview ?? { reason: "written-here" },
    staysHidden: undefined,
    included: false,
  };
}

/** Dropped or pasted notes as rows (no vault): Staging's rules plus the v2 one above. */
export async function planFiles(
  port: VaultPort,
  world: SyncWorld,
  inputs: RawImportFile[],
): Promise<StagingRow[]> {
  const rows: StagingRow[] = [];
  for (const row of buildStagingRows(inputs, stagingContext(world))) {
    rows.push(await holdWrittenHere(port, world, row));
  }
  return rows;
}

/** The path the atlas's note was last synced from, when that is another note than this row's. */
function noteItReplaces(
  syncMap: SyncMap,
  files: Readonly<Record<string, string>>,
  row: StagingRow,
): string | undefined {
  const mine = row.vaultRelPath!;
  if (row.rowKind !== "update" || syncMap[mine]?.id === row.resolvedId) return undefined;
  // Two notes the scan did read are held as `same-id` already.
  return Object.keys(syncMap).find(
    (p) => p !== mine && syncMap[p].id === row.resolvedId && !Object.hasOwn(files, p),
  );
}

/**
 * Another note with the atlas note's name never replaces it by itself. A reason about who sees it
 * stays: it decides the visibility that is written.
 */
async function holdOtherNote(
  port: VaultPort,
  syncMap: SyncMap,
  row: StagingRow,
  other: string,
): Promise<StagingRow> {
  const now = await port.readAtlasFile(row.targetPath).catch(() => null);
  const edited = now === null || hasLocalEdits(syncMap, other, await hashContent(now));
  return {
    ...row,
    takesPlaceOf: other,
    needsReview: row.needsReview ?? { reason: "same-id" },
    ...(edited && { localEdits: true }),
    staysHidden: undefined,
    included: false,
  };
}

/**
 * A changed update would overwrite the atlas copy: if the DM edited it since
 * the last sync, hold it. A row held already keeps its reason: a secrecy one
 * decides the visibility that is written, so losing it would show players a
 * note its vault keeps from them.
 */
async function holdLocalEdits(
  port: VaultPort,
  syncMap: SyncMap,
  row: StagingRow,
): Promise<StagingRow> {
  // A note that was only moved to a DM folder is written too, over what was edited here.
  const written =
    row.vaultState === "changed" ||
    row.needsReview?.reason === "vault-more-secret" ||
    row.follows === true;
  if (row.rowKind !== "update" || !written || !row.vaultRelPath) return row;
  let diskRaw: string | null;
  try {
    diskRaw = await port.readAtlasFile(row.targetPath);
  } catch {
    // Can't verify: don't block the DM on a read failure, but show players nothing by it.
    if (!row.follows) return row;
    const { follows: _, ...held } = row;
    return { ...held, needsReview: { reason: "secrecy-increase" }, included: false };
  }
  if (diskRaw === null) return row;
  if (!hasLocalEdits(syncMap, row.vaultRelPath, await hashContent(diskRaw))) return row;
  // Edited here, so who sees it may have been chosen too: the folder doesn't show it by itself.
  const needsReview = row.follows
    ? { reason: "secrecy-increase" as const }
    : (row.needsReview ?? { reason: "local-edits" as const });
  const vaultWins =
    needsReview.reason === "secrecy-increase" || needsReview.reason === "vault-more-secret";
  return {
    ...row,
    follows: undefined,
    gave: vaultWins ? row.gave : undefined,
    localEdits: true,
    needsReview,
    included: false,
  };
}

export function countByFolder(rows: readonly StagingRow[]): FolderCounts[] {
  const byFolder = new Map<string, FolderCounts>();
  for (const row of rows) {
    const rel = row.vaultRelPath ?? row.filename;
    const folder = rel.includes("/") ? rel.split("/")[0] : "(vault root)";
    let c = byFolder.get(folder);
    if (!c) {
      c = { folder, create: 0, update: 0, unchanged: 0, held: 0, skipped: 0 };
      byFolder.set(folder, c);
    }
    if (row.parseError !== undefined || !row.pathAllowed) c.skipped += 1;
    else if (row.vaultState === "unchanged") c.unchanged += 1;
    else if (row.needsReview || row.rowKind === "path-collision") c.held += 1;
    else if (row.rowKind === "update") c.update += 1;
    else c.create += 1;
  }
  return [...byFolder.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

export interface UnattendedRefusal {
  /** "lowers-secrecy": writing it would show players an entity the atlas keeps from them. */
  kind: "lowers-secrecy" | "held";
  reason: string;
}

/**
 * Why a row must not be written without a person looking at it, or null:
 * held rows (review flags, path collisions), and any update whose written
 * visibility would show players an entity the atlas keeps from them.
 */
export function unattendedRefusal(row: StagingRow, world: SyncWorld): UnattendedRefusal | null {
  const atlasVis = world.entityMeta?.get(row.resolvedId)?.visibility;
  if (
    row.rowKind === "update" &&
    atlasVis !== undefined &&
    !isPlayerVisible(atlasVis) &&
    isValidVisibility(row.resolvedVisibility) &&
    isPlayerVisible(row.resolvedVisibility)
  ) {
    return { kind: "lowers-secrecy", reason: `would show players a ${atlasVis} entity` };
  }
  if (isHeldForOtherWorld(row)) {
    return { kind: "held", reason: `held for review (${otherWorldMessage(row)})` };
  }
  if (row.needsReview)
    return { kind: "held", reason: `held for review (${row.needsReview.reason})` };
  if (row.rowKind === "path-collision") return { kind: "held", reason: "path collision" };
  return null;
}

/** An existing atlas file's text through the port; a missing or non-content path throws. */
export function existingFileReader(port: VaultPort): (path: string) => Promise<string> {
  return async (path) => {
    if (!isWritableSourcePath(path)) {
      throw new ImportCommitError(`Path not in source allowlist: ${path}`, path);
    }
    const raw = await port.readAtlasFile(path);
    if (raw === null) throw new ImportCommitError(`Source file not found: ${path}`, path);
    return raw;
  };
}

export async function commitSync(
  port: VaultPort,
  world: Pick<SyncWorld, "worldId" | "idsInOtherWorlds" | "v2">,
  rows: StagingRow[],
  source: SyncSource | null,
): Promise<SyncCommitResult> {
  const readFile = existingFileReader(port);
  const { v2 } = world;
  let dropped: LeftOutPicture[] = [];
  const build = (from: StagingRow[]) => {
    dropped = [];
    return buildImportChanges(from, {
      readFile,
      finish: (text) => {
        if (!v2) return text;
        const clean = cleanV2Note(v2.takeOut?.(text) ?? text, v2.hasPicture);
        if (clean.missing.length > 0) {
          const note = readNote(clean.text, "").title;
          dropped.push(
            ...clean.missing.map((picture) => ({ note, picture, why: whyLeft(picture) })),
          );
        }
        return clean.text;
      },
    });
  };

  // R-14: ids are global across worlds. Re-checked here from the world, not
  // from the row's own review flag, so a row whose flag was lost or stripped
  // still can't put a second copy of another world's note in this one.
  for (const row of rows) {
    const otherWorld = row.included ? world.idsInOtherWorlds?.get(row.resolvedId) : undefined;
    if (otherWorld !== undefined) {
      throw new ImportCommitError(
        `${row.targetPath}: id "${row.resolvedId}" is already a note in world ${otherWorld}`,
        row.targetPath,
      );
    }
  }

  // Conflicts first: a commit the save will refuse must not copy images.
  const firstChanges = await build(rows);
  // R-14: rows staged for another world never write here (nor into its sync map).
  const worldRoot = `content/${world.worldId}/`;
  for (const c of firstChanges) {
    if (!world.worldId || !c.path.startsWith(worldRoot)) {
      throw new ImportCommitError(
        `${c.path} is outside the world being synced (${worldRoot})`,
        c.path,
      );
    }
  }
  for (const c of firstChanges) {
    if (c.baseHash === null && (await port.readAtlasFile(c.path)) !== null) {
      throw new ConflictError("already-exists", c.path);
    }
  }
  const vaultRows = rows.filter(
    (r) => r.vaultRelPath && r.included && r.pathAllowed && !r.parseError,
  );
  if (vaultRows.length > 0) {
    try {
      await port.checkSyncMapWritable(world.worldId);
    } catch (e) {
      throw new SyncMapNotWritableError(e);
    }
  }

  const leftOut: LeftOutPicture[] = [];
  const rowsForCommit: StagingRow[] = [];
  const named: NoteName[] = rows.map((r) => ({ title: r.title, file: r.vaultRelPath }));
  const noteNames = new Set(
    // A title counts whole: "Plans/Veil.heic" doesn't make "Veil.heic" a note.
    [...(v2?.otherNotes ?? []), ...named].flatMap(({ title, file }) => [
      looseNameKey(title),
      ...(file === undefined ? [] : [bareName(file)]),
    ]),
  );
  for (const row of rows) {
    if (!row.included || !row.vaultRelPath || !source) {
      rowsForCommit.push(row);
      continue;
    }
    // The atlas doesn't show one note inside another: a link to it stays (R-106).
    const rawContent = v2 ? noteEmbedsAsLinks(row.rawContent, noteNames) : row.rawContent;
    const embeds = imageEmbeds(rawContent);
    if (embeds.length === 0) {
      rowsForCommit.push(rawContent === row.rawContent ? row : { ...row, rawContent });
      continue;
    }
    const copied: Record<string, string> = {};
    for (const [index, rawSrc] of embeds.entries()) {
      if (embeds.indexOf(rawSrc) < index) continue;
      const result = await port.copyVaultImage({
        vaultRoot: source.vaultRoot,
        candidateFolders: source.candidateFolders,
        ignoreGlobs: source.ignoreGlobs,
        noteRelPath: row.vaultRelPath,
        rawSrc,
        entityId: row.resolvedId,
        index,
        ...(v2 && { forPlayers: mayReachPlayers(v2, row) }),
        ...(v2 && { had: row.hadPictures }),
      });
      if (result.ok) copied[rawSrc] = result.target;
      else {
        const why = whyLeft(rawSrc, (result as { reason: string }).reason);
        leftOut.push({ note: row.title, picture: rawSrc, why });
      }
    }
    const show = v2 ? (file: string) => `![[${file}]]` : undefined;
    rowsForCommit.push({ ...row, rawContent: rewriteEmbeds(rawContent, copied, show) });
  }
  let changes = rowsForCommit.some((r, i) => r !== rows[i])
    ? await build(rowsForCommit)
    : firstChanges;

  const pictures = new Map<string, Record<string, string>>();
  if (source) {
    for (const r of vaultRows) {
      const { targetPath, vaultRelPath, rawContent, hadPictures: had } = r;
      pictures.set(targetPath, await pictureHashes(port, source, vaultRelPath!, rawContent, had));
    }
  }
  const vaultType = (r: StagingRow) => r.vaultType ?? r.inferredType;
  if (v2) {
    // The note says itself what it was synced from, for the DM's other computers (R-73).
    const byPath = new Map(vaultRows.map((r) => [r.targetPath, r]));
    changes = await Promise.all(
      changes.map(async (c) => {
        const r = byPath.get(c.path);
        if (!r?.vaultHash) return c;
        const seen = pictures.get(c.path) ?? {};
        const content = await withVaultRecord(c.content, {
          path: r.vaultRelPath!,
          hash: r.vaultHash,
          type: vaultType(r),
          ...(Object.keys(seen).length > 0 ? { pictures: seen } : {}),
          ...(r.vaultAsks ? { asks: r.vaultAsks } : {}),
          ...(r.gave ? { gave: r.gave } : {}),
          ...(r.linksOut === undefined ? {} : { linksOut: r.linksOut }),
        });
        return { ...c, content };
      }),
    );
  }

  // A vault sync says so, so the port can refuse it while hosting is public (R-01).
  const written = await port.writeAtlasFiles(changes, source ? { origin: "sync" } : undefined);

  // The files are written whether or not the rebuild worked: record them.
  if (vaultRows.length > 0) {
    const contentByPath = new Map(changes.map((c) => [c.path, c.content]));
    let syncMap = await port.loadSyncMap(world.worldId);
    for (const r of vaultRows) {
      const content = contentByPath.get(r.targetPath);
      const syncedFileHash = content !== undefined ? await hashContent(content) : undefined;
      if (r.renamedFrom !== undefined) {
        syncMap = moveSyncEntry(syncMap, r.renamedFrom, r.vaultRelPath!);
      }
      syncMap = recordSync(
        syncMap,
        r.vaultRelPath!,
        r.newId ?? r.resolvedId,
        vaultType(r),
        r.vaultHash,
        syncedFileHash,
        pictures.get(r.targetPath),
        r.vaultAsks,
        r.gave,
      );
      // One vault note to an atlas note: with two, both would write it in turns (R-118).
      if (v2) {
        syncMap = Object.fromEntries(
          Object.entries(syncMap).filter(([p, e]) => p === r.vaultRelPath || e.id !== r.resolvedId),
        );
      }
    }
    try {
      await port.saveSyncMap(world.worldId, syncMap);
    } catch (e) {
      throw new SyncMapNotSavedError(written.saved, e, written.rebuildError);
    }
    await port.markSynced(new Date().toISOString());
  }

  return {
    saved: written.saved,
    rebuilt: written.rebuilt,
    rebuildError: written.rebuildError,
    skippedImages: leftOut.length + dropped.length,
    leftOut: [...leftOut, ...dropped],
  };
}
