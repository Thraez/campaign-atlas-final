/**
 * `atlas.vault`: what Sync remembers about a synced note, in the note itself
 * (R-73), so that it travels with the repository to another computer. Schema
 * v2 only. `.local-atlas/sync-map.json` stays: a plain rename in the vault is
 * kept there alone, since it changes nothing in the note.
 *
 * DM-only, as `atlas.vaultName` is: the player projection drops all frontmatter.
 *
 * Relative imports only: the dev server's config loads this file.
 */
import { parseFrontmatter, stringifyFrontmatter } from "../content/frontmatter";
import { hashContent } from "../save/localFsSave";
import type { SyncMap } from "./syncMap";
import { hasVaultSourceMarker } from "./vaultSourceMarker";

export const VAULT_RECORD_KEY = "vault";

export interface VaultRecord {
  /** The note in the vault, from its root. */
  path: string;
  /**
   * As `SyncMapEntry.approvedHash`: of the vault note's text, without the links Sync
   * took out of it. With them, a short name could be guessed from it (R-81).
   */
  hash: string;
  /** The type the vault gives it. */
  type: string;
  /** Its embedded pictures, as `SyncMapEntry.pictures`. */
  pictures?: Record<string, string>;
  /** Who the vault says may see it, as `SyncMapEntry.vaultAsks`. */
  asks?: string;
  /** Who sees the atlas's note because the vault said so, as `SyncMapEntry.gave`. */
  gave?: string;
  /**
   * How many links to DM-only vault notes Sync took out (R-81). Only a copy for
   * players has it: without it, nothing says its links are safe to read.
   */
  linksOut?: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** `VaultRecord.linksOut` of a note, from its `atlas:` block. */
export function linksOutOf(atlas: Record<string, unknown>): number | undefined {
  const record = atlas[VAULT_RECORD_KEY];
  const n = isRecord(record) ? record.linksOut : undefined;
  return typeof n === "number" ? n : undefined;
}

/** A synced note for players that nobody looked through for DM-only names (R-81). */
export const isUnchecked = (atlas: Record<string, unknown>): boolean =>
  hasVaultSourceMarker(atlas) && linksOutOf(atlas) === undefined;

/** Hash of what the note says apart from the record: not of its line ends or YAML style. */
function hashWithoutRecord(text: string): Promise<string> {
  const { data, content } = parseFrontmatter(text);
  const { [VAULT_RECORD_KEY]: _record, ...atlas } = isRecord(data.atlas) ? data.atlas : {};
  return hashContent(JSON.stringify([{ ...data, atlas }, content.replace(/\r\n/g, "\n")]));
}

/** The note with its record written in, `check` with it: the note as Sync left it. */
export async function withVaultRecord(text: string, record: VaultRecord): Promise<string> {
  const { data, content } = parseFrontmatter(text);
  const atlas = isRecord(data.atlas) ? data.atlas : {};
  const write = (check: string) =>
    stringifyFrontmatter(content, {
      ...data,
      atlas: { ...atlas, [VAULT_RECORD_KEY]: { ...record, check } },
    });
  return write(await hashWithoutRecord(write("")));
}

/**
 * The note with who sees it changed and nothing else (R-118). What was edited in the atlas
 * stays, and still counts as edited: `check` is the one of the text Sync wrote.
 */
export async function withVisibilityOnly(
  text: string,
  visibility: string,
  asks: string,
): Promise<string> {
  const { data, content } = parseFrontmatter(text);
  const atlas = isRecord(data.atlas) ? data.atlas : {};
  const record = atlas[VAULT_RECORD_KEY];
  const next = (r: unknown) =>
    stringifyFrontmatter(content, { ...data, atlas: { ...atlas, visibility, ...(isRecord(r) && { [VAULT_RECORD_KEY]: r }) } }); // prettier-ignore
  if (!isRecord(record)) return next(undefined);
  const wasEdited = record.check !== (await hashWithoutRecord(text));
  const changed = { ...record, asks, gave: visibility };
  return next(wasEdited ? changed : { ...changed, check: await hashWithoutRecord(next(changed)) });
}

async function readVaultRecord(text: string): Promise<(VaultRecord & { edited: boolean }) | null> {
  let atlas: unknown;
  try {
    atlas = parseFrontmatter(text).data.atlas;
  } catch {
    return null;
  }
  if (!isRecord(atlas) || !hasVaultSourceMarker(atlas)) return null;
  const r = atlas[VAULT_RECORD_KEY];
  if (!isRecord(r)) return null;
  const { path, hash, type, pictures, asks, gave, check } = r;
  if (typeof path !== "string" || typeof hash !== "string" || typeof type !== "string") return null;
  return {
    path,
    hash,
    type,
    ...(isRecord(pictures) ? { pictures: pictures as Record<string, string> } : {}),
    ...(typeof asks === "string" ? { asks } : {}),
    ...(typeof gave === "string" ? { gave } : {}),
    edited: check !== (await hashWithoutRecord(text)),
  };
}

/**
 * This computer's sync map, corrected by the records in the atlas's notes: a
 * note another computer synced is known here too. Where both know the same
 * version of a vault note, the map's path counts: it may know a later rename.
 */
export async function withVaultRecords(
  map: SyncMap,
  notes: readonly { id: string; text: string }[],
): Promise<SyncMap> {
  const out: SyncMap = { ...map };
  const pathOf = new Map(Object.entries(map).map(([path, { id }]) => [id, path]));
  const placed = new Set<string>();
  for (const { id, text } of notes) {
    const record = await readVaultRecord(text);
    if (!record) continue;
    const mine = pathOf.get(id);
    const at = mine !== undefined && map[mine].approvedHash === record.hash ? mine : record.path;
    // A copy of a synced note: only one of them can be the vault's.
    if (placed.has(at)) continue;
    placed.add(at);
    if (mine !== undefined && mine !== at && !placed.has(mine)) delete out[mine];
    out[at] = {
      id,
      baseType: record.type,
      approvedHash: record.hash,
      syncedFileHash: record.edited ? "edited" : await hashContent(text),
      ...(record.pictures ? { pictures: record.pictures } : {}),
      ...(record.asks ? { vaultAsks: record.asks } : {}),
      ...(record.gave ? { gave: record.gave } : {}),
    };
  }
  return out;
}

/** A pasted note's text without a record it was copied with: it isn't that vault note. */
export function withoutVaultRecord(text: string): string {
  const { data, content } = parseFrontmatter(text);
  if (!isRecord(data.atlas) || !(VAULT_RECORD_KEY in data.atlas)) return text;
  const { [VAULT_RECORD_KEY]: _record, ...atlas } = data.atlas;
  return stringifyFrontmatter(content, { ...data, atlas });
}
