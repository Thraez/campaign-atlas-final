/**
 * What is inside a place (R-61): the monuments, people, places and maps a
 * region's or a place's story lists.
 *
 * Worked out in the browser from the loaded atlas alone, so it can only ever
 * list what already ships to this campaign. An entry covers:
 * - every region linked to it, and
 * - the whole of a map with its id or its name (a note called "Oskmark" is
 *   the story of the map Oskmark).
 * Inside an area are the pins and linked regions whose place is in it, the
 * child maps framed in it, and everything on those. An entry whose
 * relationship says it lives, sits or belongs somewhere is inside that place, and
 * so is one the DM filed under a map (`inMapIds`) when that whole map is.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import type {
  AtlasProject,
  Entity,
  MapDocument,
  MapPlacement,
  Point,
  Region,
} from "@/atlas/content/schema";
import { categoryForType } from "@/atlas/content/entityCategory";
import { frameOutline } from "@/atlas/ocean/mapTree";
import { bboxOf, pointInPolygon } from "@/atlas/geometry/polygon";

export interface Inside {
  /** Notes of type `monument` with a picture. */
  monuments: Entity[];
  people: Entity[];
  places: Entity[];
  /** Everything else: factions, events, items, lore. */
  others: Entity[];
  maps: MapDocument[];
}

/** Relationship types that mean "this entry is in that place". */
const BELONGS = new Set([
  "belongs_to",
  "lives_in",
  "lives_at",
  "resides_in",
  "located_in",
  "located_at",
  "based_in",
  "based_at",
  "works_in",
  "works_at",
  "found_in",
  "found_at",
]);

export function isBelonging(type: string): boolean {
  return BELONGS.has(
    type
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_"),
  );
}

export const isMonument = (e: Entity) => e.type.toLowerCase() === "monument" && !!e.images[0];

type Project = Pick<AtlasProject, "entities" | "placements" | "maps">;

interface Index {
  entities: Map<string, Entity>;
  /** Place id to the ids that belong to it. */
  belongs: Map<string, string[]>;
  /** Map id to the entries filed under it. */
  filed: Map<string, string[]>;
  children: Map<string, MapDocument[]>;
  mapsOf: (e: Entity) => MapDocument[];
}

const indexes = new WeakMap<Project, Index>();

function indexOf(project: Project): Index {
  const cached = indexes.get(project);
  if (cached) return cached;
  const add = <V>(m: Map<string, V[]>, key: string, v: V) => {
    const list = m.get(key);
    if (list) list.push(v);
    else m.set(key, [v]);
  };
  const entities = new Map(project.entities.map((e) => [e.id, e]));
  const belongs = new Map<string, string[]>();
  const filed = new Map<string, string[]>();
  for (const e of project.entities) {
    for (const r of e.relationships ?? []) if (isBelonging(r.type)) add(belongs, r.entity, e.id);
    for (const m of e.inMapIds ?? []) add(filed, m, e.id);
  }
  const children = new Map<string, MapDocument[]>();
  const byName = new Map<string, MapDocument[]>();
  for (const m of project.maps) {
    if (m.parent) add(children, m.parent, m);
    add(byName, m.name.trim().toLowerCase(), m);
  }
  const mapsOf = (e: Entity) => {
    const named = byName.get(e.title.trim().toLowerCase()) ?? [];
    // Two worlds can each have a "Harbour": only the note's own world counts.
    return project.maps.filter(
      (m) => (m.id === e.id || named.includes(m)) && (!e.world || m.worldId === e.world),
    );
  };
  const index = { entities, belongs, filed, children, mapsOf };
  indexes.set(project, index);
  return index;
}

/** The note that tells a map's story, if one ships: the reverse of "a map with its name". */
export function noteOfMap(project: Project, map: MapDocument): Entity | undefined {
  const { mapsOf } = indexOf(project);
  return (
    project.entities.find((e) => e.id === map.id && mapsOf(e).includes(map)) ??
    project.entities.find((e) => mapsOf(e).includes(map))
  );
}

const middle = (points: Point[]): Point | null => {
  const b = bboxOf(points);
  return b ? [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2] : null;
};

const boxArea = (points: Point[]): number => {
  const b = bboxOf(points);
  return b ? (b.maxX - b.minX) * (b.maxY - b.minY) : 0;
};

