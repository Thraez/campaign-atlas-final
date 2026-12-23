/** Place pin (ADR-0006): pick a note, then click the map. */
import type { EditorNote } from "../api";
import { Hint, Panel } from "./fields";
import { NoteFinder } from "./NoteFinder";

export function PlacePinPanel({
  notes,
  mapName,
  placed,
  picked,
  onPick,
  onNew,
  onClose,
}: {
  notes: readonly EditorNote[];
  /** null: the ocean is on screen, which holds no pins. */
  mapName: string | null;
  /** Ids of notes that have a pin on some map. */
  placed: ReadonlySet<string>;
  picked: string | null;
  onPick: (id: string) => void;
  /** Write a new note, called this, and place it. */
  onNew: (title: string) => void;
  onClose: () => void;
}) {
  const title = notes.find((n) => n.id === picked)?.title;
  return (
    <Panel title="Place pin" onClose={onClose}>
      <p aria-live="polite" className="font-medium">
        {mapName === null
          ? "Open the map it belongs on: click it, or zoom in."
          : title
            ? `Click ${mapName} where ${title} is.`
            : "Pick a note, then click the map."}
      </p>
      <NoteFinder
        notes={notes}
        placed={placed}
        picked={picked}
        onPick={(n) => onPick(n.id)}
        onNew={onNew}
      />
      <Hint>A new pin starts hidden from players.</Hint>
    </Panel>
  );
}
