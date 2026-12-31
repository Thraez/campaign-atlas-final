/**
 * What the content folder remembers for "Recently revealed" (R-73): per
 * campaign, the ids of the notes its players got with the last publish that
 * showed them any.
 *
 * The site that goes live is built from `main` somewhere else, which can't
 * compare with the site before it. So the editor's Publish works the list out
 * (`editor-publish/reveals.ts`), keeps it here, in the content it commits, and
 * every player build makes the campaign's own `revealed.json` from it.
 *
 * The record is not trusted: a store gets only its own campaign's ids that are
 * notes of its own `atlas.json`, so a note hidden since is left out. A record
 * that is missing or can't be read names nothing. Each store has the file all the
 * same, as the player app always asks for it.
 */
import fs from "node:fs";
import path from "node:path";
import { revealedFindings } from "../revealed";

/** Relative to the content root. */
export const REVEALED_RECORD = "_atlas/revealed.json";

/** Campaign id to note ids. */
export type RevealedRecord = Record<string, string[]>;

export function parseRevealedRecord(text: string | null): RevealedRecord {
  if (text === null) return {};
  let campaigns: unknown;
  try {
    campaigns = (JSON.parse(text) as { campaigns?: unknown } | null)?.campaigns;
  } catch {
    return {};
  }
  if (typeof campaigns !== "object" || campaigns === null) return {};
  return Object.fromEntries(
    Object.entries(campaigns).filter(
      (e): e is [string, string[]] =>
        Array.isArray(e[1]) && e[1].every((id) => typeof id === "string"),
    ),
  );
}

/** The record's text, or null when it names nothing: then there is no file. */
export function revealedRecordText(record: RevealedRecord): string | null {
  const some = Object.entries(record).filter(([, ids]) => ids.length > 0);
  if (some.length === 0) return null;
  const campaigns = Object.fromEntries(some.map(([id, ids]) => [id, [...new Set(ids)].sort()]));
  return JSON.stringify({ campaigns }, null, 2) + "\n";
}

export function readRevealedRecord(contentDir: string): RevealedRecord {
  try {
    return parseRevealedRecord(fs.readFileSync(path.join(contentDir, REVEALED_RECORD), "utf8"));
  } catch {
    return {};
  }
}

/** The text of a campaign's `revealed.json` beside `atlas`; it names nothing when nothing is new. */
export function revealedJson(
  record: RevealedRecord,
  campaign: string,
  atlas: { entities: readonly { id: string }[] },
): string {
  const shipping = new Set(atlas.entities.map((e) => e.id));
  const mine = Object.hasOwn(record, campaign) ? record[campaign] : [];
  const out = { ids: [...new Set(mine)].filter((id) => shipping.has(id)).sort() };
  const findings = revealedFindings(out, atlas);
  if (findings.length > 0) throw new Error(findings.join("; "));
  return JSON.stringify(out) + "\n";
}
