/**
 * Did a change take something from the players (R-123, part 5)? Then the table goes dark before the
 * new version is built. Compares what one campaign gets before and after. No I/O.
 *
 * In doubt it says yes: that costs a few dark seconds.
 */
import ClipperLib from "clipper-lib";
import type { Path, Paths } from "clipper-lib";
import type { WorldModel } from "../../../src/atlas/content/atlasModel";
import {
  campaignFog,
  type CampaignResolution,
  type FogMapSize,
} from "../../../src/atlas/content/resolveCampaign";
import type { FogOverlay, Point } from "../../../src/atlas/content/schema";
import type { CampaignFileV2 } from "../../../src/atlas/content/schemaV2";
import { litRings } from "../../../src/editor/model/fog";

/** What one campaign gets of the content. */
export interface Gets {
  /** Maps, areas, routes and notes, by kind and id. */
  has: ReadonlySet<string>;
  /** Pins, by map and note: where each that players get lies. */
  pins: ReadonlyMap<string, readonly string[]>;
  /** Pins they don't get, the same way. */
  hiddenPins: ReadonlySet<string>;
  /** Of the maps they get. */
  maps: ReadonlyMap<string, { picture: string; fog: FogOverlay | null; size: FogMapSize }>;
  /** The words and looks of what they get, by the keys above. */
  says: ReadonlyMap<string, string>;
}

export const noteKey = (id: string) => `note ${id}`;

export function getsOf(
  gets: CampaignResolution,
  worlds: readonly WorldModel[],
  file: CampaignFileV2,
  /** What a map's picture file holds, as a hash. */
  pictureOf: (world: string, src: string) => string,
  /** All that a note says, to its players or not. */
  textOf: ReadonlyMap<string, string>,
): Gets {
  const has = new Set<string>();
  const says = new Map<string, string>();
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
  for (const r of gets.regions) {
    const it = byId.get(r.map)?.map.regions?.find((x) => x.id === r.id);
    if (r.ships) add(`area ${r.map} ${r.id}`, it);
  }
  for (const r of gets.routes) {
    const it = byId.get(r.map)?.map.routes?.find((x) => x.id === r.id);
    if (r.ships) add(`route ${r.map} ${r.id}`, it);
  }
  for (const n of gets.notes) if (n.ships) add(noteKey(n.id), textOf.get(n.id));
  const pins = new Map<string, string[]>();
  const hiddenPins = new Set<string>();
  for (const p of gets.pins) {
    const { x, y, label, pin, opensMap } = byId.get(p.map)!.map.pins![p.index];
    const key = `pin ${p.map} ${p.note}`;
    if (!p.ships) hiddenPins.add(`${key} ${x},${y}`);
    else {
      pins.set(key, [...(pins.get(key) ?? []), `${x},${y}`]);
      says.set(`${key} ${x},${y}`, JSON.stringify([label, pin, opensMap]));
    }
  }
  return { has, pins, hiddenPins, maps, says };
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

/** Whether players had something in `was` that they don't have in `now`. */
export function hidSomething(was: Gets, now: Gets): boolean {
  try {
    for (const key of was.has) if (!now.has.has(key)) return true;
    for (const [key, spots] of was.pins) {
      if ((now.pins.get(key)?.length ?? 0) < spots.length) return true;
      if (spots.some((at) => now.hiddenPins.has(`${key} ${at}`))) return true;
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

/** The notes players had whose text or properties changed. */
export function changedNotes(was: Gets, now: Gets): Set<string> {
  const out = new Set<string>();
  for (const [key, words] of was.says) {
    if (key.startsWith(noteKey("")) && now.says.get(key) !== words) out.add(key.slice(5));
  }
  return out;
}
