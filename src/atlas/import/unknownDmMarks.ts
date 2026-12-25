/**
 * Ways DMs mark a hidden part that the atlas doesn't know (R-106): `#dm-only` in the text or among
 * the tags, a `> [!dm]` callout, a heading "DM notes". Nothing is hidden for them (Isak's choice,
 * R-117), so Sync and Paste notes never tick a note for players that has one, and the note panel
 * and Publish say so.
 *
 * Relative imports only: the dev server's config loads this file.
 */
import { stripDmBlocks } from "../content/dmMarkup";
import { normaliseTags } from "../content/frontmatterRewrite";
import type { Note } from "../content/readNote";

const DM_WORD = String.raw`(?:(?:dm|gm)(?:[-_/ ]?(?:only|notes?|info|secrets?|eyes(?:[-_ ]only)?))?|secrets?|hidden)`;
const TAG = new RegExp(String.raw`^#?${DM_WORD}$`, "i");
const IN_TEXT = [
  new RegExp(String.raw`(?<![^\s(>*_])#${DM_WORD}(?![\w/-])`, "gi"),
  new RegExp(String.raw`\[!${DM_WORD}(?:\|[^\]\n]*)?\]`, "gi"),
  /^[ \t>]*#{1,6}[ \t]+(?:dm|gm)(?:['’]s)?(?:[ \t-]+(?:only|notes?|info|secrets?|eyes only))?[ \t]*:?(?:[ \t]*\([^)\n]*\))?[ \t]*\r?$/gim,
];

/** Those in a text, as written. */
export const dmMarksIn = (text: string): string[] =>
  IN_TEXT.flatMap((re) => [...text.matchAll(re)].map((m) => m[0].trim()));

/** Those in what players would get of the note, as written, one each. */
export function unknownDmMarks(note: Note): string[] {
  if (note.isSecret) return [];
  const { text } = stripDmBlocks(note.body);
  const tags = [note.atlas.tags, note.data.tags]
    .flatMap(normaliseTags)
    .flatMap((t) => t.split(","))
    .map((t) => t.trim());
  return [...new Set([...tags.filter((t) => TAG.test(t)), ...dmMarksIn(text)])];
}

/** What the note panel and Publish say of a note with such marks. */
export const dmMarksText = (note: string, marks: readonly string[], inVault = false): string =>
  `${note} says ${marks.map((m) => `"${m}"`).join(", ")}, but that hides nothing: players who get this note read all of it. To hide a part, put %% before and after it${inVault ? " in Obsidian" : ""}.`;
