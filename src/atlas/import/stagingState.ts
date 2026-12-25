/**
 * Pure state primitive for the `.md` import staging modal.
 *
 * Builds a row per dropped/picked file, decides where each one should land on
 * disk, and tracks include/update/collision state as the DM edits the table.
 * The modal component is a thin shell over this — every rule lives here so it
 * can be reasoned about in isolation.
 *
 * Routing invariants:
 *   - Target paths are forced under content/<world>/<folder>/<slug>.md where
 *     the allowed folders come from ImportFolderConfig (not a hardcoded list).
 *   - The source file's frontmatter `path` is NEVER used as the target — it's
 *     surfaced only as a tooltip suggestion. A malicious or sloppy file can't
 *     steer itself into _atlas/, another world, or a DM-only folder.
 *   - "update" rows (same resolvedId as an existing entity) route to that
 *     entity's current on-disk location and default to included=true.
 *   - "path-collision" rows (different id but occupied target path) default to
 *     included=false and require explicit opt-in to overwrite.
 */

import type { ImportFolderConfig, EntityVisibility } from "../content/schema";
import { inferTypeFromTags } from "./inferTypeFromTags";
import { defaultVisibilityForVaultPath, inferTypeFromPath, typeFromVaultFolder } from "./inferType";
import { DEVICE } from "../content/noteSource";
import { slugify } from "../content/slugify";
import { readNote, type Note } from "../content/readNote";
import { lookupByPath, type SyncMap, type VaultNoteState } from "./syncMap";
import { isPlayerVisible, isValidVisibility } from "../content/visibility";
import type { FolderRule } from "./vaultFolders";
import { detectExposureIncrease, resolveType } from "./mergeImportFrontmatter";

/**
 * Inferred entity-type (from frontmatter / fallback) → destination folder.
 * Unknown types route to cfg.defaultFolder.
 */
export function inferTargetFolder(type: string, cfg: ImportFolderConfig): string {
  return cfg.folders[type] ?? cfg.defaultFolder;
}

export function computeTargetPath(worldId: string, folder: string, stem: string): string {
  const slug = slugify(stem);
  return `content/${worldId}/${folder}/${DEVICE.test(slug) ? `${slug}-note` : slug}.md`;
}

/** What the block holds under `key`, however its letters are cased ("Visibility"). */
function anyCase(block: unknown, key: string): unknown[] {
  if (typeof block !== "object" || block === null) return [];
  return Object.entries(block).flatMap(([k, v]) => (k.trim().toLowerCase() === key ? [v] : []));
}

/**
 * Who the vault note itself says may see it. Null when it says nothing: only
 * then the folder rule counts. One that says who sees it in a way nothing reads (a list, an empty
 * value, a `visibility:` or Obsidian's `publish: false` outside the `atlas:`
 * block, a key with a capital letter) is dm, never what its folder says.
 */
function ownVisibilityOf(note: Note): EntityVisibility | null {
  const { data, atlas } = note;
  const keepsBack = (publish: unknown) => (publish ?? true) !== true;
  if (note.parseError !== undefined || keepsBack(atlas.publish)) {
    return isPlayerVisible(note.visibility) ? "dm" : note.visibility;
  }
  if (typeof (atlas.visibility ?? "") !== "string") return "dm";
  // The atlas block's settings under a key nothing reads: they may say the opposite.
  const misspelt =
    anyCase(data, "atlas").length > (data.atlas === undefined ? 0 : 1) ||
    anyCase(data, "atlas.visibility").length > 0 ||
    anyCase(data, "atlas.publish").length > 0 ||
    anyCase(atlas, "visibility").length > (atlas.visibility === undefined ? 0 : 1) ||
    anyCase(atlas, "publish").length > (atlas.publish === undefined ? 0 : 1);
  if (misspelt) return "dm";
  if (note.visibilityTagged) return note.visibility;
  const unread =
    atlas.visibility !== undefined ||
    anyCase(data, "publish").some(keepsBack) ||
    anyCase(data, "visibility").some((v) => !(isValidVisibility(v) && isPlayerVisible(v))) ||
    typeof (data.atlas ?? {}) !== "object" ||
    Array.isArray(data.atlas);
  return unread ? "dm" : null;
}

