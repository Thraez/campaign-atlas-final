/** What Sync and Paste notes (R-65) say about each note, in the DM's words. */
import { typeName } from "../model/typeName";
import type { HoldReason, ImportLine, ImportResult } from "@/atlas/sync/importLine";

export type ImportKind = "sync" | "paste";

/** Ticking it replaces text written here, and changes nothing else that needs a thought. */
export const isOverwrite = (l: ImportLine) =>
  l.canTick &&
  (l.hold === "local-edits" || l.hold === "written-here") &&
  !l.lostNames &&
  (l.was === undefined || isShown(l.was) === isShown(l.visibility));

const isShown = (v: string) => v === "player" || v === "rumor";
export const whoSeesIt = (v: string): string =>
  v === "player" ? "Players" : v === "rumor" ? "Players, as a rumour" : "DM only";

const quoted = (names: readonly string[]) => names.map((n) => `"${n}"`).join(", ");
export const notesCount = (n: number) => (n === 1 ? "1 note" : `${n} notes`);

function holdText(line: ImportLine, kind: ImportKind): string {
  const theirs = kind === "sync" ? "your vault" : "this text";
  const texts: Record<HoldReason, string> = {
    "secrecy-increase": `The atlas keeps this from players, but ${theirs} shows it to them. Ticking it shows it to players.`,
    "vault-more-secret": `The atlas shows this to players, but ${theirs} keeps it from them. Ticking it hides it from players.`,
    "type-conflict":
      "Its type was changed here and in your vault. Ticking it keeps the type from here.",
    "rename-link":
      "Other notes had the same text, so it may have been another one. If so, don't tick it, and write something in it in your vault first.",
    "local-edits": "You edited it here since the last sync. Ticking it replaces the text here.",
    "written-here":
      "The atlas has its own note with this name. Ticking it replaces that note's text.",
    "same-id": "Two notes in this list have the same name. Tick only one of them.",
    "id-in-other-world": `The world "${line.otherWorld}" already has a note with this name. Give this one another name first.`,
    "names-missing": "", // `lostNames` says it, whatever else holds the line.
    unreadable: "The settings at the top of the note, between the --- lines, can't be read.",
    "no-name": "It has no name.",
    "bad-folder": "Notes can't go in that folder.",
    "name-taken": `Another note already has the file ${line.path}.`,
    "wont-build": `With this note in it the atlas can't be published. ${line.problem}${
      kind === "sync" ? " Change it in Obsidian, then check again." : ""
    }`,
  };
  return texts[line.hold!];
}

/** Everything the DM should know about a line, a sentence or two each. */
export function lineReasons(line: ImportLine, kind: ImportKind): string[] {
  const out: string[] = [];
  if (line.what === "rename") out.push(`Renamed or moved: it was ${line.renamedFrom}.`);
  if (line.what === "gone") {
    out.push("It is no longer in your vault. Ticking it moves the atlas's copy to the archive.");
    if (line.uses) {
      out.push(
        `Your maps use it in ${line.uses === 1 ? "1 place" : `${line.uses} places`}, which players then won't see.`,
      );
    }
  }
  if (line.hold && line.hold !== "names-missing") out.push(holdText(line, kind));
  if (line.lostNames) {
    const one = line.lostNames.length === 1;
    out.push(
      `Players would read ${quoted(line.lostNames)} in it, and ${one ? "that note isn't" : "those notes aren't"} in your vault here. The name of a DM-only note was once taken out of this note, so ${one ? "this may be it" : "one of these may be it"}. Is your whole vault on this computer? Tick it only if players may know ${one ? "the name" : "the names"}.`,
    );
  }
  if (line.typeGuessed && kind === "sync") {
    out.push(`Nothing says what kind of note it is, so it comes in as ${typeName(line.type)}.`);
  }
  if (line.pictureChanged) out.push("A picture in it is new or changed.");
  if (line.hiddenLinks) {
    out.push(
      `It links to ${quoted(line.hiddenLinks)}, which players don't get. They will see "…" in place of ${line.hiddenLinks.length === 1 ? "that link" : "those links"}.`,
    );
  }
  if (line.localEdits && line.hold !== "local-edits" && line.hold !== "written-here") {
    out.push(
      "The text here was written or changed in the atlas, not brought by a sync. Ticking it replaces it.",
    );
  }
  if (line.stale) {
    out.push(
      "Who sees it was set per campaign for the old setting. No player will see it until you set that again.",
    );
  }
  if (line.warning && line.hold !== "unreadable") out.push(line.warning);
  return out;
}

export function whoText(line: ImportLine): string {
  const now = whoSeesIt(line.visibility);
  return line.was !== undefined && isShown(line.was) !== isShown(line.visibility)
    ? `${now} (was: ${whoSeesIt(line.was)})`
    : now;
}

export function resultText(
  r: Pick<ImportResult, "created" | "updated" | "renamed" | "removed">,
): string {
  const parts = [
    [r.created, "new"],
    [r.updated, "changed"],
    [r.renamed, "renamed"],
    [r.removed, "moved to the archive"],
  ] as const;
  return parts.flatMap(([n, what]) => (n > 0 ? [`${n} ${what}`] : [])).join(", ");
}
