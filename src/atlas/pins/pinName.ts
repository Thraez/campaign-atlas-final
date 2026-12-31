/**
 * What a note is called on its card: as on its pin. A pin can have a name of its own
 * ("Name on the map"), for one a place in disguise.
 *
 * - Reached through a pin: that pin's name.
 * - Any other way (a link, search, an area, the address): the name all its pins share; with pins
 *   that don't agree, the note's title.
 *
 * This hides nothing: the title is still in the atlas, in search, lists and links. A search finds
 * the pins' own names too (`pinNamesOf`) and shows them beside the title.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import type { AtlasProject, Entity, MapPlacement } from "../content/schema";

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

type Project = Pick<AtlasProject, "entities" | "placements">;
const cache = new WeakMap<Project, ReadonlyMap<string, readonly string[]>>();
const NONE: readonly string[] = [];

function namesByNote({ entities, placements }: Project) {
  const titles = new Map(entities.map((e) => [e.id, e.title]));
  const names = new Map<string, string[]>();
  for (const { entityId, label } of placements) {
    if (!label || label === titles.get(entityId)) continue;
    const own = names.get(entityId) ?? [];
    if (!own.includes(label)) names.set(entityId, [...own, label]);
  }
  return names;
}

/**
 * The names a note's pins have that aren't its title, each once. Worked out from the pins of the
 * loaded atlas, so a pin that players don't get isn't named: the build leaves it out of their atlas.
 * Never put these in the search index.
 */
export function pinNamesOf(project: Project, id: string): readonly string[] {
  let all = cache.get(project);
  if (!all) cache.set(project, (all = namesByNote(project)));
  return all.get(id) ?? NONE;
}
