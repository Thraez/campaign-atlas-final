/** What every note panel is given: the notes as they are, and what can be done with them. */
import { KNOWN_ENTITY_TYPES } from "@/atlas/content/entityCategory";
import { playerTypeLabel } from "@/atlas/content/typeLabel";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote, UploadedImage } from "../api";
import type { Command } from "../model/commands";
import type { NotePlace } from "../model/noteCommands";
import type { NotePatch } from "../model/noteText";
import type { Verdicts } from "../model/verdicts";
import type { NoteTexts } from "../store";

export interface NoteView {
  set: SourceSet;
  notes: readonly EditorNote[];
  /** The opened notes' text, by path. */
  texts: NoteTexts;
  isPublic: boolean;
  verdictsFor: (campaign: string) => Verdicts;
}

export interface NewNoteFields {
  world: string;
  title: string;
  type: string;
  /** Wanted id, for a note that a pin or a map already names. */
  id?: string;
}

export interface NoteActions {
  run: (label: string, c: Command, notes?: NoteTexts) => boolean;
  /** Read a note's text. Resolves to why it couldn't be read, or null. */
  load: (path: string) => Promise<string | null>;
  type: (path: string, text: string) => void;
  /** An opened note's text as it is now, which may be newer than the one on screen. */
  textNow: (path: string) => string | null | undefined;
  endTyping: () => void;
  /** Show a note in the note editor. */
  edit: (path: string) => void;
  place: (id: string) => void;
  /** Open a world's player keys, and come back to this note. */
  keys: (world: string, back: string) => void;
  go: (place: NotePlace) => void;
  /** Make a note, in one step with `also`. null when it couldn't be made. */
  create: (
    n: NewNoteFields,
    also?: { command?: (id: string) => Command; notes?: NoteTexts },
  ) => { id: string; path: string } | null;
  remove: (note: EditorNote) => void;
  /** Change properties of a note that may not be open. Resolves to whether it was done. */
  patch: (note: EditorNote, label: string, patch: NotePatch) => Promise<boolean>;
  pictures: (world: string) => Promise<string[]>;
  upload: (world: string, file: File) => Promise<UploadedImage>;
}

export const nothing: Command = (set) => set;

export const campaignName = (set: SourceSet, id: string) => set.campaigns.get(id)?.name ?? id;

export const typeName = (type: string) => playerTypeLabel(type.replace(/_/g, " ")) || "Note";

/** Every type there is a use for, each name once, `current` always among them. */
export function typeOptions(notes: readonly EditorNote[], current?: string) {
  const byName = new Map<string, string>();
  const types = [
    ...(current ? [current] : []),
    ...KNOWN_ENTITY_TYPES,
    ...notes.map((n) => n.type),
    "lore",
    "note",
  ];
  for (const t of types) if (!byName.has(typeName(t))) byName.set(typeName(t), t);
  return [...byName]
    .map(([label, value]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Whether a campaign's players get a note, all told. */
export const sees = (v: NoteView, campaign: string, id: string) =>
  v.verdictsFor(campaign).note(id) === null;

export const PUBLIC_NOTE =
  "The files of this atlas are public on GitHub: anyone can read them, DM only notes too. Write only what anyone may read.";
