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
 *   Reload or Keep mine.
 */
import {
  ATLAS_FILE,
  campaignFile,
  checkSourceSet,
  checkSourceTexts,
  checkSourceValue,
  sourceText,
  worldFile,
  type SourceSet,
} from "@/atlas/content/v2SourceSet";
import type { AtlasFileV2, CampaignFileV2, WorldFileV2 } from "@/atlas/content/schemaV2";
import type { ImportPick, ImportRequest, ImportResult } from "@/atlas/sync/importLine";
import { ApiError, type EditorApi, type EditorNote, type SourceReply } from "./api";
import { importApi, type ImportApi } from "./importApi";
import { allMaps, CommandError, type Command } from "./model/commands";
import { layerPath } from "./model/tree";

export type SaveState =
  | { kind: "saved" }
  | { kind: "saving" }
  | { kind: "failed"; message: string }
  | { kind: "conflict"; paths: string[] };

export type EditorState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      set: SourceSet;
      notes: EditorNote[];
      hosting: SourceReply["hosting"];
      folders: string[];
      save: SaveState;
      /** What undo and redo would do, or null. */
      undo: string | null;
      redo: string | null;
    };

type FileValue = AtlasFileV2 | WorldFileV2 | CampaignFileV2;
interface SavedFile {
  value: FileValue;
  text: string;
  hash: string;
}
type Step =
  /** `set` is the set on the other side of this step. */
  | { label: string; set: SourceSet }
  /** `importId` is the server's record of the import. */
  | { label: string; importId: string };
interface TrackedImage {
  hash: string;
  trashed: boolean;
}

