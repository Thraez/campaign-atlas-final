/**
 * Phase 1C C3 — turn staged .md import rows into FileChange[] for the unified
 * Save endpoint.
 *
 * Rules:
 *   - New files (no conflict) → baseHash = null. The endpoint treats those
 *     as create-only and 409's if a file appeared between staging and commit.
 *   - Conflict rows (DM explicitly re-checked) → read current on-disk content,
 *     compute its SHA-256 as baseHash. The Save endpoint then enforces
 *     "still the same content" before overwriting and backs up the prior
 *     version under .atlas-backups/<ts>/.
 *   - Excluded / parse-error / outside-allowlist rows are silently dropped.
 *     The modal already prevents toggling them on, but defending here means
 *     a misuse can't widen the surface.
 */
import { hashContent, type FileChange } from "../save/localFsSave";
import { parseFrontmatter, stringifyFrontmatter } from "./frontmatter";
import { mergeImportFrontmatter } from "./mergeImportFrontmatter";
import { readNote } from "../content/readNote";
import { formerIdsOf } from "../formerAddress";
import { rewriteFrontmatter } from "../content/frontmatterRewrite";
import { VAULT_NAME_KEY, vaultNameToRecord } from "../content/vaultFileName";
import { withoutVaultRecord } from "./vaultRecord";
import { VAULT_SOURCE_KEY, VAULT_SOURCE_VALUE } from "./vaultSourceMarker";
import { isHeldForOtherWorld, otherWorldMessage, type StagingRow } from "./stagingState";

export class ImportCommitError extends Error {
  constructor(
    message: string,
    public readonly path?: string,
  ) {
    super(message);
    this.name = "ImportCommitError";
  }
}

export interface BuildImportChangesDeps {
  /**
   * An existing atlas file's current text; throws `ImportCommitError` when it
   * is missing. Sync builds it from its vault port (`existingFileReader` in
   * `src/atlas/sync/sync.ts`).
   */
  readFile: (path: string) => Promise<string>;
  /** Last change to a note's text before it is written (schema v2, `v2Note.ts`). */
  finish?: (text: string) => string;
}

export async function buildImportChanges(
  rows: StagingRow[],
  { readFile, finish = (text) => text }: BuildImportChangesDeps,
): Promise<FileChange[]> {
  const eligible = rows.filter((r) => r.included && r.pathAllowed && !r.parseError);
  const otherWorld = eligible.find(isHeldForOtherWorld);
  if (otherWorld) {
    // R-14: note ids are global across worlds; never write a second copy.
    throw new ImportCommitError(
      `${otherWorld.targetPath}: ${otherWorldMessage(otherWorld)}`,
      otherWorld.targetPath,
    );
  }
  if (eligible.length === 0) {
    throw new ImportCommitError("No rows selected for import");
  }
  const ids = new Set<string>();
  for (const { resolvedId, targetPath } of eligible) {
    if (ids.has(resolvedId)) {
      throw new ImportCommitError(
        `${targetPath}: two ticked notes have the id "${resolvedId}"; tick only one`,
        targetPath,
      );
    }
    ids.add(resolvedId);
  }

  const changes: FileChange[] = [];
  for (const row of eligible) {
    let baseHash: string | null = null;
    let content: string;
    // R-01: a note from a vault is stamped `atlas.source: vault`; dropped or pasted files aren't.
    const fromVault = row.vaultRelPath !== undefined;
    // R-79: links in Obsidian name the file, so a file name the title doesn't say is kept.
    const vaultName = fromVault ? vaultNameToRecord(row.vaultRelPath!, row.title) : undefined;

    if (row.rowKind === "update") {
      // Read fresh disk content at commit time (not stale staging-time snapshot).
      const currentRaw = await readFile(row.targetPath);
      baseHash = await hashContent(currentRaw);
      const disk = readNote(currentRaw, row.targetPath);
      if (disk.parseError !== undefined) {
        throw new ImportCommitError(
          `${row.targetPath} has malformed frontmatter: ${disk.parseError}`,
          row.targetPath,
        );
      }
      const merged = mergeImportFrontmatter({
        disk,
        vault: parseFrontmatter(row.rawContent),
        inferredType: row.inferredType,
        baseType: row.baseType, // from sync-map (Phase 2); undefined → vault wins on type
      });
      // The vault's visibility wins only on an approved review of it: a
      // secrecy increase, or a vault that keeps a player note from players. Or
      // when the note follows its folder (R-118).
      if (
        row.follows ||
        row.needsReview?.reason === "secrecy-increase" ||
        row.needsReview?.reason === "vault-more-secret"
      ) {
        (merged.data.atlas as Record<string, unknown>).visibility = row.resolvedVisibility;
      }
      // An atlas note with no id of its own is named by its title, which may change here.
      if (!disk.idFromFrontmatter) {
        (merged.data.atlas as Record<string, unknown>).id = row.resolvedId;
      }
      if (row.newId) (merged.data.atlas as Record<string, unknown>).id = row.newId;
      if (fromVault) {
        const atlas = merged.data.atlas as Record<string, unknown>;
        atlas[VAULT_SOURCE_KEY] = VAULT_SOURCE_VALUE;
        if (vaultName === undefined) delete atlas[VAULT_NAME_KEY];
        else atlas[VAULT_NAME_KEY] = vaultName;
      }
      // The vault's title is its filename, which the merge doesn't see.
      content = stringifyFrontmatter(merged.content, { title: row.title, ...merged.data });
    } else {
      // path-collision: read disk for baseHash but still rewrite from vault.
      if (row.rowKind === "path-collision") {
        const currentRaw = await readFile(row.targetPath);
        baseHash = await hashContent(currentRaw);
      }
      // create/path-collision: the visibility Staging showed (the note's tag,
      // else the vault folder rule; see stagingState).
      content = rewriteFrontmatter(
        fromVault ? row.rawContent : withoutVaultRecord(row.rawContent),
        {
          title: row.title,
          id: row.resolvedId,
          type: row.inferredType,
          visibility: row.resolvedVisibility,
          tagsAdd: row.inferredType ? [row.inferredType] : [],
          ...(fromVault ? { source: VAULT_SOURCE_VALUE, vaultName } : {}),
        },
      );
    }

    if (row.was) {
      // Links with the id it had still open it once no note has that id (R-107).
      const old = row.was.path ? await readFile(row.was.path).catch(() => null) : null;
      const before = old === null ? [] : formerIdsOf(readNote(old, row.was.path!).atlas);
      content = withFormerIds(content, [...before, row.was.id]);
    }

    changes.push({ path: row.targetPath, content: finish(content), kind: "entity-md", baseHash });
  }
  return changes;
}

/** The note with more former ids, less the one it has now. */
function withFormerIds(text: string, ids: readonly string[]): string {
  const { data, content } = parseFrontmatter(text);
  const atlas = data.atlas as Record<string, unknown>;
  const all = new Set([...formerIdsOf(atlas), ...ids]);
  all.delete(atlas.id as string);
  if (all.size === 0) return text;
  return stringifyFrontmatter(content, { ...data, atlas: { ...atlas, formerIds: [...all] } });
}