/**
 * True iff `path` lives at exactly `content/<worldId>/<allowed-folder>/<file>.md`.
 * Rejects traversal, absolute paths, deeper nesting, and non-md extensions.
 */
export function isAllowedTargetPath(
  worldId: string,
  path: string,
  allowedFolders: ReadonlySet<string>,
): boolean {
  if (typeof path !== "string" || path.length === 0) return false;
  if (path.startsWith("/") || path.startsWith("./") || path.startsWith("\\")) return false;
  if (path.includes("\\")) return false;
  const parts = path.split("/");
  if (parts.length !== 4) return false;
  for (const p of parts) {
    if (!p || p === "." || p === "..") return false;
  }
  if (parts[0] !== "content") return false;
  if (parts[1] !== worldId) return false;
  if (!allowedFolders.has(parts[2])) return false;
  if (!/^[A-Za-z0-9_\-. ]+\.md$/.test(parts[3])) return false;
  return true;
}

export interface RawImportFile {
  filename: string;
  raw: string;
  /** Vault-relative POSIX path (e.g. "notes/corven.md"). Used for sync-map identity lookup. */
  vaultRelPath?: string;
  /** Drift state from the sync map — present only for rows from a vault scan. */
  vaultState?: VaultNoteState;
  /** Hash of the raw vault bytes, recorded into the sync map after a successful sync. */
  vaultHash?: string;
}

export interface StagingContext {
  worldId: string;
  importConfig: ImportFolderConfig;
  /** Derived from importConfig: new Set([...Object.values(importConfig.folders), importConfig.defaultFolder]) */
  allowedFolders: ReadonlySet<string>;
  /** entity id → its current on-disk sourcePath. Used for in-place update detection. */
  existingById: ReadonlyMap<string, string>;
  /** Set of all existing on-disk sourcePaths. Derived from existingById.values(). */
  existingPaths: ReadonlySet<string>;
  /** Vault-path → { id, baseType } from the last sync. Used for identity resolution when atlas.id is absent. */
  syncMap?: SyncMap;
  /**
   * Entity id → the world holding it, for ids taken by other worlds (R-14).
   * A new note with one of these ids is held ("id-in-other-world"): note ids
   * are global across worlds, so it would be a second copy the build refuses.
   */
  idsInOtherWorlds?: ReadonlyMap<string, string>;
  /** Schema v2: a vault note with no type of its own gets its vault folder's (R-73). */
  typeFromVaultFolder?: boolean;
  /** Schema v2: who gets the notes of each vault folder, as the DM chose it (R-118). */
  folderRule?: FolderRule;
  /** Schema v2: notes with settings of their own in the atlas (`notes:` in world.yaml). */
  hasSettings?: (id: string) => boolean;
  /** entity id → { visibility, type, sourcePath } from the DM atlas. Used to detect exposure/type conflicts. */
  entityMeta?: ReadonlyMap<
    string,
    { visibility: EntityVisibility; type: string; sourcePath: string }
  >;
}