const UNDO_LIMIT = 200;
const SAVE_DELAY_MS = 400;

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
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  private images = new Map<string, TrackedImage>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving: Promise<void> | null = null;
  /** How many saves have reached the disk: `refresh` drops an answer older than one. */
  private writes = 0;
  private refreshing = false;
  /** An import is being undone or redone: undo and redo wait for it. */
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
      undo: this.undoSteps.at(-1)?.label ?? null,
      redo: this.redoSteps.at(-1)?.label ?? null,
      ...p,
    });
  }

  /** Read everything from disk. Drops unsaved changes and the undo history. */
  async load(): Promise<void> {
    clearTimeout(this.timer);
    try {
      const [source, notes] = await Promise.all([this.api.source(), this.api.notes()]);
      const check = checkSourceTexts(new Map(source.files.map((f) => [f.path, f.text])));
      if (check.ok === false) {
        const i = check.issues[0];
        throw new Error(`The atlas files have a mistake. ${i.file}: ${i.path} ${i.message}`);
      }
      this.adopt(source, check.set);
      this.undoSteps = [];
      this.redoSteps = [];
      this.images = new Map();
      this.set({
        status: "ready",
        set: check.set,
        notes,
        hosting: source.hosting,
        folders: source.folders,
        save: { kind: "saved" },
        undo: null,
        redo: null,
      });
    } catch (e) {
      this.set({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  private adopt(source: SourceReply, set: SourceSet) {
    const values = filesOf(set);
    this.saved = new Map(
      source.files.map((f) => [f.path, { value: values.get(f.path)!, text: f.text, hash: f.hash }]),
    );
  }

  /** Run a command. Returns why it couldn't be done, or null when it was. */
  run(label: string, command: Command): string | null {
    if (this.state.status !== "ready") return "The atlas isn't loaded.";
    const before = this.state.set;
    let next: SourceSet;
    try {
      next = command(before);
    } catch (e) {
      if (e instanceof CommandError) return e.message;
      throw e;
    }
    if (next === before) return null;
    const old = filesOf(before);
    for (const [path, value] of filesOf(next)) {
      const issue = old.get(path) === value ? null : checkSourceValue(path, value);
      if (issue) return `That can't be saved: ${issue.path} ${issue.message}.`;
    }
    const check = checkSourceSet(next);
    if (check.ok === false) return check.issues[0].message;
    this.undoSteps = [...this.undoSteps, { label, set: before }].slice(-UNDO_LIMIT);
    this.redoSteps = [];
    this.take(next);
    return null;
  }

  /** Resolves to why it couldn't, or null. A change to the maps is undone at once. */
  undo(): Promise<string | null> {
    return this.step("undoSteps", "redoSteps");
  }
  redo(): Promise<string | null> {
    return this.step("redoSteps", "undoSteps");
  }

  private async step(
    from: "undoSteps" | "redoSteps",
    to: "undoSteps" | "redoSteps",
  ): Promise<string | null> {
    const last = this[from].at(-1);
    if (!last || this.state.status !== "ready" || this.movingImport) return null;
    if ("importId" in last) return this.moveImport(last.importId, from === "undoSteps");
    this[from] = this[from].slice(0, -1);
    this[to] = [...this[to], { label: last.label, set: this.state.set }];
    this.take(last.set);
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

  private async saveFirst(): Promise<void> {
    await this.flush();
    if (this.hasUnsaved()) {
      throw new Error("Your last changes to the maps aren't saved yet. Save them first.");
    }
  }

  private async readNotes(): Promise<void> {
    // On failure the list is only old: the next focus reads it again.
    const notes = await this.api.notes().catch(() => null);
    if (notes) this.patch({ notes });
  }

  private take(set: SourceSet) {
    this.patch({ set });
    this.scheduleSave();
  }

  /** Upload a map image. No map uses it until a command says so. */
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
    return this.state.status === "ready" && this.dirty(this.state.set).length > 0;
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

  private scheduleSave() {
    if (this.state.status !== "ready" || this.state.save.kind === "conflict") return;
    this.patch({ save: { kind: "saving" } });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Save now what isn't saved, and wait for it. Also the Retry button. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    while (this.saving) await this.saving;
    if (this.state.status !== "ready" || this.state.save.kind === "conflict") return;
    this.saving = this.saveOnce(this.state.set).finally(() => {
      this.saving = null;
    });
    await this.saving;
    const s = this.getState();
    if (s.status === "ready" && s.save.kind === "saving") await this.flush();
  }

  private async saveOnce(set: SourceSet): Promise<void> {
    this.patch({ save: { kind: "saving" } });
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
          text: value && sourceText(path, value, old?.text ?? null),
          baseHash: old?.hash ?? null,
        };
      });
      const before = new Set([...this.saved].flatMap(([path, f]) => usedBy(path, f.value)));
      if (files.length > 0) {
        const hashes = await this.api.write(
          files.map(({ path, text, baseHash }) => ({ path, text, baseHash })),
        );
        this.writes++;
        const hashOf = new Map(hashes.map((h) => [h.path, h.hash]));
        for (const f of files) {
          const hash = hashOf.get(f.path);
          if (f.value === null || f.text === null || !hash) this.saved.delete(f.path);
          else this.saved.set(f.path, { value: f.value, text: f.text, hash });
        }
      }
      await this.tidyImages(set, before);
      const now = this.getState();
      if (now.status === "ready" && now.set === set) this.patch({ save: { kind: "saved" } });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        this.patch({ save: { kind: "conflict", paths: e.paths } });
      } else {
        this.patch({
          save: { kind: "failed", message: e instanceof Error ? e.message : String(e) },
        });
      }
    }
  }

  /**
   * Trash the images the save dropped. The map files are already saved, so a
   * failure here only leaves an unused image behind: it is not a failed save.
   */
  private async tidyImages(set: SourceSet, before: ReadonlySet<string>): Promise<void> {
    const used = imagesOf(set);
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

  /**
   * The window is in front again: take the notes as they are now, and say so
   * when a source file was changed by something else meanwhile. A save on its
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
      if (notes && JSON.stringify(notes) !== JSON.stringify(s.notes)) this.patch({ notes });
      if (!source || s.save.kind !== "saved" || this.writes !== writes) return;
      const disk = new Map(source.files.map((f) => [f.path, f.hash]));
      const paths = [...new Set([...disk.keys(), ...this.saved.keys()])].filter(
        (p) => disk.get(p) !== this.saved.get(p)?.hash,
      );
      if (paths.length > 0) this.patch({ save: { kind: "conflict", paths } });
      else this.patch({ folders: source.folders });
    } finally {
      this.refreshing = false;
    }
  }

  /** After a conflict: take what is on disk, dropping what isn't saved. */
  reload(): Promise<void> {
    return this.load();
  }

  /**
   * After a conflict: write our files over the ones on disk, and take the
   * disk's version of the files we hadn't changed and that the conflict didn't
   * name. Returns why it couldn't.
   */
  async keepMine(): Promise<string | null> {
    const s = this.state;
    if (s.status !== "ready") return null;
    let source: SourceReply;
    try {
      source = await this.api.source();
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    const known = filesOf(s.set);
    const mine = new Set(this.dirty(s.set).map((d) => d.path));
    // One we don't know is never ours to delete.
    if (s.save.kind === "conflict") {
      for (const p of s.save.paths) if (known.has(p)) mine.add(p);
    }
    const disk = checkSourceTexts(new Map(source.files.map((f) => [f.path, f.text])));
    if (disk.ok === false) {
      // The disk's files are broken: ours replace the ones we know. One we
      // don't know is left alone, never deleted; the server then says why.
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
    const merged: SourceSet = {
      atlas: mine.has(ATLAS_FILE) ? s.set.atlas : disk.set.atlas,
      worlds: pick(s.set.worlds, disk.set.worlds, worldFile),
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
}

/** The images one saved file's maps use. */
function usedBy(path: string, value: FileValue): string[] {
  if (!("maps" in value) || !Array.isArray(value.maps)) return [];
  const world = path.slice(0, path.indexOf("/"));
  return value.maps.flatMap((m) =>
    m.layers.flatMap((l) => [l.src, l.tileSrc].flatMap((s) => (s ? [layerPath(world, s)] : []))),
  );
}
