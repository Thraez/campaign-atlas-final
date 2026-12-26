/** What Sync and Paste notes (R-65) say about each note, in the DM's words. */
import { typeName } from "../model/typeName";
import { highestFolders } from "@/atlas/import/vaultFolders";
import { gainsPlayers, losesPlayers } from "@/atlas/sync/lineEffects";
import type {
  HoldReason,
  ImportCheck,
  ImportLine,
  ImportResult,
  LeftOutPicture,
} from "@/atlas/sync/importLine";

export type ImportKind = "sync" | "paste";

/** Ticking it replaces text written here, and changes nothing else that needs a thought. */
export const isOverwrite = (l: ImportLine) =>
  l.canTick &&
  (l.hold === "local-edits" || l.hold === "written-here") &&
  !l.lostNames &&
  !l.dmMarks &&
  !l.unsurePictures &&
  (l.was === undefined || isShown(l.was) === isShown(l.visibility));

export const isShown = (v: string) => v === "player" || v === "rumor";
export const whoSeesIt = (v: string): string =>
  v === "player" ? "Players" : v === "rumor" ? "Players, as a rumour" : "DM only";

const quoted = (names: readonly string[]) => names.map((n) => `"${n}"`).join(", ");
export const notesCount = (n: number) => (n === 1 ? "1 note" : `${n} notes`);

function holdText(line: ImportLine, kind: ImportKind): string {
  const theirs = kind === "sync" ? "your vault" : "this text";
  const texts: Record<HoldReason, string> = {
    "secrecy-increase": `The atlas keeps this from players, but ${theirs} shows it to them. Ticking it shows it to players.`,
    "vault-more-secret": line.hideOnly
      ? HIDE_ONLY[line.hideOnly]
      : line.ticked
        ? `${theirs[0].toUpperCase()}${theirs.slice(1)} now keeps this from players. If ticked, they lose it at the next publish.`
        : `The atlas shows this to players, but ${theirs} keeps it from them. Ticking it hides it from players.`,
    "type-conflict":
      "Its type was changed here and in your vault. Ticking it keeps the type from here.",
    "rename-link":
      "Other notes had the same text, so it may have been another one. If so, don't tick it, and write something in it in your vault first.",
    "local-edits": "You edited it here since the last sync. Ticking it replaces the text here.",
    "written-here":
      "The atlas has its own note with this name. Ticking it replaces that note's text.",
    "same-id": `Another note in your vault has the same name. ${kind === "sync" ? `This one is ${line.from}. ` : ""}${
      line.what === "new"
        ? "Tick only one of them."
        : "The atlas already has one of them. Ticking this puts it in that one's place."
    } To have both, give one another name${kind === "sync" ? " in Obsidian, then check again" : ""}.`,
    "picture-unsure": "", // `unsurePictures` says it, whatever else holds the line.
    "dm-mark": "", // `dmMarks` says it, whatever else holds the line.
    "id-in-other-world": `The world "${line.otherWorld}" already has a note with this name. Give this one another name first.`,
    "names-missing": "", // `lostNames` says it, whatever else holds the line.
    unreadable: `${line.problem ?? "The settings at the top of the note, between the --- lines, can't be read."}${
      kind === "sync" ? " Change it in Obsidian, then check again." : ""
    }`,
    "no-name":
      "The atlas makes its file name from the note's name, and needs a letter from A to Z or a number in it. Give the note a name that has one.",
    "bad-folder": "Notes can't go in that folder.",
    "name-taken": `Another note already has the file ${line.path}.`,
    "wont-build": `With this note in it the atlas can't be published. ${line.problem}${
      kind === "sync" ? " Change it in Obsidian, then check again." : ""
    }`,
  };
  return texts[line.hold!];
}

/** Hidden folders that are gone from the vault, and what is DM only because of it. */
export function unsureText(
  lost: readonly string[],
  unsure: readonly string[],
  inSync = false,
): string {
  const folders = highestFolders(unsure);
  const [one, single] = [lost.length === 1, folders.length === 1];
  return (
    `Your hidden ${one ? "folder" : "folders"} ${lost.join(", ")} ${one ? "is" : "are"} gone. Did you rename ${one ? "it" : "them"}? ` +
    `Until you say, the new ${single ? "folder" : "folders"} ${folders.join(", ")} ${single ? "is" : "are"} DM only. ` +
    `If you did, choose DM only for the new ${single ? "folder" : "folders"} ${inSync ? "above" : "in Sync"}. Press Forget only if you deleted the old ${one ? "one" : "ones"}.`
  );
}

