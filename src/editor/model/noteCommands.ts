/**
 * Changes about notes that live in the source files (R-63): the `notes:`
 * entries of `world.yaml` (who sees a note, the maps it belongs to, a picture),
 * and what goes with a deleted note. The notes' own text: `noteText.ts`.
 *
 * Writing an entry changes what a campaign gets that had none, so every
 * command writes down what each campaign gets now (`noteChoice`) first.
 */
import type { NoteOverride, PinV2 } from "@/atlas/content/schemaV2";
import type { EntityVisibility } from "@/atlas/content/schema";
import { CATEGORIES, categoryForType } from "@/atlas/content/entityCategory";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import { isPlayerVisible } from "@/atlas/content/visibility";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { readNotePath } from "@/atlas/content/noteSource";
import { contentFilter, type ContentRules } from "@/atlas/content/scanContentFolder";
import type { EditorNote } from "../api";
import { allMaps, deletePin, DEVICE, freeId, withWorld, type Command } from "./commands";
import { forgetNotesOf } from "./hiddenParts";
import { newNoteText } from "./noteText";

export function noteOverride(set: SourceSet, note: EditorNote): NoteOverride | undefined {
  const notes = set.worlds.get(note.world)?.notes;
  return notes && Object.hasOwn(notes, note.id) ? notes[note.id] : undefined;
}

/** The entry was chosen for another value of the note's own setting, so it hides the note. */
export const isStale = (entry: NoteOverride | undefined, own: EntityVisibility) =>
  entry !== undefined && entry.basedOn !== own;

/**
 * What one campaign gets of a note by the note's own setting and its entry:
 * the resolver's rule 6, without the note's world, which a campaign may not
 * have found yet.
 */
export function noteChoice(set: SourceSet, note: EditorNote, campaign: string): EntityVisibility {
  const entry = noteOverride(set, note);
  if (note.secret || isStale(entry, note.visibility)) return "dm";
  const showsAll = set.campaigns.get(campaign)?.notes === "vault";
  if (!entry) return showsAll ? note.visibility : "dm";
  const named = typeof entry.visibility === "object" && Object.hasOwn(entry.visibility, campaign);
  return showsAll || named ? visibilityFor(entry.visibility, campaign) : "dm";
}

function withOverride(set: SourceSet, note: EditorNote, entry: NoteOverride): SourceSet {
  return withWorld(set, note.world, (w) => ({ ...w, notes: { ...w.notes, [note.id]: entry } }));
}

const written = (
  set: SourceSet,
  note: EditorNote,
  choice: (campaign: string) => EntityVisibility,
): NoteOverride => ({
  ...noteOverride(set, note),
  visibility: Object.fromEntries(set.atlas.campaigns.map((c) => [c, choice(c)])),
  basedOn: note.visibility,
});

/** Whether one campaign's players get the note. It can't show a note that is DM only itself. */
export const setNoteSeen =
  (note: EditorNote, campaign: string, seen: boolean): Command =>
  (set) => {
    const choice = (c: string) => {
      const now = noteChoice(set, note, c);
      if (c !== campaign) return now;
      if (!seen) return "dm";
      return isPlayerVisible(now) ? now : note.visibility;
    };
    return withOverride(set, note, written(set, note, choice));
  };

/** Keep an out-of-date entry's choices, for the note's own setting as it is now. */
export const renewNoteEntry =
  (note: EditorNote): Command =>
  (set) => {
    const old = noteOverride(set, note);
    return old ? withOverride(set, note, { ...old, basedOn: note.visibility }) : set;
  };

/** The DM changed the note's own setting here: an entry that was up to date stays so. */
export const followNote =
  (before: EditorNote, now: EntityVisibility): Command =>
  (set) => {
    const old = noteOverride(set, before);
    if (!old || isStale(old, before.visibility)) return set;
    return withOverride(set, before, { ...old, basedOn: now });
  };

/** An entry to hold something else, which leaves who sees the note as it is. */
const heldEntry = (set: SourceSet, note: EditorNote): NoteOverride =>
  noteOverride(set, note) ?? written(set, note, (c) => noteChoice(set, note, c));

export const setBelongsTo =
  (note: EditorNote, maps: readonly string[]): Command =>
  (set) => {
    const { belongsTo: _old, ...rest } = heldEntry(set, note);
    return withOverride(set, note, maps.length > 0 ? { ...rest, belongsTo: [...maps] } : rest);
  };

/** The picture of a note whose text isn't ours to change. */
export const setNotePicture =
  (note: EditorNote, picture: string | null): Command =>
  (set) => {
    const { picture: _old, ...rest } = heldEntry(set, note);
    return withOverride(set, note, picture ? { ...rest, picture } : rest);
  };

/** The pictures of a note, the one players see first in front. */
export function notePictures(set: SourceSet, note: EditorNote): string[] {
  const chosen = noteOverride(set, note)?.picture;
  return chosen ? [chosen, ...note.pictures.filter((p) => p !== chosen)] : note.pictures;
}

export interface NotePlace {
  mapId: string;
  mapName: string;
  /** The area linked to the note; none for a pin. */
  area?: { id: string; name: string };
  pin?: number;
}

export function placesOf(set: SourceSet, note: string): NotePlace[] {
  return allMaps(set).flatMap(({ map }) => [
    ...(map.pins ?? []).flatMap((p, pin) =>
      p.note === note ? [{ mapId: map.id, mapName: map.name, pin }] : [],
    ),
    ...(map.regions ?? []).flatMap((r) =>
      r.entityId === note
        ? [{ mapId: map.id, mapName: map.name, area: { id: r.id, name: r.name } }]
        : [],
    ),
  ]);
}

