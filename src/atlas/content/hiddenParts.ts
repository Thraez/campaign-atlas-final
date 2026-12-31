/**
 * The hidden parts of a note (R-118): each `%% ... %%`, and who the DM gave it to. `shownTo` is the
 * one place that decides whether a part is shown: the build, the scans, the editor and its list ask it.
 *
 * The choice stands in the world's `world.yaml`, by note and by the part's fingerprint, never as its text:
 *
 *   hiddenParts:
 *     old-mill:
 *       3f0c...: everyone
 *       9a41...: { for: Ada Quill }
 *
 * Another text or another note has another fingerprint, so nobody gets the part until the DM ticks it again.
 * A short text can be guessed from its fingerprint: see `partsNotBeside` for a public repository.
 *
 * Browser-safe, and imports stay relative (see `noteSource.ts`).
 */
import { dmMarksIn } from "../import/unknownDmMarks";
import {
  findPctParts,
  hiddenRanges,
  replacePctParts,
  secretMarkerIds,
  type PctDoubt,
  type PctPart,
  type Span,
} from "./dmMarkup";
import { secretsIn } from "./noteSecrets";
import type { Note } from "./readNote";
import { sha256 } from "./sha256";

/** Why a part can't be shown, whatever was chosen. */
export type PartDoubt =
  | PctDoubt
  /** Another part of the note says the same, so it isn't clear which one was meant. */
  | "twin"
  /** Taking its marks away would make the text around it read in another way. */
  | "joins"
  /** It says itself that it is for the DM, in a way the atlas doesn't know. */
  | "dmWords"
  /** It is in the note's properties, not in its text. */
  | "property";

export interface HiddenPart {
  text: string;
  /** Its fingerprint; "" for one in the properties. */
  print: string;
  doubt: PartDoubt | null;
}

export type PartFor = "everyone" | { for: string };

/** The choices of one world, once read. Kept in the file as `unknown`: what can't be read shows nothing. */
export type PartChoices = Record<string, Record<string, PartFor>>;

type Found = HiddenPart & { start: number; end: number };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const own = (v: unknown, key: string): unknown =>
  isRecord(v) && Object.hasOwn(v, key) ? v[key] : undefined;

/** Line ends don't count: git writes them as the computer likes them. */
const printOf = (note: string, text: string) =>
  sha256(JSON.stringify(["hidden part", note, text.replace(/\r\n?/g, "\n")])).slice(0, 40);
const bare = (text: string) => text.replace(/\s+/g, " ").trim();

function partsOfBody({ id, body }: Pick<Note, "id" | "body">): Found[] {
  const parts = findPctParts(body);
  const times = new Map<string, number>();
  for (const { text } of parts) times.set(bare(text), (times.get(bare(text)) ?? 0) + 1);
  const doubtOf = (p: PctPart): PartDoubt | null => {
    if (p.doubt !== null) return p.doubt;
    if (times.get(bare(p.text))! > 1) return "twin";
    if (dmMarksIn(p.text).length > 0) return "dmWords";
    return replacePctParts(body, [{ ...p, by: p.text }]) === null ? "joins" : null;
  };
  return parts.map((p) => ({
    start: p.start,
    end: p.end,
    text: p.text,
    print: printOf(id, p.text),
    doubt: doubtOf(p),
  }));
}

function textsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(textsIn);
}

/** Every hidden part of a note, in order, those in its properties first. */
export function hiddenParts(note: Pick<Note, "id" | "body" | "data">): HiddenPart[] {
  const inProperties = textsIn(note.data)
    .flatMap(findPctParts)
    .map(({ text }): HiddenPart => ({ text, print: "", doubt: "property" }));
  return [
    ...inProperties,
    ...partsOfBody(note).map(({ text, print, doubt }) => ({ text, print, doubt })),
  ];
}

/** A choice as written, or null when it is none. */
function readChoice(v: unknown): PartFor | null {
  if (v === "everyone") return v;
  const who = own(v, "for");
  const isOne = isRecord(v) && Object.keys(v).length === 1 && typeof who === "string";
  return isOne && who.trim() !== "" ? { for: who } : null;
}

/** What the DM chose for a part, whether or not it can be shown. */
export const choiceFor = (choices: unknown, note: string, print: string): PartFor | null =>
  print === "" ? null : readChoice(own(own(choices, note), print));

