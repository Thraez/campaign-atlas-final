/**
 * Where an entry is, in words: the maps it sits on from the inside out
 * ("Brindlecross, Oskmark"), the place it belongs to, or the map the DM filed
 * it under. Worked out from the loaded atlas alone, so it can only name what this campaign already ships.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import type { AtlasProject, Entity } from "@/atlas/content/schema";
import { isBelonging, spotsOf } from "./inside";

type Project = Pick<AtlasProject, "entities" | "placements" | "maps">;

/** Enough to know the spot; a longer trail says less. */
const MAX_NAMES = 2;

const cache = new WeakMap<Project, Map<string, string>>();

/** A map's name and those of the maps around it, from the inside out. Empty for a map that isn't here. */
export function mapTrail(project: Pick<AtlasProject, "maps">, mapId: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  const find = (id: string | undefined) => project.maps.find((m) => m.id === id);
  for (let m = find(mapId); m && !seen.has(m.id); m = m.parent ? find(m.parent) : undefined) {
    seen.add(m.id);
    names.push(m.name);
  }
  return names;
}

function build(project: Project): Map<string, string> {
  const titles = new Map(project.entities.map((e) => [e.id, e.title]));
  const trails = new Map(project.maps.map((m) => [m.id, mapTrail(project, m.id)]));
  const trail = (mapId: string) => trails.get(mapId) ?? [];
  const spot = new Map<string, string[]>();
  for (const p of spotsOf(project)) if (!spot.has(p.entityId)) spot.set(p.entityId, trail(p.mapId));

  const out = new Map<string, string>();
  for (const e of project.entities) {
    let names = spot.get(e.id) ?? [];
    if (names.length === 0) {
      const home = e.relationships?.find((r) => isBelonging(r.type) && titles.has(r.entity));
      if (home) names = [titles.get(home.entity)!, ...(spot.get(home.entity) ?? [])];
    }
    if (names.length === 0) names = (e.inMapIds ?? []).map(trail).find((t) => t.length > 0) ?? [];
    // A town's own map says nothing about where the town is.
    const said = names
      .filter((n, i) => n !== e.title && names.indexOf(n) === i)
      .slice(0, MAX_NAMES);
    if (said.length > 0) out.set(e.id, said.join(", "));
  }
  return out;
}

/** "Brindlecross, Oskmark", or null when the atlas doesn't place the entry. */
export function whereIs(project: Project, entity: Pick<Entity, "id">): string | null {
  let all = cache.get(project);
  if (!all) cache.set(project, (all = build(project)));
  return all.get(entity.id) ?? null;
}
