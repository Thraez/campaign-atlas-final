/** Place pin (ADR-0006): pick a note, then click the map. */
import { useMemo, useState } from "react";
import { MapPin } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { EditorNote } from "../api";
import { Hint, Panel } from "./fields";

const SHOWN = 100;

export function PlacePinPanel({
  notes,
  mapName,
  placed,
  picked,
  onPick,
  onClose,
}: {
  notes: readonly EditorNote[];
  /** null: the ocean is on screen, which holds no pins. */
  mapName: string | null;
  /** Ids of notes that have a pin on some map. */
  placed: ReadonlySet<string>;
  picked: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes
      .filter((n) => !q || [n.title, n.type, ...n.aliases].some((t) => t.toLowerCase().includes(q)))
      .sort((a, b) => Number(placed.has(a.id)) - Number(placed.has(b.id)));
  }, [notes, placed, query]);
  const title = notes.find((n) => n.id === picked)?.title;
  return (
    <Panel title="Place pin" onClose={onClose}>
      <p aria-live="polite" className="font-medium">
        {mapName === null
          ? "Open a map first: the ocean has no pins."
          : title
            ? `Click ${mapName} where ${title} is.`
            : "Pick a note, then click the map."}
      </p>
      <Input
        className="h-9"
        aria-label="Find a note"
        placeholder="Find a note"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="space-y-1">
        {found.slice(0, SHOWN).map((n) => (
          <li key={`${n.world}/${n.id}`}>
            <button
              type="button"
              aria-pressed={n.id === picked}
              onClick={() => onPick(n.id)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${n.id === picked ? "bg-primary/20" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate">{n.title}</span>
              <span className="text-xs text-muted-foreground">{n.type}</span>
              {placed.has(n.id) && (
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-label="Has a pin" />
              )}
            </button>
          </li>
        ))}
      </ul>
      {found.length === 0 && <Hint>No note matches.</Hint>}
      {found.length > SHOWN && <Hint>{found.length - SHOWN} more. Type to narrow the list.</Hint>}
      <Hint>A new pin starts hidden from players.</Hint>
    </Panel>
  );
}
