/**
 * `revealed.json` (arch-2026-11/05): the ids the player search's "Recently
 * revealed" filter shows, `{ "ids": [...] }` and nothing else.
 *
 * Every player build writes it from the record in the content
 * (`build/revealedRecord.ts`), which Publish keeps (`editor-publish/reveals.ts`).
 * The ids are the notes players get now and didn't get from the last published
 * content: only ids shipping now, never one hidden since.
 *
 * It replaces the hook's old read of `.last-published.json`, a whole copy of
 * the previous atlas (since-hidden notes included), which is gitignored, so
 * the live site never had it, and which is now off the player allowlist.
 * The player allowlist (`playerFiles.ts`) keeps a `revealed.json` only when
 * `revealedFindings` is empty against the `atlas.json` beside it.
 */
export const REVEALED_FILE = "revealed.json";

/** The string `id`s of an atlas's `entities`; empty for anything else. */
function entityIds(atlas: unknown): Set<string> {
  const entities = (atlas as { entities?: unknown } | null)?.entities;
  const ids = new Set<string>();
  if (!Array.isArray(entities)) return ids;
  for (const e of entities) {
    const id = (e as { id?: unknown } | null)?.id;
    if (typeof id === "string") ids.add(id);
  }
  return ids;
}

/**
 * The ids of `current`'s notes that `baseline` lacks, sorted. Empty with no
 * baseline: on a first publish nothing is "newly" revealed.
 */
export function revealedIds(current: unknown, baseline: unknown | null): string[] {
  if (baseline == null) return [];
  const before = entityIds(baseline);
  return [...entityIds(current)].filter((id) => !before.has(id)).sort();
}

/**
 * Why `revealed` may not ship beside `atlas` (both parsed JSON): it is not
 * exactly `{ ids: string[] }`, or it names a note `atlas` lacks. Empty when it
 * may ship.
 */
export function revealedFindings(revealed: unknown, atlas: unknown): string[] {
  if (
    revealed === null ||
    typeof revealed !== "object" ||
    Array.isArray(revealed) ||
    Object.keys(revealed).join() !== "ids" ||
    !Array.isArray((revealed as { ids: unknown }).ids) ||
    !(revealed as { ids: unknown[] }).ids.every((id) => typeof id === "string")
  ) {
    return [`${REVEALED_FILE}: not { "ids": [string, ...] }`];
  }
  const shipping = entityIds(atlas);
  return (revealed as { ids: string[] }).ids
    .filter((id) => !shipping.has(id))
    .map((id) => `${REVEALED_FILE}: ${JSON.stringify(id)} is not a note of atlas.json`);
}
