/**
 * The new editor's one store (ADR-0005): the source files as parsed objects,
 * undo and redo, and autosave. React reads it through `useSyncExternalStore`.
 *
 * - Every change is a command (`model/commands.ts`). Its result is checked by
 *   the build's own rules before it is taken, so the store never holds a set
 *   that couldn't be saved.
 * - Undo steps are whole earlier sets. Unchanged files are shared between
 *   them, so a step costs only what it changed.
 * - Autosave writes the files whose object changed since the last save, one
 *   save at a time. A change made during a save goes out with the next one.
 * - A map image follows the set: one no map uses any more goes to the trash
 *   after the save, and comes back before a save that uses it again (undo).
 * - An import of notes (Sync, Paste notes) is one undo step too. The notes are
 *   files the server wrote, so undoing one asks the server and can be refused.
 * - A file changed on disk by something else stops saving until the DM picks
 *   Reload or Keep mine; what loses is kept as an earlier version. With nothing
 *   changed here since it was read, what is on disk is taken without asking.
 * - A save the server didn't answer is tried again by itself.
 * - Notes (R-63) are kept as text, from the moment one is opened. What the DM
 *   types is in the store at once and saved after a pause; leaving the box, or
 *   a longer pause, makes it one undo step. A note the build would refuse isn't saved until it
 *   is put right, and doesn't hold up the rest.
 */
import {
  ATLAS_FILE,
  campaignFile,
  checkSourceSet,
  checkSourceTexts,
  checkSourceValue,
  worldFile,
  type SourceSet,
} from "@/atlas/content/v2SourceSet";
import type { AtlasFileV2, CampaignFileV2, WorldFileV2 } from "@/atlas/content/schemaV2";
import type { ImportPick, ImportRequest, ImportResult } from "@/atlas/sync/importLine";
import { noteEntry, noteProblem } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import { ApiError, type EditorApi, type EditorNote, type SourceReply } from "./api";
import { importApi, type ImportApi } from "./importApi";
import { sourceTextWithComments, statesToWrite } from "./keepComments";
import { withTypedComments } from "./typedComments";
import { forgetNote } from "./model/noteCommands";
import { allMaps, CommandError, spelledOutFor, type Command } from "./model/commands";
import { pictureUses } from "./model/pictures";
import { layerPath } from "./model/tree";

export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  | { kind: "conflict"; paths: string[] };

export type EditorState =
  | { status: "loading" }
  | { status: "error"; message: string; code?: string }
  | {
      status: "ready";
      set: SourceSet;
      /** Every note as it is here, saved or not. */
      notes: EditorNote[];
      /** The opened notes, by path; null for one that is deleted. */
      texts: NoteTexts;
      hosting: SourceReply["hosting"];
      pagesCampaign?: string;
      /** The invented test world is open, not the real one. */
      testWorld: boolean;
      folders: string[];
      reads?: SourceReply["reads"];
      /** Goes up when a picture is deleted or brought back: its folder is to be read again. */
      pictures: number;
      save: SaveState;
      /** What undo and redo would do, or null. */
      undo: string | null;
      redo: string | null;
    };

export type NoteTexts = ReadonlyMap<string, string | null>;

type FileValue = AtlasFileV2 | WorldFileV2 | CampaignFileV2;
interface SavedFile {
  value: FileValue;
  text: string;
  hash: string;
}
/** What the DM edits. */
interface Doc {
  set: SourceSet;
  texts: NoteTexts;
}
type Step =
  /** What was there on the other side of this step. */
  | ({ label: string } & Doc)
  /** `importId` is the server's record of the import. */
  | { label: string; importId: string }
  /** A picture moved to the trash. */
  | { label: string; picture: { path: string; hash: string } };
/** A step's text of a note. Undefined when it says nothing about it. */
const textIn = (s: Step, path: string) => ("texts" in s ? s.texts.get(path) : undefined);
interface SavedNote {
  /** Both null when there is no file. */
  text: string | null;
  hash: string | null;
}
interface TrackedImage {
  hash: string;
  trashed: boolean;
}

const UNDO_LIMIT = 200;
const SAVE_DELAY_MS = 400;
const TYPING_DELAY_MS = 1000;
/** After a pause this long, what is typed next is an undo step of its own. */
const TYPING_PAUSE_MS = 3000;
/** How long after the server didn't answer a save is tried again by itself. */
const OFFLINE_RETRY_MS = 3000;
const EDIT_NOTE = "Edit note";
/** The error code of source files that can't be read: `BrokenAtlas.tsx` helps with them. */
export const BROKEN_FILES = "BrokenFiles";

function filesOf(set: SourceSet): Map<string, FileValue> {
  const out = new Map<string, FileValue>([[ATLAS_FILE, set.atlas]]);
  for (const [id, w] of set.worlds) out.set(worldFile(id), w);
  for (const [id, c] of set.campaigns) out.set(campaignFile(id), c);
  return out;
}

function imagesOf(set: SourceSet): Set<string> {
  return new Set(
    allMaps(set).flatMap(({ world, map }) =>
      map.layers.flatMap((l) =>
        [l.src, l.tileSrc].flatMap((s) => (s ? [layerPath(world, s)] : [])),
      ),
    ),
  );
}

