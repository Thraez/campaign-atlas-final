/**
 * What a note is called on its card: as on its pin. A pin can have a name of its own
 * ("Name on the map"), for one a place in disguise.
 *
 * - Reached through a pin: that pin's name.
 * - Any other way (a link, search, an area, the address): the name all its pins share; with pins
 *   that don't agree, the note's title.
 *
 * This hides nothing: the title is still in the atlas, in search, lists and links.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import type { Entity, MapPlacement } from "../content/schema";

/** Enough of a pin to know it again. */
export type PinSpot = Pick<MapPlacement, "entityId" | "mapId" | "x" | "y">;

/**
 * The note with the name its card shows as its title; the note itself when that is its title.
 * For showing only: what is worked out from a title (`mapsToEnter`, `whereIs`) wants the note.
 */
export function namedAsPin(
  entity: Entity,
  placements: readonly MapPlacement[],
  through?: PinSpot | null,
): Entity {
  const pins = placements.filter((p) => p.entityId === entity.id);
  const pressed =
    through?.entityId === entity.id &&
    pins.find((p) => p.mapId === through.mapId && p.x === through.x && p.y === through.y);
  const names = new Set((pressed ? [pressed] : pins).map((p) => p.label || entity.title));
  const [name] = names;
  return names.size === 1 && name !== entity.title ? { ...entity, title: name } : entity;
}
