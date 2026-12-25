/** Where the DM was, for when this tab is loaded again: the map on screen and the note that was open. */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "./api";
import { findMap } from "./model/commands";

const KEY = "atlas-editor-where";

export interface Where {
  map: string | null;
  /** The path of the open note. */
  note: string | null;
}

/** In this tab only, so a new one starts on the ocean. */
export function rememberWhere(where: Where): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(where));
  } catch {
    // No room, or not allowed: then it starts on the ocean.
  }
}

/** Only what is still there. */
export function whereLeft(set: SourceSet, notes: readonly EditorNote[]): Where {
  try {
    const { map, note } = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Partial<Where>;
    return {
      map: typeof map === "string" && findMap(set, map) ? map : null,
      note: notes.some((n) => n.path === note) ? note! : null,
    };
  } catch {
    return { map: null, note: null };
  }
}
