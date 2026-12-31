/**
 * Did a change take something from the players (R-123, part 5)? Then the table goes dark before the
 * new version is built. Compares what one campaign gets before and after. No I/O.
 *
 * In doubt it says yes: that costs a few dark seconds.
 */
import ClipperLib from "clipper-lib";
import type { Path, Paths } from "clipper-lib";
import type { AtlasModel } from "../../../src/atlas/content/atlasModel";
import {
  campaignFog,
  oceanSoundShips,
  type CampaignResolution,
  type FogMapSize,
} from "../../../src/atlas/content/resolveCampaign";
import type { FogOverlay, Point } from "../../../src/atlas/content/schema";
import type { CampaignFileV2 } from "../../../src/atlas/content/schemaV2";
import { litRings } from "../../../src/editor/model/fog";
import { spotKey, type Marks } from "./whatTableGets";

/** What one campaign gets of the content. */
export interface Gets {
  /** Maps, areas, routes, sounds and notes, by kind and id. */
  has: ReadonlySet<string>;
  /** Pins, by map and note: where each that players get lies. */
  pins: ReadonlyMap<string, readonly string[]>;
  /** Pins they don't get, the same way. */
  hiddenPins: ReadonlySet<string>;
  /** Of each note with any: all its pins and areas, on every map. */
  marks: Marks;
  /** Of the maps they get. */
  maps: ReadonlyMap<string, { picture: string; fog: FogOverlay | null; size: FogMapSize }>;
  /** The words and looks of what they get, by the keys above; and all else that the atlas's files are made from. */
  says: ReadonlyMap<string, string>;
  /** Of their notes, each picture with what is in its file, and each hidden part they are shown. */
  shows: ReadonlySet<string>;
}

export const noteKey = (id: string) => `note ${id}`;

/** Without who else gets it. */
const shown = (it: object | undefined) => it && { ...it, visibility: undefined };

export function getsOf(
  gets: CampaignResolution,
  { worlds, ocean, onOcean }: Pick<AtlasModel, "worlds" | "ocean" | "onOcean">,
  file: CampaignFileV2,
  /** What a map's picture file holds, as a hash. */
  pictureOf: (world: string, src: string) => string,
  /** Of a note: how it stands on a map, all it says and shows, to its players or not, and its pictures and shown parts. */
  noteOf: (world: string, id: string) => { name: unknown; all: unknown; shows: unknown[] },
): Gets {
  const has = new Set<string>();
  const says = new Map<string, string>();
  const shows = new Set<string>();
  const add = (key: string, words: unknown) => {
    has.add(key);
    says.set(key, JSON.stringify(words ?? null));
  };
  const byId = new Map(
    worlds.flatMap((w) => w.maps.map((map) => [map.id, { map, world: w.world.id }] as const)),
  );
  const maps = new Map<string, { picture: string; fog: FogOverlay | null; size: FogMapSize }>();
  for (const m of gets.maps) {
    if (!m.ships) continue;
    const { map, world } = byId.get(m.id)!;
    add(`map ${m.id}`, map.name);
    const { width, height } = map;
    maps.set(m.id, {
      fog: campaignFog(m.id, file),
      size: { width, height },
      picture: JSON.stringify([
        width,
        height,
        map.layers.map(({ name: _, ...l }) => [
          l,
          pictureOf(world, l.src),
          l.tileSrc && pictureOf(world, l.tileSrc),
        ]),
      ]),
    });
  }
  const marks = new Map<string, (string | null)[]>();
  const mark = (note: string, key: string, ships: boolean) =>
    marks.set(note, [...(marks.get(note) ?? []), ships ? key : null]);
  for (const r of gets.regions) {
    const it = byId.get(r.map)?.map.regions?.find((x) => x.id === r.id);
    if (it?.entityId !== undefined) {
      mark(it.entityId, spotKey(r.map, it.entityId, { kind: "area", id: r.id }), r.ships);
    }
    if (r.ships) add(`area ${r.map} ${r.id}`, shown(it));
  }
  for (const r of gets.routes) {
    const it = byId.get(r.map)?.map.routes?.find((x) => x.id === r.id);
    if (r.ships) add(`route ${r.map} ${r.id}`, shown(it));
  }
  for (const s of gets.sound) {
    const it = byId.get(s.map)?.map.sound?.find((x) => x.id === s.id);
    if (s.ships) add(`sound ${s.map} ${s.id}`, shown(it));
  }
  for (const n of gets.notes) {
    if (!n.ships) continue;
    const { name, all, shows: its } = noteOf(n.world, n.id);
    for (const it of its) shows.add(JSON.stringify([n.id, it]));
    add(noteKey(n.id), all);
    add(`name ${n.id}`, name);
  }
  const pins = new Map<string, string[]>();
  const hiddenPins = new Set<string>();
  for (const p of gets.pins) {
    const { x, y, label, pin, opensMap } = byId.get(p.map)!.map.pins![p.index];
    const key = `pin ${p.map} ${p.note}`;
    mark(p.note, spotKey(p.map, p.note, { kind: "pin", x, y }), p.ships);
    if (!p.ships) hiddenPins.add(`${key} ${x},${y}`);
    else {
      pins.set(key, [...(pins.get(key) ?? []), `${x},${y}`]);
      says.set(`${key} ${x},${y}`, JSON.stringify([label, pin, opensMap]));
    }
  }
  if (oceanSoundShips(ocean, file.id)) add("sound of the sea", ocean!.sound!.bed);
  // What is compared one by one is left out of the rest.
  const rest = (what: string, it: unknown) => says.set(`rest ${what}`, JSON.stringify(it));
  // The page itself and its manifest have it.
  add("name of the campaign", file.name);
  rest("ocean", { ...ocean, sound: undefined });
  for (const { notes: _n, hiddenParts: _h, vaultFolders: _v, import: _i, ...w } of worlds) {
    rest(`world ${w.world.id}`, { ...w, maps: 0 });
    for (const m of w.maps.filter((m) => maps.has(m.id))) {
      const itself = { ...m, layers: 0, regions: 0, routes: 0, pins: 0, sound: 0 };
      rest(`map ${m.id}`, [itself, onOcean.find((p) => p.map === m.id)]);
    }
  }
  return { has, pins, hiddenPins, marks, maps, says, shows };
}