function collect(
  project: Project,
  areas: { map: MapDocument; within: Point[] | null }[],
  selfId: string | null,
): Inside {
  const { entities, belongs, filed, children } = indexOf(project);
  const found = new Set<string>();
  const maps = new Map<string, MapDocument>();
  const self = new Set(areas.filter((a) => !a.within).map((a) => a.map.id));
  const seen = new Set<string>();

  const visit = (map: MapDocument, within: Point[] | null) => {
    if (!within) {
      if (seen.has(map.id)) return;
      seen.add(map.id);
      for (const id of filed.get(map.id) ?? []) found.add(id);
    }
    const has = (p: Point | null) => !!p && (!within || pointInPolygon(p[0], p[1], within));
    // A shape is inside when its middle is and it is no bigger than the area:
    // a province isn't inside the village at its centre.
    const holds = (shape: Point[]) =>
      has(middle(shape)) && (!within || boxArea(shape) <= boxArea(within));
    for (const p of project.placements) {
      if (p.mapId === map.id && has([p.x, p.y])) found.add(p.entityId);
    }
    for (const r of map.regions ?? []) {
      if (r.entityId && holds(r.points)) found.add(r.entityId);
    }
    for (const child of children.get(map.id) ?? []) {
      const outline = child.frame && frameOutline(child.frame);
      if (!outline || !holds(outline)) continue;
      if (!self.has(child.id)) maps.set(child.id, child);
      visit(child, null);
    }
  };
  for (const a of areas) visit(a.map, a.within);

  // Who lives in a place that is inside is inside too.
  const queue = [...found, ...(selfId ? [selfId] : [])];
  for (let i = 0; i < queue.length; i++) {
    for (const id of belongs.get(queue[i]) ?? []) {
      if (found.has(id)) continue;
      found.add(id);
      queue.push(id);
    }
  }
  if (selfId) found.delete(selfId);

  const out: Inside = { monuments: [], people: [], places: [], others: [], maps: [] };
  for (const id of found) {
    const e = entities.get(id);
    if (!e) continue;
    const category = categoryForType(e.type);
    if (isMonument(e)) out.monuments.push(e);
    else if (category === "characters") out.people.push(e);
    else if (category === "locations") out.places.push(e);
    else out.others.push(e);
  }
  const byTitle = (a: Entity, b: Entity) => a.title.localeCompare(b.title);
  out.monuments.sort(byTitle);
  out.people.sort(byTitle);
  out.places.sort(byTitle);
  out.others.sort(byTitle);
  out.maps = [...maps.values()].sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

const spots = new WeakMap<Project, MapPlacement[]>();

/**
 * Where each entry is: its pins, or for one with none the middle of each region
 * linked to it, so a region's story can be shown on the map like a pin's.
 */
export function spotsOf(project: Project): MapPlacement[] {
  const cached = spots.get(project);
  if (cached) return cached;
  const pinned = new Set(project.placements.map((p) => p.entityId));
  const out = [...project.placements];
  for (const map of project.maps) {
    for (const r of map.regions ?? []) {
      const at = r.entityId && !pinned.has(r.entityId) ? middle(r.points) : null;
      if (!at) continue;
      out.push({
        id: `region:${map.id}/${r.id}`,
        entityId: r.entityId!,
        mapId: map.id,
        x: at[0],
        y: at[1],
      } as MapPlacement);
    }
  }
  spots.set(project, out);
  return out;
}

/** The maps an entry is the story of: those with its id or its name, in its world. */
export function mapsOfNote(project: Project, entity: Entity): MapDocument[] {
  return indexOf(project).mapsOf(entity);
}

/** The maps a story leads to: the ones it is the story of, and the ones its pins open (R-83). */
export function mapsToEnter(project: Project, entity: Entity): MapDocument[] {
  const opened = new Set(
    project.placements.flatMap((p) =>
      p.entityId === entity.id && p.opensMapId ? [p.opensMapId] : [],
    ),
  );
  const own = mapsOfNote(project, entity);
  return [...own, ...project.maps.filter((m) => opened.has(m.id) && !own.includes(m))];
}

/** What is inside the place `entity` tells about. */
export function insideOf(project: Project, entity: Entity): Inside {
  const { mapsOf } = indexOf(project);
  const areas = [
    ...mapsOf(entity).map((map) => ({ map, within: null })),
    ...project.maps.flatMap((map) =>
      (map.regions ?? [])
        .filter((r) => r.entityId === entity.id)
        .map((r) => ({ map, within: r.points })),
    ),
  ];
  return collect(project, areas, entity.id);
}

/** What is inside a region that has no note of its own. */
export function insideOfRegion(project: Project, map: MapDocument, region: Region): Inside {
  return collect(project, [{ map, within: region.points }], region.entityId ?? null);
}

export function isEmptyInside(i: Inside): boolean {
  return (
    i.monuments.length + i.people.length + i.places.length + i.others.length + i.maps.length === 0
  );
}
