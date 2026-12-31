/**
 * What the new editor's Sync and Paste notes screens (R-65) and their
 * dev-server routes say to each other. Types only, so both sides can import it.
 */
import type { Span } from "../content/dmMarkup";
import type { StagingRow } from "../import/stagingState";
import type { SyncedFolders } from "../import/vaultFolders";

/** Why a line isn't ticked for the DM, or can't be. */
export type HoldReason =
  | NonNullable<StagingRow["needsReview"]>["reason"]
  /** The YAML at the top of the note can't be read. */
  | "unreadable"
  /** No title, and nothing else to make an id from. */
  | "no-name"
  /** The atlas file isn't in a folder notes may be written to. */
  | "bad-folder"
  /** `dmMarks`: players would read what stands there (R-106). */
  | "dm-mark"
  /** `unsurePictures`: they may not be for players (R-118). */
  | "picture-unsure"
  /** `lostNames`: they may be DM only (R-81). */
  | "names-missing"
  /** Another note already has the file name. */
  | "name-taken"
  /** The build would refuse the atlas with this note in it: `problem` says why (R-73). */
  | "wont-build";

export interface ImportLine {
  /** The vault path, the pasted note's key, or `gone:` and the vault path. */
  key: string;
  what: "new" | "update" | "rename" | "gone";
  title: string;
  id: string;
  type: string;
  /** The kind of note it is now, when ticking changes that. */
  wasType?: string;
  /** Nothing in the note or its vault folder says the type. */
  typeGuessed?: boolean;
  /** The atlas file, from the content root. */
  path: string;
  /** The vault path. */
  from?: string;
  /** The vault path at the last sync, when the note has moved. */
  renamedFrom?: string;
  /** The note has a new name, but its web address keeps the old one (`newAddress.ts`): why. */
  keepsId?: StagingRow["keepsId"];
  hold?: HoldReason;
  /** With `id-in-other-world`: that world. */
  otherWorld?: string;
  /** The atlas's note came from this other one in the vault, which wasn't read. Ticking replaces it. */
  takesPlaceOf?: string;
  /** The atlas copy was written or edited in the atlas: ticking replaces it. */
  localEdits?: boolean;
  /** Who will see the note afterwards. */
  visibility: string;
  /** Who sees it now, for a note the atlas has. For one that is gone and archived it is the same. */
  was?: string;
  /** The note's own "who sees this" in the editor was set for another visibility. */
  stale?: boolean;
  /** Pins, regions and routes that use the note, for one that is gone. */
  uses?: number;
  /** Why a note that is gone from the vault isn't ticked by itself. */
  goneWhy?: "edited" | "many" | "renamed" | "other-computer" | "settings";
  /**
   * Players lose the note, and that is all ticking does: the text and the settings here stay
   * (R-118). It says why nothing else is written.
   */
  hideOnly?: "edited" | "settings" | "not-read" | "unreadable";
  /**
   * It was DM only for its folder, and moved into one that only goes by this folder, which is for
   * players. Nobody chose that for it, so it isn't ticked by itself.
   */
  folderAbove?: string;
  /**
   * Names in it of what is hidden from players when only what is ticked by itself is synced. A
   * publish stops on each that is still hidden then.
   */
  hiddenNames?: string[];
  /** Its folder is for players, but it stays DM only: the DM may have chosen that. */
  staysHidden?: boolean;
  /** What players see that points at this note. The atlas can't be published until it is changed. */
  stopsPublish?: string[];
  /** The DM unticked this at an earlier sync, and the note is as it was then. */
  leftOut?: boolean;
  /** What remembers that a line was unticked: the note, what is done to it and the vault's text. */
  mark?: string;
  /** With `wont-build` or `unreadable`: what is wrong, for the DM. */
  problem?: string;
  /** Links in a note for players to notes they don't get, as written. */
  hiddenLinks?: string[];
  /**
   * Sync once took a DM-only name out of this note, and these links are new and lead to
   * no note in the vault: one may be that name, its note not on this computer yet.
   */
  lostNames?: string[];
  /** Marks like `#dm-only` in a note for players: they hide nothing in the atlas (R-106). */
  dmMarks?: string[];
  /** Pictures in a note for players that may be the DM's own: ticked, the note comes in without them. */
  unsurePictures?: UnsurePicture[];
  /** The text may be as it was, but a picture in it is new or redrawn. */
  pictureChanged?: boolean;
  /**
   * The note's text without its settings: here now, if it is here, and as ticking leaves it.
   * `hiddenNow` and `hidden`: where the parts of each are that the build leaves out for players.
   */
  text?: { now?: string; after: string; hiddenNow?: Span[]; hidden?: Span[] };
  warning?: string;
  canTick: boolean;
  /** Ticked when the list opens. */
  ticked: boolean;
  /** Fingerprint of what the line does and both files: Sync refuses a line that changed. */
  stamp: string;
}

