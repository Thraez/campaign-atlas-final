/**
 * "Recently revealed" for a v2 publish (R-73): the notes each campaign's
 * players get now that what is published doesn't give them, kept in the
 * content folder (`build/revealedRecord.ts`) so the site built from it says so.
 *
 * With nothing published for a campaign, or a published version that can't be
 * read, nothing counts as new. When the content is what is published already,
 * the published list stays: checking again must not wipe it.
 */
import fs from "node:fs";
import {
  parseRevealedRecord,
  REVEALED_RECORD,
  revealedRecordText,
  type RevealedRecord,
} from "../build/revealedRecord";
import { insideRoot } from "../editor-routes/contentRoot";
import { revealedIds } from "../revealed";
import { contentFolder, type Content } from "./content";
import { git, isRepo, PUBLISHED } from "./git";
import { readStore, type Published } from "./published";

export function newlyRevealed(content: Content, published: Published): RevealedRecord {
  if (published.ok === false) return {};
  return Object.fromEntries(
    content.campaigns.map(({ id }) => {
      const now = content.known.flatMap((k) =>
        k.target.kind === "note" && k.shipsTo.has(id) ? [{ id: k.target.note }] : [],
      );
      return [id, revealedIds({ entities: now }, readStore(published.stores, id))];
    }),
  );
}

/** The published record's text when nothing but the record differs from what is published. */
async function publishedText(content: Content): Promise<{ text: string | null } | null> {
  const { root, cfg } = content;
  if (!(await isRepo(root))) return null;
  const folder = contentFolder(root, cfg);
  const record = `${folder}/${REVEALED_RECORD}`;
  const rest = ["--", folder, `:(exclude)${record}`];
  const same = await git(root, ["diff", "--quiet", PUBLISHED, ...rest]);
  const added = await git(root, ["ls-files", "--others", "--exclude-standard", ...rest]);
  if (!same.ok || added.ok === false || added.out) return null;
  const was = await git(root, ["show", `${PUBLISHED}:${record}`]);
  return { text: was.ok ? `${was.out}\n` : null };
}

/** Bring the record up to date. Returns how to put back what was there. */
export async function recordReveals(content: Content, published: Published): Promise<() => void> {
  const kept = published.ok ? await publishedText(content) : null;
  const next = kept
    ? revealedRecordText(parseRevealedRecord(kept.text))
    : revealedRecordText(newlyRevealed(content, published));
  const file = insideRoot(content.cfg.contentRoot, REVEALED_RECORD);
  const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  const put = (text: string | null) => {
    if (text === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, text, "utf8");
  };
  if (before?.replace(/\r\n/g, "\n") !== (next ?? undefined)) put(next);
  return () => put(before);
}
