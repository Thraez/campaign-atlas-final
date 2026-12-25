/**
 * Folder-name → entity type inference.
 *
 * The DM's Obsidian vault is organized by folder; we use the folder name as
 * a strong hint when frontmatter is missing or imperfect. Always overridable
 * by an explicit `atlas.type` in the file's frontmatter.
 */

import type { FolderRule } from "./vaultFolders";

const FOLDER_TYPE_MAP: Record<string, string> = {
  settlements: "settlement",
  settlement: "settlement",
  regions: "region",
  region: "region",
  ruins: "ruin",
  ruin: "ruin",
  dungeons: "dungeon",
  dungeon: "dungeon",
  npcs: "npc",
  npc: "npc",
  characters: "npc",
  factions: "faction",
  faction: "faction",
  events: "event",
  event: "event",
  items: "item",
  item: "item",
  locations: "location",
  location: "location",
  maps: "map_note",
  map: "map_note",
  cities: "city",
  city: "city",
  towns: "town",
  town: "town",
  villages: "village",
  village: "village",
  temples: "temple",
  temple: "temple",
  shops: "shop",
  shop: "shop",
  caves: "cave",
  cave: "cave",
  ports: "port",
  port: "port",
  people: "person",
  persons: "person",
  person: "person",
  places: "location",
  place: "location",
  landmarks: "location",
  landmark: "location",
  capitals: "capital",
  capital: "capital",
  guilds: "faction",
  guild: "faction",
  organizations: "faction",
  organization: "faction",
  organisations: "faction",
  organisation: "faction",
  deities: "deity",
  deity: "deity",
  gods: "deity",
  god: "deity",
};

/** Folders whose contents must be ignored entirely. */
export const IGNORED_FOLDERS = new Set([
  "_drafts",
  "_dm",
  "drafts",
  "archive",
  "archived",
  "deprecated",
  "templates",
  // Numbered/prefixed folders from the restructured D&D vault (matched lowercase).
  "00_templates",
  "98_templates",
  "99_templates",
  "z_archive",
  "90_inbox",
  "z_codex_proposals",
  // DM-only vault folders: never synced, even when the DM ticks no folders
  // and the scan reads the whole vault (eval-2026-10/13).
  "00_sessionnotes",
  "10_dmnotesandsecrets",
  "11_dmtoolbox",
  ".obsidian",
  ".trash",
]);

/**
 * Vault folders whose notes are already public (on the Obsidian site), so an
 * untagged note from them arrives as `player`. Everything else arrives as `dm`
 * until the DM tags it (docs/GOALS.md, "Sync from Obsidian"). On schema v2 the DM
 * chooses per folder, and these are only where the choice starts (`vaultFolders.ts`).
 */
export const PLAYER_VAULT_FOLDERS = new Set(["01_lore", "02_regions"]);

/** `rule`: the world's own choices, on schema v2. */
export function defaultVisibilityForVaultPath(
  relPath: string | undefined,
  rule?: FolderRule,
): "player" | "dm" {
  if (rule) return relPath !== undefined && rule(relPath) === "players" ? "player" : "dm";
  const top = relPath?.split(/[\\/]/).find(Boolean)?.toLowerCase();
  return top && PLAYER_VAULT_FOLDERS.has(top) ? "player" : "dm";
}

export function inferTypeFromPath(relPath: string): string {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  // Walk parents from closest-to-file outward — closer folders win.
  for (let i = parts.length - 2; i >= 0; i--) {
    const seg = parts[i].toLowerCase();
    if (FOLDER_TYPE_MAP[seg]) return FOLDER_TYPE_MAP[seg];
  }
  return "note";
}

/**
 * The type a vault folder gives its notes (R-73): the closest folder that says
 * one, without the number before its name (`04_Factions`). Null when none does.
 */
export function typeFromVaultFolder(relPath: string): string | null {
  const folders = relPath.split(/[\\/]/).filter(Boolean).slice(0, -1);
  for (const folder of folders.reverse()) {
    const name = folder.toLowerCase().replace(/^\d+[\s_.-]+/, "");
    if (name === "lore") return "lore";
    if (Object.hasOwn(FOLDER_TYPE_MAP, name)) return FOLDER_TYPE_MAP[name];
  }
  return null;
}

export function isIgnoredPath(relPath: string): boolean {
  const segs = relPath.split(/[\\/]/).map((s) => s.toLowerCase());
  return segs.some((s) => IGNORED_FOLDERS.has(s));
}