/** What pressing Forget would do, for the DM to answer. `by`: the folder that decides then. */
export function forgetText(unsure: readonly string[], notes: number, by: string): string {
  const folders = highestFolders(unsure);
  const one = folders.length === 1;
  const reach =
    notes === 0
      ? `What is in ${one ? "it" : "them"} would be for players.`
      : `${notesCount(notes)} in ${one ? "it" : "them"} would go to players.`;
  return one
    ? `If you forget it, ${folders[0]} goes by ${by}, which is for players. ${reach}`
    : `If you forget it, these go by the folder they are in, which is for players: ${folders.join(", ")}. ${reach}`;
}

/** Ticking it takes the note from players and changes nothing else (R-118). */
const HIDE_ONLY: Record<NonNullable<ImportLine["hideOnly"]>, string> = {
  edited:
    "Your vault now keeps this from players. If ticked, they lose it at the next publish. You changed it in the atlas, and that stays: only who sees it changes.",
  settings:
    "If ticked, players lose it at the next publish. The note and its settings stay in the atlas.",
  "not-read":
    "Its folder is set to Don't read. If ticked, players lose it at the next publish. The note stays in the atlas, for you only.",
  unreadable:
    "Your vault now keeps this from players. If ticked, they lose it at the next publish. Its new text can't come in yet, so the text here stays as it is.",
};

/** Why a note that is gone waits for the DM. */
const GONE_WHY: Record<NonNullable<ImportLine["goneWhy"]>, string> = {
  edited: "You changed it in the atlas since the last sync. That goes to the archive with it.",
  many: "Many notes are gone at once. Has your vault finished downloading?",
  renamed:
    "It may still be there under a new name, as a new note in this list or one that can't be read. Look there first.",
  settings:
    "The atlas has settings of its own for it: who sees it in each campaign, a picture or where it belongs. So it can't go to the archive by itself.",
  "other-computer": "It was synced on another computer. Your vault here may not have it yet.",
};

/** A note with a new name whose id, which is in the players' files, keeps the old one. */
const KEEPS_ID: Record<NonNullable<ImportLine["keepsId"]>, string> = {
  taken: "another note has the new one.",
  online:
    "it may be online already, and links to it must still work. docs/LINKS.md says how to change it.",
  used: "your maps, a tie or a setting use it. To change it too, untick this note, take those away and check again.",
};

