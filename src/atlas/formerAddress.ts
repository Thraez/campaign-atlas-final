/**
 * Links that last (R-107): the ids a note or a map had before, `formerIds` in the content.
 *
 * An old id may be the very name the DM took away, so the site never says it. What ships is a
 * mark of it, made one way and slowly, which only somebody who already has the old link can match.
 *
 * Relative imports only: the build and the dev server's config load this file.
 */
import type { AtlasProject } from "./content/schema";

export type AddressKind = "map" | "entity";

const ROUNDS = 200_000;

/** What a mark looks like. The shape scan lets nothing else through (`check-artifact-shape.ts`). */
export const FORMER_MARK = /^[0-9a-f]{32}$/;

/** The former ids a note's `atlas:` block gives, as `readNote` reads its other lists. */
export function formerIdsOf(atlas: Record<string, unknown>): string[] {
  const v = atlas.formerIds;
  const ids = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string");
  return [...new Set(ids.map((x) => x.trim()).filter(Boolean))];
}

/** The mark of a former id, another one in each campaign. */
export async function formerMark(kind: AddressKind, id: string, campaign: string): Promise<string> {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey("raw", bytes(id), "PBKDF2", false, ["deriveBits"]);
  const salt = bytes(`campaign-atlas former ${kind} ${campaign}`);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: ROUNDS, hash: "SHA-256" },
    key,
    128,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The query of a link with today's ids in place of former ones, or null when nothing changes.
 * An id this atlas has is never looked up.
 */
export async function currentAddress(
  { maps, entities, campaign }: Pick<AtlasProject, "maps" | "entities" | "campaign">,
  search: string,
): Promise<string | null> {
  const params = new URLSearchParams(search);
  let changed = false;
  for (const [kind, items] of [
    ["map", maps],
    ["entity", entities],
  ] as const) {
    const id = params.get(kind);
    if (!id || items.some((x) => x.id === id) || !items.some((x) => x.former)) continue;
    // A page that isn't on a secure address can't work marks out: the link is "not found" there.
    const mark = await formerMark(kind, id, campaign?.id ?? "").catch(() => null);
    const now = items.find((x) => mark && Array.isArray(x.former) && x.former.includes(mark));
    if (!now) continue;
    params.set(kind, now.id);
    changed = true;
  }
  return changed ? params.toString() : null;
}
