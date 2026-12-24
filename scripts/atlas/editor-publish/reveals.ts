/**
 * "Recently revealed" for a v2 publish (R-73): the notes each campaign's
 * players get now that what is published doesn't give them, kept in the
 * content folder (`build/revealedRecord.ts`) so the site built from it says so.
 *
 * With nothing published for a campaign, nothing counts as new. When what is
 * published can't be read, or this copy lacks a part of it, the record stays as
 * it is: two lists would not merge. A publish that shows a campaign's players no new
 * note keeps the list they have, so a small correction doesn't wipe it.
 */
import fs from "node:fs";
import path from "node:path";
import { campaignStoreDir } from "../build/campaignStore";
import { REVEALED_RECORD, revealedRecordText, type RevealedRecord } from "../build/revealedRecord";
import { insideRoot } from "../editor-routes/contentRoot";
import { REVEALED_FILE, revealedIds } from "../revealed";
import type { Content } from "./content";
import { readStore, type Published } from "./published";

const notesOf = (content: Content, campaign: string): string[] =>
  content.known.flatMap((k) =>
    k.target.kind === "note" && k.shipsTo.has(campaign) ? [k.target.note] : [],
  );

export function newlyRevealed(
  content: Content,
  published: Published & { ok: true },
): RevealedRecord {
  return Object.fromEntries(
    content.campaigns.map(({ id }) => {
      const now = { entities: notesOf(content, id).map((note) => ({ id: note })) };
      const fresh = revealedIds(now, readStore(published.stores, id));
      return [id, fresh.length > 0 ? fresh : publishedList(content, published, id)];
    }),
  );
}

/** What the published site lists now, as far as its players still get it. */
function publishedList(
  content: Content,
  published: Published & { ok: true },
  campaign: string,
): string[] {
  if (!published.stores) return [];
  const file = path.join(campaignStoreDir(published.stores, campaign), REVEALED_FILE);
  if (!fs.existsSync(file)) return [];
  const { ids } = JSON.parse(fs.readFileSync(file, "utf8")) as { ids: string[] };
  const ships = new Set(notesOf(content, campaign));
  return ids.filter((id) => ships.has(id));
}

/** Bring the record up to date. `putBack` undoes that. */
export function recordReveals(
  content: Content,
  published: Published,
): { changed: boolean; putBack: () => void } {
  if (published.ok === false || published.behind) return { changed: false, putBack: () => {} };
  const next = revealedRecordText(newlyRevealed(content, published));
  const file = insideRoot(content.cfg.contentRoot, REVEALED_RECORD);
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  const put = (text: string | null) => {
    if (text === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, text, "utf8");
  };
  const changed = before?.replace(/\r\n/g, "\n") !== (next ?? undefined);
  if (changed) put(next);
  return { changed, putBack: () => changed && put(before) };
}