/** Everything the DM should know about a line, a sentence or two each. */
export function lineReasons(line: ImportLine, kind: ImportKind): string[] {
  const out: string[] = [];
  if (line.what === "rename") out.push(`Renamed or moved: it was ${line.renamedFrom}.`);
  if (line.keepsId) {
    out.push(`Its web address keeps the old name, ${line.id}: ${KEEPS_ID[line.keepsId]}`);
  }
  if (line.wasType && typeName(line.wasType) !== typeName(line.type)) {
    out.push(
      `Its kind of note changes to ${typeName(line.type)}. It was ${typeName(line.wasType)}.`,
    );
  }
  if (line.what === "gone") {
    out.push("It is no longer in your vault, or in a folder that isn't read.");
    if (line.hideOnly)
      out.push(line.hideOnly === "edited" ? "You changed it in the atlas, so it stays there for you. If ticked, players lose it at the next publish." : HIDE_ONLY[line.hideOnly]); // prettier-ignore
    else if (line.canTick) {
      out.push("If ticked, the atlas's copy goes to the archive, where players can't see it.");
    } else out.push("Players don't have it. To be rid of it, delete it in the atlas.");
    if (line.goneWhy) out.push(GONE_WHY[line.goneWhy]);
    if (line.uses) {
      out.push(
        `Your maps use it in ${line.uses === 1 ? "1 place" : `${line.uses} places`}, which players then won't see.`,
      );
    }
  }
  const said = line.hold === "same-id" && line.takesPlaceOf !== undefined;
  const why = line.hold && !said ? holdText(line, kind) : "";
  if (why) out.push(why);
  if (line.what !== "new" && !line.hold && gainsPlayers(line)) {
    out.push(
      line.folderAbove
        ? `It was DM only. Its new folder goes by ${line.folderAbove}, which is for players. Tick it if players may read it.`
        : "Its folder is for players now. If ticked, they get it at the next publish.",
    );
  }
  if (line.hiddenNames) {
    out.push(
      // The ticks can still change who gets what has the name, so this holds either way.
      `It says ${quoted(line.hiddenNames)}. You can't publish while ${line.hiddenNames.length === 1 ? "that name" : "one of those names"} is hidden from players. Change the sentence${kind === "sync" ? " in Obsidian and sync again" : ""}, or let players see what has that name.`,
    );
  }
  if (line.takesPlaceOf) {
    out.push(
      `The atlas's note came from ${line.takesPlaceOf}, which Sync doesn't read now. Ticking this puts ${line.from} in its place. To have both, give one another name in Obsidian.`,
    );
  }
  if (line.staysHidden) {
    out.push(
      "Its folder is for players, but the note stays DM only: the atlas can't tell whether you chose that here. To show it, change who sees it in the note.",
    );
  }
  if (line.stopsPublish) {
    out.push(
      `Players see something that points at this note. Until you change that, you can't publish, and players keep the site as it is. ${line.stopsPublish.join(" ")}`,
    );
  }
  if (line.leftOut) {
    out.push(
      losesPlayers(line)
        ? "You left this out before, so players still have it."
        : "You left this out before. It stays unticked until the note changes.",
    );
  }
  if (line.dmMarks) {
    out.push(
      `It says ${quoted(line.dmMarks)}, but that hides nothing in the atlas: players would read all of it. To hide a part, put %% before and after it${kind === "sync" ? " in Obsidian" : ""}.${line.what === "new" && isShown(line.visibility) ? " To hide the whole note, choose DM only here." : ""}`,
    );
  }
  for (const { picture, why: unsure, at, forPlayers } of line.unsurePictures ?? []) {
    out.push(
      (unsure === "several"
        ? `Your vault has more than one picture called "${picture}", and not all of them are in a folder for players: ${at.join(", ")}. ${forPlayers === undefined ? "None of them is. Move the one players may see to a folder for players, and write it with that folder in Obsidian." : `Write the one you mean with its folder in Obsidian, such as ![[${forPlayers}]].`}`
        : `Its picture ${at.join(", ")} is in a folder that may be a hidden one with another name. Choose who gets that folder above, then check again.`) +
        " If you tick the note now, it comes in without that picture.",
    );
  }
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
  if (
    line.localEdits &&
    !line.hideOnly &&
    line.hold !== "local-edits" &&
    line.hold !== "written-here"
  ) {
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

export const some = (names: readonly string[]) =>
  names.length > 5
    ? `${names.slice(0, 5).join(", ")} and ${names.length - 5} more`
    : names.join(", ");

/** The synced notes in folders that are set to Don't read, and what happens to them. */
export function notReadText({
  folders,
  count,
  listed,
  kept,
}: NonNullable<ImportCheck["notRead"]>): string {
  const one = count === 1;
  let text = `${notesCount(count)} in ${some(folders)} ${one ? "is" : "are"} no longer read. ${one ? "It stays" : "They stay"} in the atlas`;
  if (listed === 0 && kept === 0) return `${text}, DM only.`;
  text += ".";
  if (listed > 0) {
    const them = listed === 1 ? "it" : "them";
    text += ` Players lose ${one ? "it" : `${listed} of them`} only if you sync ${them} ticked in the list.`;
  }
  if (kept > 0) {
    text += one
      ? " Players keep it, because you showed it to them here."
      : ` Players keep ${kept} that you showed them here.`;
  }
  return text;
}

/** The notes without a line that say a name which this Sync hides, in one line. */
export function saysHiddenText(notes: NonNullable<ImportCheck["saysHidden"]>): string {
  const parts = notes.slice(0, 3).map((n) => `${n.title} says ${quoted(n.names)}`);
  if (notes.length > 3) parts.push(`${notes.length - 3} more say such names`);
  const last = parts.pop()!;
  const all = parts.length > 0 ? `${parts.join(", ")} and ${last}` : last;
  const where = notes.every((n) => n.here)
    ? "in the atlas"
    : notes.some((n) => n.here)
      ? "in Obsidian or in the atlas"
      : "in Obsidian";
  return `${all}, which players don't get. Change ${notes.length === 1 ? "it" : "them"} ${where}, or publishing stops.`;
}

/** What a Sync with these ticks does to what players have, before it is saved. */
export function syncSummary(lines: readonly ImportLine[], ticked: ReadonlySet<string>) {
  const on = lines.filter((l) => ticked.has(l.key));
  const gets = on.filter((l) => gainsPlayers(l) && !l.stale).length;
  const loses = on.filter(losesPlayers).length;
  // Another note with its name: the line of the note itself takes it from players.
  const taken = new Set(on.filter(losesPlayers).map((l) => l.id));
  const kept = lines
    .filter((l) => !ticked.has(l.key) && !(l.takesPlaceOf && taken.has(l.id)) && losesPlayers(l))
    .map((l) => l.title);
  const stops = on.filter((l) => l.stopsPublish).map((l) => l.title);
  const says = on.filter((l) => l.hiddenNames).map((l) => l.title);
  // Hidden by the DM's own tick or untick, which the server didn't count on for `hiddenNames`.
  const hid = lines
    .filter((l) =>
      ticked.has(l.key)
        ? !l.ticked && losesPlayers(l)
        : l.ticked && l.was !== undefined && gainsPlayers(l),
    )
    .map((l) => l.title);
  const mine = on.filter(
    (l) => l.what !== "gone" && !losesPlayers(l) && !isShown(l.visibility),
  ).length;
  return {
    counts:
      (gets + loses === 0
        ? "Players get no new notes and lose none."
        : `${gets} new for players, ${loses} taken away.`) +
      (mine > 0 ? ` ${mine} for you only.` : ""),
    /** The same, beside the button. */
    short: `For players: ${gets} new, ${loses} taken away.`,
    /** The same once it is done; nothing when players got and lost nothing. */
    changes: gets + loses > 0 ? `For players: ${gets} new, ${loses} taken away.` : undefined,
    /** Notes that may give a hidden name away. */
    says:
      says.length === 0
        ? null
        : `${some(says)} ${says.length === 1 ? "says" : "say"} a name that may be hidden from players. You can't publish while it is. The list says which name.`,
    /** What players don't get by the DM's own choice here: its name may be in a note they do get. */
    hid:
      hid.length === 0
        ? null
        : `Players won't get ${some(hid)}. A note for players that says ${hid.length === 1 ? "that name" : "one of those names"} can stop the publish.`,
    /** Notes players keep though the vault hides them or has them no more. */
    kept:
      kept.length === 0
        ? null
        : `Players keep ${notesCount(kept.length)} that your vault hides or no longer has: ${some(kept)}.`,
    stops:
      stops.length === 0
        ? null
        : `After this you can't publish until you change what points at: ${some(stops)}. The list says what to do.`,
  };
}

const WHY_LEFT: Record<LeftOutPicture["why"], string> = {
  missing: "not found in the folders Sync reads",
  "too-large": "larger than 6 MB",
  kind: "not a PNG, JPEG or WebP",
  folder: "in a folder Sync doesn't read",
  unreadable: "it can't be opened",
  several: "more than one has that name, and not all are for players",
  unsure: "its folder may be a hidden one with another name",
};
export const leftOutText = ({ note, picture, why }: LeftOutPicture): string =>
  `${note}: ${picture} (${WHY_LEFT[why]})`;

export function resultText(
  r: Pick<ImportResult, "created" | "updated" | "renamed" | "removed" | "hidden">,
): string {
  const parts = [
    [r.created, "new"],
    [r.updated, "changed"],
    [r.renamed, "renamed"],
    [r.removed, "moved to the archive"],
    [r.hidden ?? 0, "now DM only"],
  ] as const;
  return parts.flatMap(([n, what]) => (n > 0 ? [`${n} ${what}`] : [])).join(", ");
}