/**
 * Who gets this part of a note that players get. Null is nobody, and the answer to everything that isn't sure.
 * `isPublic`: anyone can read the repository, so nothing in it is one character's secret.
 */
export function shownTo(
  part: HiddenPart,
  note: string,
  choices: unknown,
  isPublic: boolean,
): PartFor | null {
  if (part.doubt !== null) return null;
  const choice = choiceFor(choices, note, part.print);
  return choice !== "everyone" && isPublic ? null : choice;
}

/** The fingerprints chosen for a note that are of no part it has: the text changed, or is gone. */
export function lostChoices(
  choices: unknown,
  note: string,
  parts: readonly HiddenPart[],
): string[] {
  const chosen = own(choices, note);
  const have = new Set(parts.map((p) => p.print));
  return isRecord(chosen) ? Object.keys(chosen).filter((print) => !have.has(print)) : [];
}

/** The notes there is a choice for. */
export const notesWithChoices = (choices: unknown): string[] =>
  isRecord(choices) ? Object.keys(choices) : [];

/** The note as its players' build starts from it. `locked` are the parts for one character. */
export interface ShownParts {
  body: string;
  locked: { id: string; for: string; reveal: string }[];
}

/**
 * The note's text with the marks taken off each part that everyone gets, and a secret's place where
 * a part for one character was. Every other part keeps its marks, for `stripDmBlocks`.
 * `edit`: a last change to the text that is shown.
 */
export function withShownParts(
  note: Pick<Note, "id" | "body" | "atlas">,
  choices: unknown,
  isPublic: boolean,
  edit: (text: string, to: PartFor) => string = (text) => text,
): ShownParts {
  const none = { body: note.body, locked: [] };
  if (own(choices, note.id) === undefined) return none;
  const taken = new Set([
    ...secretsIn(note.atlas).map((s) => s.id),
    ...secretMarkerIds(note.body).map((id) => id.trim()),
  ]);
  const locked: ShownParts["locked"] = [];
  let count = 0;
  const shown = partsOfBody(note).flatMap(({ start, end, ...part }) => {
    const to = shownTo(part, note.id, choices, isPublic);
    if (to === null) return [];
    const text = edit(part.text, to);
    if (to === "everyone") return [{ start, end, by: text }];
    // Its id ships, so it says nothing about the text.
    let id: string;
    do id = `hidden-part-${++count}`;
    while (taken.has(id));
    locked.push({ id, for: to.for, reveal: text.trim() });
    return [{ start, end, by: `{{secret:${id}}}` }];
  });
  if (shown.length === 0) return none;
  const body = replacePctParts(note.body, shown);
  return body === null ? none : { body, locked };
}

/** Where the parts of a note's text are that players don't get, but for those the DM gave to everyone. */
export function hiddenFromPlayers(
  note: Pick<Note, "id" | "body" | "atlas">,
  choices: unknown,
  isPublic: boolean,
): Span[] {
  const hidden = hiddenRanges(note.body);
  if (hidden.length === 0 || withShownParts(note, choices, isPublic).body === note.body)
    return hidden;
  const shown = new Set(
    partsOfBody(note).flatMap(({ start, end, ...part }) =>
      shownTo(part, note.id, choices, isPublic) === "everyone" ? [`${start}-${end}`] : [],
    ),
  );
  return hidden.filter((s) => !shown.has(`${s.start}-${s.end}`));
}

/**
 * Why a world's choices may not stand in a public repository, one line each. A fingerprint there
 * may only be of a text that anyone can read in the note beside it: a short one can be guessed.
 * Names the note, never the text or the character. `notes`: the world's, without those from the vault.
 */
export function partsNotBeside(choices: unknown, notes: readonly Note[]): string[] {
  if (choices === undefined) return [];
  if (!isRecord(choices)) return ["the choices for hidden parts can't be read"];
  return Object.entries(choices).flatMap(([id, chosen]) => {
    const here = notes.filter((n) => n.id === id);
    if (here.length === 0) return [`note "${id}": not in this folder, or from the vault`];
    if (!isRecord(chosen)) return [`note "${id}": its choices can't be read`];
    const lost = lostChoices(choices, id, here.flatMap(hiddenParts));
    const others = Object.values(chosen).filter((v) => v !== "everyone");
    return [
      ...(lost.length > 0 ? [`note "${id}": the text of ${lost.length} changed or is gone`] : []),
      ...(others.length > 0 ? [`note "${id}": ${others.length} not for everyone`] : []),
    ];
  });
}