export interface StagingRow {
  id: string;
  filename: string;
  /** The note's exact title (see deriveTitle). Commit writes it as `title`. */
  title: string;
  /** Inferred entity type — DM-editable via the type dropdown. */
  inferredType: string;
  /** The vault's type, when the DM chose another one: what the next sync compares with. */
  vaultType?: string;
  /** Frontmatter `path` if the file declared one. Tooltip-only — never the target. */
  frontmatterPath?: string;
  /** Resolved entity id — matches build-atlas.ts id derivation. Used for update detection. */
  resolvedId: string;
  /** The atlas note this vault note was until its id changed, and its file while there is one (R-107). */
  was?: { id: string; path?: string };
  /** The id it gets when this is written, for a note with a new name (`newAddress.ts`). */
  newId?: string;
  /** Why it keeps the id made from its old name. */
  keepsId?: "taken" | "online" | "used";
  /** Effective target path on disk. Drives rowKind + allowlist checks. */
  targetPath: string;
  pathAllowed: boolean;
  /**
   * "create"         — new entity, target path is free
   * "update"         — matches an existing entity by id; targetPath is that entity's current sourcePath
   * "path-collision" — new entity id, but computed targetPath is already occupied by a different entity
   */
  rowKind: "create" | "update" | "path-collision";
  included: boolean;
  parseError?: string;
  typeWasExplicit: boolean;
  /**
   * True when the type fell through to the silent lore-fallback because the note had no
   * explicit atlas.type, no recognized tags, and landed in an unmapped folder.
   * Used by the staging modal to surface a "Pick a type" affordance so the DM can fix
   * it before importing. Deliberately-typed lore notes (explicit or tag/folder-inferred)
   * are NOT flagged.
   */
  typeWasGuessed: boolean;
  resolvedVisibility: string;
  /**
   * Who the vault says may see the note, whatever the atlas has: its visibility,
   * with "folder:" before it when only the folder says so. A note that gets a
   * tag of its own then counts as a change.
   */
  vaultAsks?: string;
  /** Hidden till now and in a folder for players: ticking it shows it to them (R-118). */
  follows?: boolean;
  /** The vault showed it at the last sync and now hides it: ticked without asking (R-118). */
  hidesAgain?: boolean;
  /** Its folder is for players, it stays hidden, and nothing says whether the DM chose that. */
  staysHidden?: boolean;
  /** What `SyncMapEntry.gave` is once this row is written. */
  gave?: string;
  /** Full file body (text). Preserved verbatim through the commit. */
  rawContent: string;
  /** Last-synced vault type for this entity (from sync-map, §3.6). Undefined on first sync. */
  baseType?: string;
  /** Opt-in review flag: row defaults to included=false until the DM ticks it (Phase 2 populates). */
  needsReview?: {
    reason:
      | "secrecy-increase"
      | "vault-more-secret"
      | "rename-link"
      | "type-conflict"
      | "local-edits"
      | "id-in-other-world"
      /** Another note in the same run has this id: at most one of them can be written (R-65). */
      | "same-id"
      /** Schema v2: the atlas note was written in the atlas, never synced (R-65). */
      | "written-here";
    /**
     * For "id-in-other-world": the world that already has a note with this id.
     * Note ids are global across worlds (the build refuses a duplicate), so
     * the row can't be written until the DM gives the note another id.
     */
    otherWorld?: string;
  };
  /** Vault-relative POSIX path — present when the row came from a vault scan (openWithVaultScan). */
  vaultRelPath?: string;
  /** Drift state vs the last publish of this note. Undefined for non-vault rows. */
  vaultState?: VaultNoteState;
  /** The vault path this note had at its last sync, when it has moved since. */
  renamedFrom?: string;
  /**
   * The atlas's note came from this other one in the vault, which the scan didn't read:
   * writing this row replaces it.
   */
  takesPlaceOf?: string;
  /** The atlas copy was written or edited in the atlas: writing this row replaces that. */
  localEdits?: boolean;
  /** A picture the note embeds is new or redrawn in the vault since the last sync. */
  pictureChanged?: boolean;
  /**
   * Schema v2: the pictures in the atlas's note, by their file there, that who gets the note has
   * already. For players only those they can see in it now.
   */
  hadPictures?: string[];
  /**
   * Hash of the vault note's text (vault scans only), on schema v2 without the
   * links that are taken out of the atlas's copy (R-81).
   */
  vaultHash?: string;
  /** With `vaultHash`, for a copy players get: how many links those are. */
  linksOut?: number;
  /** Set when tags/aliases arrived as a comma-jammed scalar string instead of a YAML list. */
  frontmatterWarning?: string;
}

// The common Obsidian authoring mistake of writing a comma-separated scalar
// (`tags: npc, smuggler`) instead of a YAML list — YAML parses that as ONE
// string, silently corrupting tag/alias-based filtering with no signal to
// the DM. Mirrors the same detection in scripts/atlas/parseFrontmatter.ts.
function commaJammedWarning(rawTags: unknown, rawAliases: unknown): string | undefined {
  const jammed: string[] = [];
  if (typeof rawTags === "string" && rawTags.includes(",")) jammed.push("tags");
  if (typeof rawAliases === "string" && rawAliases.includes(",")) jammed.push("aliases");
  if (jammed.length === 0) return undefined;
  return `${jammed.join(" and ")} should be a YAML list, not a comma-separated string — treated as one value`;
}

