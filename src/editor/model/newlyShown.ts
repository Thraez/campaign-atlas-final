/** What a campaign's players get now and didn't before, by name. */
import type { VisibilityValue } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { allMaps, subtree } from "./commands";
import { mapSetting } from "./showMap";
import { soundName } from "./sound";
import type { Verdicts } from "./verdicts";

interface Judged {
  set: SourceSet;
  verdicts: Verdicts;
}

/** One name of the message, and what it stands for: `itemsOf`'s keys. */
export interface Shown {
  name: string;
  keys: string[];
}

/** The pins, each with its key: its place among those of its note on that map. */
function pinsOf(set: SourceSet) {
  return allMaps(set).flatMap(({ map: m }) => {
    const count = new Map<string, number>();
    return (m.pins ?? []).map((pin) => {
      const nth = count.get(pin.note) ?? 0;
      count.set(pin.note, nth + 1);
      return { key: `pin ${nth} ${pin.note} ${m.id}`, of: `${pin.note} ${m.id}`, pin };
    });
  });
}

/**
 * The keys pins have in `now`, by those they have in `was`: with one of its note gone, a pin has
 * another place. One that was changed between may be any that has no match. Either may be the older.
 */
function pinKeysNow(was: SourceSet, now: SourceSet): Map<string, string[]> {
  const [old, left] = [pinsOf(was), new Set(pinsOf(now))];
  const found = new Map<string, string[]>();
  const same = [
    (a: object, b: object) => a === b,
    (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b),
  ];
  for (const isSame of same) {
    for (const { key, of, pin } of old) {
      if (found.has(key)) continue;
      const it = [...left].find((x) => x.of === of && isSame(x.pin, pin));
      if (!it) continue;
      left.delete(it);
      found.set(key, [it.key]);
    }
  }
  for (const { key, of } of old) {
    if (!found.has(key))
      found.set(
        key,
        [...left].flatMap((x) => (x.of === of ? [x.key] : [])),
      );
  }
  return found;
}

/** Those of `shown` that players still get, by any of what each stood for in `was`. */
export function stillShown(
  shown: readonly Shown[],
  was: SourceSet,
  set: SourceSet,
  notes: readonly EditorNote[],
  v: Verdicts,
): Shown[] {
  const seen = new Set(
    itemsOf(set, new Map(notes.map((n) => [n.id, n])), v).flatMap((x) => (x.seen ? [x.key] : [])),
  );
  const pins = pinKeysNow(was, set);
  return shown.filter((s) => s.keys.some((k) => (pins.get(k) ?? [k]).some((now) => seen.has(now))));
}

interface Item {
  key: string;
  name: string;
  /** The map it is, or is on; none for a note. */
  map?: string;
  isMap?: boolean;
  /** The note it goes with, or is. */
  note?: string;
  visibility?: VisibilityValue;
  seen: boolean;
}

/** Everything there is, by what it is; a pin by its place among those of its note. */
function itemsOf(set: SourceSet, notes: ReadonlyMap<string, EditorNote>, v: Verdicts): Item[] {
  const onMaps = allMaps(set).flatMap(({ map: m }): Item[] => {
    const item = (
      key: string,
      x: { name: string; visibility?: VisibilityValue },
      why: string | null,
      note?: string,
    ): Item => ({
      key: `${key} ${m.id}`,
      name: x.name,
      map: m.id,
      note,
      visibility: x.visibility,
      seen: why === null,
    });
    const count = new Map<string, number>();
    return [
      { ...item("map", m, v.map(m.id)), isMap: true },
      ...(m.pins ?? []).map((p, i) => {
        const nth = count.get(p.note) ?? 0;
        count.set(p.note, nth + 1);
        const name = p.label ?? notes.get(p.note)?.title ?? p.note;
        return item(`pin ${nth} ${p.note}`, { ...p, name }, v.pin(m.id, i), p.note);
      }),
      ...(m.routes ?? []).map((r) => item(`route ${r.id}`, r, v.route(m.id, r.id))),
      ...(m.regions ?? []).map((r) => item(`area ${r.id}`, r, v.region(m.id, r.id), r.entityId)),
      ...(m.sound ?? []).map((s) =>
        item(`sound ${s.id}`, { ...s, name: soundName(m, s) }, v.sound(m.id, s.id)),
      ),
    ];
  });
  const loose = [...notes.values()].map((n): Item => ({
    key: `note ${n.id}`,
    name: n.title,
    note: n.id,
    seen: v.note(n.id) === null,
  }));
  return [...onMaps, ...loose];
}

