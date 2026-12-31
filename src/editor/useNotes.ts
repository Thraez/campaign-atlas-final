/** The note panels' actions, on the editor's store (R-63). */
import { useMemo } from "react";
import { editorApi, type EditorNote } from "./api";
import { noteProblem } from "@/atlas/content/noteSource";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { forgetNote, newNote, type NotePlace } from "./model/noteCommands";
import { patchNote } from "./model/noteText";
import type { Verdicts } from "./model/verdicts";
import { nothing, type NoteActions, type NoteView } from "./panels/noteUi";
import { warnNewlyShown } from "./shell/warnNewlyShown";
import type { EditorState, EditorStore } from "./store";
import { refuse, settled } from "./shell/say";

type Ready = Extract<EditorState, { status: "ready" }>;

export function useNoteView(
  state: Ready,
  set: SourceSet,
  verdictsFor: (campaign: string) => Verdicts,
): NoteView {
  const { notes, texts, hosting } = state;
  return useMemo(
    () => ({ set, notes, texts, isPublic: hosting === "public", verdictsFor }),
    [set, notes, texts, hosting, verdictsFor],
  );
}

/** `show` opens the note editor, Place pin or a place; its functions must stay the same. */
export function useNoteActions(
  store: EditorStore,
  show: {
    edit: (path: string) => void;
    place: (id: string) => void;
    keys: (world: string, back: string) => void;
    go: (place: NotePlace) => void;
    close: () => void;
    deleted: (note: EditorNote) => void;
  },
): NoteActions {
  return useMemo(() => {
    const run: NoteActions["run"] = (label, command, notes) => {
      const before = store.getState();
      const problem = store.run(label, command, notes);
      if (problem) refuse(problem);
      else {
        settled();
        warnNewlyShown(store, before);
      }
      return problem === null;
    };
    return {
      run,
      load: (path) => store.openNote(path),
      type: (path, text) => store.typeNote(path, text),
      textNow: (path) => {
        const now = store.getState();
        return now.status === "ready" ? now.texts.get(path) : undefined;
      },
      endTyping: () => store.endTyping(),
      ...show,
      create: (fields, also) => {
        const now = store.getState();
        if (now.status !== "ready") return null;
        const made = newNote(now.set, now.notes, fields, now.reads);
        const notes = new Map([...(also?.notes ?? []), [made.path, made.text]]);
        return run("Write note", also?.command?.(made.id) ?? nothing, notes) ? made : null;
      },
      remove: (note) => {
        void store.openNote(note.path).then((problem) => {
          if (problem) return refuse(problem);
          if (!run("Delete note", forgetNote(note), new Map([[note.path, null]]))) return;
          show.close();
          show.deleted(note);
        });
      },
      patch: async ({ path }, label, patch) => {
        const failed = await store.openNote(path);
        const now = store.getState();
        const text = now.status === "ready" ? now.texts.get(path) : null;
        const problem =
          failed ?? (typeof text === "string" ? noteProblem(text, path) : "That note is gone.");
        if (problem || typeof text !== "string") {
          refuse(problem ?? "That note is gone.");
          return false;
        }
        return run(label, nothing, new Map([[path, patchNote(text, patch)]]));
      },
      pictures: (world) => editorApi.images(world),
      upload: (world, file) => store.upload(world, file),
    };
  }, [store, show]);
}
