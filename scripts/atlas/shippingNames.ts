/**
 * What a campaign's players get to read as a name from the `_atlas` files: the
 * campaign's own, its worlds with their calendars, its maps, areas and routes,
 * and the labels of its pins. Notes have their own rules, and a sound area's
 * name never ships.
 */
import type { AtlasModel } from "../../src/atlas/content/atlasModel";
import { resolveCampaign, type CampaignResolution } from "../../src/atlas/content/resolveCampaign";
import type { LoadedAtlasContent } from "../../src/atlas/content/atlasModel";
import { looseNameKey } from "../../src/atlas/content/looseNameKey";

export interface ShippingNames {
  names: string[];
  /** Their ids, and those of the notes that ship. */
  ids: string[];
}

/** The ids that ship, each only when everything with that id does. */
function shippingIds(verdicts: readonly { id: string; map?: string; ships: boolean }[]) {
  const key = (id: string, map = "") => JSON.stringify([map, id]);
  const all = new Set(verdicts.map((v) => key(v.id, v.map)));
  for (const v of verdicts) if (!v.ships) all.delete(key(v.id, v.map));
  return (id: string, map?: string) => all.has(key(id, map));
}

export function shippingNames(model: AtlasModel, r: CampaignResolution): ShippingNames {
  const world = shippingIds(r.worlds);
  const map = shippingIds(r.maps.map(({ id, ships }) => ({ id, ships })));
  const region = shippingIds(r.regions);
  const route = shippingIds(r.routes);
  const worlds = model.worlds.filter((w) => world(w.world.id));
  const maps = worlds.flatMap((w) => w.maps).filter((m) => map(m.id));
  const items = [
    ...model.campaigns.filter((c) => c.id === r.campaign),
    ...worlds.map((w) => w.world),
    ...maps,
    ...maps.flatMap((m) => (m.regions ?? []).filter((a) => region(a.id, m.id))),
    ...maps.flatMap((m) => (m.routes ?? []).filter((a) => route(a.id, m.id))),
  ];
  const calendars = worlds.flatMap(({ calendar: c }) =>
    c ? [c.name, c.epochName, ...c.months.map((m) => m.name)] : [],
  );
  const names = [...items.map((i) => i.name), ...calendars, ...pinLabels(model, r, true)];
  return {
    names: names.filter((n) => n !== undefined),
    ids: [...items, ...r.notes.filter((n) => n.ships)].map((i) => i.id),
  };
}

/** What ships to `campaign`; to any campaign without one, or when the atlas has no such campaign. */
export function shippingNamesOf(
  { model, notes }: LoadedAtlasContent,
  campaign?: string,
): ShippingNames {
  const own = model.campaigns.filter((c) => c.id === campaign);
  const each = (own.length > 0 ? own : model.campaigns).map((c) =>
    shippingNames(model, resolveCampaign(model, notes, c.id)),
  );
  return { names: each.flatMap((s) => s.names), ids: each.flatMap((s) => s.ids) };
}

function pinLabels(model: AtlasModel, r: CampaignResolution, ships: boolean): string[] {
  const maps = new Map(model.worlds.flatMap((w) => w.maps.map((m) => [m.id, m])));
  return r.pins.flatMap((v) => {
    const label = maps.get(v.map)?.pins?.[v.index]?.label?.trim();
    return label && v.ships === ships ? [label] : [];
  });
}

/** The labels of the pins this campaign hides, without a name players get anyway. */
export function hiddenPinLabels(model: AtlasModel, r: CampaignResolution): string[] {
  const shown = new Set(shippingNames(model, r).names.map(looseNameKey));
  return pinLabels(model, r, false).filter((l) => !shown.has(looseNameKey(l)));
}