/**
 * The title Staging shows and commit writes into the note's frontmatter.
 * A frontmatter title is `readNote`'s. A note with none keeps a hand-typed
 * Obsidian filename as written ("Isle de Marque"), where the build would
 * title-case it ("Isle De Marque"); a slug-shaped name ("isle-de-marque") is
 * title-cased as the build does (code-retro 02). Once committed, the title
 * is in the frontmatter and the build reads the same one. The id is the same
 * either way: the slug ignores case and separators.
 */
function stagingTitle(note: Note, filename: string): string {
  if (typeof note.data.title === "string" && note.data.title.trim()) return note.title;
  const stem = filename.replace(/\.md$/i, "").trim();
  return stem !== slugify(stem) ? stem : note.title;
}

/**
 * What Staging needs from a note. Id, explicit type and visibility come from
 * `readNote`, as for the build; the type guess (tags, then folder, then
 * "lore") and the filename title (`stagingTitle`) are Staging's own.
 */
function extractStagingFields(
  raw: string,
  relPath: string,
  /** Given when the folder a note came from may say its type. */
  vaultRelPath?: string,
): {
  note: Note;
  type: string;
  typeWasExplicit: boolean;
  typeWasGuessed: boolean;
  frontmatterPath: string | undefined;
  frontmatterWarning: string | undefined;
} {
  const note = readNote(raw, relPath);
  if (note.parseError !== undefined) {
    return {
      note,
      type: "lore",
      typeWasExplicit: false,
      typeWasGuessed: false,
      frontmatterPath: undefined,
      frontmatterWarning: undefined,
    };
  }
  const { data, atlas } = note;
  const explicit = note.type;
  const fromTags = explicit ? null : inferTypeFromTags(data.tags);
  const fromVault = vaultRelPath === undefined ? null : typeFromVaultFolder(vaultRelPath);
  const fromFolder = explicit || fromTags ? null : (fromVault ?? inferTypeFromPath(relPath));
  const type = explicit ?? fromTags ?? (fromFolder && fromFolder !== "note" ? fromFolder : "lore");
  // Guessed = no explicit type, no recognized tag, and the folder gave no useful signal.
  const typeWasGuessed = !explicit && !fromTags && fromFolder === "note";

  const frontmatterPath = typeof data.path === "string" ? data.path : undefined;
  const frontmatterWarning = commaJammedWarning(
    atlas.tags ?? data.tags,
    atlas.aliases ?? data.aliases,
  );
  return {
    note,
    type,
    typeWasExplicit: !!explicit,
    typeWasGuessed,
    frontmatterPath,
    frontmatterWarning,
  };
}

let rowIdCounter = 0;
function nextRowId(filename: string): string {
  rowIdCounter += 1;
  return `staging-${rowIdCounter}-${slugify(filename) || "row"}`;
}

/** Who sees it, from what the vault asked: `folder:dm` is `dm`. */
export const askedVisibility = (asks: string) => asks.replace(/^folder:/, "") as EntityVisibility;

