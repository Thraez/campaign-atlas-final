/**
 * What each campaign's players get after a restore that they don't get now, by
 * name. `model/newlyShown.ts` leaves out what an edit shows on purpose; a
 * restore must name everything: also what is new on the atlas, what the old
 * file itself shows, and what they saw all along but now see as it was, such as
 * a text or a picture a secret has been taken out of since.
 */
import { oceanSoundShips } from "@/atlas/content/resolveCampaign";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { allMaps, findMap } from "../model/commands";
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

/** They come with a map, world or campaign that is new, so then they go without saying. */
const WITH_IT = ["fog ", "place ", "water ", "credit settings ", "ocean"];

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
  add(null, "campaign", `the campaign name "${file.name}"`, { name: file.name });
  const { sound: seaSound, ...ocean } = set.atlas.ocean;
  add(null, "ocean", "the size and look of the ocean", ocean);
  if (seaSound && oceanSoundShips(set.atlas.ocean, campaign)) {
    add(null, "sea sound", "the sound of the sea", seaSound);
  }
  for (const p of set.atlas.onOcean) {
    const name = `the place of ${findMap(set, p.map)?.map.name ?? p.map} on the ocean`;
    add(v.map(p.map), `place ${p.map}`, name, p);
  }
  for (const [id, w] of set.worlds) {
    // As in the build: a world is published once one of its maps is.
    if (w.maps.every((m) => v.map(m.id) !== null)) continue;
    const { name } = w.world;
    add(null, `world ${id}`, `the world name "${name}"`, { name });
    if (w.calendar) add(null, `calendar ${id}`, `the calendar of ${name}`, w.calendar);
    add(null, `water ${id}`, `the water of ${name}`, w.water ?? {});
    // Also those of pictures they don't get: better one too many than one too few.
    const credits = Object.entries(w.assetCredits ?? {}).filter(([, c]) => c.enabled && c.credit);
    if (credits.length > 0) {
      add(null, `credits ${id}`, `the picture credits of ${name}`, credits.sort());
    }
    add(null, `credit settings ${id}`, `how the picture credits of ${name} are shown`, {
      badges: w.credits?.badges ?? true,
      page: w.credits?.page ?? true,
    });
  }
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
    for (const s of sound ?? []) add(v.sound(map.id, s.id), `sound ${map.id} ${s.id}`, soundName(map, s), s); // prettier-ignore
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
      if (!was) {
        if (!WITH_IT.some((k) => key.startsWith(k))) fresh.add(x.name);
      } else if (JSON.stringify(was.is) !== JSON.stringify(x.is)) older.add(x.name);
    }
    if (fresh.size + older.size === 0) return [];
    const name = out.set.campaigns.get(campaign)?.name ?? campaign;
    return [{ campaign, name, fresh: [...fresh], older: [...older] }];
  });
}
