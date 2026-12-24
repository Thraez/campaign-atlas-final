/** Place pin (ADR-0006): pick a note, then click the map. */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { Hint, Panel } from "./fields";
import { NoteFinder } from "./NoteFinder";
import { WhichMap } from "./WhichMapPanel";

export function PlacePinPanel({
  set,
  notes,
  mapName,
  placed,
  picked,
  onPick,
  onNew,
  onOpen,
  onAddMap,
  onClose,
}: {
  set: SourceSet;
  notes: readonly EditorNote[];
  /** null: the ocean is on screen, which holds no pins. */
  mapName: string | null;
  /** Ids of notes that are on some map. */
  placed: ReadonlySet<string>;
  picked: string | null;
  onPick: (id: string) => void;
  /** Write a new note, called this, and place it. */
  onNew: (title: string) => void;
  onOpen: (mapId: string) => void;
  onAddMap: () => void;
  onClose: () => void;
}) {
  const title = notes.find((n) => n.id === picked)?.title;
  if (mapName === null) {
    return (
      <Panel title={title ? `Place ${title}` : "Place pin"} onClose={onClose}>
        <WhichMap set={set} onOpen={onOpen} onAddMap={onAddMap} />
      </Panel>
    );
  }
  return (
    <Panel title="Place pin" onClose={onClose}>
      <p aria-live="polite" className="font-medium">
        {title ? `Click ${mapName} where ${title} is.` : "Pick a note, then click the map."}
      </p>
      {title && (
        <Hint>
          With the keyboard: press Tab until the map has a cross, move the map under it with the
          arrows, then press Enter.
        </Hint>
      )}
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
