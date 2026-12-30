/**
 * Showing one campaign the map its players' pin opens (R-125, step 4). As in `showMany.ts` nothing
 * is guessed: the change is made on a copy, the build's own resolver judges it, and all that comes
 * out with the map is listed. Players can't unsee a thing.
 */
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import type { CampaignMapV2 } from "@/atlas/content/schemaV2";
import { isPlayerVisible } from "@/atlas/content/visibility";
import { allMaps, needMap, setMapState, setVisibility, type Command } from "./commands";
import { plain, seenBy, type Along, type Atlas } from "./showMany";
import { soundName } from "./sound";
import { campaignVerdicts, type Verdicts } from "./verdicts";

type Seen = Omit<Along, "what"> & { what: Along["what"] | "world" };

export interface MapPlan {
  map: { id: string; name: string };
  /** It has fog of its own from before, and keeps it. */
  fogged: boolean;
  /** All else that comes out with it. */
  along: Seen[];
  /** Names that something hidden has too. Publishing stops on them. */
  clashes: string[];
  command: Command;
}

type Judged = Omit<Atlas, "texts">;

/** Everything a campaign gets, down to what goes with an area or a world. */
function allSeen(atlas: Judged, v: Verdicts, campaign: string): Map<string, Seen> {
  const seen = new Map<string, Seen>();
  for (const [key, thing] of seenBy(atlas, v, campaign)) seen.set(key, plain(thing));
  for (const { world, map: m } of allMaps(atlas.set)) {
    if (v.map(m.id) === null) {
      const name = atlas.set.worlds.get(world)!.world.name;
      seen.set(`world ${world}`, { key: `world ${world}`, name, what: "world" });
    }
    for (const s of m.sound ?? []) {
      const key = `sound ${m.id} ${s.id}`;
      if (v.sound(m.id, s.id) === null && !seen.has(key))
        seen.set(key, { key, name: soundName(m, s), what: "sound", on: m.name });
    }
  }
  return seen;
}

const hasFog = (m: CampaignMapV2) => !!m.reveals || !!m.conceals || m.featherPx !== undefined;

/** What showing this map to a campaign does, or in words why this can't show it. */
export function planShowMap(
  atlas: Judged,
  campaign: string,
  mapId: string,
): MapPlan | { why: string } {
  const { set, notes } = atlas;
  const { map } = needMap(set, mapId);
  const maps = set.campaigns.get(campaign)?.maps ?? {};
  const entry = Object.hasOwn(maps, mapId) ? maps[mapId] : undefined;
  const fogged = entry?.state === "fogged" || (entry?.state === "unknown" && hasFog(entry));
  const commands: Command[] = [];
  if (!isPlayerVisible(visibilityFor(map.visibility, campaign)))
    commands.push(setVisibility({ kind: "map", mapId }, campaign, "player"));
  if (!entry || entry.state === "unknown")
    commands.push(setMapState(campaign, mapId, fogged ? "fogged" : "open"));
  const command: Command = (s) => commands.reduce((all, c) => c(all), s);

  const next = command(set);
  const v = campaignVerdicts(next, notes, campaign);
  const still = v.map(mapId);
  if (still !== null) return { why: still };
  /** What a campaign newly gets. */
  const more = (c: string) => {
    const had = allSeen(atlas, campaignVerdicts(set, notes, c), c);
    const gets = allSeen({ set: next, notes }, campaignVerdicts(next, notes, c), c);
    return [...gets.values()].filter((x) => !had.has(x.key));
  };
  if (set.atlas.campaigns.some((c) => c !== campaign && more(c).length > 0)) {
    return { why: "Showing it here would show something to another campaign too." };
  }
  const clashed = new Set(campaignVerdicts(set, notes, campaign).collisions.map((c) => c.name));
  return {
    map: { id: map.id, name: map.name },
    fogged,
    along: more(campaign).filter((x) => x.key !== `map ${mapId}`),
    clashes: [...new Set(v.collisions.map((c) => c.name))].filter((name) => !clashed.has(name)),
    command,
  };
}
