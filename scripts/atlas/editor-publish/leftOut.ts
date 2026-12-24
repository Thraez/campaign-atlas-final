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
  return c.resolved.flatMap((r) => {
    const campaign = c.campaigns.find((x) => x.id === r.campaign)?.name ?? r.campaign;
    return [...lostParts(c, r), ...stillReadable(c, r)].map((f) => ({ campaign, ...f }));
  });
}

const mapsOf = (c: Content) => c.loaded.model.worlds.flatMap((w) => w.maps);
const fileOf = (c: Content, mapId: string) =>
  c.known.find((k) => k.target.kind === "map" && k.target.mapId === mapId)?.file;
const titleOf = (c: Content, note: string) =>
  c.loaded.notes.find((n) => n.note.id === note)?.note.title ?? note;

function lostParts(c: Content, r: CampaignResolution): Finding[] {
  const maps = mapsOf(c);
  const reasonOf = new Map(r.maps.map((m) => [m.id, m.reason]));
  const states = c.loaded.model.campaigns.find((x) => x.id === r.campaign)?.maps ?? {};
  const at = (mapId: string) =>
    ({ file: fileOf(c, mapId), target: { kind: "map", mapId } }) as const;
  const out: Finding[] = [];
  for (const m of maps) {
    if (m.parent !== undefined && reasonOf.get(m.id) === "parent-hidden") {
      // The resolver looks at the parent first: only a map these players would get else.
      const state = Object.hasOwn(states, m.id) ? states[m.id].state : "unknown";
      const meant = isPlayerVisible(visibilityFor(m.visibility, r.campaign)) && state !== "unknown";
      const parent = maps.find((p) => p.id === m.parent);
      const why = parent && reasonOf.get(parent.id);
      if (meant && parent && why && !SAID.has(why)) {
        out.push({
          message: `${m.name} is left out, because the map it sits in, ${parent.name}, is hidden from them.`,
          ...at(m.id),
        });
      }
    }
    const lost = (list: readonly ItemVerdict[], why: ShipReason) =>
      list.filter((v) => v.map === m.id && v.reason === why).map((v) => v.id);
    const named = (items: readonly { id: string; name?: string }[] | undefined, id: string) =>
      items?.find((i) => i.id === id)?.name ?? id;
    const covered = [
      ...maps
        .filter((x) => x.parent === m.id && reasonOf.get(x.id) === "frame-in-hidden-region")
        .map((x) => `${x.name} (map)`),
      ...r.pins
        .filter((p) => p.map === m.id && p.reason === "in-hidden-region")
        .map((p) => `${m.pins?.[p.index]?.label ?? titleOf(c, p.note)} (pin)`),
      ...lost(r.regions, "in-hidden-region").map((id) => `${named(m.regions, id)} (area)`),
      ...lost(r.routes, "in-hidden-region").map((id) => `${named(m.routes, id)} (route)`),
    ];
    const sounds = lost(r.sound, "in-hidden-region").length;
    if (sounds > 0) covered.push(sounds === 1 ? "a sound" : `${sounds} sounds`);
    if (covered.length > 0) {
      out.push({
        message: `Left out of ${m.name}, because an area hidden from them covers it: ${nameList(covered)}.`,
        ...(covered.length > FEW + 1 ? { detail: covered.join("\n") } : {}),
        ...at(m.id),
      });
    }
    for (const id of lost(r.routes, "waypoint-hidden")) {
      out.push({
        message: `The route ${named(m.routes, id)} on ${m.name} is left out, because it stops at a pin hidden from them.`,
        ...at(m.id),
      });
    }
  }
  return out;
}

function stillReadable(c: Content, r: CampaignResolution): Finding[] {
  const out: Finding[] = [];
  const noteAt = (note: string) => ({
    file: c.known.find((k) => k.target.kind === "note" && k.target.note === note)?.file,
    target: { kind: "note", note } as const,
  });
  const inArea = new Set(r.hiddenPinNotes.map((h) => h.note));
  for (const { note, regions } of r.hiddenPinNotes) {
    const areas = regions.map(({ map, region }) => {
      const m = mapsOf(c).find((x) => x.id === map);
      return m?.regions?.find((a) => a.id === region)?.name ?? region;
    });
    out.push({
      message: `They can still read ${titleOf(c, note)} by search or a link, though its pins are hidden by ${nameList(areas)}. Set the note itself to DM only if they shouldn't.`,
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
      message: `They can still read ${titleOf(c, fogged[0])} by search or a link, though its pins are under fog.`,
      ...noteAt(fogged[0]),
    });
  } else if (fogged.length > 1) {
    const titles = fogged.map((n) => titleOf(c, n)).sort((a, b) => a.localeCompare(b));
    out.push({
      message: `They can still read ${fogged.length} notes by search or a link, though their pins are under fog: ${nameList(titles)}.`,
      ...(titles.length > FEW + 1 ? { detail: titles.join("\n") } : {}),
    });
  }
  return out;
}
