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
export function mapsUncovered(before: Judged, now: Judged, campaign: string): string[] {
  const { all, inside } = newMapsOf(before, now);
  return all
    .filter((m) => !inside.has(m.id) && mapSetting(before.set, campaign, m.id).on)
    .map((m) => m.name);
}

/**
 * What a change shows as a side effect: things it made visible without
 * touching their own setting, or that of their note (`noteChanged`). A map that
 * is itself new to the players stands for all that is on it, unless the DM just
 * set that map to be seen. The notes of a world they had no map of are one line.
 */
export function newlyShown(
  notes: ReadonlyMap<string, EditorNote>,
  before: Judged,
  now: Judged,
  noteChanged: (id: string) => boolean = () => false,
): string[] {
  const old = new Map(itemsOf(before.set, notes, before.verdicts).map((x) => [x.key, x]));
  const { all, inside } = newMapsOf(before, now);
  const newMaps = all.map((m) => m.id);
  const found = new Set(
    allMaps(before.set).flatMap(({ world, map }) =>
      before.verdicts.map(map.id) === null ? [world] : [],
    ),
  );
  const names = itemsOf(now.set, notes, now.verdicts)
    .filter((x) => {
      const was = old.get(x.key);
      if (!was || was.seen || !x.seen) return false;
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
    .map((x) => {
      const world = x.map === undefined ? notes.get(x.note!)!.world : undefined;
      if (world === undefined || found.has(world)) return x.name;
      return `the notes of ${now.set.worlds.get(world)?.world.name ?? world}`;
    });
  return [...new Set(names)];
}
