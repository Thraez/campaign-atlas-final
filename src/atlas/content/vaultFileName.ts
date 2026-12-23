/**
 * `atlas.vaultName`: the Obsidian file name of a synced note (R-79). Obsidian
 * links by file name, so when a note's title and id don't say it, Sync writes
 * it here; else a link to a hidden note would ship as the plain text of its
 * file name. DM-only: the player projection drops all frontmatter.
 *
 * Relative imports only: the dev server's config loads this file.
 */
import { looseNameKey } from "./looseNameKey";

export const VAULT_NAME_KEY = "vaultName";

/** The last segment of a vault path, without `.md`. */
export const fileStem = (p: string): string => (p.split(/[\\/]/).pop() ?? p).replace(/\.md$/i, "");

/** The file name Sync recorded in a note's `atlas:` block. */
export function vaultNameOf(atlas: Record<string, unknown>): string | undefined {
  const name = atlas[VAULT_NAME_KEY];
  return typeof name === "string" && name.trim() ? name.trim() : undefined;
}

/** The file name to record for a note, or undefined when its title or id says it already. */
export function vaultNameToRecord(
  vaultRelPath: string,
  title: string,
  id: string,
): string | undefined {
  const name = fileStem(vaultRelPath).trim();
  const key = looseNameKey(name);
  return key && key !== looseNameKey(title) && key !== looseNameKey(id) ? name : undefined;
}

interface Named {
  id: string;
  title: string;
  aliases?: readonly string[];
  isSecret: boolean;
  vaultName?: string;
}

/**
 * Note id to the file name it answers to as a link target. A name some note has
 * as its id, title or alias stays that note's. Obsidian allows one file name in
 * two folders: when any of those notes is secret, only the secret ones get it,
 * so the link is redacted (fail closed).
 */
export function vaultNameTargets(notes: readonly Named[]): Map<string, string> {
  const taken = new Set(
    notes.flatMap((n) => [n.id, n.title, ...(n.aliases ?? [])]).map(looseNameKey),
  );
  const byKey = new Map<string, Named[]>();
  for (const n of notes) {
    const key = n.vaultName && looseNameKey(n.vaultName);
    if (key && !taken.has(key)) byKey.set(key, [...(byKey.get(key) ?? []), n]);
  }
  const out = new Map<string, string>();
  for (const owners of byKey.values()) {
    const secret = owners.filter((n) => n.isSecret);
    for (const n of secret.length > 0 ? secret : owners) out.set(n.id, n.vaultName!);
  }
  return out;
}
