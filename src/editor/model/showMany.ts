/**
 * Showing several pins and their notes to one campaign's players at once
 * (R-93). Nothing here guesses what players will get: the change is made on a
 * copy, the build's own resolver judges it, and whatever else would come out is
 * kept hidden. Players can't unsee a thing, so what isn't sure stays hidden.
 */
import { stripDmBlocks } from "@/atlas/content/dmMarkup";
import { noteSecrets } from "@/atlas/content/noteSecrets";
import { noteEntry, noteProblem } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import { visibilityFor, type ShipReason } from "@/atlas/content/resolveCampaign";
import type { MapV2, PinV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { isPlayerVisible } from "@/atlas/content/visibility";
import type { EditorNote } from "../api";
import type { NoteTexts } from "../store";
import { allMaps, findMap, setVisibility, withWorld, type Command } from "./commands";
import { isStale, noteChoice, noteOverride, setNoteSeen } from "./noteCommands";
import { noteBody, patchNote } from "./noteText";
import { hideSound, soundName } from "./sound";
import { campaignVerdicts, type Verdicts } from "./verdicts";

/** One ticked pin that players will get, and what comes with it. */
export interface Shown {
  pin: PinV2;
  name: string;
  note: EditorNote;
  /** Players get the note with it; false: they have it already. */
  noteIsNew: boolean;
  /** The pin or its note is told as a rumour. */
  rumor: boolean;
  /** Its text has parts that stay with the DM. */
  dmParts: boolean;
  /** What players see of each secret in it; "" for one that only shows a lock. */
  secrets: string[];
}

/** Something the DM set to be seen earlier, and that only the hidden pin or note held back. */
export interface Along {
  key: string;
  name: string;
  what: "area" | "map" | "route" | "sound" | "pin" | "note";
  /** The map it is on. */
  on?: string;
}

export interface ShowPlan {
  shows: Shown[];
  /** Ticked, but it stays as it is. */
  stays: {
    pin: PinV2;
    name: string;
    why: string;
    /** The hidden map that keeps it from them: show that one first. */
    first?: Pick<MapV2, "id" | "name">;
  }[];
  /** What would come out with them: kept hidden, unless the DM lets it. */
  along: (Along & { comes: boolean })[];
  /** Names that something hidden has too. Publishing stops on them. */
  clashes: string[];
  command: Command;
  texts: NoteTexts;
}

export interface Atlas {
  set: SourceSet;
  notes: readonly EditorNote[];
  /** The opened notes' text, by path. */
  texts: NoteTexts;
}

interface Thing extends Along {
  hide: Command;
  /** Why it is hidden, by these verdicts. */
  why?: (v: Verdicts) => ShipReason | null;
}

/**
 * In this order: with an area or a map kept hidden, what is in it stays hidden
 * too, and isn't touched. By what hid it before.
 */
const ORDER: readonly (readonly (ShipReason | null)[])[] = [
  ["link-hidden"],
  ["frame-in-hidden-region", "ground-in-hidden-region"],
];
const LAST: readonly (ShipReason | null)[] = ["waypoint-hidden", "parent-hidden", "map-hidden"];
const turnOf = (x: Thing, before: Verdicts) => {
  const why = x.why?.(before) ?? null;
  // What lies on an area of a map further out is no map: it waits for the areas, like what is in one.
  const onArea = why === "ground-in-hidden-region" && x.what !== "map";
  const first = onArea ? -1 : ORDER.findIndex((some) => some.includes(why));
  if (first >= 0) return first;
  return ORDER.length + (LAST.includes(why) ? 1 : 0);
};

export const plain = ({ key, name, what, on }: Thing): Along => ({
  key,
  name,
  what,
  ...(on && { on }),
});

const pinKey = (mapId: string, index: number) => `pin ${mapId} ${index}`;
const noteKey = (note: EditorNote) => `note ${note.path}`;

/** Everything one campaign's players get. A sound that goes with an area isn't in it: it goes by that. */
export function seenBy({ set, notes }: Omit<Atlas, "texts">, v: Verdicts, campaign: string) {
  const seen = new Map<string, Thing>();
  const titles = new Map(notes.map((n) => [n.id, n.title]));
  const add = (why: string | null, thing: Thing) => {
    if (why === null) seen.set(thing.key, thing);
  };
  for (const { map: m } of allMaps(set)) {
    const mapId = m.id;
    const on = m.name;
    const hide = (target: Parameters<typeof setVisibility>[0]) =>
      setVisibility(target, campaign, "dm");
    add(v.map(mapId), {
      key: `map ${mapId}`,
      name: m.name,
      what: "map",
      why: (x) => x.why("map", mapId),
      hide: hide({ kind: "map", mapId }),
    });
    (m.pins ?? []).forEach((p, index) =>
      add(v.pin(mapId, index), {
        key: pinKey(mapId, index),
        name: p.label ?? titles.get(p.note) ?? p.note,
        what: "pin",
        why: (x) => x.why("pin", mapId, index),
        on,
        hide: hide({ kind: "pin", mapId, index }),
      }),
    );
    for (const r of m.regions ?? [])
      add(v.region(mapId, r.id), {
        key: `area ${mapId} ${r.id}`,
        name: r.name,
        what: "area",
        why: (x) => x.why("region", mapId, r.id),
        on,
        hide: hide({ kind: "region", mapId, regionId: r.id }),
      });
    for (const r of m.routes ?? [])
      add(v.route(mapId, r.id), {
        key: `route ${mapId} ${r.id}`,
        name: r.name,
        what: "route",
        why: (x) => x.why("route", mapId, r.id),
        on,
        hide: hide({ kind: "route", mapId, routeId: r.id }),
      });
    for (const s of m.sound ?? []) {
      // One that goes with an area comes and goes with it.
      if (s.regionId !== undefined) continue;
      add(v.sound(mapId, s.id), {
        key: `sound ${mapId} ${s.id}`,
        name: soundName(m, s),
        what: "sound",
        why: (x) => x.why("sound", mapId, s.id),
        on,
        hide: hideSound(mapId, s.id, campaign),
      });
    }
  }
  for (const n of notes)
    add(v.note(n.id), {
      key: noteKey(n),
      name: n.title,
      what: "note",
      hide: setNoteSeen(n, campaign, false),
    });
  return seen;
}

/** The note's text and entry when this campaign's players get it, and nobody else newly does. */
function showNote(set: SourceSet, note: EditorNote, raw: string, campaign: string) {
  if (!note.secret) return { text: raw, after: note, command: setNoteSeen(note, campaign, true) };
  const visibility = isPlayerVisible(note.visibility) ? note.visibility : "player";
  const text = patchNote(raw, { visibility });
  const after: EditorNote = {
    ...noteEntry(readNote(text, note.path), note.path, note.synced),
    hash: "",
  };
  // What each campaign gets now is written down first: some read every note
  // as it is marked itself, and would get this one the moment it isn't DM only.
  const choices = Object.fromEntries(
    set.atlas.campaigns.map((c) => [c, c === campaign ? visibility : noteChoice(set, note, c)]),
  );
  const command: Command = (now) => {
    const entry = { ...noteOverride(now, note), visibility: choices, basedOn: visibility };
    return withWorld(now, note.world, (w) => ({ ...w, notes: { ...w.notes, [note.id]: entry } }));
  };
  return { text, after, command };
}

const nameOf = (pin: PinV2, note: EditorNote | undefined) => pin.label ?? note?.title ?? pin.note;

/** The outermost hidden map that keeps the things on `map` from a campaign. */
function hiddenAround(set: SourceSet, v: Verdicts, map: MapV2): MapV2 {
  const parent = v.why("map", map.id) === "parent-hidden" && map.parent;
  const around = parent ? findMap(set, parent)?.map : undefined;
  return around ? hiddenAround(set, v, around) : map;
}

/**
 * What showing these pins of a map to a campaign does. `pins`: the pins
 * themselves, as a pin has no id and its place in the list changes. `letAlong`:
 * keys of `along` that may come out too. The notes' texts must be open.
 * null when it would show anything to another campaign, which must not happen.
 */
export function planShow(
  atlas: Atlas,
  campaign: string,
  mapId: string,
  pins: readonly PinV2[],
  letAlong: ReadonlySet<string> = new Set(),
): ShowPlan | null {
  const { set, notes, texts } = atlas;
  const map: MapV2 | undefined = findMap(set, mapId)?.map;
  const before = campaignVerdicts(set, notes, campaign);
  const seenBefore = seenBy(atlas, before, campaign);
  const byId = new Map(notes.map((n) => [n.id, n]));
  const stays: ShowPlan["stays"] = [];
  let active: { pin: PinV2; index: number; note: EditorNote; raw: string }[] = [];
  for (const pin of new Set(pins)) {
    const index = map?.pins?.indexOf(pin) ?? -1;
    const note = byId.get(pin.note);
    const raw = note && texts.get(note.path);
    const why =
      index < 0
        ? "It changed or is gone since you ticked it. Tick it again."
        : seenBefore.has(pinKey(mapId, index))
          ? "These players see it already."
          : !note
            ? "Its note is gone."
            : typeof raw !== "string"
              ? "Its note can't be read now."
              : cantShow(set, note, raw);
    if (why === null) active.push({ pin, index, note: note!, raw: raw! });
    else stays.push({ pin, name: nameOf(pin, note), why });
  }

  const along = new Map<string, Along>();
  for (;;) {
    const commands: Command[] = [];
    const newTexts = new Map<string, string>();
    const after = new Map<string, EditorNote>();
    for (const { pin, index, note, raw } of active) {
      if (!isPlayerVisible(visibilityFor(pin.visibility, campaign)))
        commands.push(setVisibility({ kind: "pin", mapId, index }, campaign, "player"));
      // Two pins of one note, or a note they have already.
      if (after.has(note.id) || seenBefore.has(noteKey(note))) continue;
      const shown = showNote(set, note, raw, campaign);
      commands.push(shown.command);
      after.set(note.id, shown.after);
      if (shown.text !== raw) newTexts.set(note.path, shown.text);
    }
    const nextNotes = notes.map((n) => after.get(n.id) ?? n);
    const own = new Set(active.flatMap(({ index, note }) => [pinKey(mapId, index), noteKey(note)]));

    // Keep back whatever else comes out, until nothing does.
    const held = new Set<string>();
    let next: SourceSet;
    let v: Verdicts;
    let seen: Map<string, Thing>;
    for (;;) {
      next = commands.reduce((s, c) => c(s), set);
      v = campaignVerdicts(next, nextNotes, campaign);
      seen = seenBy({ set: next, notes: nextNotes }, v, campaign);
      const extra = [...seen.values()].filter((x) => !seenBefore.has(x.key) && !own.has(x.key));
      for (const x of extra) if (letAlong.has(x.key)) along.set(x.key, plain(x));
      const loose = extra.filter((x) => !letAlong.has(x.key));
      if (loose.length === 0) break;
      const turn = Math.min(...loose.map((x) => turnOf(x, before)));
      const hold = loose.filter((x) => turnOf(x, before) === turn);
      // Hidden, and still seen: this can't be done safely.
      if (hold.some((x) => held.has(x.key))) return null;
      for (const x of hold) {
        held.add(x.key);
        along.set(x.key, plain(x));
        commands.push(x.hide);
      }
    }

    const failed = active.filter(
      ({ index, note }) => !seen.has(pinKey(mapId, index)) || !seen.has(noteKey(note)),
    );
    if (failed.length > 0) {
      // Not half of it: neither the pin nor the note is changed.
      const to = set.campaigns.get(campaign)?.name ?? campaign;
      for (const { pin, index, note } of failed) {
        const first =
          map && v.why("pin", mapId, index) === "map-hidden"
            ? hiddenAround(next, v, map)
            : undefined;
        const around = first && first.id !== mapId ? `, the map around ${map!.name},` : "";
        stays.push({
          pin,
          name: nameOf(pin, note),
          why: first
            ? `${first.name}${around} is hidden from ${to}. ${v.map(first.id)} Show ${first.name} first.`
            : (v.pin(mapId, index) ?? v.note(note.id) ?? "It would stay hidden."),
          ...(first && { first: { id: first.id, name: first.name } }),
        });
      }
      // What would have come with it is worth saying only when that keeps it hidden.
      const inArea = failed.some(({ index }) => {
        const why = v.why("pin", mapId, index);
        return why === "in-hidden-region" || why === "ground-in-hidden-region";
      });
      if (!inArea) along.clear();
      active = active.filter((x) => !failed.includes(x));
      continue;
    }

    for (const other of set.atlas.campaigns) {
      if (other === campaign) continue;
      const had = seenBy(atlas, campaignVerdicts(set, notes, other), other);
      const gets = { set: next, notes: nextNotes };
      const now = seenBy(gets, campaignVerdicts(next, nextNotes, other), other);
      if ([...now.keys()].some((key) => !had.has(key))) return null;
    }
    const clashed = new Set(before.collisions.map((c) => c.name));
    return {
      shows: active.map(({ pin, note, raw }) => {
        const shownNote = after.get(note.id) ?? note;
        const body = noteBody(raw);
        return {
          pin,
          name: nameOf(pin, note),
          note,
          noteIsNew: !seenBefore.has(noteKey(note)),
          rumor:
            visibilityFor(pin.visibility, campaign) === "rumor" ||
            noteChoice(next, shownNote, campaign) === "rumor",
          dmParts: stripDmBlocks(body).text !== body,
          secrets: noteSecrets(raw).map((s) => (s.lock === "password" ? s.teaser.trim() : "")),
        };
      }),
      stays,
      along: [...along.values()].map((x) => ({ ...x, comes: letAlong.has(x.key) })),
      clashes: [...new Set(v.collisions.map((c) => c.name))].filter((name) => !clashed.has(name)),
      command: (s) => commands.reduce((all, c) => c(all), s),
      texts: newTexts,
    };
  }
}

/** Why this note must not be shown from here, or null. */
function cantShow(set: SourceSet, note: EditorNote, raw: string): string | null {
  if (!set.worlds.has(note.world)) return "Its note belongs to no world here.";
  if (note.secret && note.synced)
    return "Its note is DM only in your vault. Change that in Obsidian, then Sync.";
  if (!note.secret && isStale(noteOverride(set, note), note.visibility))
    return "Its note changed after you chose who sees it. Open the note and choose again.";
  const visibility = isPlayerVisible(note.visibility) ? note.visibility : "player";
  const problem = noteProblem(note.secret ? patchNote(raw, { visibility }) : raw, note.path);
  return problem && `Its note has a mistake that must be put right first. ${problem}`;
}
