/**
 * What a hidden place does to the things in it (ADR-0004 rules 2, 3 and 9),
 * per campaign: what is left out though it is meant for these players, and the
 * notes they can still read though every pin of them is hidden. The build
 * decides both; this only says it.
 */
import {
  visibilityFor,
  type CampaignResolution,
  type ItemVerdict,
  type ShipReason,
} from "../../../src/atlas/content/resolveCampaign";
import { isPlayerVisible } from "../../../src/atlas/content/visibility";
import type { Finding } from "../../../src/editor/publish/types";
import type { Content } from "./content";

const FEW = 5;

/** A map hidden for one of these takes the maps in it along: that is said once, or is only fog. */
const SAID = new Set<ShipReason>(["parent-hidden", "frame-in-hidden-region", "frame-fogged"]);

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
    return [...lostParts(c, look, r), ...stillReadable(look, r)].map((f) => ({ campaign, ...f }));
  });
}

/** By id, the first one counting. Looked up, not searched: a big atlas has thousands (R-84). */
const byId = <T>(list: readonly T[], id: (x: T) => string) =>
  new Map([...list].reverse().map((x) => [id(x), x]));

/** The maps, and where each thing is written, worked out once for all campaigns. */
function lookUps(c: Content) {
  const maps = c.loaded.model.worlds.flatMap((w) => w.maps);
  const titles = byId(c.loaded.notes, (n) => n.note.id);
  const noteFiles = new Map<string, string>();
  const mapFiles = new Map<string, string>();
  for (const k of c.known) {
    if (k.target.kind === "note" && !noteFiles.has(k.target.note)) {
      noteFiles.set(k.target.note, k.file);
    } else if (k.target.kind === "map" && !mapFiles.has(k.target.mapId)) {
      mapFiles.set(k.target.mapId, k.file);
    }
  }
  return {
    maps,
    mapOf: byId(maps, (m) => m.id),
    mapFiles,
    noteFiles,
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
    for (const id of lost(routes, "waypoint-hidden")) {
      out.push({
        message: `The route ${named(m.routes, id)} on ${m.name} is left out, because it stops at a pin hidden from them.`,
        ...at(m.id),
      });
    }
  }
  return out;
}

function stillReadable(look: LookUps, r: CampaignResolution): Finding[] {
  const { mapOf, titleOf } = look;
  const out: Finding[] = [];
  const noteAt = (note: string) => ({
    file: look.noteFiles.get(note),
    target: { kind: "note", note } as const,
  });
  const inArea = new Set(r.hiddenPinNotes.map((h) => h.note));
  for (const { note, regions } of r.hiddenPinNotes) {
    const areas = regions.map(({ map, region }) => {
      return mapOf.get(map)?.regions?.find((a) => a.id === region)?.name ?? region;
    });
    out.push({
      message: `They can still read ${titleOf(note)} by search or a link, though its pins are hidden by ${nameList(areas)}. Set the note itself to DM only if they shouldn't.`,
      ...noteAt(note),
    });
  }
  const ships = new Set(r.notes.filter((n) => n.ships).map((n) => n.id));
  const pins = new Map<string, ShipReason[]>();
  for (const p of r.pins) pins.set(p.note, [...(pins.get(p.note) ?? []), p.reason]);
  const fogged = [...pins]
    .filter(
      ([note, why]) =>
        ships.has(note) && !inArea.has(note) && why.includes("fogged") && !why.includes("ships"),
    )
    .map(([note]) => note);
  if (fogged.length === 1) {
    out.push({
      message: `They can still read ${titleOf(fogged[0])} by search or a link, though its pins are under fog.`,
      ...noteAt(fogged[0]),
    });
  } else if (fogged.length > 1) {
    const titles = fogged.map((n) => titleOf(n)).sort((a, b) => a.localeCompare(b));
    out.push({
      message: `They can still read ${fogged.length} notes by search or a link, though their pins are under fog: ${nameList(titles)}.`,
      ...(titles.length > FEW + 1 ? { detail: titles.join("\n") } : {}),
    });
  }
  return out;
}
