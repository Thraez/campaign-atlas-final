/** The note of a picked map, pin or area (R-63): open it, or write it. */
import { FileText, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EditorNote } from "../api";
import { Hint } from "./fields";
import type { NoteActions, NoteView } from "./noteUi";
import { WhoSeesNote } from "./WhoSeesNote";

export function PlaceNote({
  note,
  view,
  actions,
  whoSees = true,
  onWrite,
}: {
  note: EditorNote | undefined;
  view: NoteView;
  actions: NoteActions;
  whoSees?: boolean;
  onWrite: () => void;
}) {
  if (!note) {
    return (
      <div className="space-y-1">
        <Button size="sm" variant="secondary" className="w-full" onClick={onWrite}>
          <PenLine /> Write about this place
        </Button>
        <Hint>The new note starts hidden from players.</Hint>
      </div>
    );
  }
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        onClick={() => actions.edit(note.path)}
      >
        <FileText /> <span className="truncate">Open the note {note.title}</span>
      </Button>
      {whoSees && <WhoSeesNote note={note} view={view} run={actions.run} />}
    </>
  );
}
