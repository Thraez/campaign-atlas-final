/**
 * Every change the new editor can make (ADR-0005): pure functions from one
 * source set to the next. Nothing here touches the store, the disk or the DOM.
 * Unchanged files keep their object identity, which is how the store knows
 * what to save. A command that can't be done throws `CommandError`, whose
 * message is shown to the DM as is.
 *
 * New maps, pins and routes start hidden from players (`dm`).
 */
import type { MapScale, Point } from "@/atlas/content/schema";
import type {
  CampaignMapV2,
  FrameV2,
  MapState,
  MapV2,
  OceanPlacementV2,
  PinV2,
  RouteV2,
  VisibilityValue,
  WorldFileV2,
} from "@/atlas/content/schemaV2";
import type { EntityVisibility } from "@/atlas/content/schema";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import { isSafeWorldId, type SourceSet } from "@/atlas/content/v2SourceSet";

export class CommandError extends Error {}

export type Command = (set: SourceSet) => SourceSet;

const round = (n: number, places: number) => {
  const f = 10 ** places;
  return Math.round(n * f) / f + 0;
};
export const roundPoint = (p: Point): Point => [round(p[0], 1), round(p[1], 1)];

/** `The Old Mill` -> `the-old-mill`, with a suffix while `taken` says so. */
export function freeId(name: string, taken: (id: string) => boolean, fallback: string): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || fallback;
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}

// ── Reading ────────────────────────────────────────────────────────────────

export interface FoundMap {
  world: string;
  map: MapV2;
}

export function allMaps(set: SourceSet): FoundMap[] {
  return set.atlas.worlds.flatMap((world) =>
    (set.worlds.get(world)?.maps ?? []).map((map) => ({ world, map })),
  );
}

export function findMap(set: SourceSet, id: string): FoundMap | undefined {
  return allMaps(set).find((m) => m.map.id === id);
}

function needMap(set: SourceSet, id: string): FoundMap {
  const m = findMap(set, id);
  if (!m) throw new CommandError("That map is gone.");
  return m;
}

/** The map and every map below it. */
export function subtree(set: SourceSet, id: string): Set<string> {
  const out = new Set([id]);
  const maps = allMaps(set);
  for (let grew = true; grew;) {
    grew = false;
    for (const { map } of maps) {
      if (map.parent !== undefined && out.has(map.parent) && !out.has(map.id)) {
        out.add(map.id);
        grew = true;
      }
    }
  }
  return out;
}

// ── Building blocks ────────────────────────────────────────────────────────

function withWorld(set: SourceSet, id: string, change: (w: WorldFileV2) => WorldFileV2): SourceSet {
  const world = set.worlds.get(id);
  if (!world) throw new CommandError("That world is gone.");
  return { ...set, worlds: new Map(set.worlds).set(id, change(world)) };
}

function withMap(set: SourceSet, id: string, change: (m: MapV2) => MapV2): SourceSet {
  const { world } = needMap(set, id);
  return withWorld(set, world, (w) => ({
    ...w,
    maps: w.maps.map((m) => (m.id === id ? change(m) : m)),
  }));
}

const cleanPlacement = (p: OceanPlacementV2): OceanPlacementV2 => {
  if (!(p.scale > 0)) throw new CommandError("The scale must be more than 0.");
  return {
    map: p.map,
    x: round(p.x, 1),
    y: round(p.y, 1),
    scale: Math.max(0.0001, round(p.scale, 4)),
    rotation: round(p.rotation, 1),
  };
};

const cleanFrame = (f: FrameV2): FrameV2 => {
  if (!(f.width > 0 && f.height > 0)) throw new CommandError("The frame needs a size.");
  return {
    x: round(f.x, 2),
    y: round(f.y, 2),
    width: Math.max(0.01, round(f.width, 2)),
    height: Math.max(0.01, round(f.height, 2)),
    rotation: round(f.rotation, 1),
  };
};

/** The zoom at which `frame` fills the shorter side of a 1280 x 800 canvas (ADR-0006, E5). */
export function defaultEnterZoom(frame: Pick<FrameV2, "width" | "height">): number {
  return round(Math.log2(800 / Math.min(frame.width, frame.height)), 2);
}

/** A frame a third as wide as its parent, in the middle, with the child's proportions. */
export function defaultFrame(
  child: { width: number; height: number },
  parent: { width: number; height: number },
  at: Point = [parent.width / 2, parent.height / 2],
): FrameV2 {
  const k = Math.min(parent.width / child.width, parent.height / child.height) / 3;
  const width = child.width * k;
  const height = child.height * k;
  return { x: at[0] - width / 2, y: at[1] - height / 2, width, height, rotation: 0 };
}

