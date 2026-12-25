/**
 * Single source of truth for the entity-visibility vocabulary.
 *
 * `visibility` decides what ships to players, so every place that validates,
 * filters, or gates on it must agree on the exact same value set. Rather than
 * re-listing `["player", "dm", "hidden", "rumor"]` (or the `dm | hidden` secret
 * subset) in a dozen files where one could silently drift from another, they
 * all import from here.
 *
 * Lives in `src/` (not `scripts/`) because the app cannot import from the build
 * tooling, but the build tooling can — and does — import from `src/`. The
 * `scripts/atlas/visibility.ts` shim re-exports these under their historical
 * names so the build pipeline's import paths never had to change.
 */
import type { EntityVisibility } from "./schema";

/** Every accepted `atlas.visibility` value, in canonical order. */
export const ALL_VISIBILITY: readonly EntityVisibility[] = ["player", "dm", "hidden", "rumor"];

/**
 * The same values from most to least visible, the order the editor's
 * region, route and sound-area visibility menus list them in.
 */
export const VISIBILITY_MENU_ORDER: readonly EntityVisibility[] = ["player", "rumor", "dm", "hidden"];

/** The same values as a Set, for O(1) membership checks. */
export const VALID_VISIBILITY: ReadonlySet<EntityVisibility> = new Set(ALL_VISIBILITY);

/**
 * Visibilities that MAY appear in player-shipped artifacts. Everything not in
 * this set is DM-only. `rumor` is player-visible — the players have heard the
 * rumour even if it turns out false.
 */
export const PLAYER_VISIBLE_VISIBILITY: ReadonlySet<EntityVisibility> = new Set<EntityVisibility>([
  "player",
  "rumor",
]);

/** True when `v` may ship to players. */
export function isPlayerVisible(v: EntityVisibility): boolean {
  return PLAYER_VISIBLE_VISIBILITY.has(v);
}

/**
 * The one secret-note rule (arch-08): a note must never reach players when its
 * visibility doesn't ship (`dm`, `hidden`) or its `atlas:` block has a
 * `publish` that isn't exactly `true`: `false`, and also `no`, `"false"` or an
 * empty value, which YAML doesn't read as false. `readNote`, `entityIsSecret` (the editor preview) and the
 * per-campaign resolver all ask this. `atlas` is the note's `atlas:` block as
 * read (anything; a non-mapping has no `publish`). Lives here, not in
 * `readNote.ts`, so player code can use it without pulling in the YAML parser.
 */
export function noteIsSecret(visibility: EntityVisibility, atlas: unknown): boolean {
  const publish =
    typeof atlas === "object" && atlas !== null && !Array.isArray(atlas)
      ? (atlas as Record<string, unknown>).publish
      : undefined;
  return !isPlayerVisible(visibility) || (publish !== undefined && publish !== true);
}

/** True when `v` must never reach players (DM-only: `dm` | `hidden`). */
export function isSecretVisibility(v: EntityVisibility): boolean {
  return !isPlayerVisible(v);
}

/**
 * Spoiler-leak rule for world.yaml links (eval-46): a region or route that
 * ships to players and names an entity leaks it unless that entity is
 * player-visible too. An unknown entity (`undefined`) counts as a leak. The
 * build, Publish Check and the region/route drafts all ask this.
 */
export function linkLeaksToPlayers(
  itemVisibility: EntityVisibility,
  targetVisibility: EntityVisibility | undefined,
): boolean {
  return isPlayerVisible(itemVisibility) && !(targetVisibility && isPlayerVisible(targetVisibility));
}

/** How a leak message names the target: "dm entity", "unknown entity". */
export function linkTargetLabel(targetVisibility: EntityVisibility | undefined): string {
  return `${targetVisibility ?? "unknown"} entity`;
}

/** Narrowing guard: is an arbitrary value one of the accepted visibilities? */
export function isValidVisibility(v: unknown): v is EntityVisibility {
  return typeof v === "string" && (VALID_VISIBILITY as ReadonlySet<string>).has(v);
}

/**
 * The visibility of a world.yaml region, route or sound-only area: its own
 * value when valid, otherwise `dm`. A missing key is `dm` too, so an item
 * nobody marked never ships (ADR-0001 addendum, Isak 2026-11-07). The loader,
 * the player build, the editor's player lens, its menus and its world.yaml
 * writer all ask this, so they can't disagree.
 */
export function worldItemVisibility(v: unknown): EntityVisibility {
  return isValidVisibility(v) ? v : "dm";
}