export interface UnsurePicture {
  /** As the note writes it. */
  picture: string;
  /** `several`: more than one has that name, and not all are in a folder for players. `unsure`: see `ImportCheck.unsureFolders`. */
  why: "several" | "unsure";
  /** Where they are in the vault. */
  at: string[];
  /** The one of them that is in a folder for players, if there is one. */
  forPlayers?: string;
}

export interface ImportCheck {
  lines: ImportLine[];
  /** Notes that are as they were at the last sync. */
  unchanged: number;
  /**
   * None of the notes that came from the vault are in this folder: it is empty, or another
   * one. They aren't listed as gone then.
   */
  otherVault?: true;
  /** Notes in the ticked folders that weren't read: too large, or they can't be opened. */
  unread?: string[];
  /**
   * Hidden folders, or entries under Never read, that the vault has no more: renamed, moved or
   * deleted (R-118). Only said while there are `unsureFolders`.
   */
  lostFolders?: string[];
  /** New folders for players by the one they are in, but DM only while something above is lost. */
  unsureFolders?: string[];
  /** How many notes in there would go by a folder for players. */
  unsureNotes?: number;
  /** Notes that are in no folder of the vault, so they aren't read. */
  looseNotes?: string[];
  /**
   * This may not be the whole vault: why, and what to do. `stops`: the atlas can't be published
   * until that is known. `canSay`: the DM can say that it is all of it. `deleted`: the few
   * notes that are gone while the rest is there, when that is why, or those with another
   * name now whose old one a note for players says.
   */
  notWhole?: { why: string; stops: boolean; canSay: boolean; deleted?: string[] };
  /**
   * Synced notes still in the vault, in a folder set to Don't read (R-118). `listed`: players have
   * them, and a line takes that away. `kept`: players have them because the DM showed them here.
   * The rest are DM only.
   */
  notRead?: { folders: string[]; count: number; listed: number; kept: number };
  /**
   * Notes for players with no line of their own, and the names in them that this Sync hides from
   * players: a publish stops on each. `here`: the text to change is the one in the atlas.
   */
  saysHidden?: { title: string; names: string[]; here?: true }[];
  /** Folders a pasted note can go to. */
  folders: string[];
}

/** What the DM chose for a note that comes in. Unset: as the rules have it. */
export interface NoteChoice {
  type?: string;
  visibility?: string;
  folder?: string;
}

/** A pasted or dropped note, with what the DM changed on the screen. */
export interface NoteDraft extends NoteChoice {
  key: string;
  filename: string;
  text: string;
  title?: string;
}

/** `vault` for Sync, `drafts` for Paste notes: one of them. */
export interface ImportRequest {
  world: string;
  vault?: {
    root: string;
    folders: string[];
    ignore: string[];
    /**
     * Who gets the notes of each folder, only while the atlas is public and the choice can't be
     * saved with the world. Else the saved one counts (`WorldFileV2.vaultFolders`).
     */
    sees?: unknown;
    /** What the DM pressed Forget for, of `ImportCheck.lostFolders`. */
    forget?: string[];
    /** The DM says that this is the whole vault. */
    whole?: boolean;
    /** With `whole`: only that these notes are gone, those the question named (`ImportCheck.notWhole`). */
    gone?: string[];
  };
  /** With `vault`: what the DM chose for its new notes, by vault path. */
  choices?: Record<string, NoteChoice>;
  drafts?: NoteDraft[];
}

export type ImportPick = Pick<ImportLine, "key" | "stamp">;

/** A picture a note shows in the vault, but not in the atlas. */
export interface LeftOutPicture {
  /** The note's title. */
  note: string;
  /** As the note writes it. */
  picture: string;
  why: "missing" | "too-large" | "kind" | "folder" | "unreadable" | UnsurePicture["why"];
}

export interface ImportRunSummary {
  id: string;
  at: string;
  world: string;
  /** `removal`: every note from the vault was taken out of a public atlas. */
  kind: "sync" | "paste" | "removal";
  /** How many lines were ticked. */
  count: number;
  undone: boolean;
}

export interface ImportResult {
  run: ImportRunSummary;
  created: number;
  updated: number;
  renamed: number;
  removed: number;
  /** Notes that only lost their players. */
  hidden?: number;
  skippedImages: number;
  /** Which ones, and why. */
  leftOut?: LeftOutPicture[];
  /** Notes whose own "who sees this" in the editor no longer counts. */
  stale: { id: string; title: string }[];
}

export interface ImportStatus {
  /** False while hosting is public: Sync can check, not write (R-01). */
  canSync: boolean;
  last: ImportRunSummary | null;
  /** The removals of synced notes from a public atlas that can be undone once it is private. */
  removed?: ImportRunSummary[];
  /**
   * For each world where nobody chose yet who gets which vault folder: what its synced notes
   * remember of the top folders they came from.
   */
  syncedFolders?: Record<string, SyncedFolders>;
}
