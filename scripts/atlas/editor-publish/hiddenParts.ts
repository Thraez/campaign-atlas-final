/** The `%%` parts of notes that the DM shows players (R-118), as Publish needs them. */
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import {
  choiceFor,
  hiddenParts,
  lostChoices,
  notesWithChoices,
  withShownParts,
} from "../../../src/atlas/content/hiddenParts";
import type { ModelNote } from "../../../src/atlas/content/atlasModel";
import type { Finding } from "../../../src/editor/publish/types";
import { readHosting } from "../hosting";
import { knownByTarget, type Content } from "./content";

const choicesIn = (c: Content, world: string): unknown =>
  c.loaded.model.worlds.find((w) => w.world.id === world)?.hiddenParts;

export const isPublic = (c: Content) => readHosting(c.root, c.configPath) === "public";

/** The text of a note as its players get it: what they are shown without its marks, the rest gone. */
export const playersText = (c: Content, { world, note }: Pick<ModelNote, "world" | "note">) =>
  stripDmBlocks(withShownParts(note, choicesIn(c, world), isPublic(c)).body).text;

/** The characters who get a part of this note. */
export function partCharacters(c: Content, { world, note }: ModelNote): string[] {
  const { locked } = withShownParts(note, choicesIn(c, world), isPublic(c));
  return [...new Set(locked.map((p) => p.for))];
}

/** Ticks that do nothing, for the DM to know before publishing. */
export function hiddenPartWarnings(c: Content): Finding[] {
  const known = knownByTarget(c.known);
  const asked = new Set(c.loaded.model.worlds.flatMap((w) => notesWithChoices(w.hiddenParts)));
  return c.loaded.notes.flatMap(({ world, note }): Finding[] => {
    if (!asked.has(note.id)) return [];
    const choices = choicesIn(c, world);
    const parts = hiddenParts(note);
    const k = known({ kind: "note", note: note.id });
    const at = k ? { file: k.file, target: k.target } : {};
    const lost = lostChoices(choices, note.id, parts).length;
    const ticked = parts.filter((p) => choiceFor(choices, note.id, p.print) !== null);
    const { body, locked } = withShownParts(note, choices, isPublic(c));
    const forOne = ticked.filter((p) => choiceFor(choices, note.id, p.print) !== "everyone").length;
    const unsure =
      ticked.some((p) => p.doubt !== null) || (body === note.body && ticked.length > 0);
    return [
      ...(lost > 0
        ? [
            {
              message: `${lost === 1 ? "A hidden part" : `${lost} hidden parts`} of ${note.title} changed after you ticked ${lost === 1 ? "it" : "them"}. Players no longer get ${lost === 1 ? "it" : "them"}.`,
              detail: "Open Hidden parts to look at the new text, or to forget the old choice.",
              ...at,
            },
          ]
        : []),
      ...(unsure || forOne > locked.length
        ? [
            {
              message: `A hidden part of ${note.title} is ticked, but players don't get it.`,
              detail: "Hidden parts says why.",
              ...at,
            },
          ]
        : []),
    ];
  });
}
