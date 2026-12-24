/**
 * What one campaign's players get, by the build's own resolver, so the
 * editor's "hidden" badges can't disagree with what is published.
 */
import {
  resolveCampaign,
  type NameCollision,
  type ShipReason,
  type WorldNote,
} from "@/atlas/content/resolveCampaign";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";

export interface Verdicts {
  /** The build's own word for why something doesn't ship. `item`: a pin's index, or an id. */
  why: (
    kind: "map" | "pin" | "route" | "region" | "sound",
    mapId: string,
    item?: number | string,
  ) => ShipReason | null;
  /** null when it ships; otherwise why not. */
  map: (mapId: string) => string | null;
  pin: (mapId: string, index: number) => string | null;
  route: (mapId: string, routeId: string) => string | null;
  region: (mapId: string, regionId: string) => string | null;
  sound: (mapId: string, soundId: string) => string | null;
  note: (id: string) => string | null;
  /** Hidden things that share a name with something this campaign sees. Publishing stops on them. */
  collisions: NameCollision[];
  /**
   * Whether an area hides what is inside it (rule 9): only when it is hidden
   * for its own sake. One under fog, or inside another hidden area, does not.
   */
  hides: (mapId: string, regionId: string) => boolean;
  /** Names of this area that something its players do see has too. The build refuses that. */
  clashes: (regionId: string) => string[];
}

/** From how many campaigns something is hidden. */
export type HiddenFrom = "all" | "some" | "none";

export const hiddenFromCount = (without: number, campaigns: number): HiddenFrom =>
  without === 0 ? "none" : without === campaigns ? "all" : "some";

const HIDES: readonly ShipReason[] = ["visibility", "link-hidden", "map-hidden"];

const WHY: Partial<Record<ShipReason, string>> = {
  visibility: "It is marked DM only for this campaign.",
  "unknown-state": "This campaign hasn't found this map yet.",
  "parent-hidden": "The map it sits in is hidden from this campaign.",
  "map-hidden": "Its map is hidden from this campaign.",
  "frame-fogged": "Fog covers its place on the map it sits in.",
  "frame-in-hidden-region": "It sits in an area hidden from this campaign.",
  fogged: "It is under fog.",
  "in-hidden-region": "It is in an area hidden from this campaign.",
  "note-hidden": "Its note is hidden from this campaign.",
  "link-hidden": "Its note is hidden from this campaign.",
  "region-hidden": "The area it goes with is hidden from this campaign.",
  "world-hidden": "This campaign sees no map of the note's world yet.",
  secret: "The note itself is DM only.",
  "stale-entry":
    "The note's own setting changed after this was chosen, so it stays hidden until you choose again.",
  entry: "It is set to DM only for this campaign.",
  "not-named": "This campaign hides every note until you show it here.",
  "orphan-entry": "An old setting for a note with almost the same id hides it.",
  "duplicate-id": "Something else has the same id.",
  "waypoint-hidden": "It passes through a pin hidden from this campaign.",
};

const reason = (r: ShipReason) => WHY[r] ?? "Hidden from this campaign.";

const known = new WeakMap<SourceSet, WeakMap<readonly EditorNote[], Map<string, Verdicts>>>();

/** Worked out once for each state of the atlas: in a big one it takes a while (R-68). */
export function campaignVerdicts(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
): Verdicts {
  const bySet = known.get(set) ?? new WeakMap<readonly EditorNote[], Map<string, Verdicts>>();
  known.set(set, bySet);
  const byCampaign = bySet.get(notes) ?? new Map<string, Verdicts>();
  bySet.set(notes, byCampaign);
  const v = byCampaign.get(campaign) ?? resolveVerdicts(set, notes, campaign);
  byCampaign.set(campaign, v);
  return v;
}

function resolveVerdicts(set: SourceSet, notes: readonly EditorNote[], campaign: string): Verdicts {
  const worldNotes = notes.map((n): WorldNote => ({
    world: n.world,
    note: {
      id: n.id,
      title: n.title,
      aliases: n.aliases,
      visibility: n.visibility,
      // The build's own rule for a note that is marked unpublished.
      atlas: n.secret ? { publish: false } : {},
    },
  }));
  const r = resolveCampaign(
    { worlds: [...set.worlds.values()], campaigns: [...set.campaigns.values()] },
    worldNotes,
    campaign,
  );
  const hidden = new Map<string, ShipReason>();
  for (const v of r.maps) if (!v.ships) hidden.set(`map ${v.id}`, v.reason);
  for (const v of r.pins) if (!v.ships) hidden.set(`pin ${v.map} ${v.index}`, v.reason);
  for (const v of r.routes) if (!v.ships) hidden.set(`route ${v.map} ${v.id}`, v.reason);
  for (const v of r.regions) if (!v.ships) hidden.set(`region ${v.map} ${v.id}`, v.reason);
  for (const v of r.sound) if (!v.ships) hidden.set(`sound ${v.map} ${v.id}`, v.reason);
  for (const v of r.notes) if (!v.ships) hidden.set(`note ${v.id}`, v.reason);
  const words = (key: string) => {
    const why = hidden.get(key);
    return why ? reason(why) : null;
  };
  return {
    why: (kind, id, item) =>
      hidden.get(kind === "map" ? `map ${id}` : `${kind} ${id} ${item}`) ?? null,
    map: (id) => words(`map ${id}`),
    pin: (map, i) => words(`pin ${map} ${i}`),
    route: (map, id) => words(`route ${map} ${id}`),
    region: (map, id) => words(`region ${map} ${id}`),
    sound: (map, id) => words(`sound ${map} ${id}`),
    note: (id) => words(`note ${id}`),
    collisions: r.collisions,
    hides: (map, id) =>
      r.regions.some((v) => v.map === map && v.id === id && HIDES.includes(v.reason)),
    clashes: (id) => [
      ...new Set(
        r.collisions
          .filter(({ hidden: h, shipped: s }) =>
            [h, s].some((x) => x.kind === "region" && x.id === id),
          )
          .map((c) => c.name),
      ),
    ],
  };
}