export function buildStagingRow(input: RawImportFile, ctx: StagingContext): StagingRow {
  const {
    note,
    type: readType,
    typeWasExplicit,
    typeWasGuessed,
    frontmatterPath,
    frontmatterWarning,
  } = extractStagingFields(
    input.raw,
    input.filename,
    ctx.typeFromVaultFolder ? input.vaultRelPath : undefined,
  );
  const parseError = note.parseError;
  const own = ownVisibilityOf(note);
  const vaultVisibility = own ?? defaultVisibilityForVaultPath(input.vaultRelPath, ctx.folderRule);
  const vaultAsks = `${own === null ? "folder:" : ""}${vaultVisibility}`;

  // ── Identity resolution (§5.3 precedence) ──────────────────────────────────
  // Priority: (1) vault atlas.id; (2) sync-map[vaultRelPath]; (3) slugify(title)
  const syncEntry =
    input.vaultRelPath && ctx.syncMap ? lookupByPath(ctx.syncMap, input.vaultRelPath) : undefined;
  const title = stagingTitle(note, input.filename);
  const resolvedId = note.idFromFrontmatter ? note.id : (syncEntry?.id ?? note.id);
  const baseType = syncEntry?.baseType; // for two-way type resolution in §3.6
  // Moved to a folder that says nothing of its kind, a synced note keeps the one it had.
  const type = ctx.typeFromVaultFolder && typeWasGuessed && baseType ? baseType : readType;

  // Stem for path computation: use resolvedId (same as build-atlas derivation)
  const stem = resolvedId;

  let targetPath: string;
  let rowKind: StagingRow["rowKind"];

  if (ctx.existingById.has(resolvedId)) {
    // In-place update: route to the existing entity's current file location
    targetPath = ctx.existingById.get(resolvedId)!;
    rowKind = "update";
  } else {
    // New entity: route by type to the configured folder
    const folder = inferTargetFolder(type, ctx.importConfig);
    targetPath = computeTargetPath(ctx.worldId, folder, stem);
    rowKind = ctx.existingPaths.has(targetPath) ? "path-collision" : "create";
  }

  const pathAllowed = isAllowedTargetPath(ctx.worldId, targetPath, ctx.allowedFolders);

  // ── needsReview from DM-canon (§2.3) ────────────────────────────────────────
  // Only computed for update rows; create/collision rows are never auto-exposed.
  let needsReview: StagingRow["needsReview"] = undefined;
  let follows = false;
  let staysHidden = false;
  const meta = rowKind === "update" ? ctx.entityMeta?.get(resolvedId) : undefined;
  const otherWorld = rowKind !== "update" ? ctx.idsInOtherWorlds?.get(resolvedId) : undefined;
  if (otherWorld !== undefined) {
    // R-14: the id already names a note in another world. Never a second copy.
    needsReview = { reason: "id-in-other-world", otherWorld };
  } else if (meta) {
    // The vault asks for what it asked at the last sync: the atlas's own
    // visibility is then the DM's choice, and it is kept (R-73).
    const askedBefore = syncEntry?.id === resolvedId && syncEntry.vaultAsks === vaultAsks;
    // Check secrecy increase: canon is hidden-tier, vault wants player visibility
    if (!askedBefore && detectExposureIncrease(meta.visibility, note.atlas)) {
      needsReview = { reason: "secrecy-increase" };
    } else if (
      !askedBefore &&
      isPlayerVisible(meta.visibility) &&
      !isPlayerVisible(vaultVisibility)
    ) {
      // The vault keeps this note from players but the atlas shows it: the
      // vault body may hold the secret. Hold it; if ticked, the vault's
      // secrecy is written (see resolvedVisibility below).
      needsReview = { reason: "vault-more-secret" };
    } else if (baseType) {
      // Check type conflict: both disk type and vault type diverged from last-synced base
      const { conflict } = resolveType({ diskType: meta.type, vaultType: type, baseType });
      if (conflict) needsReview = { reason: "type-conflict" };
    }
    // Moved to a folder for players, or its folder became one (R-118). The folder decides, but
    // only when the hidden visibility is the one Sync gave it for its folder before.
    if (
      ctx.folderRule &&
      own === null &&
      isPlayerVisible(vaultVisibility) &&
      !isPlayerVisible(meta.visibility) &&
      !askedBefore
    ) {
      const known = syncEntry?.id === resolvedId ? syncEntry : undefined;
      const shownBefore =
        known?.vaultAsks !== undefined && isPlayerVisible(askedVisibility(known.vaultAsks));
      if (
        known?.vaultAsks === "folder:dm" &&
        known.gave === meta.visibility &&
        !ctx.hasSettings?.(resolvedId)
      ) {
        follows = true;
      } else if (known && !shownBefore) {
        needsReview = { reason: "secrecy-increase" };
      } else {
        // The vault showed it and the atlas doesn't: the DM hid it here. With no memory: unsure.
        staysHidden = !known;
      }
    }
  }

  // The visibility commit will write, which is what Staging shows:
  // an update keeps the atlas's own unless the DM approves a secrecy increase;
  // a new note gets what the vault asks for.
  const vaultVisibilityWins =
    follows ||
    needsReview?.reason === "secrecy-increase" ||
    needsReview?.reason === "vault-more-secret";
  const resolvedVisibility = meta && !vaultVisibilityWins ? meta.visibility : vaultVisibility;

  // create and update default ON; path-collision requires explicit opt-in; needsReview rows default OFF
  // An unchanged note has nothing to import — leave it unticked so the default
  // action on a re-sync is "bring in what actually moved".
  // The vault hides a note it showed at the last sync (moved to a DM folder, or tagged):
  // that is taken over without a tick (R-118). It can only take text away from players.
  const hidesAgain =
    needsReview?.reason === "vault-more-secret" &&
    syncEntry?.id === resolvedId &&
    syncEntry.vaultAsks !== undefined &&
    isPlayerVisible(askedVisibility(syncEntry.vaultAsks));
  const included =
    !parseError &&
    pathAllowed &&
    rowKind !== "path-collision" &&
    // A note that was only moved to a DM folder has the same text.
    (hidesAgain || (!needsReview && (follows || input.vaultState !== "unchanged")));

  // Sync gives it this visibility, or gave it before and nobody changed it since.
  const gave =
    !meta ||
    vaultVisibilityWins ||
    (syncEntry?.id === resolvedId && syncEntry.gave === meta.visibility)
      ? resolvedVisibility
      : undefined;

  return {
    id: nextRowId(input.filename),
    filename: input.filename,
    title,
    inferredType: type,
    frontmatterPath,
    resolvedId,
    ...(syncEntry && syncEntry.id !== resolvedId
      ? { was: { id: syncEntry.id, path: ctx.existingById.get(syncEntry.id) } }
      : {}),
    targetPath,
    pathAllowed,
    rowKind,
    included,
    parseError,
    typeWasExplicit,
    typeWasGuessed,
    resolvedVisibility,
    vaultAsks,
    ...(follows ? { follows } : {}),
    ...(hidesAgain ? { hidesAgain } : {}),
    ...(staysHidden ? { staysHidden } : {}),
    ...(ctx.folderRule && gave !== undefined ? { gave } : {}),
    rawContent: input.raw,
    baseType,
    needsReview,
    vaultRelPath: input.vaultRelPath,
    vaultState: input.vaultState,
    vaultHash: input.vaultHash,
    frontmatterWarning,
  };
}

