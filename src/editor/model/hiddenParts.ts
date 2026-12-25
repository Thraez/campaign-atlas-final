/** The hidden parts of the notes in one list (R-118), and the DM's choice of who gets each. */
import {
  choiceFor,
  lostChoices,
  notesWithChoices,
  shownTo,
  type HiddenPart,
  type PartFor,
} from "@/atlas/content/hiddenParts";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { CommandError, withWorld, type Command } from "./commands";

export interface PartRow {
  part: HiddenPart;
  /** What the DM chose, whether or not it can be shown. */
  choice: PartFor | null;
  /** Who gets it, when players get the note at all. */
  to: PartFor | null;
}

export interface NoteParts {
  note: EditorNote;
  rows: PartRow[];
  /** Choices for a text that this note no longer has. */
  lost: string[];
}

export const choicesOf = (set: SourceSet, world: string): unknown =>
  set.worlds.get(world)?.hiddenParts;

export function partsOfNote(set: SourceSet, note: EditorNote, isPublic: boolean): NoteParts {
  const parts = note.hiddenParts ?? [];
  const choices = choicesOf(set, note.world);
  return {
    note,
    rows: parts.map((part) => ({
      part,
      choice: choiceFor(choices, note.id, part.print),
      to: shownTo(part, note.id, choices, isPublic),
    })),
    lost: lostChoices(choices, note.id, parts),
  };
}

/** Every note of a world with a hidden part, or with a choice for one it no longer has. */
export const partsOfWorld = (
  set: SourceSet,
  notes: readonly EditorNote[],
  world: string,
  isPublic: boolean,
): NoteParts[] =>
  notes
    .filter((n) => n.world === world)
    .map((n) => partsOfNote(set, n, isPublic))
    .filter((n) => n.rows.length > 0 || n.lost.length > 0)
    .sort((a, b) => a.note.title.localeCompare(b.note.title));

/** The ids of notes there is a choice for, but that this world doesn't have. */
export function goneNotes(set: SourceSet, notes: readonly EditorNote[], world: string): string[] {
  const here = new Set(notes.filter((n) => n.world === world).map((n) => n.id));
  return notesWithChoices(choicesOf(set, world)).filter((id) => !here.has(id));
}

export const ONLY_PRIVATE =
  "The atlas is public on the internet, so a part for one character could be read there. That is possible once the repository is private.";

/** Why a character can't be given a part, or null. `characters`: who has a key, null when that isn't known. */
export function cantGive(
  who: string,
  isPublic: boolean,
  characters: readonly string[] | null,
): string | null {
  if (isPublic) return ONLY_PRIVATE;
  if (characters === null) return "The player keys can't be read, so try again later.";
  return characters.includes(who) ? null : `${who} has no player key yet, so nobody could open it.`;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** `change` gets the note's own choices. Nothing left leaves nothing behind. */
const withChoices =
  (
    world: string,
    note: string,
    change: (own: Record<string, unknown>) => Record<string, unknown>,
  ): Command =>
  (set) =>
    withWorld(set, world, (w) => {
      const all = isRecord(w.hiddenParts) ? w.hiddenParts : {};
      const mine = Object.hasOwn(all, note) && isRecord(all[note]) ? all[note] : {};
      const next = Object.entries({ ...all, [note]: change({ ...mine }) }).filter(
        ([, own]) => !isRecord(own) || Object.keys(own).length > 0,
      );
      return { ...w, hiddenParts: next.length > 0 ? Object.fromEntries(next) : undefined };
    });

/** Give a part to everyone or to one character, or to nobody again. */
export const givePart =
  (
    note: Pick<EditorNote, "id" | "world">,
    part: HiddenPart,
    to: PartFor | null,
    isPublic: boolean,
  ): Command =>
  (set) => {
    if (to !== null && part.doubt !== null) throw new CommandError(DOUBT[part.doubt]);
    if (to !== null && to !== "everyone" && isPublic) throw new CommandError(ONLY_PRIVATE);
    return withChoices(note.world, note.id, ({ [part.print]: _old, ...rest }) =>
      to === null ? rest : { ...rest, [part.print]: to },
    )(set);
  };

/** Take out what was chosen for texts that are gone. */
export const forgetChoices = (world: string, note: string, prints: readonly string[]): Command =>
  withChoices(world, note, (own) =>
    Object.fromEntries(Object.entries(own).filter(([print]) => !prints.includes(print))),
  );

/** Take out what was chosen for whole notes. */
export const forgetNotesOf =
  (world: string, notes: readonly string[]): Command =>
  (set) =>
    notes
      .filter((note) => notesWithChoices(choicesOf(set, world)).includes(note))
      .reduce((s, note) => withChoices(world, note, () => ({}))(s), set);

/** Why a part can't be ticked. */
export const DOUBT: Record<NonNullable<HiddenPart["doubt"]>, string> = {
  unclosed: "A hidden part of this note has no sure end, so nothing hidden in it can be shown.",
  code: "It stands in code, or is indented like code.",
  inside: "It lies inside another hidden part.",
  marks: "Another hidden part, a comment or a secret is in it.",
  joins: "Without its %% marks, the text around it would read in another way.",
  twin: "Another hidden part of this note says the same. Change one of them first.",
  dmWords: "It says itself that it is for the DM, with a tag or a heading such as #dm-only.",
  property: "It is in the note's properties. Only a part of the text can be shown.",
};