/** A map placed in the middle of the ocean, at most a third of it. */
export function defaultPlacement(
  set: SourceSet,
  map: { id: string; width: number; height: number },
  at: Point = [set.atlas.ocean.width / 2, set.atlas.ocean.height / 2],
): OceanPlacementV2 {
  const { ocean } = set.atlas;
  const scale = Math.min(1, ocean.width / map.width / 3, ocean.height / map.height / 3);
  return {
    map: map.id,
    x: at[0] - (map.width * scale) / 2,
    y: at[1] - (map.height * scale) / 2,
    scale,
    rotation: 0,
  };
}

// ── Maps ───────────────────────────────────────────────────────────────────

export interface NewMap {
  id: string;
  name: string;
  image: { src: string; width: number; height: number };
  scale: MapScale;
  where:
    | { kind: "ocean"; world: { id: string; newName?: string }; at?: Point }
    | { kind: "inside"; parent: string; at?: Point };
}

/** The zoom range a new map gets (ADR-0006, E3). */
export function defaultZoom(width: number, height: number) {
  return { min: Math.min(0, -Math.ceil(Math.log2(Math.max(width, height) / 1024))) + 0, max: 2 };
}

export const newMapId = (set: SourceSet, name: string) =>
  freeId(name, (id) => findMap(set, id) !== undefined, "map");

/** A world id no world and no content folder uses. */
export const newWorldId = (set: SourceSet, folders: readonly string[], name: string) =>
  freeId(
    name,
    (id) =>
      !isSafeWorldId(id) ||
      set.worlds.has(id) ||
      folders.some((f) => f.toLowerCase() === id.toLowerCase()),
    "world",
  );

export const addMap =
  (m: NewMap): Command =>
  (set) => {
    const name = m.name.trim();
    if (!name) throw new CommandError("Give the map a name.");
    if (findMap(set, m.id)) throw new CommandError(`There is already a map "${m.id}".`);
    const { width, height, src } = m.image;
    const map: MapV2 = {
      id: m.id,
      name,
      width,
      height,
      visibility: "dm",
      layers: [{ id: "base", src, x: 0, y: 0, width, height }],
      scale: m.scale,
      zoom: defaultZoom(width, height),
    };
    if (m.where.kind === "inside") {
      const parent = needMap(set, m.where.parent);
      const frame = cleanFrame(defaultFrame(map, parent.map, m.where.at));
      return withWorld(set, parent.world, (w) => ({
        ...w,
        maps: [
          ...w.maps,
          { ...map, parent: parent.map.id, frame, enterZoom: defaultEnterZoom(frame) },
        ],
      }));
    }
    const { id: worldId, newName } = m.where.world;
    let next = set;
    if (newName !== undefined) {
      if (set.worlds.has(worldId)) throw new CommandError(`There is already a world "${worldId}".`);
      next = {
        ...set,
        atlas: { ...set.atlas, worlds: [...set.atlas.worlds, worldId] },
        worlds: new Map(set.worlds).set(worldId, {
          schemaVersion: 2,
          world: { id: worldId, name: newName.trim() || name },
          maps: [],
        }),
      };
    }
    next = withWorld(next, worldId, (w) => ({ ...w, maps: [...w.maps, map] }));
    const placement = cleanPlacement(defaultPlacement(set, map, m.where.at));
    return { ...next, atlas: { ...next.atlas, onOcean: [...next.atlas.onOcean, placement] } };
  };

export const setPlacement =
  (placement: OceanPlacementV2): Command =>
  (set) => ({
    ...set,
    atlas: {
      ...set.atlas,
      onOcean: set.atlas.onOcean.map((p) =>
        p.map === placement.map ? cleanPlacement(placement) : p,
      ),
    },
  });

/** The zoom a map opens at follows its frame, until the DM sets one of their own. */
export const setFrame =
  (mapId: string, frame: FrameV2): Command =>
  (set) =>
    withMap(set, mapId, (m) => {
      const next = cleanFrame(frame);
      const follows = m.frame && m.enterZoom === defaultEnterZoom(m.frame);
      return { ...m, frame: next, ...(follows && { enterZoom: defaultEnterZoom(next) }) };
    });

export type MapPatch = Partial<Pick<MapV2, "name" | "scale" | "zoom" | "enterZoom">>;

export const updateMap =
  (mapId: string, patch: MapPatch): Command =>
  (set) => {
    if (patch.name !== undefined && !patch.name.trim()) {
      throw new CommandError("A map needs a name.");
    }
    if (patch.scale && !(patch.scale.unitsPerPixel > 0)) {
      throw new CommandError("The scale must be more than 0.");
    }
    if (patch.zoom && patch.zoom.min > patch.zoom.max) {
      throw new CommandError("The furthest zoom can't be closer than the closest zoom.");
    }
    return withMap(set, mapId, (m) => ({ ...m, ...patch }));
  };