/**
 * What goes with a deleted note: its pins, its links to areas and its entry.
 * An area stays hidden from the campaigns that didn't get the note, which is
 * what may have hidden it.
 */
export const forgetNote =
  (note: EditorNote): Command =>
  (set) => {
    // A new note with this id starts with nothing hidden shown.
    let next = forgetNotesOf(note.world, [note.id])(set);
    for (const { map } of allMaps(set)) {
      const count = (map.pins ?? []).filter((p) => p.note === note.id).length;
      for (let n = 0; n < count; n++) {
        const pins = allMaps(next).find((m) => m.map.id === map.id)!.map.pins!;
        next = deletePin(
          map.id,
          pins.findIndex((p) => p.note === note.id),
        )(next);
      }
    }
    for (const [id, w] of next.worlds) {
      const linked = w.maps.some((m) => m.regions?.some((r) => r.entityId === note.id));
      const entry = id === note.world && w.notes && Object.hasOwn(w.notes, note.id);
      if (!linked && !entry) continue;
      next = withWorld(next, id, ({ notes, ...rest }) => {
        const left = Object.entries(notes ?? {}).filter(([k]) => !(entry && k === note.id));
        return {
          ...rest,
          ...(notes && left.length > 0 && { notes: Object.fromEntries(left) }),
          maps: w.maps.map((m) =>
            m.regions?.some((r) => r.entityId === note.id)
              ? {
                  ...m,
                  regions: m.regions.map((r) => {
                    if (r.entityId !== note.id) return r;
                    const { entityId: _gone, ...area } = r;
                    return {
                      ...area,
                      visibility: Object.fromEntries(
                        set.atlas.campaigns.map((c) => [
                          c,
                          isPlayerVisible(noteChoice(set, note, c))
                            ? visibilityFor(r.visibility, c)
                            : "dm",
                        ]),
                      ),
                    };
                  }),
                }
              : m,
          ),
        };
      });
    }
    return next;
  };

// ── New notes ──────────────────────────────────────────────────────────────

/**
 * Where a new note of a type goes: the folder `world.yaml` names for it, as Sync does. Else, or
 * when no note may be there, with most of its kind in that world, else the usual folder.
 */
function folderFor(
  set: SourceSet,
  notes: readonly EditorNote[],
  world: string,
  type: string,
  reads: ContentRules,
): string {
  const named = set.worlds.get(world)?.import?.folders ?? {};
  if (Object.hasOwn(named, type)) {
    // The save would be refused there, and every save after it.
    const there = `${world}/${named[type]}/note.md`;
    if (readNotePath(there) && contentFilter(reads)(there)) return named[type];
  }
  const category = categoryForType(type);
  const count = new Map<string, number>();
  for (const n of notes) {
    if (n.world !== world || categoryForType(n.type) !== category) continue;
    const folder = n.path.slice(world.length + 1, Math.max(n.path.lastIndexOf("/"), world.length));
    if (folder) count.set(folder, (count.get(folder) ?? 0) + 1);
  }
  const most = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return most?.[0] ?? CATEGORIES.find((c) => c.id === category)!.folder;
}

/** The file of a new note. Its id is `id` when that is free (a map's story has the map's id). */
export function newNote(
  set: SourceSet,
  notes: readonly EditorNote[],
  n: { world: string; title: string; type: string; id?: string },
  reads: ContentRules = { include: [], exclude: [] },
): { id: string; path: string; text: string } {
  const folder = folderFor(set, notes, n.world, n.type, reads);
  const ids = new Set(notes.map((x) => x.id.toLowerCase()));
  const paths = new Set(notes.map((x) => x.path.toLowerCase()));
  const pathOf = (id: string) => `${n.world}/${folder}/${id}.md`;
  const id = freeId(
    n.id ?? n.title.trim().slice(0, 60),
    (x) => ids.has(x) || paths.has(pathOf(x).toLowerCase()) || DEVICE.test(x),
    "note",
  );
  return { id, path: pathOf(id), text: newNoteText({ id, title: n.title.trim(), type: n.type }) };
}

/** The note that is a map's story: it has the map's id, or its name in the same world (`story/inside.ts`). */
export function noteOfMap(
  notes: readonly EditorNote[],
  map: { id: string; name: string },
  world: string,
): EditorNote | undefined {
  const here = notes.filter((n) => n.world === world);
  const name = map.name.trim().toLowerCase();
  return (
    here.find((n) => n.id === map.id) ?? here.find((n) => n.title.trim().toLowerCase() === name)
  );
}

/** Whether a pin leads to another map: it opens one, or its note is that map's own (`pinsToMaps` in `pins/rank.ts`). */
export function leadsToMap(
  set: SourceSet,
  notes: ReadonlyMap<string, EditorNote>,
  pin: PinV2,
  on: string,
): boolean {
  const note = notes.get(pin.note);
  return allMaps(set).some(({ map, world }) => {
    if (map.id === on) return false;
    if (map.id === pin.opensMap) return true;
    // Only a map with this note's id or name is worth going through all notes for.
    return (
      !!note &&
      !!noteOfMap([note], map, world) &&
      noteOfMap([...notes.values()], map, world) === note
    );
  });
}
