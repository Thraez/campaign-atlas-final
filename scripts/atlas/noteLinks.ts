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
import { vaultNameOf, vaultNameTargets } from "../../src/atlas/content/vaultFileName";

export type LinkNote = Pick<Note, "id" | "title" | "aliases" | "atlas" | "visibility" | "isSecret">;

const VAULT_ONLY = "vault: ";
/** The link leads to one of the `dmNames`: a DM-only note the atlas doesn't have. */
export const isVaultOnly = (resolvedId: string | undefined): boolean =>
  resolvedId?.startsWith(VAULT_ONLY) === true;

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
