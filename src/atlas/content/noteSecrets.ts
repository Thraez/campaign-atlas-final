/**
 * The secrets of a note as the editor and the publish check read them (R-72):
 * `atlas.secrets` in its properties, each with a `{{secret:id}}` mark where it
 * shows in the text. The build locks the hidden text with the character's key
 * or the password; `secretProblem` says which ones it leaves out.
 *
 * Browser-safe, and imports stay relative (see `noteSource.ts`).
 */
import { findDmMarkup, secretMarkerIds, stripDmBlocks, stripDmFromShippingString } from "./dmMarkup";
import { readNote } from "./readNote";

export type LockKind = "character" | "password";

export interface NoteSecret {
  /** Its place in the list: a change goes by this, as an id can be missing or there twice. */
  index: number;
  id: string;
  lock: LockKind;
  /** The character whose key opens it. */
  who: string;
  password: string;
  teaser: string;
  reveal: string;
}

type Entry = Record<string, unknown>;
export const isSecretEntry = (v: unknown): v is Entry =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");

const listOf = ({ secrets }: Record<string, unknown>): unknown[] =>
  Array.isArray(secrets) ? secrets : [];

export const secretEntries = (raw: string): unknown[] => listOf(readNote(raw, "").atlas);

/** The hidden texts of a note, from its `atlas` properties. */
export const hiddenTexts = (atlas: Record<string, unknown>): string[] =>
  listOf(atlas).flatMap((v) => (isSecretEntry(v) && str(v.reveal) ? [str(v.reveal)] : []));

/** The secrets of a note, from its `atlas` properties. */
export const secretsIn = (atlas: Record<string, unknown>): NoteSecret[] =>
  listOf(atlas).flatMap((v, index) => {
    if (!isSecretEntry(v)) return [];
    const password = str(v.password);
    const who = str(v.for).trim();
    const lock = who || !Object.hasOwn(v, "password") ? "character" : "password";
    return [
      {
        index,
        id: str(v.id).trim(),
        lock,
        who,
        password,
        teaser: str(v.teaser),
        reveal: str(v.reveal),
      },
    ];
  });

export const noteSecrets = (raw: string): NoteSecret[] => secretsIn(readNote(raw, "").atlas);

/** Whether a secret's place is in the part of the text that players get. */
export const isInText = (raw: string, id: string): boolean =>
  secretMarkerIds(stripDmBlocks(readNote(raw, "").body).text).some((x) => x.trim() === id);

/**
 * Why the build leaves this secret out, in words for the DM; null when it
 * ships, locked. `characters`: who has a key, null when that isn't known.
 */
export function secretProblem(
  s: NoteSecret,
  all: readonly NoteSecret[],
  characters: readonly string[] | null,
): string | null {
  if (!s.id) return "It has no id, so it can't be used. Remove it and add it again.";
  if (all.some((x) => x.id === s.id && x.index < s.index)) {
    return "Another secret in this note has the same id. Remove this one and add it again.";
  }
  if (s.who && s.password) {
    return "It is for a character and has a password too. Choose again who can open it.";
  }
  if (s.lock === "character" && !s.who) return "Choose the character it is for.";
  if (s.lock === "password" && !s.password) return "Give it a password.";
  if (!stripDmBlocks(s.reveal).text.trim()) return "Write the hidden text.";
  if (stripDmBlocks(s.reveal).unbalanced) {
    return "A DM-only part of the hidden text isn't closed. End it with %%.";
  }
  if (findDmMarkup(stripDmFromShippingString(s.teaser) ?? "")) {
    return "What players see first has a DM-only mark that isn't closed.";
  }
  if (s.lock === "character" && characters && !characters.includes(s.who)) {
    return `${s.who} has no player key yet, so nobody could open it.`;
  }
  return null;
}