export function buildStagingRows(inputs: RawImportFile[], ctx: StagingContext): StagingRow[] {
  const rows = inputs.map((i) => buildStagingRow(i, ctx));
  return holdSameIds(withoutOtherNotes(rows, ctx), ctx);
}

/**
 * `was` rests on the vault file's name, which another note may have taken. It goes when the old
 * note is still in the vault, when the new id is a note the atlas has, and when players couldn't
 * see the old note: they had no link to it, and its id may be a secret (R-107).
 */
function withoutOtherNotes(rows: StagingRow[], ctx: StagingContext): StagingRow[] {
  const inVault = new Set(rows.map((r) => r.resolvedId));
  return rows.map((r) => {
    if (!r.was) return r;
    const old = ctx.entityMeta?.get(r.was.id);
    const same =
      !inVault.has(r.was.id) &&
      !ctx.existingById.has(r.resolvedId) &&
      old !== undefined &&
      isPlayerVisible(old.visibility);
    return same ? r : { ...r, was: undefined };
  });
}

/**
 * Two notes with one id can't both be written: the build refuses the pair, or
 * the second would replace the first. All are held, except the one the sync
 * map says is that note already; the DM may tick one. A row already held keeps
 * its reason, which can decide the visibility that is written.
 */
function holdSameIds(rows: StagingRow[], ctx: StagingContext): StagingRow[] {
  const count = new Map<string, number>();
  for (const r of rows) {
    if (!r.parseError) count.set(r.resolvedId, (count.get(r.resolvedId) ?? 0) + 1);
  }
  return rows.map((r) => {
    if (r.parseError || (count.get(r.resolvedId) ?? 0) < 2) return r;
    const known = r.vaultRelPath && ctx.syncMap && lookupByPath(ctx.syncMap, r.vaultRelPath);
    if (known && known.id === r.resolvedId) return r;
    return { ...r, included: false, needsReview: r.needsReview ?? { reason: "same-id" } };
  });
}

