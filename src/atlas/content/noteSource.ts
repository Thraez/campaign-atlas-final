/**
 * A note's source file as the new editor handles it (R-63): where a note may
 * live, what the editor lists of it, and why the build would refuse it. The
 * editor and its dev-server routes both use this, so they can't disagree.
 *
 * Browser-safe, and imports stay relative: the dev server loads it from
 * `vite.config.ts`, where the `@/` alias doesn't resolve.
 */
import { localBodyUrls } from "./bodyUrls";
import {
  findDmMarkup,
  stripDmBlocks,
  stripDmFromShippingString,
  unclosedPctLine,
} from "./dmMarkup";
import { findWikilinks, type ResolveContext } from "./parseWikilinks";
import { normaliseTags } from "./frontmatterRewrite";
import { hiddenParts, type HiddenPart } from "./hiddenParts";
import { hiddenTexts, secretsIn, type NoteSecret } from "./noteSecrets";
import { readNote, type Note } from "./readNote";
import { extractImageEmbedFilenames, resolveImageEmbeds } from "./renderEntityMarkdown";
import type { EntityVisibility } from "./schema";
import { isValidVisibility } from "./visibility";
import { isSafeWorldId } from "./v2SourceSet";

/** Characters no file name may have on Windows, and control characters. */
// eslint-disable-next-line no-control-regex
const BAD_CHARS = /[\\:*?"<>|\u0000-\u001f]/;
/** Names Windows keeps for devices, with or without an extension; git there can't add them. */
export const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * `<world>/<folder>/<id>.md`: the world, or null when no note may be there.
 * Never a hidden folder, the atlas's own `_atlas`, or a way out. Whether the
 * build reads the folder is for the atlas config to say.
 */
export function readNotePath(path: string): { world: string } | null {
  const parts = path.split("/");
  if (parts.length < 2 || !path.endsWith(".md")) return null;
  const bad = (p: string) =>
    p === "" ||
    p.startsWith(".") ||
    /[. ]$/.test(p) ||
    BAD_CHARS.test(p) ||
    DEVICE.test(p) ||
    p.toLowerCase() === "_atlas";
  if (parts.some(bad) || !isSafeWorldId(parts[0])) return null;
  return { world: parts[0] };
}

/**
 * A picture as a note writes it, as a path in its world's `_atlas/` folder.
 * v1's `atlas/assets/images/x.png` reads as `images/x.png`, so a note keeps
 * working when the migration moves the file (`migrate/worldAssets.ts`, which
 * puts a map in `images/` too, and v1's other picture folders under it).
 */
export function noteImagePath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^(?:atlas\/)?assets\/(?:images|maps)\//, "images/")
    .replace(/^(?:atlas\/)?assets\/(portraits|handouts|icons|locations)\//, "images/$1/");
}

/** Why nothing can be read from a note's file, and on which line; null when it can. */
export function unreadableNote(note: Note): string | null {
  if (note.parseError === undefined) {
    const empty = !note.body.trim() && Object.keys(note.data).length === 0;
    return empty ? "The file is empty." : null;
  }
  const [, why, line] = /^(.*?)(?: ?\((\d+):\d+\))?$/s.exec(note.parseError)!;
  return `${line ? `Line ${line}: the` : "The"} text can't be read. ${why[0].toUpperCase()}${why.slice(1)}.`;
}

/** One note as the editor lists it. */
export interface NoteEntry {
  id: string;
  title: string;
  aliases: string[];
  tags: string[];
  type: string;
  world: string;
  /** Relative to the content root. */
  path: string;
  /** What the note itself says; a campaign can only narrow it. */
  visibility: EntityVisibility;
  /** No campaign's players may get it, whatever a campaign says. */
  secret: boolean;
  /** Came from the vault: its text isn't the editor's to change. */
  synced: boolean;
  /** Why nothing can be read from its file: players don't get it. */
  unreadable?: string;
  /** `[[targets]]` in its text, as written. */
  links: string[];
  /** Those a player who gets the note could see: outside the DM-only parts. */
  playerLinks: string[];
  /** Its pictures, as paths in its world's `_atlas/` folder. */
  pictures: string[];
  /**
   * Pictures named in the hidden text of its secrets. No page shows them, so
   * they are never the note's own; they only keep a picture from being deleted.
   */
  secretPictures?: string[];
  /** Its secrets, to find one by: who it is for and what players see of it, never the hidden text. */
  secrets?: Pick<NoteSecret, "index" | "who" | "teaser">[];
  /** Its `%%` parts, whoever gets them: the list of hidden parts shows them (R-118). */
  hiddenParts?: HiddenPart[];

  /** When it happened, as written; `dateValue` overrules its place in the order. */
  date?: string;
  dateValue?: number;
}

function decoded(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

const UNRESOLVED: ResolveContext = { resolveByName: () => undefined };

/** `[[targets]]` in a text, as written, once each. */
export const linkTargets = (text: string, withCode: boolean) => [
  ...new Set(
    findWikilinks(text, UNRESOLVED).flatMap(({ link, inCode }) =>
      (withCode || !inCode) && !link.target.startsWith("#") ? [link.target] : [],
    ),
  ),
];

/** The date, as the build reads them (`parseFrontmatter.ts`). */
function noteDate({ atlas, data }: Note): Pick<NoteEntry, "date" | "dateValue"> {
  const { date, dateValue } = atlas;
  const written = date instanceof Date ? date.toISOString().slice(0, 10) : date;
  return {
    ...(typeof written === "string" && { date: written }),
    ...(typeof dateValue === "number" && { dateValue }),
  };
}

function secretPictures({ atlas }: Note): Pick<NoteEntry, "secretPictures"> {
  const found = hiddenTexts(atlas).flatMap((text) => [
    ...extractImageEmbedFilenames(text).map((f) => `images/${f}`),
    ...localBodyUrls(text)
      .map((u) => noteImagePath(decoded(u)))
      .filter((p) => p.startsWith("images/")),
  ]);
  return found.length > 0 ? { secretPictures: [...new Set(found)] } : {};
}

function secretList({ atlas }: Note): Pick<NoteEntry, "secrets"> {
  const found = secretsIn(atlas).map(({ index, who, teaser }) => ({
    index,
    who,
    teaser: teaser.trim(),
  }));
  return found.length > 0 ? { secrets: found } : {};
}

function partList(note: Note): Pick<NoteEntry, "hiddenParts"> {
  const found = hiddenParts(note);
  return found.length > 0 ? { hiddenParts: found } : {};
}

export function noteEntry(note: Note, path: string, synced: boolean): NoteEntry {
  const images = note.atlas.images;
  const listed = (Array.isArray(images) ? images : [images]).filter(
    (x): x is string => typeof x === "string" && x !== "" && !/^(https?:|data:|blob:)/i.test(x),
  );
  const unreadable = unreadableNote(note);
  const embeds = extractImageEmbedFilenames(note.body).map((f) => `images/${f}`);
  return {
    id: note.id,
    title: note.title,
    aliases: note.aliases,
    tags: normaliseTags(note.atlas.tags ?? note.data.tags),
    type: note.type ?? "note",
    world: path.includes("/") ? path.slice(0, path.indexOf("/")) : "",
    path,
    visibility: note.visibility,
    secret: note.isSecret,
    synced,
    ...(unreadable && { unreadable }),
    links: linkTargets(resolveImageEmbeds(note.body), false),
    playerLinks: linkTargets(stripDmBlocks(note.body).text, true),
    pictures: [...new Set([...listed.map(noteImagePath), ...embeds])],
    ...secretPictures(note),
    ...secretList(note),
    ...partList(note),
    ...noteDate(note),
  };
}

/** Why the build would refuse this note, in words for the DM; null when it wouldn't. */
export function noteProblem(raw: string, path: string): string | null {
  const note = readNote(raw, path);
  const unreadable = unreadableNote(note);
  if (unreadable) return unreadable;
  if (!note.title) return "Give the note a title.";
  if (!note.id.trim()) return "Give the note a title with a letter or a number in it.";
  if (typeof note.atlas.visibility === "string" && !isValidVisibility(note.atlas.visibility)) {
    return `Who may see it is written as "${String(note.atlas.visibility)}", which means nothing here. Choose it again.`;
  }
  if (findDmMarkup(note.title)) {
    return "The title has a DM-only mark (%%, :::dm, {{secret: or <!--). Take it out of the title.";
  }
  const { text, unbalanced } = stripDmBlocks(note.body);
  if (unbalanced) {
    const line = unclosedPctLine(note.body);
    if (line !== null) {
      return `A %% isn't closed (line ${line} of the text). Add a second %% where the hidden text ends.`;
    }
    return "A DM-only part of the text isn't closed. End it with %%, or with ::: on a line of its own if it began with :::dm. The last line needs as many colons as the first. Two hidden parts can't overlap, a comment needs its end too, and an example of <!--, <? or <! can't be in the text, not even as code.";
  }
  const { atlas, data } = note;
  const texts = [note.title, atlas.summary ?? data.summary, note.aliases, atlas.tags ?? data.tags];
  for (const t of texts.flat()) {
    if (typeof t === "string" && findDmMarkup(stripDmFromShippingString(t) ?? "")) {
      return `"${t}" has a DM-only mark (%%, :::dm or {{secret:) that can't be there.`;
    }
  }
  if (!note.isSecret) {
    const local = localBodyUrls(text)[0];
    if (local) {
      return `Players see this note, and its text points at a file (${local}). Link to the web, or to a note with [[its title]].`;
    }
  }
  return null;
}
