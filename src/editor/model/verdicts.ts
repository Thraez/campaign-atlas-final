/**
 * What one campaign's players get, by the build's own resolver, so the
 * editor's "hidden" badges can't disagree with what is published.
 */
import {
  resolveCampaign,
  type HiddenGround,
  type NameCollision,
  type ShipReason,
  type WorldNote,
} from "@/atlas/content/resolveCampaign";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { reason } from "./whyHidden";

type ItemKind = "map" | "pin" | "route" | "region" | "sound";

export interface Verdicts {
  /** The build's own word for why something doesn't ship. `item`: a pin's index, or an id. */
  why: (kind: ItemKind, mapId: string, item?: number | string) => ShipReason | null;
  /** The ground of a map above that keeps it out, if that is why. Asked as `why`. */
  over: (kind: ItemKind, mapId: string, item?: number | string) => HiddenGround | null;
  /** null when it ships; otherwise why not. */
  map: (mapId: string) => string | null;
  pin: (mapId: string, index: number) => string | null;
  route: (mapId: string, routeId: string) => string | null;
  region: (mapId: string, regionId: string) => string | null;
  sound: (mapId: string, soundId: string) => string | null;
  note: (id: string) => string | null;
  /** These players get the note, but no pin of it: they find it only by search or a link. */
  searchOnly: (id: string) => boolean;
  /** Hidden things that share a name with something this campaign sees. Publishing stops on them. */
  collisions: NameCollision[];
  /** Every id and name the build keeps out of what these players get. */
  mustNotShip: string[];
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
  const over = new Map<string, HiddenGround>();
  const add = (key: string, v: { ships: boolean; reason: ShipReason; over?: HiddenGround }) => {
    if (!v.ships) hidden.set(key, v.reason);
    if (v.over) over.set(key, v.over);
  };
  for (const v of r.maps) add(`map ${v.id}`, v);
  for (const v of r.pins) add(`pin ${v.map} ${v.index}`, v);
  for (const v of r.routes) add(`route ${v.map} ${v.id}`, v);
  for (const v of r.regions) add(`region ${v.map} ${v.id}`, v);
  for (const v of r.sound) add(`sound ${v.map} ${v.id}`, v);
  for (const v of r.notes) if (!v.ships) hidden.set(`note ${v.id}`, v.reason);
  const searchOnly = new Set(r.searchOnlyNotes);
  const words = (key: string) => {
    const why = hidden.get(key);
    return why ? reason(why, over.get(key)) : null;
  };
  const keyOf = (kind: ItemKind, id: string, item?: number | string) =>
    kind === "map" ? `map ${id}` : `${kind} ${id} ${item}`;
  return {
    why: (kind, id, item) => hidden.get(keyOf(kind, id, item)) ?? null,
    over: (kind, id, item) => over.get(keyOf(kind, id, item)) ?? null,
    map: (id) => words(`map ${id}`),
    pin: (map, i) => words(`pin ${map} ${i}`),
    route: (map, id) => words(`route ${map} ${id}`),
    region: (map, id) => words(`region ${map} ${id}`),
    sound: (map, id) => words(`sound ${map} ${id}`),
    note: (id) => words(`note ${id}`),
    searchOnly: (id) => searchOnly.has(id),
    collisions: r.collisions,
    mustNotShip: [...r.mustNotShip.names, ...r.mustNotShip.ids],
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
