/**
 * Showing one campaign the map its players' pin opens (R-125, step 4). As in `showMany.ts` nothing
 * is guessed: the change is made on a copy, the build's own resolver judges it, and all that comes
 * out with the map is listed. Players can't unsee a thing.
 */
import { shownTo } from "@/atlas/content/hiddenParts";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import type { CampaignMapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { isPlayerVisible } from "@/atlas/content/visibility";
import type { EditorNote } from "../api";
import { listWords } from "../history/words";
import { choicesOf } from "./hiddenParts";
import {
  allMaps,
  findMap,
  needMap,
  setMapState,
  setVisibility,
  subtree,
  withCampaignMap,
  type Command,
} from "./commands";
import { noteOverride } from "./noteCommands";
import { plain, seenBy, type Along, type Atlas } from "./showMany";
import { soundName } from "./sound";
import { stillFound } from "./stillFound";
import { campaignVerdicts, type Verdicts } from "./verdicts";

type Seen = Omit<Along, "what"> & {
  what: Along["what"] | "world";
  holds?: Holds;
};

/** What comes out with a note's text, beside the text itself. */
export interface Holds {
  /** What players read of each of its secrets, which stay locked; "" for one that only shows a lock. */
  secrets: string[];
  /** Hidden parts everyone reads, and whom each of the others is locked for. */
  open: number;
  lockedFor: string[];
}

export interface MapPlan {
  map: { id: string; name: string };
  /** It has fog of its own from before, and keeps it. */
  fogged: boolean;
  /** All else that comes out with it. */
  along: Seen[];
  /** Names that something hidden has too. Publishing stops on them. */
  clashes: string[];
  /** Areas on the maps that come out whose own note stays hidden. Publishing stops on them too. */
  leaks: { name: string; on: string }[];
  command: Command;
}

type Judged = Omit<Atlas, "texts">;

function holdsOf({ set, notes }: Judged, path: string, isPublic: boolean): Holds | undefined {
  const note = notes.find((n) => n.path === path);
  if (!note) return undefined;
  const choices = choicesOf(set, note.world);
  const to = (note.hiddenParts ?? []).map((part) => shownTo(part, note.id, choices, isPublic));
  const holds: Holds = {
    secrets: (note.secrets ?? []).map((s) => s.teaser),
    open: to.filter((x) => x === "everyone").length,
    lockedFor: to.flatMap((x) => (x === null || x === "everyone" ? [] : [x.for])),
  };
  return holds.secrets.length + holds.open + holds.lockedFor.length > 0 ? holds : undefined;
}

/** Areas set to be seen that link to a note players don't get: the build refuses each on a map that ships. */
function leaking({ set }: Judged, v: Verdicts): Map<string, MapPlan["leaks"][number]> {
  const all = new Map<string, MapPlan["leaks"][number]>();
  for (const { map } of allMaps(set))
    for (const r of map.regions ?? [])
      if (v.why("region", map.id, r.id) === "link-hidden")
        all.set(`${map.id} ${r.id}`, { name: r.name, on: map.name });
  return all;
}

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

const entryOf = (set: SourceSet, campaign: string, mapId: string): CampaignMapV2 | undefined => {
  const maps = set.campaigns.get(campaign)?.maps ?? {};
  return Object.hasOwn(maps, mapId) ? maps[mapId] : undefined;
};

/** The map's own two settings, set so that these players get it. What is set already stays as it is. */
function showing(set: SourceSet, campaign: string, mapId: string) {
  const { map } = needMap(set, mapId);
  const entry = entryOf(set, campaign, mapId);
  const fogged = entry?.state === "fogged" || (entry?.state === "unknown" && hasFog(entry));
  const commands: Command[] = [];
  if (!isPlayerVisible(visibilityFor(map.visibility, campaign)))
    commands.push(setVisibility({ kind: "map", mapId }, campaign, "player"));
  if (!entry || entry.state === "unknown")
    commands.push(setMapState(campaign, mapId, fogged ? "fogged" : "open"));
  const command: Command = (s) => commands.reduce((all, c) => c(all), s);
  return { command, fogged };
}

/** What the DM set for a map in one campaign, whatever else hides it. */
export function mapSetting(set: SourceSet, campaign: string, mapId: string) {
  const level = visibilityFor(findMap(set, mapId)?.map.visibility, campaign);
  const state = entryOf(set, campaign, mapId)?.state ?? "unknown";
  return {
    /** Both its settings let these players have it. */
    on: isPlayerVisible(level) && state !== "unknown",
    fogged: state === "fogged",
    rumor: level === "rumor",
  };
}

type Hides = ReadonlyMap<string, string | null>;
const known = new WeakMap<SourceSet, WeakMap<readonly EditorNote[], Map<string, Hides>>>();

/**
 * Would still hide each of these maps from a campaign with its own settings on; null: nothing would.
 * Worked out once for each state of the atlas, as `campaignVerdicts` is.
 */
export function whatHides(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
  mapIds: readonly string[],
): Hides {
  const bySet = known.get(set) ?? new WeakMap<readonly EditorNote[], Map<string, Hides>>();
  known.set(set, bySet);
  const byAsked = bySet.get(notes) ?? new Map<string, Hides>();
  bySet.set(notes, byAsked);
  const key = JSON.stringify([campaign, ...mapIds]);
  const hides = byAsked.get(key) ?? judgeShown(set, notes, campaign, mapIds);
  byAsked.set(key, hides);
  return hides;
}

function judgeShown(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
  mapIds: readonly string[],
): Hides {
  // All on one copy: judging a big atlas takes a while (R-68), and maps side by side don't hide each other.
  const on = mapIds
    .filter((id) => findMap(set, id) && !mapSetting(set, campaign, id).on)
    .reduce((s, id) => showing(s, campaign, id).command(s), set);
  const v = campaignVerdicts(on, notes, campaign);
  return new Map(mapIds.map((id) => [id, v.map(id)]));
}

/** Nothing but the map itself comes out, and publishing goes on as before: there is nothing to ask. */
export const comesAlone = ({ along, clashes, leaks }: MapPlan) =>
  along.length + clashes.length + leaks.length === 0;

/** Without lists of fog shapes that are empty: on an open map they say nothing. */
function withoutEmpty({ reveals, conceals, ...rest }: CampaignMapV2): CampaignMapV2 {
  return {
    ...rest,
    ...(reveals && reveals.length > 0 && { reveals }),
    ...(conceals && conceals.length > 0 && { conceals }),
  };
}

export interface HidePlan {
  command: Command;
  /** It was told as a rumour, and shown again it is not: the files have no place to keep that. */
  forgetsRumor: boolean;
  /** Titles of the notes on it that these players still find: a note is hidden only by itself. */
  found: string[];
  /** Names that something these players see has too. Publishing stops on them. */
  clashes: string[];
}

/**
 * Hiding a map from one campaign, with one of its two settings, so that showing it again brings it
 * back as it was: "DM only" would forget a rumour, "Not found yet" that an open map isn't fogged.
 */
export function planHideMap({ set, notes }: Judged, campaign: string, mapId: string): HidePlan {
  const entry = entryOf(set, campaign, mapId);
  const { on, fogged, rumor } = mapSetting(set, campaign, mapId);
  // An open map with fog shapes from before would come back under them.
  const keeps = on && !!entry && (fogged || !hasFog(withoutEmpty(entry)));
  const command: Command =
    rumor && keeps
      ? (s) =>
          withCampaignMap(s, campaign, mapId, (old) => ({
            ...(old && (fogged ? old : withoutEmpty(old))),
            state: "unknown",
            // Fog over all of it: without a shape nothing would say so.
            ...(fogged && !(old && hasFog(old)) && { reveals: [] }),
          }))
      : setVisibility({ kind: "map", mapId }, campaign, "dm");

  const next = command(set);
  const v = campaignVerdicts(next, notes, campaign);
  const inside = subtree(set, mapId);
  const maps = allMaps(next).map(({ map }) => map);
  const gone = maps.filter((m) => inside.has(m.id));
  const pins = gone.map((m) => ({ map: m.id, pins: (m.pins ?? []).map((_, i) => i) }));
  const onArea = gone.flatMap((m) => (m.regions ?? []).flatMap((r) => r.entityId ?? []));
  const belongs = notes.flatMap((n) =>
    noteOverride(set, n)?.belongsTo?.some((m) => inside.has(m)) ? [n.id] : [],
  );
  const elsewhere = (id: string) =>
    maps.some(
      (m) =>
        m.pins?.some((p, i) => p.note === id && v.pin(m.id, i) === null) ||
        m.regions?.some((r) => r.entityId === id && v.region(m.id, r.id) === null),
    );
  const titles = new Map(notes.map((n) => [n.id, n.title]));
  const found = [
    ...stillFound(next, mapId, [], [v], pins),
    ...[...onArea, ...belongs].filter((id) => v.note(id) === null),
  ].filter((id) => titles.has(id) && !elsewhere(id));
  const clashed = new Set(campaignVerdicts(set, notes, campaign).collisions.map((c) => c.name));
  return {
    command,
    forgetsRumor: on && rumor && !keeps,
    found: [...new Set(found)].map((id) => titles.get(id)!),
    clashes: [...new Set(v.collisions.map((c) => c.name))].filter((name) => !clashed.has(name)),
  };
}

const MOST = 6;

/** What a DM who just hid a map has to know, or "": what it doesn't hide, and what goes wrong. */
export function hiddenWords({ found, clashes, forgetsRumor }: HidePlan): string {
  const some =
    found.length > MOST ? [...found.slice(0, MOST - 1), `${found.length - MOST + 1} more`] : found;
  return [
    ...(found.length > 0
      ? [
          `Players can still find by search or a link: ${listWords(some)}. Set such a note to DM only if they shouldn't read it.`,
        ]
      : []),
    ...(clashes.length > 0
      ? [
          `Something they do see is also called ${listWords(clashes.map((n) => `"${n}"`))}. Publishing stops until you rename one of the two, or hide that too.`,
        ]
      : []),
    ...(forgetsRumor ? ["Ticked again, it comes back as plain Players, not as a rumour."] : []),
  ].join(" ");
}

/** What showing this map to a campaign does, or in words why this can't show it. */
export function planShowMap(
  atlas: Judged & { isPublic: boolean },
  campaign: string,
  mapId: string,
): MapPlan | { why: string } {
  const { set, notes } = atlas;
  const { map } = needMap(set, mapId);
  const { command, fogged } = showing(set, campaign, mapId);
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
  const before = campaignVerdicts(set, notes, campaign);
  const clashed = new Set(before.collisions.map((c) => c.name));
  const leaked = leaking(atlas, before);
  return {
    map: { id: map.id, name: map.name },
    fogged,
    along: more(campaign)
      .filter((x) => x.key !== `map ${mapId}`)
      .map((x) => {
        const holds =
          x.what === "note" && holdsOf(atlas, x.key.slice("note ".length), atlas.isPublic);
        return holds ? { ...x, holds } : x;
      }),
    clashes: [...new Set(v.collisions.map((c) => c.name))].filter((name) => !clashed.has(name)),
    leaks: [...leaking({ set: next, notes }, v)].flatMap(([k, x]) => (leaked.has(k) ? [] : [x])),
    command,
  };
}
