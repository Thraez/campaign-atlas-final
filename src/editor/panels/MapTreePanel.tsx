/**
 * The map tree (ADR-0006, E2): the ocean, the worlds, their maps nested as
 * they sit in each other, and the notes on no map. Drag a map onto another
 * to put it inside, or onto the ocean to take it out; the map's own settings
 * offer the same without dragging.
 */
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { EyeOff, FilePlus2, Globe, Map as MapIcon, Waves } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import type { Verdicts } from "../model/verdicts";
import { say } from "../shell/say";
import { Group, Hint, Panel } from "./fields";

const MIME = "application/x-atlas-map";

export function MapTreePanel({
  set,
  here,
  verdicts,
  unplaced,
  toUnplaced = false,
  onOpen,
  onOpenedByKey,
  onNest,
  onToOcean,
  onPlaceNote,
  onWorld,
  onNewNote,
  onClose,
}: {
  set: SourceSet;
  here: string | null;
  verdicts: Verdicts | null;
  unplaced: readonly EditorNote[];
  /** Open at the notes on no map. */
  toUnplaced?: boolean;
  /** null opens the ocean. */
  onOpen: (mapId: string | null) => void;
  /** A map was opened with the keyboard: its own panel is next, and this one is in its place. */
  onOpenedByKey: () => void;
  onNest: (mapId: string, parentId: string) => void;
  onToOcean: (mapId: string) => void;
  onPlaceNote: (noteId: string) => void;
  /** Open a world's settings. */
  onWorld: (id: string) => void;
  onNewNote: () => void;
  onClose: () => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const unplacedList = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // Focus scrolls it into view as well.
    if (toUnplaced) unplacedList.current?.querySelector("button")?.focus();
  }, [toUnplaced]);
  const drop = (key: string, act: (mapId: string) => void) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(MIME)) return;
      e.preventDefault();
      setOver(key);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const id = e.dataTransfer.getData(MIME);
      if (id && id === key) say("A map can't go inside itself. Drop it on another map.");
      else if (id) act(id);
    },
  });
  const row = (key: string, current: boolean) =>
    `flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${current ? "bg-primary/20" : ""} ${over === key ? "ring-2 ring-primary" : ""}`;

  const branch = (maps: MapV2[], parent: string | undefined): ReactNode => {
    const inside = maps.filter((m) => m.parent === parent);
    if (inside.length === 0) return null;
    return (
      <ul className={parent === undefined ? "" : "ml-3 border-l pl-2"}>
        {inside.map((m) => {
          const why = verdicts?.map(m.id);
          return (
            <li key={m.id}>
              <button
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(MIME, m.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                {...drop(m.id, (id) => onNest(id, m.id))}
                onClick={(e) => {
                  onOpen(m.id);
                  // No mouse button was pressed.
                  if (e.detail === 0) onOpenedByKey();
                }}
                aria-current={here === m.id ? "true" : undefined}
                className={row(m.id, here === m.id)}
              >
                <MapIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className={`min-w-0 flex-1 truncate ${why ? "opacity-60" : ""}`}>
                  {m.name}
                </span>
                {why && (
                  <span title={`Hidden. ${why}`}>
                    <EyeOff className="h-4 w-4 text-muted-foreground" aria-label="Hidden" />
                  </span>
                )}
              </button>
              {branch(maps, m.id)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <Panel title="Map tree" onClose={onClose}>
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => onOpen(null)}
          aria-current={here === null ? "true" : undefined}
          className={row("", here === null)}
          {...drop("", onToOcean)}
        >
          <Waves className="h-4 w-4 text-muted-foreground" aria-hidden />
          Ocean
        </button>
        {set.atlas.worlds.map((id) => {
          const w = set.worlds.get(id);
          if (!w) return null;
          return (
            <Group key={id} title={w.world.name}>
              {w.maps.length > 0 ? branch(w.maps, undefined) : <Hint>No maps yet.</Hint>}
              <button type="button" className={row(` ${id}`, false)} onClick={() => onWorld(id)}>
                <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
                World settings
              </button>
            </Group>
          );
        })}
        <Hint>
          Drag a map onto another to put it inside, or onto Ocean to take it out. With the keyboard:
          press Enter on a map, then choose under Where it sits.
        </Hint>
      </div>
      <Group
        title={unplaced.length === 1 ? "1 note on no map" : `${unplaced.length} notes on no map`}
      >
        <Button size="sm" variant="secondary" className="w-full" onClick={onNewNote}>
          <FilePlus2 /> New note
        </Button>
        <ul ref={unplacedList}>
          {unplaced.map((n) => (
            <li key={`${n.world}/${n.id}`}>
              <button
                type="button"
                className={row(` ${n.id}`, false)}
                onClick={() => onPlaceNote(n.id)}
              >
                <span className="min-w-0 flex-1 truncate">{n.title}</span>
                <span className="text-xs text-muted-foreground">Place</span>
              </button>
            </li>
          ))}
        </ul>
      </Group>
    </Panel>
  );
}