export interface StagingRowPatch {
  included?: boolean;
  inferredType?: string;
  targetPath?: string;
  resolvedVisibility?: string;
}

/**
 * Apply a DM edit to a staging row. Recomputes rowKind + pathAllowed against
 * the latest context. The rule for `included`:
 *
 *   - Explicit `patch.included` is honoured verbatim (this is how the DM
 *     re-checks a path-collision row to opt into an overwrite).
 *   - Changing the type recomputes the target path (for non-update rows) AND
 *     re-defaults `included` based on the new path's collision / allowlist state.
 *   - Manually editing the target path re-defaults `included` the same way.
 *   - Update rows (anchored to existing file location) are not rerouted on type change.
 */
export function updateStagingRow(
  row: StagingRow,
  patch: StagingRowPatch,
  ctx: StagingContext,
): StagingRow {
  let nextType = row.inferredType;
  let nextPath = row.targetPath;
  let typeChanged = false;
  let pathChangedByCaller = false;

  if (patch.inferredType !== undefined && patch.inferredType !== row.inferredType) {
    nextType = patch.inferredType;
    typeChanged = true;
    // Only reroute for non-update rows — update rows are anchored to existing file location
    if (row.rowKind !== "update") {
      const stem = row.resolvedId;
      nextPath = computeTargetPath(
        ctx.worldId,
        inferTargetFolder(nextType, ctx.importConfig),
        stem,
      );
    }
  }
  if (patch.targetPath !== undefined && patch.targetPath !== nextPath) {
    nextPath = patch.targetPath;
    pathChangedByCaller = true;
  }

  const pathAllowed = isAllowedTargetPath(ctx.worldId, nextPath, ctx.allowedFolders);

  // Re-evaluate rowKind
  let nextRowKind: StagingRow["rowKind"];
  if (ctx.existingById.has(row.resolvedId) && !pathChangedByCaller) {
    nextRowKind = "update";
  } else if (typeChanged || pathChangedByCaller) {
    // Type or path changed: recompute from the new target path
    nextRowKind = ctx.existingPaths.has(nextPath) ? "path-collision" : "create";
  } else {
    // Nothing changed — preserve existing rowKind
    nextRowKind = row.rowKind;
  }

  let nextIncluded: boolean;
  if (isHeldForOtherWorld(row)) {
    nextIncluded = false; // R-14: no tick or edit writes a second copy of another world's note
  } else if (patch.included !== undefined) {
    nextIncluded = !row.parseError && pathAllowed && patch.included;
  } else if (typeChanged || pathChangedByCaller) {
    nextIncluded = !row.parseError && pathAllowed && nextRowKind !== "path-collision";
  } else {
    nextIncluded = row.included;
  }

  return {
    ...row,
    inferredType: nextType,
    targetPath: nextPath,
    pathAllowed,
    rowKind: nextRowKind,
    included: nextIncluded,
    resolvedVisibility: patch.resolvedVisibility ?? row.resolvedVisibility,
  };
}

/** R-14: the row's id names a note in another world; it can't be written from here. */
export function isHeldForOtherWorld(row: Pick<StagingRow, "needsReview">): boolean {
  return row.needsReview?.reason === "id-in-other-world";
}

/** What the DM is told about a row held because its id lives in another world. */
export function otherWorldMessage(row: Pick<StagingRow, "resolvedId" | "needsReview">): string {
  const world = row.needsReview?.otherWorld ?? "another world";
  return `id "${row.resolvedId}" is already a note in world ${world}; give the vault note its own atlas.id to bring it in here`;
}
