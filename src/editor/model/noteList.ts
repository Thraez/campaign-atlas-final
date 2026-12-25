/** The list of notes: what it shows, in which order, and which notes are filed wrong (R-72). */
import {
  CATEGORIES,
  categoryForType,
  isKnownEntityType,
  type CategoryId,
} from "@/atlas/content/entityCategory";
import { suggestFiling } from "@/atlas/content/misfiledEntity";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { parseAtlasDate } from "../../../scripts/atlas/calendarDate";
import type { EditorNote } from "../api";
import { allMaps } from "./commands";
import { noteOfMap } from "./noteCommands";

export interface NoteFilter {
  query: string;
  kind: CategoryId | "all";
  sort: "name" | "date";
  /** Only notes that are on no map. */
  unplaced: boolean;
  /** How many rows are shown. */
  shown: number;
}

export const NOTES_SHOWN = 100;
export const ALL_NOTES: NoteFilter = {
  query: "",
  kind: "all",
  sort: "name",
  unplaced: false,
  shown: NOTES_SHOWN,
};

/** The ids of the notes that have a pin, belong to an area or tell a map's story. */
export function notesOnMaps(set: SourceSet, notes: readonly EditorNote[]): ReadonlySet<string> {
  const maps = allMaps(set);
  const called = new Set(maps.flatMap(({ map }) => [map.id, map.name.trim().toLowerCase()]));
  const stories = notes.filter((n) => called.has(n.id) || called.has(n.title.trim().toLowerCase()));
  return new Set(
    maps.flatMap(({ world, map }) => [
      ...(map.pins ?? []).map((p) => p.note),
      ...(map.regions ?? []).flatMap((r) => (r.entityId ? [r.entityId] : [])),
      ...[noteOfMap(stories, map, world)].flatMap((n) => (n ? [n.id] : [])),
    ]),
  );
}

/** When a note happened, by its own world's calendar, as the build reads it. */
export function noteDate(
  set: SourceSet,
  note: EditorNote,
): { value: number; label?: string } | null {
  const calendar = set.worlds.get(note.world)?.calendar;
  const read = parseAtlasDate(note.date, calendar);
  const value = note.dateValue ?? read?.value;
  return value === undefined ? null : { value, label: read?.label ?? note.date };
}

/** Why the timeline can't place a date as it is typed, or null. */
export function dateProblem(set: SourceSet, world: string, date: string): string | null {
  const calendar = set.worlds.get(world)?.calendar;
  const read = parseAtlasDate(date, calendar);
  const how = "Write a date in numbers: year-month-day, year-month or only the year.";
  // The build also reads "9 April 2024", by our own calendar: never what is meant in a world.
  if (!read || !/^-?\d+(?:-\d+){0,2}$/.test(date.trim())) return how;
  const [, month, day] = /^-?\d+(?:-(\d+))?(?:-(\d+))?$/.exec(date.trim())?.map(Number) ?? [];
  if (month === 0 || day === 0) return how;
  const months = calendar?.months ?? [];
  if (!month || months.length === 0) return null;
  if (month > months.length) return `The calendar of this world has ${months.length} months.`;
  const { name, days } = months[month - 1];
  return day > days ? `${name} has ${days} days.` : null;
}

export function countKinds(notes: readonly EditorNote[]): Record<CategoryId, number> {
  const count = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0])) as Record<CategoryId, number>;
  for (const n of notes) count[categoryForType(n.type)]++;
  return count;
}

/**
 * The notes to show, in order. By date: newest first, those without a date
 * last. Years of two worlds can't be compared, so each world has its own turn.
 */
export function listNotes(
  set: SourceSet,
  notes: readonly EditorNote[],
  { query, kind, sort, unplaced }: NoteFilter,
  onMap: ReadonlySet<string>,
  typeName: (type: string) => string,
): EditorNote[] {
  const q = query.trim().toLowerCase();
  const found = notes
    .filter(
      (n) =>
        (kind === "all" || categoryForType(n.type) === kind) &&
        !(unplaced && onMap.has(n.id)) &&
        (!q ||
          [n.title, n.type, typeName(n.type), ...n.aliases, ...(n.tags ?? [])].some((t) =>
            t.toLowerCase().includes(q),
          )),
    )
    .sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "name") return found;
  const dated = found.map((note) => ({
    note,
    at: noteDate(set, note)?.value,
    world: set.atlas.worlds.indexOf(note.world),
  }));
  return dated
    .sort((a, b) => {
      if (a.at === undefined || b.at === undefined) {
        return Number(a.at === undefined) - Number(b.at === undefined);
      }
      return a.world - b.world || b.at - a.at;
    })
    .map((d) => d.note);
}

export interface Misfiled {
  note: EditorNote;
  /** The type to give it. */
  type: string;
  /** What says so. */
  why: { tag: string } | { folder: string };
}

/** The type a folder is named after: `npcs` holds each `npc`. */
function typeOfFolder(folder: string): string | undefined {
  const name = folder.toLowerCase();
  return [name, name.replace(/s$/, "")].find(isKnownEntityType);
}

/** Notes with no type of their own, or one we don't know, whose tag or folder says what they are. */
export function misfiledNotes(notes: readonly EditorNote[]): Misfiled[] {
  return notes.flatMap((note): Misfiled[] => {
    const byTag = suggestFiling(note);
    if (byTag) return [{ note, type: byTag.suggestedType, why: { tag: byTag.suggestedType } }];
    // A type of the DM's own making stays: only a tag may say otherwise.
    if (!["", "note"].includes(note.type.trim().toLowerCase())) return [];
    const folders = note.path.split("/").slice(1, -1).reverse();
    const folder = folders.find(typeOfFolder);
    return folder ? [{ note, type: typeOfFolder(folder)!, why: { folder } }] : [];
  });
}
