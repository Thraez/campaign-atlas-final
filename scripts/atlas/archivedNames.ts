/**
 * A note deleted in the editor sits in its world's `archive/`. Writing a new
 * one with the same name must not stop publishing, so for a v2 campaign a name
 * of an archived note is no secret where a note that ships there has it
 * (R-79). The build and the derived-names scan both ask here.
 */
import path from "node:path";
import type { Note } from "../../src/atlas/content/readNote";
import { contentFilter, type ContentRules } from "../../src/atlas/content/scanContentFolder";

/**
 * Text and names are compared in one form: NFC, so a decomposed `é` matches,
 * and plain quotes and hyphens, since a phone or Word types `’` and `–` where
 * the hidden note's title has `'` and `-`.
 */
export const comparable = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[\u2018\u2019\u201B\u02BC]/g, "'")
    .replace(/[\u201C\u201D\u201F]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-");

/** The form two names are the same in: the one the scan compares them in, any run of spaces as one. */
export const nameKey = (name: string) => comparable(name.trim()).replace(/\s+/g, " ").toLowerCase();

/** A title, id or file name with dashes and underscores read as spaces, as prose often writes it. */
export const spacedName = (name: string) => name.replace(/[-_]+/g, " ").trim();

/**
 * Whether a note the build never reads is in `<world>/archive/...`, where the
 * editor moves a deleted note, and only the archive folder keeps it out:
 * `_dm/` anywhere on its path (or any other excluded folder) keeps it secret.
 * `relativeTo`: what the notes' `relPath` is relative to.
 */
export function archivedOnly(
  contentDir: string,
  relativeTo: string,
  rules: ContentRules,
): (excluded: Note) => boolean {
  const reads = contentFilter(rules);
  return (note) => {
    const [world, folder, ...rest] = path
      .relative(contentDir, path.resolve(relativeTo, note.relPath))
      .split(path.sep);
    return folder?.toLowerCase() === "archive" && reads([world, ...rest].join("/"));
  };
}

/**
 * Which names of an archived note are no secret (as `nameKey`s), given the
 * notes that ship: a shipping note's own title or id, and an alias it shares
 * with a shipping note of the same title or id. Any other name it had stays
 * secret. This is for the text search: no link leads to a note by its id, so
 * the build gives a link up only where a shipping note answers to it.
 */
export function twinNames(archived: Note, shipping: readonly Note[]): Set<string> {
  const own = new Set([nameKey(archived.title), nameKey(archived.id)]);
  return new Set(
    shipping.flatMap((n) => {
      const names = [n.title, spacedName(n.title), n.id];
      const isTwin = own.has(nameKey(n.title)) || own.has(nameKey(n.id));
      return [...names, ...(isTwin ? n.aliases : [])].map(nameKey);
    }),
  );
}
