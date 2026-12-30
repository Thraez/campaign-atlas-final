/**
 * What a hidden place does to the things in it (ADR-0004 rules 2, 3 and 9),
 * per campaign: what is left out though it is meant for these players, and the
 * notes they can still read though every pin of them is hidden. The build
 * decides both; this only says it.
 */
import {
  visibilityFor,
  type CampaignResolution,
  type HiddenGround,
  type ItemVerdict,
  type ShipReason,
} from "../../../src/atlas/content/resolveCampaign";
import { isPlayerVisible } from "../../../src/atlas/content/visibility";
import { groundName, reason } from "../../../src/editor/model/whyHidden";
import type { Finding } from "../../../src/editor/publish/types";
import type { Content } from "./content";

const FEW = 5;

/** A map hidden for one of these takes the maps in it along: that is said once, or is only fog. */
const SAID = new Set<ShipReason>([
  "parent-hidden",
  "frame-in-hidden-region",
  "frame-fogged",
  "ground-in-hidden-region",
  "ground-fogged",
]);

/** `a, b and c`, or the first few and how many more. */
export function nameList(names: readonly string[]): string {
  const shown = names.length > FEW + 1 ? names.slice(0, FEW) : names;
  const rest = names.length - shown.length;
  const all = rest > 0 ? [...shown, `${rest} more`] : shown;
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

export function leftOutWarnings(c: Content): Finding[] {
  const look = lookUps(c);
  return c.resolved.flatMap((r) => {
    const campaign = c.campaigns.find((x) => x.id === r.campaign)?.name ?? r.campaign;
    return [...stillReadable(look, r), ...lostParts(c, look, r)].map((f) => ({ campaign, ...f }));
  });
}

/** By id, the first one counting. Looked up, not searched: a big atlas has thousands (R-84). */
const byId = <T>(list: readonly T[], id: (x: T) => string) =>
  new Map([...list].reverse().map((x) => [id(x), x]));

/** The maps, and where each thing is written, worked out once for all campaigns. */
function lookUps(c: Content) {
  const maps = c.loaded.model.worlds.flatMap((w) => w.maps);
  const titles = byId(c.loaded.notes, (n) => n.note.id);
  const mapFiles = new Map<string, string>();
  for (const k of c.known) {
    if (k.target.kind === "map" && !mapFiles.has(k.target.mapId)) {
      mapFiles.set(k.target.mapId, k.file);
    }
  }
  return {
    maps,
    mapOf: byId(maps, (m) => m.id),
    mapFiles,
    titleOf: (note: string) => titles.get(note)?.note.title ?? note,
  };
}
type LookUps = ReturnType<typeof lookUps>;

/** A campaign's verdicts, under the map each is on. */
function onMap<T extends { map: string }>(list: readonly T[]): (mapId: string) => readonly T[] {
  const by = new Map<string, T[]>();
  for (const v of list) {
    const there = by.get(v.map);
    if (there) there.push(v);
    else by.set(v.map, [v]);
  }
  return (mapId) => by.get(mapId) ?? [];
}

function lostParts(c: Content, look: LookUps, r: CampaignResolution): Finding[] {
  const { maps, mapOf, titleOf } = look;
  const reasonOf = new Map(r.maps.map((m) => [m.id, m.reason]));
  const overOf = new Map(r.maps.flatMap((m) => (m.over ? [[m.id, m.over] as const] : [])));
  const states = c.loaded.model.campaigns.find((x) => x.id === r.campaign)?.maps ?? {};
  const at = (mapId: string) =>
    ({ file: look.mapFiles.get(mapId), target: { kind: "map", mapId } }) as const;
  const [pins, regions, routes, sound] = [r.pins, r.regions, r.routes, r.sound].map((list) =>
    onMap<(typeof list)[number]>(list),
  );
  const inside = new Map<string, typeof maps>();
  for (const m of maps) {
    if (m.parent !== undefined) inside.set(m.parent, [...(inside.get(m.parent) ?? []), m]);
  }
  const out: Finding[] = [];
  for (const m of maps) {
    const over = overOf.get(m.id);
    // On hidden ground of a map further out: seldom meant, so said also for fog.
    if (over) {
      out.push({
        message: `${m.name} is left out. ${reason(reasonOf.get(m.id)!, over)}`,
        ...at(m.id),
      });
    }
    if (m.parent !== undefined && reasonOf.get(m.id) === "parent-hidden") {
      // The resolver looks at the parent first: only a map these players would get else.
      const state = Object.hasOwn(states, m.id) ? states[m.id].state : "unknown";
      const meant = isPlayerVisible(visibilityFor(m.visibility, r.campaign)) && state !== "unknown";
      const parent = mapOf.get(m.parent);
      const why = parent && reasonOf.get(parent.id);
      if (meant && parent && why && !SAID.has(why)) {
        out.push({
          message: `${m.name} is left out, because the map it sits in, ${parent.name}, is hidden from them.`,
          ...at(m.id),
        });
      }
    }
    const lost = (list: (mapId: string) => readonly unknown[], why: ShipReason) =>
      (list(m.id) as readonly ItemVerdict[]).filter((v) => v.reason === why).map((v) => v.id);
    const named = (items: readonly { id: string; name?: string }[] | undefined, id: string) =>
      items?.find((i) => i.id === id)?.name ?? id;
    const covered = [
      ...(inside.get(m.id) ?? [])
        .filter((x) => reasonOf.get(x.id) === "frame-in-hidden-region")
        .map((x) => `${x.name} (map)`),
      ...(pins(m.id) as CampaignResolution["pins"])
        .filter((p) => p.reason === "in-hidden-region")
        .map((p) => `${m.pins?.[p.index]?.label ?? titleOf(p.note)} (pin)`),
      ...lost(regions, "in-hidden-region").map((id) => `${named(m.regions, id)} (area)`),
      ...lost(routes, "in-hidden-region").map((id) => `${named(m.routes, id)} (route)`),
    ];
    const sounds = lost(sound, "in-hidden-region").length;
    if (sounds > 0) covered.push(sounds === 1 ? "a sound" : `${sounds} sounds`);
    if (covered.length > 0) {
      out.push({
        message: `Left out of ${m.name}, because an area hidden from them covers it: ${nameList(covered)}.`,
        ...(covered.length > FEW + 1 ? { detail: covered.join("\n") } : {}),
        ...at(m.id),
      });
    }
    // The same for what lies on ground hidden on a map further out: said for each such ground.
    const byGround = new Map<string, string[]>();
    const onGround = (over: HiddenGround | undefined, name: string) => {
      if (!over) return;
      const ground = `${groundName(over)}${over.area === undefined ? "" : ","}`;
      byGround.set(ground, [...(byGround.get(ground) ?? []), name]);
    };
    for (const p of pins(m.id) as CampaignResolution["pins"])
      onGround(p.over, `${m.pins?.[p.index]?.label ?? titleOf(p.note)} (pin)`);
    for (const v of regions(m.id) as readonly ItemVerdict[])
      onGround(v.over, `${named(m.regions, v.id)} (area)`);
    for (const v of routes(m.id) as readonly ItemVerdict[])
      onGround(v.over, `${named(m.routes, v.id)} (route)`);
    for (const v of sound(m.id)) onGround(v.over, "a sound");
    for (const [ground, names] of byGround) {
      const others = names.filter((n) => n !== "a sound");
      const heard = names.length - others.length;
      if (heard > 0) others.push(heard === 1 ? "a sound" : `${heard} sounds`);
      out.push({
        message: `What lies over ${ground} is left out of ${m.name}: ${nameList(others)}.`,
        ...(others.length > FEW + 1 ? { detail: others.join("\n") } : {}),
        ...at(m.id),
      });
    }
    for (const id of lost(routes, "waypoint-hidden")) {
      out.push({
        message: `The route ${named(m.routes, id)} on ${m.name} is left out, because it stops at a pin hidden from them.`,
        ...at(m.id),
      });
    }
  }
  return out;
}

/** Where the pins are of a note these players get, in a few words. */
const PIN_IS: Partial<Record<ShipReason, string>> = {
  visibility: "its pin is DM only",
  fogged: "its pin is under fog",
  "map-hidden": "its pin is on a map they don't get",
  "ground-fogged": "its pin lies over fog, on a map above",
};

/** One line, with the notes as a list: it is meant to be read, not to stop anything. */
function stillReadable(look: LookUps, r: CampaignResolution): Finding[] {
  if (r.searchOnlyNotes.length === 0) return [];
  const { mapOf, titleOf } = look;
  const areas = new Map(
    r.hiddenPinNotes.map(({ note, regions }) => [
      note,
      regions.map(
        ({ map, region }) => mapOf.get(map)?.regions?.find((a) => a.id === region)?.name || region,
      ),
    ]),
  );
  const pins = new Map<string, Set<ShipReason>>();
  for (const p of r.pins) pins.set(p.note, (pins.get(p.note) ?? new Set()).add(p.reason));
  const where = (note: string) =>
    [
      ...new Set(
        [...(pins.get(note) ?? [])].flatMap((why) =>
          why === "in-hidden-region" || why === "ground-in-hidden-region"
            ? [`its pin is in a hidden area, ${nameList(areas.get(note) ?? [])}`]
            : (PIN_IS[why] ?? []),
        ),
      ),
    ].join("; ");
  const list = r.searchOnlyNotes
    .map((note) => ({ note, title: titleOf(note), where: where(note) }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const [what, them, one] =
    list.length === 1 ? ["this note", "it", "it"] : [`these ${list.length} notes`, "them", "one"];
  return [
    {
      message: `Players can still find ${what} by search or a link, though no pin of ${them} is shown to them. Set ${one} to DM only if they shouldn't read it.`,
      notes: { campaign: r.campaign, list },
    },
  ];
}
