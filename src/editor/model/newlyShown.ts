/** What a campaign's players get now and didn't before, by name. */
import type { VisibilityValue } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { allMaps, subtree } from "./commands";
import { soundName } from "./sound";
import type { Verdicts } from "./verdicts";

interface Item {
  key: string;
  name: string;
  visibility: VisibilityValue | undefined;
  seen: boolean;
}

/** Everything on the atlas, by what it is; a pin by its place in its map's list. */
function itemsOf(set: SourceSet, notes: ReadonlyMap<string, EditorNote>, v: Verdicts): Item[] {
  const item = (
    key: string,
    x: { name: string; visibility?: VisibilityValue },
    why: string | null,
  ): Item => ({ key, name: x.name, visibility: x.visibility, seen: why === null });
  return allMaps(set).flatMap(({ map: m }) => [
    item(`map ${m.id}`, m, v.map(m.id)),
    ...(m.pins ?? []).map((p, i) => {
      const name = p.label ?? notes.get(p.note)?.title ?? p.note;
      return item(`${m.id} pin ${i} ${p.note}`, { ...p, name }, v.pin(m.id, i));
    }),
    ...(m.routes ?? []).map((r) => item(`${m.id} route ${r.id}`, r, v.route(m.id, r.id))),
    ...(m.regions ?? []).map((r) => item(`${m.id} area ${r.id}`, r, v.region(m.id, r.id))),
    ...(m.sound ?? []).map((s) =>
      item(`${m.id} sound ${s.id}`, { ...s, name: soundName(s) }, v.sound(m.id, s.id)),
    ),
  ]);
}

/**
 * What a change shows as a side effect: things it made visible without
 * touching their own setting. A map that is itself new to the players stands
 * for all that is on it, unless the DM just set that map to be seen.
 */
export function newlyShown(
  notes: ReadonlyMap<string, EditorNote>,
  before: { set: SourceSet; verdicts: Verdicts },
  now: { set: SourceSet; verdicts: Verdicts },
): string[] {
  const old = new Map(itemsOf(before.set, notes, before.verdicts).map((x) => [x.key, x]));
  const newMaps = allMaps(now.set)
    .map(({ map }) => map.id)
    .filter((id) => before.verdicts.map(id) !== null && now.verdicts.map(id) === null);
  const inside = new Set(
    newMaps.flatMap((id) => [...subtree(now.set, id)].filter((m) => m !== id)),
  );
  return itemsOf(now.set, notes, now.verdicts)
    .filter((x) => {
      const was = old.get(x.key);
      if (!was || was.seen || !x.seen) return false;
      if (JSON.stringify(was.visibility) !== JSON.stringify(x.visibility)) return false;
      const [kind, id] = x.key.split(" ");
      return kind === "map" ? !inside.has(id) : !newMaps.includes(kind);
    })
    .map((x) => x.name);
}
