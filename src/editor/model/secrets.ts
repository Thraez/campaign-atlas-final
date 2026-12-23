/** Changing a note's secrets, and showing them in the preview (R-72). What they are: `noteSecrets.ts`. */
import {
  secretMarkerIds,
  stripDmBlocks,
  stripDmFromShippingString,
} from "@/atlas/content/dmMarkup";
import { markdownToHtml } from "@/atlas/content/markdownCore";
import {
  isSecretEntry,
  noteSecrets,
  secretEntries,
  type LockKind,
  type NoteSecret,
} from "@/atlas/content/noteSecrets";
import { sanitizeAtlasHtml } from "@/atlas/sanitizeHtml";
import type { InsertResult } from "@/atlas/editor/textareaInsert";
import { insertSection } from "./noteInsert";
import { noteBody, patchNote, withNoteBody } from "./noteText";

export interface SecretPatch {
  who?: string;
  password?: string;
  teaser?: string;
  reveal?: string;
}

/** Four random bytes: an id ships, so it must not say who a secret is for. */
function newSecretId(taken: ReadonlySet<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const id = `s-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
    if (!taken.has(id)) return id;
  }
}

const mark = (id: string) => `{{secret:${id}}}`;

/** The text with a secret's place put after the line of `at`, or at the end when that is a DM-only part. */
export function placeSecret(body: string, id: string, at: number | null): InsertResult {
  const here = insertSection(body, at ?? body.length, mark(id));
  const seen = secretMarkerIds(stripDmBlocks(here.value).text).includes(id);
  return seen ? here : insertSection(body, body.length, mark(id));
}

export function addSecret(
  raw: string,
  lock: LockKind,
  at: number | null,
): { raw: string; id: string } {
  const entries = secretEntries(raw);
  const body = noteBody(raw);
  const id = newSecretId(
    new Set([...noteSecrets(raw).map((s) => s.id), ...secretMarkerIds(body).map((x) => x.trim())]),
  );
  const entry =
    lock === "character"
      ? { id, for: "", reveal: "" }
      : { id, password: "", teaser: "", reveal: "" };
  const listed = patchNote(raw, { secrets: [...entries, entry] });
  return { raw: withNoteBody(listed, placeSecret(body, id, at).value), id };
}

/** `who` makes it a character's, `password` puts it behind one: never both. */
export function changeSecret(raw: string, index: number, patch: SecretPatch): string {
  return patchNote(raw, {
    secrets: secretEntries(raw).map((v, i) => {
      if (i !== index || !isSecretEntry(v)) return v;
      const { for: who, password, teaser, ...rest } = v;
      const { who: nextWho, ...more } = patch;
      if (nextWho !== undefined) return { ...rest, ...more, for: nextWho };
      if (more.password !== undefined) {
        return { ...rest, ...(teaser !== undefined && { teaser }), ...more };
      }
      return { ...v, ...more };
    }),
  });
}

export function removeSecret(raw: string, index: number): string {
  const { id } = noteSecrets(raw).find((s) => s.index === index)!;
  const entries = secretEntries(raw).filter((_, i) => i !== index);
  const next = patchNote(raw, { secrets: entries });
  if (!id || noteSecrets(next).some((s) => s.id === id)) return next;
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const marker = `\\{\\{secret:\\s*${escaped}\\s*\\}\\}`;
  const body = noteBody(next)
    // Alone on its line: the line goes, with the blank one before it.
    .replace(new RegExp(`(^|\\n)(?:[ \\t]*\\n)?[ \\t]*${marker}[ \\t]*(?=\\n|$)`, "g"), "")
    .replace(new RegExp(marker, "g"), "")
    .replace(/^\n+/, "");
  return withNoteBody(next, body);
}

// ── Reading ────────────────────────────────────────────────────────────────

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A secret in the preview, as a box that says who gets to read it. */
export function secretBox(s: NoteSecret, open: boolean): string {
  const reveal = sanitizeAtlasHtml(markdownToHtml(stripDmBlocks(s.reveal).text));
  const note = (t: string) => `<div class="atlas-secret-msg">${escapeHtml(t)}</div>`;
  if (s.lock === "character") {
    return `<div class="atlas-secret-open">${note(`Only ${s.who} sees this:`)}${reveal}</div>`;
  }
  const teaser = stripDmFromShippingString(s.teaser);
  return `<div class="atlas-secret-sealed">${
    teaser ? `<div class="atlas-secret-teaser">${escapeHtml(teaser)}</div>` : ""
  }${note(open ? "Behind the password:" : "Closed until a player types the password.")}${
    open ? reveal : ""
  }</div>`;
}