/** `clipper-lib` counts in whole numbers: a pixel is so many of them, or its own rounding shows. */
const PER_PIXEL = 64;
const toPath = (points: readonly Point[]): Path =>
  points.map(([x, y]) => ({ X: Math.round(x * PER_PIXEL), Y: Math.round(y * PER_PIXEL) }));
const { Clipper, ClipperOffset, PolyType, PolyFillType, ClipType } = ClipperLib;

/** Whether some of the ground that was lit no longer is. Painting writes all shapes anew, so the ground counts. */
function litLost(was: FogOverlay, now: FogOverlay, size: FogMapSize): boolean {
  const lit = (f: FogOverlay): Paths => {
    if (!f.enabled) throw new Error("fog that is off");
    return litRings(f, size).map(toPath);
  };
  // Corners are whole pixels, so an edge can shift by less than one.
  const inner: Paths = [];
  const shrink = new ClipperOffset();
  shrink.AddPaths(lit(was), ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  shrink.Execute(inner, -PER_PIXEL);
  const c = new Clipper();
  c.AddPaths(inner, PolyType.ptSubject, true);
  c.AddPaths(lit(now), PolyType.ptClip, true);
  const left: Paths = [];
  c.Execute(ClipType.ctDifference, left, PolyFillType.pftEvenOdd, PolyFillType.pftEvenOdd);
  return left.length > 0;
}

function fogBack(was: FogOverlay | null, now: FogOverlay | null, size: FogMapSize): boolean {
  if (now === null || JSON.stringify(was) === JSON.stringify(now)) return false;
  if (was === null || was.featherPx !== now.featherPx) return true;
  return litLost(was, now, size);
}

/**
 * Whether players had something in `was` that they don't have in `now`. What stands on a map and
 * says or looks something else counts too: the old name may be what had to go. So does a note's picture
 * or a hidden part that was shown. The rest of its text doesn't (`changedNotes`, `withdrew`).
 */
export function hidSomething(was: Gets, now: Gets): boolean {
  try {
    for (const key of was.has) {
      if (!now.has.has(key)) return true;
      if (!key.startsWith(noteKey("")) && now.says.get(key) !== was.says.get(key)) return true;
    }
    for (const it of was.shows) if (!now.shows.has(it)) return true;
    for (const [key, spots] of was.pins) {
      const next = now.pins.get(key) ?? [];
      if (next.length < spots.length) return true;
      if (spots.some((at) => now.hiddenPins.has(`${key} ${at}`))) return true;
      // A pin may move, but what it said has to be there still.
      const says = next.map((at) => now.says.get(`${key} ${at}`));
      if (spots.some((at) => !says.includes(was.says.get(`${key} ${at}`)))) return true;
    }
    for (const [id, m] of was.maps) {
      const next = now.maps.get(id);
      if (!next || next.picture !== m.picture || fogBack(m.fog, next.fog, m.size)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

/** Whether `now` holds nothing that `was` didn't: no new place, ground or word. */
export const addsNothing = (was: Gets, now: Gets): boolean =>
  !hidSomething(now, was) && [...now.says].every(([key, words]) => was.says.get(key) === words);

/** The notes players had whose text, properties, pictures or hidden parts changed. */
export function changedNotes(was: Gets, now: Gets): Set<string> {
  const out = new Set<string>();
  for (const [key, words] of was.says) {
    if (key.startsWith(noteKey("")) && now.says.get(key) !== words) out.add(key.slice(5));
  }
  return out;
}

/**
 * Whether the files of `was` may hold text that is gone: something said there says something else
 * now. What was only added counts too: marks round older text can come with it.
 */
export const withdrew = (was: Gets, now: Gets): boolean =>
  [...was.says].some(([key, words]) => !key.startsWith("pin ") && now.says.get(key) !== words);
