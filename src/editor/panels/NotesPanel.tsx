/** Write note (R-63): find a note to open, or start a new one. */
import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EditorNote } from "../api";
import { Field, Hint, Panel, Problem, SelectField } from "./fields";
import { NoteFinder } from "./NoteFinder";
import { PUBLIC_NOTE, typeOptions, type NoteView } from "./noteUi";

export function NotesPanel({
  view,
  onOpen,
  onNew,
  onClose,
}: {
  view: NoteView;
  onOpen: (note: EditorNote) => void;
  onNew: (title: string) => void;
  onClose: () => void;
}) {
  return (
    <Panel title="Notes" onClose={onClose}>
      <NoteFinder notes={view.notes} onPick={onOpen} onNew={onNew} />
    </Panel>
  );
}

export function NewNotePanel({
  view,
  title: firstTitle,
  world: firstWorld,
  submit,
  type: firstType = "npc",
  onCreate,
  onOpen,
  onClose,
}: {
  view: NoteView;
  title: string;
  world: string;
  /** What the button says it does next. */
  submit: string;
  /** What it is about, at first. */
  type?: string;
  onCreate: (n: { title: string; type: string; world: string }) => void;
  onOpen: (note: EditorNote) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(firstTitle);
  const [type, setType] = useState(firstType);
  const [world, setWorld] = useState(firstWorld);
  const [problem, setProblem] = useState<string | null>(null);
  const key = title.trim().toLowerCase();
  const twin = key ? view.notes.find((n) => n.title.trim().toLowerCase() === key) : undefined;
  return (
    <Panel title="New note" onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!/[\p{L}\p{N}]/u.test(title)) return setProblem("Give the note a title.");
          onCreate({ title: title.trim(), type, world });
        }}
      >
        {view.isPublic && (
          <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
            {PUBLIC_NOTE}
          </p>
        )}
        <Field label="Title">
          {(id) => (
            <Input
              id={id}
              className="h-9"
              autoFocus
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setProblem(null);
              }}
            />
          )}
        </Field>
        {twin && (
          <div className="space-y-2">
            <Hint>There is already a note called {twin.title}. Links can lead to only one.</Hint>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="w-full"
              onClick={() => onOpen(twin)}
            >
              Open that note
            </Button>
          </div>
        )}
        <SelectField
          label="What is it about?"
          value={type}
          options={typeOptions(view.notes, type)}
          onChange={setType}
        />
        {view.set.atlas.worlds.length > 1 && (
          <SelectField
            label="World"
            value={world}
            options={view.set.atlas.worlds.map((id) => ({
              value: id,
              label: view.set.worlds.get(id)?.world.name ?? id,
            }))}
            onChange={setWorld}
          />
        )}
        {problem && <Problem>{problem}</Problem>}
        <Button type="submit" className="w-full">
          <FilePlus2 /> {submit}
        </Button>
        <Hint>A new note starts hidden from players.</Hint>
      </form>
    </Panel>
  );
}
