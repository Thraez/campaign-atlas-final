/**
 * What each campaign's players get after a restore that they don't get now, by
 * name. `model/newlyShown.ts` leaves out what an edit shows on purpose; a
 * restore must name everything: also what is new on the atlas, what the old
 * file itself shows, and what they saw all along but now see as it was, such as
 * a text or a picture a secret has been taken out of since.
 */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { allMaps } from "../model/commands";
import { noteOverride } from "../model/noteCommands";
import { soundName } from "../model/sound";
import { campaignVerdicts } from "../model/verdicts";
import type { Now, Outcome } from "./restore";

export interface Shown {
  campaign: string;
  name: string;
  /** Not seen now. */
  fresh: string[];
  /** Seen now, but not like this. */
  older: string[];
}

interface Seen {
  name: string;
  /** What players get of it, to compare; two pins of one note have one entry. */
  is: string[];
}

function seenBy(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
  /** The notes whose text changes, and a word for which text it is. */
  texts: ReadonlySet<string>,
  which: "now" | "then",
): Map<string, Seen> {
  const out = new Map<string, Seen>();
  const file = set.campaigns.get(campaign);
  if (!file) return out;
  const v = campaignVerdicts(set, notes, campaign);
  const titles = new Map(notes.map((n) => [n.id, n.title]));
  const add = (why: string | null, key: string, name: string, thing: object) => {
    if (why !== null) return;
    const { visibility: _own, ...is } = thing as { visibility?: unknown };
    const old = out.get(key);
    out.set(key, { name, is: [...(old?.is ?? []), JSON.stringify(is)].sort() });
  };
  for (const { map } of allMaps(set)) {
    const { pins, routes, regions, sound, ...own } = map;
    add(v.map(map.id), `map ${map.id}`, map.name, own);
    const fog = Object.hasOwn(file.maps, map.id) ? file.maps[map.id] : {};
    add(v.map(map.id), `fog ${map.id}`, `the fog of ${map.name}`, fog);
    pins?.forEach((p, i) => {
      const name = p.label ?? titles.get(p.note) ?? p.note;
      add(v.pin(map.id, i), `pin ${map.id} ${p.note}`, name, { ...p, name });
    });
    for (const r of routes ?? []) add(v.route(map.id, r.id), `route ${map.id} ${r.id}`, r.name, r);
    for (const r of regions ?? []) add(v.region(map.id, r.id), `area ${map.id} ${r.id}`, r.name, r);
    for (const s of sound ?? []) add(v.sound(map.id, s.id), `sound ${map.id} ${s.id}`, soundName(s), s); // prettier-ignore
  }
  for (const n of notes) {
    add(v.note(n.id), `note ${n.id}`, `the note "${n.title}"`, {
      title: n.title,
      aliases: n.aliases,
      picture: noteOverride(set, n)?.picture,
      text: texts.has(n.path) ? which : "same",
    });
  }
  return out;
}

export function shownBy(now: Now, out: Pick<Outcome, "set" | "notes" | "texts">): Shown[] {
  const texts = new Set(out.texts.keys());
  return out.set.atlas.campaigns.flatMap((campaign) => {
    const before = seenBy(now.set, now.notes, campaign, texts, "now");
    const fresh = new Set<string>();
    const older = new Set<string>();
    for (const [key, x] of seenBy(out.set, out.notes, campaign, texts, "then")) {
      const was = before.get(key);
      // The fog of a map they don't have yet goes without saying.
      if (!was) {
        if (!key.startsWith("fog ")) fresh.add(x.name);
      } else if (JSON.stringify(was.is) !== JSON.stringify(x.is)) older.add(x.name);
    }
    if (fresh.size + older.size === 0) return [];
    const name = out.set.campaigns.get(campaign)?.name ?? campaign;
    return [{ campaign, name, fresh: [...fresh], older: [...older] }];
  });
}
