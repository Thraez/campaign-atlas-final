import type { Entity } from "@/atlas/content/schema";
import { revealToHtml } from "./revealSecret";

export interface CollectedSecret {
  entityId: string;
  entityTitle: string;
  secretId: string;
  html: string;
}

/** Try the character key against every character-lock blob; return those it opens. */
export async function collectCharacterSecrets(
  entities: Entity[],
  characterKey: string,
): Promise<CollectedSecret[]> {
  // All at once: each try is slow on purpose, and a phone has cores to spare.
  const tried = entities.flatMap((e) =>
    (e.secrets ?? [])
      .filter((s) => s.lockType === "character")
      .map(async (s): Promise<CollectedSecret | null> => {
        const html = await revealToHtml(s, characterKey);
        return html === null
          ? null
          : { entityId: e.id, entityTitle: e.title, secretId: s.id, html };
      }),
  );
  return (await Promise.all(tried)).filter((s) => s !== null);
}
