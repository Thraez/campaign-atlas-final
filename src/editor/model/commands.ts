/**
 * Every change the new editor can make (ADR-0005): pure functions from one
 * source set to the next. Nothing here touches the store, the disk or the DOM.
 * Unchanged files keep their object identity, which is how the store knows
 * what to save. A command that can't be done throws `CommandError`, whose
 * message is shown to the DM as is.
 *
 * New maps, pins, routes and areas start hidden from players (`dm`).
 */
import type { GridOverlay, MapScale, PinPlacementStyle, Point } from "@/atlas/content/schema";
import { placementCorners } from "@/atlas/canvas/canvasGeometry";
import { polygonsTouch } from "@/atlas/geometry/polygon";
import type {
  CampaignFileV2,
  CampaignMapV2,
  FrameV2,
  LayerV2,
  MapState,
  MapV2,
  OceanPlacementV2,
  PinV2,
  RegionV2,
  RouteV2,
  SoundAreaV2,
  VisibilityValue,
  WaypointV2,
  WorldFileV2,
} from "@/atlas/content/schemaV2";
import type { EntityVisibility } from "@/atlas/content/schema";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import { isPlayerVisible, isValidVisibility } from "@/atlas/content/visibility";
import { isSafeWorldId, type SourceSet } from "@/atlas/content/v2SourceSet";
import { nameRefusal } from "./campaignNames";
import { areaProblem } from "./areas";
import { paint } from "./fog";

export class CommandError extends Error {}

export type Command = (set: SourceSet) => SourceSet;