/** Put a map inside another map of its world. */
export const nestMap =
  (mapId: string, parentId: string): Command =>
  (set) => {
    const child = needMap(set, mapId);
    const parent = needMap(set, parentId);
    // Already there: a new frame would throw away where it was placed.
    if (child.map.parent === parentId) return set;
    if (subtree(set, mapId).has(parentId)) {
      throw new CommandError(`${child.map.name} can't go inside itself or a map inside it.`);
    }
    if (child.world !== parent.world) {
      throw new CommandError("A map can only go inside a map of the same world.");
    }
    const frame = cleanFrame(defaultFrame(child.map, parent.map));
    const next = withMap(set, mapId, (m) => ({
      ...m,
      parent: parentId,
      frame,
      enterZoom: defaultEnterZoom(frame),
    }));
    return {
      ...next,
      atlas: { ...next.atlas, onOcean: next.atlas.onOcean.filter((p) => p.map !== mapId) },
    };
  };

/** Take a map out of its parent and put it on the ocean. */
export const moveToOcean =
  (mapId: string): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    if (map.parent === undefined) return set;
    const next = withMap(set, mapId, ({ parent: _p, frame: _f, enterZoom: _e, ...rest }) => rest);
    const placement = cleanPlacement(defaultPlacement(set, map));
    return { ...next, atlas: { ...next.atlas, onOcean: [...next.atlas.onOcean, placement] } };
  };

/** Delete a map and every map inside it, with whatever names them elsewhere. */
export const deleteMap =
  (mapId: string): Command =>
  (set) => {
    const { world } = needMap(set, mapId);
    const gone = subtree(set, mapId);
    const next = withWorld(set, world, (w) => {
      const out: WorldFileV2 = { ...w, maps: w.maps.filter((m) => !gone.has(m.id)) };
      if (w.notes) {
        out.notes = Object.fromEntries(
          Object.entries(w.notes).map(([id, n]) => [
            id,
            n.belongsTo?.some((m) => gone.has(m))
              ? { ...n, belongsTo: n.belongsTo.filter((m) => !gone.has(m)) }
              : n,
          ]),
        );
      }
      return out;
    });
    const campaigns = new Map(set.campaigns);
    for (const [id, c] of set.campaigns) {
      if (!Object.keys(c.maps).some((m) => gone.has(m))) continue;
      const maps = Object.fromEntries(Object.entries(c.maps).filter(([m]) => !gone.has(m)));
      campaigns.set(id, { ...c, maps });
    }
    return {
      ...next,
      campaigns,
      atlas: next.atlas.onOcean.some((p) => gone.has(p.map))
        ? { ...next.atlas, onOcean: next.atlas.onOcean.filter((p) => !gone.has(p.map)) }
        : next.atlas,
    };
  };

// ── Pins ───────────────────────────────────────────────────────────────────

function withPin(
  set: SourceSet,
  mapId: string,
  index: number,
  change: (p: PinV2) => PinV2 | null,
): SourceSet {
  return withMap(set, mapId, (m) => {
    const pins = [...(m.pins ?? [])];
    const pin = pins[index];
    if (!pin) throw new CommandError("That pin is gone.");
    const next = change(pin);
    if (next) pins[index] = next;
    else pins.splice(index, 1);
    return { ...m, pins };
  });
}

export const addPin =
  (mapId: string, note: string, at: Point): Command =>
  (set) => {
    const [x, y] = roundPoint(at);
    return withMap(set, mapId, (m) => ({
      ...m,
      pins: [...(m.pins ?? []), { note, x, y, visibility: "dm" }],
    }));
  };

export const movePin =
  (mapId: string, index: number, at: Point): Command =>
  (set) => {
    const [x, y] = roundPoint(at);
    return withPin(set, mapId, index, (p) => ({ ...p, x, y }));
  };

export const setPinLabel =
  (mapId: string, index: number, label: string): Command =>
  (set) =>
    withPin(set, mapId, index, ({ label: _old, ...p }) =>
      label.trim() ? { ...p, label: label.trim() } : p,
    );

/** The routes that stop at this pin. A stop names a note, and means its first pin on the map. */
export function routesAtPin(map: MapV2, index: number): RouteV2[] {
  const note = map.pins?.[index]?.note;
  if (note === undefined || map.pins!.findIndex((p) => p.note === note) !== index) return [];
  return (map.routes ?? []).filter((r) =>
    r.waypoints.some((w) => !Array.isArray(w) && w.entityId === note),
  );
}

/**
 * Delete a pin. A route that stopped at it keeps its line, with a plain point
 * there, and becomes DM only: the pin may have been what hid it from players.
 */
