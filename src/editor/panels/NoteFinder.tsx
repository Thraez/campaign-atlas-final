/** A list of notes to pick from, with a search box and "New note". */
import { useMemo, useState } from "react";
import { FilePlus2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { EditorNote } from "../api";
import { Hint } from "./fields";
import { typeName } from "./noteUi";

const SHOWN = 100;
const NONE: ReadonlySet<string> = new Set();

export function NoteFinder({
  notes,
  placed = NONE,
  picked = null,
  onPick,
  onNew,
}: {
  notes: readonly EditorNote[];
  /** Ids of notes that have a pin: listed last. */
  placed?: ReadonlySet<string>;
  picked?: string | null;
  onPick: (note: EditorNote) => void;
  /** Gets what was typed in the search box. */
  onNew: (title: string) => void;
}) {
  const [query, setQuery] = useState("");
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes
      .filter(
        (n) =>
          !q ||
          [n.title, n.type, typeName(n.type), ...n.aliases].some((t) =>
            t.toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => Number(placed.has(a.id)) - Number(placed.has(b.id)));
  }, [notes, placed, query]);
  return (
    <>
      <Input
        className="h-9"
        aria-label="Find a note"
        placeholder="Find a note"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        onClick={() => onNew(found.length === 0 ? query.trim() : "")}
      >
        <FilePlus2 /> New note
      </Button>
      <ul className="space-y-1">
        {found.slice(0, SHOWN).map((n) => (
          <li key={n.path}>
            <button
              type="button"
              aria-pressed={n.id === picked}
              onClick={() => onPick(n)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${n.id === picked ? "bg-primary/20" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate">{n.title}</span>
              <span className="text-xs text-muted-foreground">{typeName(n.type)}</span>
              {placed.has(n.id) && (
                <span title="Has a pin already">
                  <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-label="Has a pin" />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {found.length === 0 && <Hint>No note matches.</Hint>}
      {found.length > SHOWN && <Hint>{found.length - SHOWN} more. Type to narrow the list.</Hint>}
    </>
  );
}
