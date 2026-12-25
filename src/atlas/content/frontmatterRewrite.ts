import { parseFrontmatter, stringifyFrontmatter } from "./frontmatter";

export interface AtlasFieldPatch {
  /** Top-level `title`, written first. */
  title?: string;
  id?: string;
  type?: string;
  visibility?: string;
  summary?: string;
  /** `atlas.source`: Sync's vault marker (`src/atlas/import/vaultSourceMarker.ts`). */
  source?: string;
  /** `atlas.vaultName`: the vault file name (`./vaultFileName.ts`). */
  vaultName?: string;
  tagsAdd?: string[];
}

export function normaliseTags(existing: unknown): string[] {
  if (Array.isArray(existing)) return existing.filter((t): t is string => typeof t === "string");
  if (typeof existing === "string" && existing.trim()) return [existing.trim()];
  return [];
}

export function rewriteFrontmatter(rawFile: string, patch: AtlasFieldPatch): string {
  const { data, content } = parseFrontmatter(rawFile);

  const atlas: Record<string, unknown> = {
    ...((data.atlas as Record<string, unknown>) ?? {}),
  };
  if (patch.id !== undefined) atlas.id = patch.id;
  if (patch.type !== undefined) atlas.type = patch.type;
  if (patch.visibility !== undefined) atlas.visibility = patch.visibility;
  if (patch.summary !== undefined) atlas.summary = patch.summary;
  if (patch.source !== undefined) atlas.source = patch.source;
  if (patch.vaultName !== undefined) atlas.vaultName = patch.vaultName;

  const next: Record<string, unknown> =
    patch.title !== undefined ? { title: patch.title, ...data, atlas } : { ...data, atlas };
  if (patch.title !== undefined) next.title = patch.title;

  if (patch.tagsAdd && patch.tagsAdd.length > 0) {
    const tags = normaliseTags(data.tags);
    for (const t of patch.tagsAdd) {
      if (typeof t === "string" && t && !tags.includes(t)) tags.push(t);
    }
    next.tags = tags;
  }

  return stringifyFrontmatter(content, next);
}
