/**
 * What a `[[link]]` in a player's note finds, as the build resolves it (R-79):
 * by title, alias and Obsidian file name, with a name only the vault's DM notes
 * have as a hidden note. For the lists the editor shows before a build.
 */
import {
  createProjectionContext,
  type ProjectionContext,
} from "../../src/atlas/content/projectEntityForPlayer";
import type { Note } from "../../src/atlas/content/readNote";
import { findWikilinks } from "../../src/atlas/content/parseWikilinks";
import type { Entity, ResolvedLink } from "../../src/atlas/content/schema";
import { vaultNameOf, vaultNameTargets } from "../../src/atlas/content/vaultFileName";

export type LinkNote = Pick<Note, "id" | "title" | "aliases" | "atlas" | "visibility" | "isSecret">;

const VAULT_ONLY = "vault: ";
/** The link leads to one of the `dmNames`: a DM-only note the atlas doesn't have. */
export const isVaultOnly = (resolvedId: string | undefined): boolean =>
  resolvedId?.startsWith(VAULT_ONLY) === true;

const ATTACHMENT =
  /\.(png|jpe?g|webp|gif|svg|avif|bmp|ogg|mp3|m4a|aac|wav|flac|3gp|webm|mp4|m4v|mov|mkv|ogv|pdf|canvas)$/i;
/** The link leads to a file, not a note. Only by a known ending: a note may be called "Mr.Vane". */
export const isAttachment = (target: string): boolean =>
  ATTACHMENT.test(target.split("#")[0].trim());

/** Every wikilink in a text; a malformed one that could name a hidden note does. */
export const linksIn = (text: string, ctx: ProjectionContext): ResolvedLink[] =>
  findWikilinks(text, { ...ctx, isSecret: (id) => ctx.secretIds.has(id) }).map((f) => f.link);

/** Made from the body, which is read itself, or from other notes; or locked, but for a teaser. */
const NOT_READ = new Set(["bodyHtml", "links", "backlinks", "secrets"]);

/** Every wikilink left in a projected note, its title and settings included (R-81). */
export function linksLeftIn(projected: Entity, ctx: ProjectionContext): ResolvedLink[] {
  const inValue = (v: unknown): ResolvedLink[] => {
    if (typeof v === "string") return linksIn(v, ctx);
    if (typeof v !== "object" || v === null) return [];
    return Object.values(v).flatMap(inValue);
  };
  return [
    ...Object.entries(projected).flatMap(([k, v]) => (NOT_READ.has(k) ? [] : inValue(v))),
    ...inValue(projected.secrets?.map((s) => s.teaser)),
  ];
}

/** `excluded`: notes in folders the build skips. `dmNames`: `unknownVaultNames`. */
export function noteLinkContext(
  notes: readonly LinkNote[],
  excluded: readonly LinkNote[],
  dmNames: readonly string[],
): ProjectionContext {
  const read = notes.map((n) => ({ ...n, vaultName: vaultNameOf(n.atlas) }));
  const fileNames = vaultNameTargets(read);
  return createProjectionContext(
    read.map((n) => ({ ...n, aliases: [...n.aliases, fileNames.get(n.id) ?? n.title] })),
    [
      ...excluded,
      ...excluded.flatMap((n) => {
        const title = vaultNameOf(n.atlas);
        return title ? [{ id: `vault file: ${title}`, title }] : [];
      }),
      ...dmNames.map((title) => ({ id: `${VAULT_ONLY}${title}`, title })),
    ],
  );
}