export const deletePin =
  (mapId: string, index: number): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    const pin = map.pins?.[index];
    const stops = new Set(routesAtPin(map, index));
    const next = withPin(set, mapId, index, () => null);
    if (!pin || stops.size === 0) return next;
    return withMap(next, mapId, (m) => ({
      ...m,
      routes: m.routes?.map((r) =>
        stops.has(r)
          ? {
              ...r,
              visibility: "dm",
              waypoints: r.waypoints.map((w) =>
                !Array.isArray(w) && w.entityId === pin.note ? ([pin.x, pin.y] as Point) : w,
              ),
            }
          : r,
      ),
    }));
  };

// ── Routes ─────────────────────────────────────────────────────────────────

function withRoute(
  set: SourceSet,
  mapId: string,
  routeId: string,
  change: (r: RouteV2) => RouteV2 | null,
): SourceSet {
  return withMap(set, mapId, (m) => {
    if (!m.routes?.some((r) => r.id === routeId)) throw new CommandError("That route is gone.");
    return {
      ...m,
      routes: m.routes.flatMap((r) => {
        const next = r.id === routeId ? change(r) : r;
        return next ? [next] : [];
      }),
    };
  });
}

export type RouteFields = Pick<RouteV2, "name" | "mode" | "speed" | "color" | "dashed">;

export const newRouteId = (set: SourceSet, name: string) => {
  const taken = new Set(allMaps(set).flatMap(({ map }) => (map.routes ?? []).map((r) => r.id)));
  return freeId(name, (id) => taken.has(id), "route");
};

function checkRoute(r: Partial<RouteFields>): void {
  if (r.name !== undefined && !r.name.trim()) throw new CommandError("Give the route a name.");
  if (r.speed !== undefined && !(r.speed > 0)) {
    throw new CommandError("The speed must be more than 0.");
  }
}

export const addRoute =
  (mapId: string, id: string, fields: RouteFields, points: readonly Point[]): Command =>
  (set) => {
    checkRoute(fields);
    if (points.length < 2) throw new CommandError("A route needs at least 2 points.");
    return withMap(set, mapId, (m) => ({
      ...m,
      routes: [
        ...(m.routes ?? []),
        {
          id,
          ...fields,
          name: fields.name.trim(),
          waypoints: points.map(roundPoint),
          visibility: "dm",
        },
      ],
    }));
  };

export const updateRoute =
  (mapId: string, routeId: string, patch: Partial<RouteFields>): Command =>
  (set) => {
    checkRoute(patch);
    return withRoute(set, mapId, routeId, (r) => ({ ...r, ...patch }));
  };

export const moveWaypoint =
  (mapId: string, routeId: string, index: number, at: Point): Command =>
  (set) =>
    withRoute(set, mapId, routeId, (r) => ({
      ...r,
      waypoints: r.waypoints.map((w, i) => (i === index ? roundPoint(at) : w)),
    }));

export const deleteRoute =
  (mapId: string, routeId: string): Command =>
  (set) =>
    withRoute(set, mapId, routeId, () => null);

// ── Who sees it ────────────────────────────────────────────────────────────

export type VisibilityTarget =
  | { kind: "map"; mapId: string }
  | { kind: "pin"; mapId: string; index: number }
  | { kind: "route"; mapId: string; routeId: string };

/** The value written out per campaign, with one campaign changed. */
function perCampaign(
  set: SourceSet,
  old: VisibilityValue | undefined,
  campaign: string,
  value: EntityVisibility,
): VisibilityValue {
  return Object.fromEntries(
    set.atlas.campaigns.map((c) => [c, c === campaign ? value : visibilityFor(old, c)]),
  );
}

export const setVisibility =
  (target: VisibilityTarget, campaign: string, value: EntityVisibility): Command =>
  (set) => {
    const change = <T extends { visibility?: VisibilityValue }>(item: T): T => ({
      ...item,
      visibility: perCampaign(set, item.visibility, campaign, value),
    });
    if (target.kind === "map") return withMap(set, target.mapId, change);
    if (target.kind === "pin") return withPin(set, target.mapId, target.index, change);
    return withRoute(set, target.mapId, target.routeId, change);
  };

/** Whether a campaign has found a map. Its fog shapes are kept for when it is fogged again. */
export const setMapState =
  (campaign: string, mapId: string, state: MapState): Command =>
  (set) => {
    const c = set.campaigns.get(campaign);
    if (!c) throw new CommandError("That campaign is gone.");
    const old: CampaignMapV2 | undefined = Object.hasOwn(c.maps, mapId) ? c.maps[mapId] : undefined;
    return {
      ...set,
      campaigns: new Map(set.campaigns).set(campaign, {
        ...c,
        maps: { ...c.maps, [mapId]: { ...old, state } },
      }),
    };
  };