/** Maps players get now and didn't before; one that comes with a map round it is that map's. */
function newMapsOf(before: Judged, now: Judged) {
  const all = allMaps(now.set)
    .map(({ map }) => map)
    .filter((m) => before.verdicts.map(m.id) !== null && now.verdicts.map(m.id) === null);
  const inside = new Set(
    all.flatMap(({ id }) => [...subtree(now.set, id)].filter((other) => other !== id)),
  );
  return { all, inside };
}

/**
 * Maps a change of a campaign's own file shows, by name: each was set to be seen and only waited
 * for fog, or a map round it, to go. Its tick said so (`MapTick`). Whatever else comes out from
 * under fog was uncovered on purpose, and so was a map just set to be seen, with all that is on it.
 */
export function mapsUncovered(before: Judged, now: Judged, campaign: string): Shown[] {
  const { all, inside } = newMapsOf(before, now);
  return all
    .filter((m) => !inside.has(m.id) && mapSetting(before.set, campaign, m.id).on)
    .map((m) => ({ name: m.name, keys: [`map ${m.id}`] }));
}

/**
 * What a change shows as a side effect: things it made visible without
 * touching their own setting, or that of their note (`noteChanged`). A map that
 * is itself new to the players stands for all that is on it, unless the DM just
 * set that map to be seen. The notes of a world they had no map of are one line.
 */
export const newlyShown = (...of: Parameters<typeof newItemsShown>): string[] =>
  newItemsShown(...of).map((s) => s.name);

/** `newlyShown`, each name with what it stands for. */
export function newItemsShown(
  notes: ReadonlyMap<string, EditorNote>,
  before: Judged,
  now: Judged,
  noteChanged: (id: string) => boolean = () => false,
): Shown[] {
  const old = new Map(itemsOf(before.set, notes, before.verdicts).map((x) => [x.key, x]));
  const { all, inside } = newMapsOf(before, now);
  const newMaps = all.map((m) => m.id);
  const found = new Set(
    allMaps(before.set).flatMap(({ world, map }) =>
      before.verdicts.map(map.id) === null ? [world] : [],
    ),
  );
  const pins = pinKeysNow(now.set, before.set);
  const names = new Map<string, string[]>();
  itemsOf(now.set, notes, now.verdicts)
    .filter((x) => {
      const were = (pins.get(x.key) ?? [x.key]).flatMap((k) => old.get(k) ?? []);
      const [was] = were;
      if (!was || were.some((w) => w.seen) || !x.seen) return false;
      // The DM's own choice. A sound that goes with an area has none to make.
      if (
        x.visibility !== undefined &&
        JSON.stringify(was.visibility) !== JSON.stringify(x.visibility)
      )
        return false;
      if (x.note !== undefined && was.note === x.note && noteChanged(x.note)) return false;
      if (x.map === undefined) return true;
      return x.isMap ? !inside.has(x.map) : !newMaps.includes(x.map);
    })
    .forEach((x) => {
      const world = x.map === undefined ? notes.get(x.note!)!.world : undefined;
      const name =
        world === undefined || found.has(world)
          ? x.name
          : `the notes of ${now.set.worlds.get(world)?.world.name ?? world}`;
      names.set(name, [...(names.get(name) ?? []), x.key]);
    });
  return [...names].map(([name, keys]) => ({ name, keys }));
}
