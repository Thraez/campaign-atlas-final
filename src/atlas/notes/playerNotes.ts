/**
 * Player-local notes — purely browser-side per-entity scratchpad.
 *
 * Notes are stored in localStorage under a single key. They are NEVER
 * uploaded, included in any build artifact, or shared between users. A
 * different browser, profile, or device sees a different set of notes.
 *
 * Every read/write is wrapped in try/catch so that a corrupt blob, full
 * storage quota, or a hostile sandbox (private browsing) degrades gracefully
 * to an empty in-memory map rather than crashing the viewer. Genuine anomalies
 * (unreadable blob, failed persist) are logged via the logger seam for
 * observability; the expected private-browsing capability probe stays quiet.
 */
import { logger } from "@/lib/logger";
import { playerKey } from "@/lib/playerScope";
import { getStorage } from "@/lib/safeStorage";

const STORAGE_KEY = "atlas-player-notes-v1";

export interface PlayerNote {
  /** Free-form player-authored text. */
  text: string;
  /** ISO 8601 timestamp of the last save. */
  updatedAt: string;
}

export type NoteMap = Record<string, PlayerNote>;

export function loadAllNotes(): NoteMap {
  const s = getStorage();
  if (!s) return {};
  try {
    const raw = s.getItem(playerKey(STORAGE_KEY));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: NoteMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!v || typeof v !== "object") continue;
      const n = v as { text?: unknown; updatedAt?: unknown };
      if (typeof n.text !== "string" || typeof n.updatedAt !== "string") continue;
      out[k] = { text: n.text, updatedAt: n.updatedAt };
    }
    return out;
  } catch (e) {
    logger.warn("Player notes: unreadable stored blob, resetting to empty", e);
    return {};
  }
}

export function loadNote(entityId: string): PlayerNote | null {
  if (!entityId) return null;
  const map = loadAllNotes();
  return map[entityId] ?? null;
}

export function saveNote(entityId: string, text: string): void {
  if (!entityId) return;
  const s = getStorage();
  if (!s) return;
  try {
    const map = loadAllNotes();
    const trimmed = text;
    if (trimmed === "") {
      delete map[entityId];
    } else {
      map[entityId] = { text: trimmed, updatedAt: new Date().toISOString() };
    }
    s.setItem(playerKey(STORAGE_KEY), JSON.stringify(map));
  } catch (e) {
    // Quota or serialization issue — the note isn't persisted but the viewer
    // keeps working. Surface it for observability rather than dropping silently.
    logger.warn("Player notes: save failed (quota or serialization)", e);
  }
}

export function deleteNote(entityId: string): void {
  if (!entityId) return;
  saveNote(entityId, "");
}

export function exportNotesJson(): string {
  const map = loadAllNotes();
  return JSON.stringify(
    {
      _format: "atlas-player-notes",
      _version: 1,
      exportedAt: new Date().toISOString(),
      notes: map,
    },
    null,
    2,
  );
}

export interface ImportResult {
  imported: number;
  errors: string[];
}

const NOT_NOTES = "This isn't a file of saved notes. Choose the one you got from Save all notes.";

export function importNotesJson(json: string): ImportResult {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    errors.push(NOT_NOTES);
    return { imported: 0, errors };
  }
  if (!parsed || typeof parsed !== "object") {
    errors.push(NOT_NOTES);
    return { imported: 0, errors };
  }
  const root = parsed as Record<string, unknown>;
  // Accept both the wrapped export shape and a raw NoteMap.
  const candidate =
    root._format === "atlas-player-notes" && root.notes && typeof root.notes === "object"
      ? (root.notes as Record<string, unknown>)
      : (root as Record<string, unknown>);
  const existing = loadAllNotes();
  let imported = 0;
  for (const [k, v] of Object.entries(candidate)) {
    if (k.startsWith("_") || k === "exportedAt") continue;
    if (!v || typeof v !== "object") {
      errors.push(`The note "${k}" in this file can't be read.`);
      continue;
    }
    const n = v as { text?: unknown; updatedAt?: unknown };
    if (typeof n.text !== "string") {
      errors.push(`The note "${k}" in this file has no text.`);
      continue;
    }
    existing[k] = {
      text: n.text,
      updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : new Date().toISOString(),
    };
    imported += 1;
  }
  // Some other program's file: nothing in it is a note.
  if (imported === 0 && errors.length > 0 && root._format !== "atlas-player-notes") {
    return { imported: 0, errors: [NOT_NOTES] };
  }
  const s = getStorage();
  if (!s) {
    errors.push(
      "This browser doesn't let the atlas keep notes. A private window can be the cause.",
    );
    return { imported: 0, errors };
  }
  try {
    s.setItem(playerKey(STORAGE_KEY), JSON.stringify(existing));
  } catch (e) {
    logger.warn("Player notes: loading a file of notes failed", e);
    errors.push("There is no room left in this browser for these notes.");
    return { imported: 0, errors };
  }
  return { imported, errors };
}

/**
 * Test-only helper to reset state between cases. Not used by the viewer.
 */
export function _resetNotesForTests(): void {
  const s = getStorage();
  if (!s) return;
  try {
    s.removeItem(playerKey(STORAGE_KEY));
  } catch {
    /* ignore */
  }
}