export class EditorStore {
  private state: EditorState = { status: "loading" };
  private readonly listeners = new Set<() => void>();
  private saved = new Map<string, SavedFile>();
  /**
   * The text whose comments a value goes with: its own once it is saved, before that the one of the
   * value it was made from (`madeFrom`). So undoing "Delete map" brings the map's comments back with it.
   */
  private comments = new WeakMap<FileValue, string>();
  /**
   * What a value that isn't saved yet was changed from. One change after the other says which of two
   * pins of one note is which; the first and the last alone don't.
   */
  private madeFrom = new WeakMap<FileValue, FileValue>();
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  private images = new Map<string, TrackedImage>();
  /** The notes as the server last listed them. */
  private diskNotes: EditorNote[] = [];
  /** The opened notes as they are on disk. */
  private savedNotes = new Map<string, SavedNote>();
  /** Notes the build would refuse as they are, and why. */
  private held = new Map<string, { text: string; why: string }>();
  /** The note being typed in, and what everything was before. */
  private typing: { path: string; before: Doc; at: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  /** How many saves have reached the disk: `refresh` drops an answer older than one. */
  private writes = 0;
  private refreshing = false;
  /** Keep mine was chosen: the next save writes over what is on disk. */
  private over = false;
  /** An import or a picture is being undone or redone: undo and redo wait for it. */
  private movingImport = false;
  private readonly undoneImports = new Set<string>();

  constructor(
    private readonly api: EditorApi,
    private readonly hashImage: (path: string) => Promise<string>,
    private readonly imports: ImportApi = importApi,
  ) {}

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  readonly getState = () => this.state;

  private set(next: EditorState) {
    this.state = next;
    for (const fn of this.listeners) fn();
  }

  private patch(p: Partial<Extract<EditorState, { status: "ready" }>>) {
    if (this.state.status !== "ready") return;
    this.set({
      ...this.state,
      undo: this.typing ? EDIT_NOTE : (this.undoSteps.at(-1)?.label ?? null),
      redo: this.redoSteps.at(-1)?.label ?? null,
      ...p,
    });
  }

  /** Read everything from disk. Drops unsaved changes and the undo history. */
  async load(): Promise<void> {
    clearTimeout(this.timer);
    try {
      const [source, notes] = await Promise.all([this.api.source(), this.api.notes()]);
      const check = checkSourceTexts(textsOf(source));
      if (check.ok === false) {
        const i = check.issues[0];
        const why = `The atlas files have a mistake. ${i.file}: ${i.path} ${i.message}`;
        throw new ApiError(422, why, [], BROKEN_FILES);
      }
      this.start(source, check.set, notes);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined;
      this.set({ status: "error", message: e instanceof Error ? e.message : String(e), code });
    }
  }

  /** Begin anew with what is on disk. */
  private start(source: SourceReply, set: SourceSet, notes: EditorNote[]) {
    this.adopt(source, set);
    this.undoSteps = [];
    this.redoSteps = [];
    this.images = new Map();
    this.diskNotes = notes;
    this.savedNotes = new Map();
    this.held = new Map();
    this.typing = null;
    this.over = false;
    this.set({
      status: "ready",
      set,
      notes,
      texts: new Map(),
      hosting: source.hosting,
      pagesCampaign: source.pagesCampaign,
      testWorld: source.testWorld === true,
      folders: source.folders,
      reads: source.reads,
      pictures: 0,
      save: { kind: "saved" },
      undo: null,
      redo: null,
    });
  }

  private adopt(source: SourceReply, set: SourceSet) {
    const values = filesOf(set);
    const was = this.saved;
    this.saved = new Map(
      source.files.map((f) => [f.path, { value: values.get(f.path)!, text: f.text, hash: f.hash }]),
    );
    // Only what is on disk now: after Keep mine it may have comments of its own.
    this.comments = new WeakMap([...this.saved.values()].map((f) => [f.value, f.text]));
    // What was changed here since the last save starts from there too.
    for (const [path, f] of this.saved) {
      const mine = was.get(path)?.value;
      if (mine && !this.comments.has(mine)) this.comments.set(mine, f.text);
    }
  }

  /**
   * Run a command, with the notes it changes: their new text, or null for one
   * it deletes. A path not opened before is a new note. Returns why it
   * couldn't be done, or null when it was. `earlier`: the text of a source
   * file that is brought back, for its comments.
   */
  run(
    label: string,
    command: Command,
    notes: NoteTexts = new Map(),
    earlier: ReadonlyMap<string, string> = new Map(),
  ): string | null {
    this.endTyping();
    if (this.state.status !== "ready") return "The atlas isn't loaded.";
    const before = this.state.set;
    const { texts } = this.state;
    let next: SourceSet;
    try {
      next = command(before);
    } catch (e) {
      if (e instanceof CommandError) return e.message;
      throw e;
    }
    const changed = [...notes].filter(([path, text]) => texts.get(path) !== text);
    if (next === before && changed.length === 0) return null;
    const old = filesOf(before);
    for (const [path, value] of filesOf(next)) {
      const issue = old.get(path) === value ? null : checkSourceValue(path, value);
      if (issue) return `That can't be saved: ${issue.path} ${issue.message}.`;
    }
    const check = checkSourceSet(next);
    if (check.ok === false) return check.issues[0].message;
    this.keepComments(before, next, earlier);
    const was = new Map(texts);
    for (const [path] of changed) {
      if (texts.has(path)) continue;
      was.set(path, null);
      this.savedNotes.set(path, { text: null, hash: null });
    }
    this.addStep(label, { set: before, texts: was });
    this.take({ set: next, texts: new Map([...was, ...changed]) });
    return null;
  }

  /** The files made from those of `before` go with the same comments, or with those of `earlier`. */
  private keepComments(
    before: SourceSet,
    next: SourceSet,
    earlier: ReadonlyMap<string, string> = new Map(),
  ) {
    const old = filesOf(before);
    for (const [path, value] of filesOf(next)) {
      const was = old.get(path);
      if (value === was || this.comments.has(value) || this.madeFrom.has(value)) continue;
      const from = earlier.get(path);
      if (from !== undefined) this.comments.set(value, from);
      else if (was) this.madeFrom.set(value, was);
    }
  }

  private addStep(label: string, before: Doc) {
    this.undoSteps = [...this.undoSteps, { label, ...before }].slice(-UNDO_LIMIT);
    this.redoSteps = [];
  }

  /** What Undo or Redo would take next, to see whether it is still the same step; null: nothing. */
  nextStep(way: "undo" | "redo"): object | null {
    if (this.typing) return way === "undo" ? this.typing : null;
    return (way === "undo" ? this.undoSteps : this.redoSteps).at(-1) ?? null;
  }

  /** Resolves to why it couldn't, or null. A change to the maps is undone at once. */
  undo(): Promise<string | null> {
    this.endTyping();
    return this.step("undoSteps", "redoSteps");
  }
  redo(): Promise<string | null> {
    this.endTyping();
    return this.step("redoSteps", "undoSteps");
  }

  /** Read a note's text, once. Returns why it couldn't be read. */
  async openNote(path: string): Promise<string | null> {
    if (this.state.status !== "ready" || this.state.texts.has(path)) return null;
    const { savedNotes } = this;
    try {
      const { text, hash } = await this.api.note(path);
      // Read again, or opened by another panel, while we waited.
      if (this.savedNotes !== savedNotes || savedNotes.has(path)) return null;
      savedNotes.set(path, { text, hash });
      this.patchNotes(new Map([...this.getTexts(), [path, text]]));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  /** A note's text as it is now, without opening it. Throws when it can't be read. */
  async noteText(path: string): Promise<string> {
    const open = this.state.status === "ready" ? this.state.texts.get(path) : undefined;
    return open ?? (await this.api.note(path)).text;
  }

  /** The DM is typing in an opened note. Kept here at once, saved after a pause. */
  typeNote(path: string, text: string): void {
    const s = this.state;
    if (s.status !== "ready" || !s.texts.has(path) || s.texts.get(path) === text) return;
    const at = Date.now();
    if (this.typing?.path !== path || at - this.typing.at > TYPING_PAUSE_MS) {
      this.endTyping();
      this.typing = { path, before: { set: s.set, texts: s.texts }, at };
      this.redoSteps = [];
    }
    this.typing.at = at;
    this.patchNotes(new Map([...s.texts, [path, text]]));
    this.scheduleSave(TYPING_DELAY_MS);
  }

  /** The DM left the text or paused: what was typed becomes one undo step. */
  endTyping(): void {
    const { typing } = this;
    if (!typing) return;
    this.typing = null;
    if (typing.before.texts.get(typing.path) !== this.getTexts().get(typing.path)) {
      this.addStep(EDIT_NOTE, typing.before);
    }
    this.patch({});
  }

  private getTexts(): NoteTexts {
    return this.state.status === "ready" ? this.state.texts : new Map();
  }

  /** Take these texts, and list the notes as they say. */
  private patchNotes(texts: NoteTexts, set?: SourceSet) {
    if (this.state.status !== "ready") return;
    const was = new Map(this.state.notes.map((n) => [n.path, n]));
    const list = new Map(this.diskNotes.map((n) => [n.path, n]));
    for (const [path, text] of texts) {
      if (text === null) {
        list.delete(path);
        continue;
      }
      const disk = list.get(path);
      const saved = this.savedNotes.get(path);
      if (disk && saved?.text === text && saved.hash === disk.hash) continue;
      list.set(path, {
        ...noteEntry(readNote(text, path), path, disk?.synced ?? false),
        hash: "",
      });
    }
    // A note that reads the same stays the same object, so typing doesn't
    // work out every campaign again.
    const notes = [...list.values()]
      .map((n) => {
        const old = was.get(n.path);
        if (old === n) return n;
        return old && JSON.stringify(old) === JSON.stringify(n) ? old : n;
      })
      .sort((a, b) => a.title.localeCompare(b.title));
    // The server's list takes them over, so the next letter typed compares nothing.
    const kept = new Map(notes.map((n) => [n.path, n]));
    this.diskNotes = this.diskNotes.map((n) => (list.get(n.path) === n ? kept.get(n.path)! : n));
    const same =
      notes.length === this.state.notes.length && notes.every((n) => was.get(n.path) === n);
    this.patch({ texts, notes: same ? this.state.notes : notes, ...(set && { set }) });
  }

  private async step(
    from: "undoSteps" | "redoSteps",
    to: "undoSteps" | "redoSteps",
  ): Promise<string | null> {
    const last = this[from].at(-1);
    if (!last || this.state.status !== "ready" || this.movingImport) return null;
    if ("importId" in last) return this.moveImport(last.importId, from === "undoSteps");
    if ("picture" in last) return this.movePicture(last, from === "undoSteps");
    this[from] = this[from].slice(0, -1);
    this[to] = [...this[to], { label: last.label, set: this.state.set, texts: this.state.texts }];
    // A note opened since that step is as it was then.
    this.take({ set: last.set, texts: new Map([...this.state.texts, ...last.texts]) });
    return null;
  }

  /** Write the ticked notes. One undo step. Throws with the reason when nothing was saved. */
  async importNotes(label: string, req: ImportRequest, picks: ImportPick[]): Promise<ImportResult> {
    await this.saveFirst();
    const result = await this.imports.commit(req, picks);
    this.undoSteps = [...this.undoSteps, { label, importId: result.run.id }].slice(-UNDO_LIMIT);
    this.redoSteps = [];
    this.patch({});
    await this.readNotes();
    return result;
  }

  /**
   * Take out every note that came from the vault, and then from the maps: `paths`, those the check
   * named. No undo step: the server puts no vault text back while the atlas is public, and pins
   * without their notes would only stop the publish. The steps before it stay, without these
   * notes. The Sync panel brings the notes back. Resolves to why it couldn't, or null.
   */
  async removeVaultNotes(paths: ReadonlySet<string>): Promise<string | null> {
    if (this.state.status !== "ready") return "The atlas isn't loaded.";
    const notes = this.state.notes.filter((n) => paths.has(n.path));
    // The steps share most of their sets.
    const done = new Map<SourceSet, SourceSet>();
    const without = (set: SourceSet) => {
      const next = done.get(set) ?? notes.reduce((s, n) => forgetNote(n)(s), set);
      done.set(set, next);
      this.keepComments(set, next);
      return next;
    };
    try {
      await this.saveFirst();
      await this.imports.removeVault();
      this.endTyping();
      this.undoSteps = this.undoSteps.map((s) => ("set" in s ? { ...s, set: without(s.set) } : s));
      this.redoSteps = [];
      this.take({ set: without(this.state.set), texts: this.state.texts });
      await this.readNotes();
      await this.saveFirst();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  /** Undo one import, whatever was done after it. Resolves to why it couldn't, or null. */
  undoImport(id: string): Promise<string | null> {
    return this.movingImport ? Promise.resolve(null) : this.moveImport(id, true);
  }

  /** Whether an import was undone, here or with Undo, and not redone. */
  importUndone(id: string): boolean {
    return this.undoneImports.has(id);
  }

  private async moveImport(id: string, undo: boolean): Promise<string | null> {
    this.movingImport = true;
    const from = undo ? "undoSteps" : "redoSteps";
    const to = undo ? "redoSteps" : "undoSteps";
    const isIt = (s: Step) => "importId" in s && s.importId === id;
    try {
      // The server looks at the maps on disk: a pin just taken off must be off there too.
      await this.saveFirst();
      await this.imports.undo(id, undo);
      if (undo) this.undoneImports.add(id);
      else this.undoneImports.delete(id);
      const step = this[from].find(isIt);
      this[from] = this[from].filter((s) => !isIt(s));
      if (step) this[to] = [...this[to], step];
      this.patch({});
      await this.readNotes();
      return null;
    } catch (e) {
      // Changed since, so it never can be: let the DM undo what came before it.
      if (e instanceof ApiError && e.status === 409) {
        this[from] = this[from].filter((s) => !isIt(s));
        this.patch({});
      }
      return e instanceof Error ? e.message : String(e);
    } finally {
      this.movingImport = false;
    }
  }

  /** Move a picture that nothing uses to the trash. One undo step. Resolves to why it couldn't, or null. */
  async deletePicture(path: string): Promise<string | null> {
    if (this.movingImport) return "Something else is being undone. Try again in a moment.";
    try {
      const picture = { path, hash: await this.hashImage(path) };
      return await this.movePicture({ label: "Delete picture", picture }, false);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  private async movePicture(
    step: Extract<Step, { picture: object }>,
    restore: boolean,
  ): Promise<string | null> {
    const { path, hash } = step.picture;
    const [from, to] = restore
      ? (["undoSteps", "redoSteps"] as const)
      : (["redoSteps", "undoSteps"] as const);
    const isNew = !this[from].includes(step);
    this.movingImport = true;
    try {
      if (!restore) {
        await this.saveFirst();
        this.refuseUsed(path);
      }
      await this.api.trash(step.picture, restore, !restore);
      this.images.set(path, { hash, trashed: !restore });
      if (!restore) {
        try {
          this.refuseUsed(path);
        } catch (e) {
          // Put in a note or a map while it was on its way out.
          await this.api.trash(step.picture, true);
          this.images.set(path, { hash, trashed: false });
          throw e;
        }
      }
      if (isNew) this.redoSteps = [];
      else this[from] = this[from].filter((s) => s !== step);
      this[to] = [...this[to], step].slice(-UNDO_LIMIT);
      const s = this.getState();
      if (s.status === "ready") this.patch({ pictures: s.pictures + 1 });
      return null;
    } catch (e) {
      // Gone from where it was, so it never can be: let the DM undo what came before it.
      if (e instanceof ApiError && e.status === 409) {
        this[from] = this[from].filter((s) => s !== step);
        this.patch({});
      }
      return e instanceof Error ? e.message : String(e);
    } finally {
      this.movingImport = false;
    }
  }

  private refuseUsed(path: string): void {
    const [world, , ...rest] = path.split("/");
    if (this.state.status !== "ready") throw new Error("The atlas isn't loaded.");
    const { set, notes } = this.state;
    const uses = pictureUses(set.worlds.get(world), notes)(rest.join("/"));
    if (uses.length > 0) {
      throw new Error(
        `It is still used by ${uses.map((u) => u.name).join(", ")}. Take it out first.`,
      );
    }
  }

  /** Everything on disk before the server reads it. Throws when that fails. */
  async saveFirst(): Promise<void> {
    this.endTyping();
    await this.flush();
    if (this.hasUnsaved()) {
      throw new Error("Your last changes aren't saved yet. Save them first.");
    }
  }

  private async readNotes(): Promise<void> {
    // On failure the list is only old: the next focus reads it again.
    const notes = await this.api.notes().catch(() => null);
    if (!notes) return;
    this.diskNotes = notes;
    this.patchNotes(this.getTexts());
    // Opened notes the import wrote: it was asked for, so what is on disk counts.
    await this.refreshOpened(notes, true);
  }

  private take({ set, texts }: Doc) {
    this.patchNotes(texts, set);
    this.scheduleSave();
  }

  /** Upload a map image or a note's picture. Nothing uses it until a command says so. */
  async upload(world: string, file: File) {
    const image = await this.api.upload(world, file);
    this.images.set(image.path, { hash: image.hash, trashed: false });
    return image;
  }

  /** An uploaded image whose map wasn't added after all. */
  async discard(image: { path: string; hash: string }): Promise<void> {
    this.images.delete(image.path);
    // Left in place if this fails: an unused image, nothing lost.
    await this.api.trash({ path: image.path, hash: image.hash }, false).catch(() => undefined);
  }

  /** Changes not on disk yet. */
  hasUnsaved(): boolean {
    return (
      this.state.status === "ready" &&
      this.dirty(this.state.set).length + this.dirtyNotes(this.state.texts).length > 0
    );
  }

  private dirtyNotes(texts: NoteTexts): { path: string; text: string | null; old: SavedNote }[] {
    return [...texts].flatMap(([path, text]) => {
      const old = this.savedNotes.get(path)!;
      return old.text === text ? [] : [{ path, text, old }];
    });
  }

  /** The changed notes that can be saved. The rest are held back until they change. */
  private savableNotes(texts: NoteTexts) {
    return this.dirtyNotes(texts).filter(({ path, text }) => {
      if (text === null) return true;
      if (this.held.get(path)?.text === text) return false;
      this.held.delete(path);
      const why = noteProblem(text, path);
      if (why) this.held.set(path, { text, why });
      return !why;
    });
  }

  /** The note was made here and then undone, not deleted: no step back has a text for it. */
  private wasUndone(path: string): boolean {
    return (
      this.redoSteps.some((s) => typeof textIn(s, path) === "string") &&
      !this.undoSteps.some((s) => typeof textIn(s, path) === "string")
    );
  }

  private heldMessage(texts: NoteTexts): string | null {
    for (const [path, { text, why }] of this.held) {
      if (texts.get(path) === text && this.savedNotes.get(path)?.text !== text) {
        return `The note "${readNote(text, path).title}" isn't saved. ${why}`;
      }
    }
    return null;
  }

  private dirty(set: SourceSet): { path: string; value: FileValue | null }[] {
    const now = filesOf(set);
    const out: { path: string; value: FileValue | null }[] = [];
    for (const [path, value] of now) {
      if (this.saved.get(path)?.value !== value) out.push({ path, value });
    }
    for (const path of this.saved.keys()) if (!now.has(path)) out.push({ path, value: null });
    return out;
  }

  private textOf(path: string, value: FileValue): string {
    const steps = [value];
    let from = this.comments.get(value);
    for (let v = this.madeFrom.get(value); from === undefined && v; v = this.madeFrom.get(v)) {
      from = this.comments.get(v);
      steps.unshift(v);
    }
    let text = from ?? this.saved.get(path)?.text ?? null;
    const write = steps.length > 1 && from !== undefined ? statesToWrite(steps) : [value];
    for (const v of write) {
      text = sourceTextWithComments(path, v, text);
      this.comments.set(v, text);
    }
    return text!;
  }

  private scheduleSave(delay = SAVE_DELAY_MS) {
    if (this.state.status !== "ready" || this.state.save.kind === "conflict") return;
    this.patch({ save: { kind: "saving" } });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  /** Save now what isn't saved, and wait for it. Also the Retry button. */
  async flush(quiet = false): Promise<void> {
    clearTimeout(this.timer);
    while (this.saving) await this.saving;
    if (this.state.status !== "ready" || this.state.save.kind === "conflict") return;
    this.saving = this.saveOnce(this.state, quiet).finally(() => {
      this.saving = null;
    });
    await this.saving;
    const s = this.getState();
    if (s.status === "ready" && s.save.kind === "saving") await this.flush();
  }

  /** `quiet`: a try by itself, so the message stays until it works. */
  private async saveOnce({ set, texts }: Doc, quiet = false): Promise<void> {
    if (!quiet) this.patch({ save: { kind: "saving" } });
    const notes = this.savableNotes(texts);
    try {
      const used = imagesOf(set);
      for (const [path, img] of this.images) {
        if (img.trashed && used.has(path)) {
          await this.api.trash({ path, hash: img.hash }, true);
          img.trashed = false;
        }
      }
      const files = this.dirty(set).map(({ path, value }) => {
        const old = this.saved.get(path);
        return {
          path,
          value,
          text: value && this.textOf(path, value),
          baseHash: old?.hash ?? null,
        };
      });
      const before = new Set([...this.saved].flatMap(([path, f]) => usedBy(path, f.value)));
      if (files.length + notes.length > 0) {
        const { over } = this;
        const changes = [
          ...files.map(({ path, text, baseHash }) => ({ path, text, baseHash })),
          ...notes.map(({ path, text, old }) => ({
            path,
            text,
            baseHash: old.hash,
            ...(text === null && this.wasUndone(path) && { undone: true }),
          })),
        ];
        const hashes = await (over ? this.api.write(changes, true) : this.api.write(changes));
        this.over = false;
        this.writes++;
        const hashOf = new Map(hashes.map((h) => [h.path, h.hash]));
        for (const f of files) {
          const hash = hashOf.get(f.path);
          if (f.value === null || f.text === null || !hash) this.saved.delete(f.path);
          else {
            this.saved.set(f.path, { value: f.value, text: f.text, hash });
            this.comments.set(f.value, f.text);
            this.madeFrom.delete(f.value);
          }
        }
        for (const { path, text } of notes) {
          this.savedNotes.set(path, { text, hash: hashOf.get(path) ?? null });
        }
      }
      await this.tidyImages(set, before);
      const now = this.getState();
      if (now.status === "ready" && now.set === set && now.texts === texts) {
        const message = this.heldMessage(texts);
        this.patch({ save: message ? { kind: "failed", message } : { kind: "saved" } });
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && e.paths.length > 0) {
        // The server refuses these notes: save the rest without them.
        for (const p of e.paths) this.held.set(p, { text: texts.get(p) ?? "", why: e.message });
        if (e.paths.every((p) => notes.some((n) => n.path === p && n.text !== null))) {
          return this.saveOnce({ set, texts }, quiet);
        }
      }
      // Without a path it isn't about a file, such as when the whole folder is gone.
      if (e instanceof ApiError && e.status === 409 && e.paths.length > 0) {
        this.patch({ save: { kind: "conflict", paths: e.paths } });
        return;
      }
      this.patch({ save: { kind: "failed", message: e instanceof Error ? e.message : String(e) } });
      if (e instanceof ApiError && e.status === 0 && this.listeners.size > 0) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.flush(true), OFFLINE_RETRY_MS);
      }
    }
  }

  /**
   * Trash the images the save dropped. The map files are already saved, so a
   * failure here only leaves an unused image behind: it is not a failed save.
   */
  private async tidyImages(set: SourceSet, before: ReadonlySet<string>): Promise<void> {
    const used = new Set([...imagesOf(set), ...this.notePictures(set)]);
    for (const path of new Set([...before, ...this.images.keys()])) {
      if (used.has(path) || this.images.get(path)?.trashed) continue;
      // Uploaded, and its Add map command hasn't run yet.
      if (!before.has(path)) continue;
      try {
        const hash = this.images.get(path)?.hash ?? (await this.hashImage(path));
        await this.api.trash({ path, hash }, false);
        this.images.set(path, { hash, trashed: true });
      } catch {
        // Left in place.
      }
    }
  }

  /** The pictures notes show or name in a secret: deleting a map leaves one of those alone. */
  private notePictures(set: SourceSet): string[] {
    const notes = this.state.status === "ready" ? this.state.notes : [];
    return [
      ...[...this.diskNotes, ...notes].flatMap((n) =>
        [...n.pictures, ...(n.secretPictures ?? [])].map((p) => layerPath(n.world, p)),
      ),
      ...[...set.worlds].flatMap(([world, w]) =>
        Object.values(w.notes ?? {}).flatMap((n) =>
          n.picture ? [layerPath(world, n.picture)] : [],
        ),
      ),
    ];
  }

  /**
   * The window is in front again: take the notes as they are now, and say so
   * when a source file or a note edited here was changed by something else meanwhile. A save on its
   * way checks that itself.
   */
  async refresh(): Promise<void> {
    if (this.state.status !== "ready" || this.refreshing) return;
    this.refreshing = true;
    const writes = this.writes;
    try {
      const [source, notes] = await Promise.all([
        this.api.source().catch(() => null),
        // A note half written in another program: keep the list we have.
        this.api.notes().catch(() => null),
      ]);
      const s = this.getState();
      if (s.status !== "ready") return;
      if (notes) {
        this.diskNotes = notes;
        this.patchNotes(s.texts);
      }
      if (!source || s.save.kind !== "saved" || this.writes !== writes) return;
      const disk = new Map(source.files.map((f) => [f.path, f.hash]));
      const paths = [...new Set([...disk.keys(), ...this.saved.keys()])].filter(
        (p) => disk.get(p) !== this.saved.get(p)?.hash,
      );
      if (notes) paths.push(...(await this.refreshOpened(notes)));
      const now = this.getState();
      if (now.status !== "ready" || now.save.kind !== "saved" || this.writes !== writes) return;
      if (paths.length === 0) return this.patch({ folders: source.folders });
      const check = this.untouched(now) && checkSourceTexts(textsOf(source));
      // Another window, or git: nothing here is lost by taking it.
      if (notes && check && check.ok && (source.testWorld === true) === now.testWorld) {
        this.start(source, check.set, notes);
      } else this.patch({ save: { kind: "conflict", paths } });
    } finally {
      this.refreshing = false;
    }
  }

  /** Nothing was changed here since the atlas was read: no work, and no step to undo. */
  private untouched(now: Doc): boolean {
    return (
      !this.typing &&
      this.undoSteps.length + this.redoSteps.length === 0 &&
      this.dirty(now.set).length + this.dirtyNotes(now.texts).length === 0
    );
  }

  /**
   * Opened notes that changed on disk: read again when nothing was edited here
   * (or with `takeDisk`), otherwise returned.
   */
  private async refreshOpened(notes: readonly EditorNote[], takeDisk = false): Promise<string[]> {
    const disk = new Map(notes.map((n) => [n.path, n.hash]));
    const mine: string[] = [];
    for (const [path, saved] of [...this.savedNotes]) {
      if ((disk.get(path) ?? null) === saved.hash) continue;
      const untouched = () =>
        takeDisk ||
        (this.typing?.path !== path &&
          this.savedNotes.get(path) === saved &&
          this.getTexts().get(path) === saved.text &&
          [...this.undoSteps, ...this.redoSteps].every(
            (s) => textIn(s, path) === undefined || textIn(s, path) === saved.text,
          ));
      const now = untouched() ? await this.readDisk(path).catch(() => null) : null;
      if (!now || !untouched()) {
        mine.push(path);
        continue;
      }
      // As if it had not been opened before: the steps say nothing about it.
      const without = (texts: NoteTexts) => new Map([...texts].filter(([p]) => p !== path));
      const forget = (steps: Step[]) =>
        steps.map((s) => ("texts" in s ? { ...s, texts: without(s.texts) } : s));
      this.undoSteps = forget(this.undoSteps);
      this.redoSteps = forget(this.redoSteps);
      if (this.typing) {
        const { before } = this.typing;
        this.typing = { ...this.typing, before: { ...before, texts: without(before.texts) } };
      }
      const texts = without(this.getTexts());
      if (now.text === null) this.savedNotes.delete(path);
      else {
        this.savedNotes.set(path, now);
        texts.set(path, now.text);
      }
      this.patchNotes(texts);
    }
    return mine;
  }

  private async readDisk(path: string): Promise<SavedNote> {
    try {
      const { text, hash } = await this.api.note(path);
      return { text, hash };
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return { text: null, hash: null };
      throw e;
    }
  }

  /**
   * After a conflict: take what is on disk. What isn't saved is kept as an
   * earlier version first. Returns why it couldn't: then nothing changed.
   */
  async reload(): Promise<{ problem?: string; kept: boolean }> {
    this.endTyping();
    const s = this.state;
    if (s.status !== "ready") {
      await this.load();
      return { kept: false };
    }
    const mine = [
      ...this.dirty(s.set).flatMap(({ path, value }) =>
        value ? [{ path, text: this.textOf(path, value) }] : [],
      ),
      ...this.dirtyNotes(s.texts).flatMap(({ path, text }) =>
        text === null ? [] : [{ path, text }],
      ),
    ];
    if (mine.length > 0) {
      try {
        await this.api.aside(mine);
      } catch (e) {
        return { problem: e instanceof Error ? e.message : String(e), kept: false };
      }
    }
    await this.load();
    return { kept: mine.length > 0 };
  }

  /** Our text over the disk's, for the notes changed here or named in the conflict. */
  private async keepMyNotes(named: readonly string[]): Promise<void> {
    const now = new Map<string, SavedNote>();
    for (const path of this.savedNotes.keys()) now.set(path, await this.readDisk(path));
    const texts = new Map(this.getTexts());
    for (const [path, disk] of now) {
      const changed = texts.get(path) !== this.savedNotes.get(path)?.text;
      this.savedNotes.set(path, disk);
      if (!changed && !named.includes(path)) texts.set(path, disk.text);
    }
    this.patchNotes(texts);
  }

  /**
   * After a conflict: write our files over the ones on disk, and take the
   * disk's version of the files we hadn't changed and that the conflict didn't
   * name. Returns why it couldn't.
   */
  async keepMine(): Promise<string | null> {
    if (this.state.status !== "ready") return null;
    let source: SourceReply;
    try {
      source = await this.api.source();
      // An older backup was put back while the editor was open, and it now works on the test world.
      if ((source.testWorld === true) !== this.state.testWorld) {
        return "The editor's server now opens another atlas than the one you have here, so nothing was saved over it. Put your atlas back in its folder, then try again.";
      }
      await this.keepMyNotes(this.state.save.kind === "conflict" ? this.state.save.paths : []);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    // As it is now: the DM may have changed something while we read.
    const s = this.getState();
    if (s.status !== "ready") return null;
    this.over = true;
    const known = filesOf(s.set);
    const mine = new Set(this.dirty(s.set).map((d) => d.path));
    // One we don't know is never ours to delete.
    if (s.save.kind === "conflict") {
      for (const p of s.save.paths) if (known.has(p)) mine.add(p);
    }
    const disk = checkSourceTexts(textsOf(source));
    if (disk.ok === false) {
      // The disk's files are broken: ours replace the ones we know. One we
      // don't know is left alone, never deleted; the server then says why.
      this.takeTypedComments(source);
      this.saved = new Map(
        source.files
          .filter((f) => known.has(f.path))
          .map((f) => [f.path, { value: {} as FileValue, text: f.text, hash: f.hash }]),
      );
      this.patch({ save: { kind: "saving" } });
      await this.flush();
      return null;
    }
    const pick = <T>(
      ours: ReadonlyMap<string, T>,
      theirs: ReadonlyMap<string, T>,
      file: (id: string) => string,
    ) => {
      const out = new Map<string, T>();
      for (const id of new Set([...theirs.keys(), ...ours.keys()])) {
        const v = mine.has(file(id)) ? ours.get(id) : theirs.get(id);
        if (v !== undefined) out.set(id, v);
      }
      return out;
    };
    const atlas = mine.has(ATLAS_FILE) ? s.set.atlas : disk.set.atlas;
    // Our "player" was written before a campaign added elsewhere: it isn't for that one.
    const oldCampaigns = s.set.atlas.campaigns;
    const ours = atlas.campaigns.every((c) => oldCampaigns.includes(c))
      ? s.set
      : spelledOutFor(s.set, oldCampaigns);
    this.keepComments(s.set, ours);
    // And theirs before one added here.
    const theirCampaigns = disk.set.atlas.campaigns;
    const theirs = atlas.campaigns.every((c) => theirCampaigns.includes(c))
      ? disk.set
      : spelledOutFor(disk.set, theirCampaigns);
    const merged: SourceSet = {
      atlas,
      worlds: pick(ours.worlds, theirs.worlds, worldFile),
      campaigns: pick(s.set.campaigns, disk.set.campaigns, campaignFile),
    };
    const check = checkSourceSet(merged);
    if (check.ok === false) {
      return `Your version doesn't fit what is on disk now (${check.issues[0].message}). Reload instead.`;
    }
    this.adopt(source, disk.set);
    // Earlier steps hold the old version of files taken from disk.
    this.undoSteps = [];
    this.redoSteps = [];
    this.patch({ set: merged, folders: source.folders, save: { kind: "saving" } });
    await this.flush();
    return null;
  }

  /**
   * The disk's files can't be read, and what the DM typed there goes: its comments go into the texts
   * ours are written from. Those of the undo steps too, or Undo would take the comments away.
   */
  private takeTypedComments(source: SourceReply): void {
    if (this.state.status !== "ready") return;
    const sets = [this.state, ...this.undoSteps, ...this.redoSteps].flatMap((s) =>
      "set" in s ? [s.set] : [],
    );
    for (const { path, text: disk } of source.files) {
      const saved = this.saved.get(path);
      if (!saved || saved.text === disk) continue;
      const values = new Set([saved.value, ...sets.flatMap((s) => filesOf(s).get(path) ?? [])]);
      const done = new Map<string, string>();
      for (const value of values) {
        const text = this.comments.get(value);
        if (text === undefined) continue;
        const next = done.get(text) ?? withTypedComments(text, disk);
        done.set(text, next);
        this.comments.set(value, next);
      }
    }
  }
}

const textsOf = (source: SourceReply) => new Map(source.files.map((f) => [f.path, f.text]));

/** The images one saved file's maps use. */
function usedBy(path: string, value: FileValue): string[] {
  if (!("maps" in value) || !Array.isArray(value.maps)) return [];
  const world = path.slice(0, path.indexOf("/"));
  return value.maps.flatMap((m) =>
    m.layers.flatMap((l) => [l.src, l.tileSrc].flatMap((s) => (s ? [layerPath(world, s)] : []))),
  );
}
