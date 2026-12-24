import type { Entity } from "@/atlas/content/schema";
import { revealToHtml } from "./revealSecret";

export interface CollectedSecret {
  entityId: string;
  entityTitle: string;
  secretId: string;
  html: string;
}

/**
 * Try the character key against every character-lock blob; return those it
 * opens, in the order of the notes. All at once: each takes a phone a second
 * or so of one core (R-84).
 */
export async function collectCharacterSecrets(
  entities: Entity[],
  characterKey: string,
): Promise<CollectedSecret[]> {
  const tried = entities.flatMap((e) =>
    (e.secrets ?? [])
      .filter((s) => s.lockType === "character")
      .map(async (s): Promise<CollectedSecret[]> => {
        const html = await revealToHtml(s, characterKey);
        if (html === null) return [];
        return [{ entityId: e.id, entityTitle: e.title, secretId: s.id, html }];
      }),
  );
  return (await Promise.all(tried)).flat();
}