export const round = (n: number, places: number) => {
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

export function needMap(set: SourceSet, id: string): FoundMap {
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

export function withWorld(
  set: SourceSet,
  id: string,
  change: (w: WorldFileV2) => WorldFileV2,
): SourceSet {
  const world = set.worlds.get(id);
  if (!world) throw new CommandError("That world is gone.");
  return { ...set, worlds: new Map(set.worlds).set(id, change(world)) };
}

export function withMap(set: SourceSet, id: string, change: (m: MapV2) => MapV2): SourceSet {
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

/** Places tried along each side of the ocean. */
const TRIES = 24;

/** The nearest place on the ocean where the map touches no other, or `p` itself when there is none. */
function inFreeWater(
  set: SourceSet,
  map: { width: number; height: number },
  p: OceanPlacementV2,
): OceanPlacementV2 {
  const { ocean, onOcean } = set.atlas;
  const others = onOcean.flatMap((o) => {
    const there = findMap(set, o.map)?.map;
    return there ? [placementCorners(o, there)] : [];
  });
  const isFree = (q: OceanPlacementV2) =>
    others.every((o) => !polygonsTouch(o, placementCorners(q, map)));
  if (isFree(p)) return p;
  const [w, h] = [ocean.width - map.width * p.scale, ocean.height - map.height * p.scale];
  const far = (q: OceanPlacementV2) => Math.hypot(q.x - p.x, q.y - p.y);
  const spots = Array.from({ length: (TRIES + 1) ** 2 }, (_, i) => ({
    ...p,
    x: (w * (i % (TRIES + 1))) / TRIES,
    y: (h * Math.floor(i / (TRIES + 1))) / TRIES,
  }));
  return spots.sort((a, b) => far(a) - far(b)).find(isFree) ?? p;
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

/** Names Windows keeps for devices: no file or folder can have them. */
export const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/;

/** A world id no world and no content folder uses. */
export const newWorldId = (set: SourceSet, folders: readonly string[], name: string) =>
  freeId(
    name,
    (id) =>
      !isSafeWorldId(id) ||
      DEVICE.test(id) ||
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
      // Its edge would lie on the land round it as a straight line (ADR-0009).
      const layers = map.layers.map((l) => ({ ...l, blend: { into: "land" as const } }));
      return withWorld(set, parent.world, (w) => ({
        ...w,
        maps: [
          ...w.maps,
          { ...map, layers, parent: parent.map.id, frame, enterZoom: defaultEnterZoom(frame) },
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
    const placement = cleanPlacement(inFreeWater(set, map, defaultPlacement(set, map, m.where.at)));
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

export type MapPatch = Partial<
  Pick<
    MapV2,
    | "name"
    | "scale"
    | "zoom"
    | "enterZoom"
    | "nameSide"
    | "grid"
    | "oceanColor"
    | "wrapX"
    | "soundscape"
  >
>;

/** Every cell is a line on the page: too many would freeze it, for players too. */
const MOST_CELLS = 150;

function checkGrid(map: MapV2, grid: GridOverlay): void {
  const least = Math.max(map.width, map.height) / MOST_CELLS;
  if (!(grid.size >= least)) {
    throw new CommandError(`A cell has to be at least ${Math.ceil(least)} pixels on this map.`);
  }
}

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
    if (patch.grid) checkGrid(needMap(set, mapId).map, patch.grid);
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
    // The side its name stood at went by what is painted on the map it leaves.
    const next = withMap(set, mapId, ({ nameSide: _n, ...m }) => ({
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

const withoutBlend = ({ blend: _b, ...rest }: LayerV2): LayerV2 => rest;

/**
 * Take a map out of its parent and put it on the ocean. There is no map round it there, so an edge
 * that faded into one is whole again.
 */
export const moveToOcean =
  (mapId: string): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    if (map.parent === undefined) return set;
    const next = withMap(
      set,
      mapId,
      ({ parent: _p, frame: _f, enterZoom: _e, nameSide: _n, ...rest }) => ({
        ...rest,
        layers: rest.layers.map((l) => (l.blend?.into === "land" ? withoutBlend(l) : l)),
      }),
    );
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
      ...closeDeadWays(next),
      campaigns,
      atlas: next.atlas.onOcean.some((p) => gone.has(p.map))
        ? { ...next.atlas, onOcean: next.atlas.onOcean.filter((p) => !gone.has(p.map)) }
        : next.atlas,
    };
  };

// ── Pins ───────────────────────────────────────────────────────────────────

export function withPin(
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

/** The map a pin opens; undefined: none. */
export const setPinOpens =
  (mapId: string, index: number, opensMap: string | undefined): Command =>
  (set) => {
    if (opensMap === mapId) throw new CommandError("The pin is on that map already.");
    if (opensMap !== undefined) needMap(set, opensMap);
    return withPin(set, mapId, index, ({ opensMap: _old, ...p }) =>
      opensMap === undefined ? p : { ...p, opensMap },
    );
  };

/** Pins that open a map that isn't there any more become plain pins. */
export function closeDeadWays(set: SourceSet): SourceSet {
  const maps = allMaps(set);
  const ids = new Set(maps.map((m) => m.map.id));
  const dead = (p: PinV2) => p.opensMap !== undefined && !ids.has(p.opensMap);
  let out = set;
  for (const { map } of maps) {
    if (!map.pins?.some(dead)) continue;
    out = withMap(out, map.id, (m) => ({
      ...m,
      pins: m.pins!.map((p) => {
        if (!dead(p)) return p;
        const { opensMap: _gone, ...plain } = p;
        return plain;
      }),
    }));
  }
  return out;
}

/** How a pin looks, where it differs from what its note's kind gives it. */
export const setPinStyle =
  (mapId: string, index: number, style: PinPlacementStyle | undefined): Command =>
  (set) => {
    const { priority } = style ?? {};
    if (priority !== undefined && !(priority >= 0 && priority <= 10)) {
      throw new CommandError("The importance goes from 0 to 10.");
    }
    return withPin(set, mapId, index, ({ pin: _old, ...p }) => (style ? { ...p, pin: style } : p));
  };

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

export function withRoute(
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

export type RouteFields = Pick<
  RouteV2,
  "name" | "mode" | "speed" | "color" | "weight" | "dashed" | "description"
>;

/** A point right on a pin is a stop there: the route then follows the pin. */
export function pointOrStop(map: MapV2, p: Point): WaypointV2 {
  const pin = map.pins?.find(({ x, y }) => {
    const [px, py] = roundPoint([x, y]);
    return px === p[0] && py === p[1];
  });
  // A stop means its note's first pin, so a second one can't be a stop.
  const first = pin && map.pins!.find((q) => q.note === pin.note) === pin;
  return first ? { entityId: pin.note } : p;
}

/**
 * `route-1`, `area-2`: not made from the name. An id goes out with what players
 * see, so it would keep a name the DM has since changed, and the build refuses
 * one that is also a note's.
 */
export function numberedId(kind: string, taken: ReadonlySet<string>): string {
  let n = 1;
  while (taken.has(`${kind}-${n}`)) n++;
  return `${kind}-${n}`;
}

export const newRouteId = (set: SourceSet) =>
  numberedId(
    "route",
    new Set(allMaps(set).flatMap(({ map }) => (map.routes ?? []).map((r) => r.id))),
  );

function checkRoute(r: Partial<RouteFields>): void {
  if (r.name !== undefined && !r.name.trim()) throw new CommandError("Give the route a name.");
  if (r.speed !== undefined && !(r.speed > 0)) {
    throw new CommandError("The speed must be more than 0.");
  }
  if (r.weight !== undefined && !(r.weight > 0 && r.weight <= 20)) {
    throw new CommandError("A line is between 0 and 20 pixels thick.");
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
          waypoints: points.map((p) => pointOrStop(m, roundPoint(p))),
          visibility: "dm",
        },
      ],
    }));
  };

export const updateRoute =
  (mapId: string, routeId: string, patch: Partial<RouteFields>): Command =>
  (set) => {
    checkRoute(patch);
    return withRoute(set, mapId, routeId, (r) => {
      const next = { ...r, ...patch };
      if (!next.description?.trim()) delete next.description;
      return next;
    });
  };

export const deleteRoute =
  (mapId: string, routeId: string): Command =>
  (set) =>
    withRoute(set, mapId, routeId, () => null);

// ── Areas ──────────────────────────────────────────────────────────────────

export function withRegion(
  set: SourceSet,
  mapId: string,
  regionId: string,
  change: (r: RegionV2) => RegionV2 | null,
): SourceSet {
  return withMap(set, mapId, (m) => {
    if (!m.regions?.some((r) => r.id === regionId)) throw new CommandError("That area is gone.");
    return {
      ...m,
      regions: m.regions.flatMap((r) => {
        const next = r.id === regionId ? change(r) : r;
        return next ? [next] : [];
      }),
    };
  });
}

export const newRegionId = (set: SourceSet) =>
  numberedId(
    "area",
    new Set(allMaps(set).flatMap(({ map }) => (map.regions ?? []).map((r) => r.id))),
  );

/** The points of an area as saved. An area with no size would hide things by accident. */
export function areaPoints(points: readonly Point[]): Point[] {
  const out = points.map(roundPoint);
  const problem = areaProblem(out);
  if (problem) throw new CommandError(problem);
  return out;
}

/** Draw an area. The campaigns in `hiddenFrom` see neither it nor what is inside it. */
export const addRegion =
  (
    mapId: string,
    id: string,
    name: string,
    points: readonly Point[],
    hiddenFrom: ReadonlySet<string>,
  ): Command =>
  (set) => {
    if (!name.trim()) throw new CommandError("Give the area a name.");
    const { campaigns } = set.atlas;
    const seenBy = (c: string) => (hiddenFrom.has(c) ? "dm" : "player");
    const region: RegionV2 = {
      id,
      name: name.trim(),
      points: areaPoints(points),
      visibility: campaigns.every((c) => hiddenFrom.has(c))
        ? "dm"
        : Object.fromEntries(campaigns.map((c) => [c, seenBy(c)])),
    };
    return withMap(set, mapId, (m) => ({ ...m, regions: [...(m.regions ?? []), region] }));
  };

export type RegionPatch = Partial<
  Pick<RegionV2, "name" | "color" | "points" | "entityId" | "fillOpacity" | "strokeOpacity">
>;

/** `entityId: undefined` in the patch takes the note away. */
export const updateRegion =
  (mapId: string, regionId: string, patch: RegionPatch): Command =>
  (set) => {
    if (patch.name !== undefined && !patch.name.trim()) {
      throw new CommandError("Give the area a name.");
    }
    return withRegion(set, mapId, regionId, (r) => {
      const next = { ...r, ...patch, ...(patch.points && { points: areaPoints(patch.points) }) };
      if (next.entityId === undefined) delete next.entityId;
      return next;
    });
  };

/** Delete an area. A sound area that followed it keeps its shape, for the DM only. */
export const deleteRegion =
  (mapId: string, regionId: string): Command =>
  (set) => {
    const points = needMap(set, mapId).map.regions?.find((r) => r.id === regionId)?.points;
    return withMap(
      withRegion(set, mapId, regionId, () => null),
      mapId,
      (m) =>
        m.sound?.some((s) => s.regionId === regionId)
          ? {
              ...m,
              sound: m.sound.map((s): SoundAreaV2 => {
                if (s.regionId !== regionId) return s;
                const { regionId: _gone, ...rest } = s;
                return { ...rest, points, visibility: "dm" };
              }),
            }
          : m,
    );
  };

// ── Who sees it ────────────────────────────────────────────────────────────

export type VisibilityTarget =
  | { kind: "map"; mapId: string }
  | { kind: "pin"; mapId: string; index: number }
  | { kind: "route"; mapId: string; routeId: string }
  | { kind: "region"; mapId: string; regionId: string };

/** The value written out per campaign, with one campaign changed. */
export function perCampaign(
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
    if (target.kind === "region") return withRegion(set, target.mapId, target.regionId, change);
    return withRoute(set, target.mapId, target.routeId, change);
  };

// ── Campaigns ──────────────────────────────────────────────────────────────

function withCampaign(
  set: SourceSet,
  id: string,
  change: (c: CampaignFileV2) => CampaignFileV2,
): SourceSet {
  const c = set.campaigns.get(id);
  if (!c) throw new CommandError("That campaign is gone.");
  return { ...set, campaigns: new Map(set.campaigns).set(id, change(c)) };
}

/** Change the visibility of every map, of everything on the maps, and of the sound of the sea. */
export function mapVisibility(
  set: SourceSet,
  change: (v: VisibilityValue | undefined) => VisibilityValue | undefined,
): SourceSet {
  const item = <T extends { visibility?: VisibilityValue }>(x: T): T => {
    const visibility = change(x.visibility);
    return visibility === x.visibility ? x : { ...x, visibility };
  };
  const list = <T extends { visibility?: VisibilityValue }>(xs: T[]): T[] => {
    const next = xs.map(item);
    return next.some((x, i) => x !== xs[i]) ? next : xs;
  };
  const worlds = new Map<string, WorldFileV2>();
  for (const [id, w] of set.worlds) {
    const maps = list(w.maps).map((m) => {
      const next = { ...m };
      if (m.pins) next.pins = list(m.pins);
      if (m.regions) next.regions = list(m.regions);
      if (m.routes) next.routes = list(m.routes);
      if (m.sound) next.sound = list(m.sound);
      const same = (["pins", "regions", "routes", "sound"] as const).every((k) => next[k] === m[k]);
      return same ? m : next;
    });
    worlds.set(id, maps.some((m, i) => m !== w.maps[i]) ? { ...w, maps } : w);
  }
  const { ocean } = set.atlas;
  const sound = ocean.sound && item(ocean.sound);
  const atlas = sound === ocean.sound ? set.atlas : { ...set.atlas, ocean: { ...ocean, sound } };
  return { ...set, atlas, worlds };
}

/** The same for the `notes:` entries, which each world file keeps apart. */
export function mapNoteVisibility(
  set: SourceSet,
  change: (v: VisibilityValue) => VisibilityValue,
): SourceSet {
  const worlds = new Map(set.worlds);
  for (const [id, w] of set.worlds) {
    if (!w.notes) continue;
    const notes = Object.fromEntries(
      Object.entries(w.notes).map(([note, n]) => {
        const visibility = change(n.visibility);
        return [note, visibility === n.visibility ? n : { ...n, visibility }];
      }),
    );
    if (Object.keys(notes).some((n) => notes[n] !== w.notes![n])) worlds.set(id, { ...w, notes });
  }
  return { ...set, worlds };
}

export const newCampaignId = (set: SourceSet, name: string) =>
  freeId(name, (id) => set.campaigns.has(id) || DEVICE.test(id), "campaign");

/** `id`: the campaign it is for. */
const needName = (set: SourceSet, name: string, id: string): string => {
  if (!name.trim()) throw new CommandError("Give the campaign a name.");
  const refusal = nameRefusal(set, name, id);
  if (refusal) throw new CommandError(refusal);
  return name.trim();
};

/**
 * Every "player" written once, for all campaigns, written out for `known` only:
 * a campaign that isn't among them then sees none of it.
 */
export const spelledOutFor = (set: SourceSet, known: readonly string[]): SourceSet =>
  mapVisibility(set, (v) =>
    typeof v === "string" && isValidVisibility(v) && isPlayerVisible(v)
      ? Object.fromEntries(known.map((c) => [c, v]))
      : v,
  );

/**
 * A new campaign. `copyFrom` null starts it with everything hidden: "player"
 * written once means every campaign, the new one too, so such a value is first
 * written out for the campaigns there were. Otherwise it sees what `copyFrom`
 * sees, fog included.
 */
export const addCampaign =
  (id: string, name: string, copyFrom: string | null): Command =>
  (set) => {
    if (set.campaigns.has(id)) throw new CommandError(`There is already a campaign "${id}".`);
    const from = copyFrom === null ? undefined : set.campaigns.get(copyFrom);
    if (copyFrom !== null && !from) throw new CommandError("The campaign to copy is gone.");
    const old = set.atlas.campaigns;
    const next = from
      ? mapNoteVisibility(
          mapVisibility(set, (v) =>
            typeof v === "object" && Object.hasOwn(v, from.id) ? { ...v, [id]: v[from.id] } : v,
          ),
          (v) =>
            typeof v === "object" && Object.hasOwn(v, from.id) ? { ...v, [id]: v[from.id] } : v,
        )
      : spelledOutFor(set, old);
    return {
      ...next,
      atlas: { ...next.atlas, campaigns: [...old, id] },
      campaigns: new Map(next.campaigns).set(id, {
        id,
        name: needName(set, name, id),
        notes: from?.notes ?? "hidden",
        maps: from ? { ...from.maps } : {},
      }),
    };
  };

export const updateCampaign =
  (id: string, patch: Partial<Pick<CampaignFileV2, "name" | "notes">>): Command =>
  (set) =>
    withCampaign(set, id, (c) => ({
      ...c,
      ...patch,
      ...(patch.name !== undefined && { name: needName(set, patch.name, id) }),
    }));

/** Delete a campaign and every mention of it. Maps and notes stay. */
export const deleteCampaign =
  (id: string): Command =>
  (set) => {
    if (set.atlas.campaigns.length < 2) throw new CommandError("Keep at least one campaign.");
    const drop = <V extends VisibilityValue | undefined>(v: V): V => {
      if (typeof v !== "object" || !Object.hasOwn(v, id)) return v;
      const { [id]: _gone, ...rest } = v as Record<string, EntityVisibility>;
      return (Object.keys(rest).length > 0 ? rest : "dm") as V;
    };
    const next = mapNoteVisibility(mapVisibility(set, drop), drop);
    const campaigns = new Map(next.campaigns);
    campaigns.delete(id);
    return {
      ...next,
      campaigns,
      atlas: { ...next.atlas, campaigns: next.atlas.campaigns.filter((c) => c !== id) },
    };
  };

export function withCampaignMap(
  set: SourceSet,
  campaign: string,
  mapId: string,
  change: (m: CampaignMapV2 | undefined) => CampaignMapV2,
): SourceSet {
  return withCampaign(set, campaign, (c) => ({
    ...c,
    maps: {
      ...c.maps,
      [mapId]: change(Object.hasOwn(c.maps, mapId) ? c.maps[mapId] : undefined),
    },
  }));
}

/** Whether a campaign has found a map. Its fog shapes are kept for when it is fogged again. */
export const setMapState =
  (campaign: string, mapId: string, state: MapState): Command =>
  (set) =>
    withCampaignMap(set, campaign, mapId, (old) => ({ ...old, state }));

/** Reveal or cover a shape on a fogged map. */
export const paintFog =
  (campaign: string, mapId: string, shape: Point[][], how: "reveal" | "cover"): Command =>
  (set) => {
    const { map } = needMap(set, mapId);
    return withCampaignMap(set, campaign, mapId, (old) => {
      if (old?.state !== "fogged") throw new CommandError("This map has no fog.");
      const { conceals: _old, ...rest } = old;
      const { reveals, conceals } = paint(old, shape, how, map);
      return { ...rest, reveals, ...(conceals.length > 0 && { conceals }) };
    });
  };

/** How far the edge of the fog fades, in pixels. */
export const setFogEdge =
  (campaign: string, mapId: string, featherPx: number): Command =>
  (set) => {
    if (!(featherPx >= 0)) throw new CommandError("The edge can't be less than 0.");
    return withCampaignMap(set, campaign, mapId, (old) => ({
      ...(old ?? { state: "fogged" }),
      featherPx,
    }));
  };
