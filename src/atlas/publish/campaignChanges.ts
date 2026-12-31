/**
 * What changes for a campaign's players between two of its player builds
 * (`atlas.json`): the Publish screen's list (E12).
 *
 * `computeAtlasDiff` answers this for the old editor from what v1 maps hold.
 * It says nothing of a map whose fog, picture or place changed, or of a
 * reshaped area or route, which is most of what a v2 reveal is, so this
 * compares every map item instead.
 */
import type { ChangedKind, PlayerChange } from "../../editor/publish/types";

type Item = Record<string, unknown>;

/** The parts of a player `atlas.json` this reads. */
export interface PlayerAtlas {
  maps?: Item[];
  entities?: Item[];
  placements?: Item[];
  worlds?: Item[];
  campaign?: Item;
  calendar?: Item;
  ocean?: Item & { onOcean?: Item[] };
}

const list = (v: unknown): Item[] => (Array.isArray(v) ? (v as Item[]) : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

interface Entry {
  what: ChangedKind;
  name: string;
  on?: string;
  /** Everything players see of it, to compare. */
  value: string;
}

/**
 * A note's secrets as far as they can be compared. Each build locks them with
 * new random numbers, so of the locked text only the length says anything. One
 * for a character is left out: its key is never in git, so the published side
 * is always built without it.
 */
const secretsOf = (v: unknown) =>
  list(v)
    .filter((s) => s.lockType !== "character")
    .map(({ salt: _s, iv: _i, ciphertext, ...s }) => ({ ...s, length: text(ciphertext).length }));

/** Every thing a player can see, by a key that is the same in both builds. */
function entries(a: PlayerAtlas): Map<string, Entry> {
  const out = new Map<string, Entry>();
  if (a.campaign) {
    const name = text(a.campaign.name);
    out.set("campaign", { what: "campaign", name, value: name });
  }
  if (a.ocean) {
    // What the blended maps give the ocean changes with them: the map is the change.
    const { onOcean: _, tint: _t, color, colorFromMaps, sound, ...sea } = a.ocean;
    if (color && !colorFromMaps) sea.color = color;
    out.set("ocean", { what: "ocean", name: "size and water", value: JSON.stringify(sea) });
    if (sound) {
      out.set("ocean sound", { what: "sound", name: "the ocean", value: JSON.stringify(sound) });
    }
  }
  const worlds = list(a.worlds);
  for (const { calendar, defaultMapId: _, assetCredits, ...w } of worlds) {
    // With one world, its calendar is the atlas's.
    const months = calendar ?? (worlds.length === 1 ? a.calendar : undefined);
    const name = text(w.name);
    // By picture, whose file name changes with the fog on it: the texts are what players read.
    const credits = Object.values(assetCredits ?? {})
      .map((v) => JSON.stringify(v))
      .sort();
    out.set(`world ${w.id}`, { what: "world", name, value: JSON.stringify([w, credits]) });
    if (months) {
      out.set(`calendar ${w.id}`, { what: "calendar", name, value: JSON.stringify(months) });
    }
  }
  const titles = new Map(list(a.entities).map((e) => [e.id, text(e.title)]));
  // Backlinks change when another note does: that note is the change.
  for (const { backlinks: _, secrets, ...e } of list(a.entities)) {
    const value = JSON.stringify([e, secretsOf(secrets)]);
    out.set(`note ${e.id}`, { what: "note", name: text(e.title), value });
  }
  const names = new Map(list(a.maps).map((m) => [m.id, text(m.name)]));
  for (const { regions, routes, soundscape, ...shown } of list(a.maps)) {
    // The small copy of a picture says nothing the picture doesn't.
    const layers = list(shown.layers).map(({ small: _, ...l }) => l);
    const m: Item = { ...shown, layers };
    const ocean = list(a.ocean?.onOcean).find((o) => o.map === m.id);
    out.set(`map ${m.id}`, { what: "map", name: text(m.name), value: JSON.stringify([m, ocean]) });
    const on = text(m.name);
    const add = (what: ChangedKind, items: unknown) => {
      for (const i of list(items)) {
        const name = text(i.name) || text(i.id);
        out.set(`${what} ${m.id} ${i.id}`, { what, name, on, value: JSON.stringify(i) });
      }
    };
    add("area", regions);
    add("route", routes);
    const { areas, ...rest } = (soundscape ?? {}) as Item;
    const places = new Map(list(regions).map((r) => [r.id, text(r.name)]));
    for (const s of list(areas)) {
      const { src } = (s.bed ?? {}) as Item;
      const file = text(src).split("/").at(-1);
      const name = text(s.name) || places.get(text(s.regionId)) || file || text(s.id);
      out.set(`sound ${m.id} ${s.id}`, { what: "sound", name, on, value: JSON.stringify(s) });
    }
    if (Object.keys(rest).length > 0) {
      out.set(`sound ${m.id}`, { what: "sound", name: "volume", on, value: JSON.stringify(rest) });
    }
  }
  const seen = new Map<string, number>();
  for (const p of list(a.placements)) {
    // One note can have several pins on a map.
    const key = `pin ${p.mapId} ${p.entityId}`;
    const nth = seen.get(key) ?? 0;
    seen.set(key, nth + 1);
    const { id: _, ...value } = p;
    out.set(`${key} ${nth}`, {
      what: "pin",
      name: text(p.label) || titles.get(p.entityId) || text(p.entityId),
      on: names.get(p.mapId),
      value: JSON.stringify(value),
    });
  }
  return out;
}

const ORDER: ChangedKind[] = [
  "campaign",
  "world",
  "calendar",
  "ocean",
  "map",
  "area",
  "route",
  "pin",
  "note",
  "sound",
];

/** `before` null: never published, so everything is new. */
export function campaignChanges(before: PlayerAtlas | null, after: PlayerAtlas): PlayerChange[] {
  const was = before ? entries(before) : new Map<string, Entry>();
  const is = entries(after);
  const out: PlayerChange[] = [];
  const push = (how: PlayerChange["how"], { what, name, on }: Entry) =>
    out.push({ what, how, name, ...(on ? { on } : {}) });
  for (const [key, e] of is) {
    const old = was.get(key);
    if (!old) push("new", e);
    else if (old.value !== e.value) push("changed", e);
  }
  for (const [key, e] of was) if (!is.has(key)) push("gone", e);
  return out.sort(
    (a, b) => ORDER.indexOf(a.what) - ORDER.indexOf(b.what) || a.name.localeCompare(b.name),
  );
}
