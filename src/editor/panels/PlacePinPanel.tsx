/** Place pin (ADR-0006): pick a note, then click the map. */
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { Hint, Panel } from "./fields";
import { NoteFinder } from "./NoteFinder";
import { WhichMap } from "./WhichMapPanel";

export function PlacePinPanel({
  set,
  world,
  notes,
  mapName,
  placed,
  picked,
  done,
  onSettings,
  onPick,
  onNew,
  onOpen,
  onAddMap,
  onClose,
}: {
  set: SourceSet;
  /** The world of the map on screen: its notes come first. */
  world: string | null;
  notes: readonly EditorNote[];
  /** null: the ocean is on screen, which holds no pins. */
  mapName: string | null;
  /** Ids of notes that are on some map. */
  placed: ReadonlySet<string>;
  picked: string | null;
  /** The pin just placed on this map, and its place in the list. */
  done?: { at: number; name: string };
  /** Open the settings of that pin. */
  onSettings?: () => void;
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
        {title
          ? `Click ${mapName} where ${title} is.`
          : done
            ? `${done.name} is on ${mapName}. Pick the next note, or close this.`
            : "Pick a note, then click the map."}
      </p>
      {!title && done && (
        <Button size="sm" variant="secondary" onClick={onSettings}>
          <Settings2 /> Settings of this pin
        </Button>
      )}
      {title && (
        <Hint>
          With the keyboard: move the map under the cross with the arrows, then press Enter.
        </Hint>
      )}
      <NoteFinder
        // After each pin it starts empty, with the keyboard in it.
        key={done && `${mapName} ${done.at}`}
        autoFocus={!picked}
        notes={notes}
        placed={placed}
        world={world}
        worldName={(id) => set.worlds.get(id)?.world.name ?? id}
        picked={picked}
        onPick={(n) => onPick(n.id)}
        onNew={onNew}
      />
      <Hint>A new pin starts hidden from players.</Hint>
    </Panel>
  );
}
