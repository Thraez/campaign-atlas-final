/**
 * What the table (R-123, part 5) tells the DM's bar. `scripts/atlas/table/` fills it in. DM-only:
 * it can name what is hidden, and none of it goes to the table window.
 */
import type { TableView } from "@/atlas/table/messages";
import type { Finding } from "../publish/types";

/** What the table does with the DM's moves and changes. */
export type TableMode = "follow" | "hold" | "blank";

/** What the DM sees. Of how its card was opened the window hears only of a pin players have. */
export interface DmView extends TableView {
  /** The pin or area on the map that was picked for it; null: the note itself, or there is none. */
  by: { kind: "pin"; x: number; y: number } | { kind: "area"; id: string } | null;
}

/** A place the players don't have. */
export interface Blocked {
  /** Of a pin, an area or a card, `id` is its note. A card: opened by itself, while the note has a pin or area they don't have. */
  kind: "map" | "note" | "pin" | "area" | "card";
  /** Null: the ocean. */
  id: string | null;
  /** Of a pin or an area: they don't have its note either. */
  noNote?: true;
}

export interface TableInfo {
  /** New for each start of the server. */
  run: string;
  /** Null: there is no table. */
  campaign: string | null;
  /** The campaign's name, once known. */
  name: string | null;
  mode: TableMode;
  /** Where Blank goes back to. */
  before: "follow" | "hold";
  /** The window's address. */
  url: string;
  /** How many windows are open. */
  windows: number;
  building: boolean;
  /** When the version on the table was built. */
  shows: string | null;
  /** A version waits for Show now. */
  ready: boolean;
  /** Something on the table was hidden, so it is dark until a version without it is up. */
  hid: boolean;
  /** The table is dark now, or one of its windows is. */
  dark: boolean;
  /** The place the DM is at and the players don't have. */
  blocked: Blocked | null;
  /** The window didn't get the version drawn in time. */
  late: boolean;
  /** Why there is no newer version. */
  failed: Finding[] | null;
}
