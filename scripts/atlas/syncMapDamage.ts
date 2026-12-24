/** `.local-atlas/sync-map.json` when it can't be read (R-97): what the DM can do. */
import fs from "node:fs";
import path from "node:path";

/** The sync map as it was before the last write to it, beside it. */
export const SYNC_MAP_BEFORE = "sync-map.before.json";

/** `why`: from the JSON parser or the format check. Never repaired unasked: the list also keeps vault notes private. */
export function syncMapDamaged(repoRoot: string, why: string): string {
  const back = fs.existsSync(path.join(repoRoot, ".local-atlas", SYNC_MAP_BEFORE))
    ? `Delete that file, then give ${SYNC_MAP_BEFORE} beside it the name sync-map.json, and run Sync again.`
    : "Delete that file, then run Sync again: the notes themselves say that they came from your vault.";
  return `The list of notes that came from your vault is damaged: .local-atlas/sync-map.json is not valid JSON (${why}). ${back}`;
}
