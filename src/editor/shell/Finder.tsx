/**
 * Find (R-66): maps, areas, notes and tasks by name, from the top bar's button or
 * Ctrl+K. A shortcut, never the only way to something. To offer more, add an
 * entry to the list `EditorPage` hands it.
 */
import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFocusBack } from "./focusBack";

export interface FinderEntry {
  /** Unique in the list. */
  id: string;
  label: string;
  /** What it is, or what picking it does: "Map", "Task". */
  kind: string;
  /** Other words that find it. */
  words?: readonly string[];
  run: () => void;
}

const SHOWN = 12;

/** Names that start with the words typed come before names that only hold them. */
export function findEntries(entries: readonly FinderEntry[], query: string): FinderEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  const score = (e: FinderEntry) => {
    const label = e.label.toLowerCase();
    if (label.startsWith(q)) return 0;
    if (label.includes(q)) return 1;
    return e.words?.some((w) => w.toLowerCase().includes(q)) ? 2 : 3;
  };
  return entries
    .map((e) => ({ e, s: score(e) }))
    .filter(({ s }) => s < 3)
    .sort((a, b) => a.s - b.s)
    .map(({ e }) => e);
}

export function Finder({
  entries,
  from,
  onClose,
}: {
  entries: readonly FinderEntry[];
  /** What had the focus before, and gets it back. */
  from: Element | null;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const back = useFocusBack(from);
  const all = useMemo(() => findEntries(entries, query), [entries, query]);
  const found = all.slice(0, SHOWN);
  const active = Math.min(at, found.length - 1);
  const pick = (e: FinderEntry | undefined) => {
    if (!e) return;
    onClose();
    e.run();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent onCloseAutoFocus={back} className="top-24 max-w-lg translate-y-0">
        <DialogTitle>Find</DialogTitle>
        <DialogDescription className="sr-only">
          Type a name, choose with the arrow keys, and press Enter.
        </DialogDescription>
        <Input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="finder-list"
          aria-activedescendant={found[active] && `finder-${active}`}
          aria-label="Find a map, an area, a note or a task"
          placeholder="A map, an area, a note or a task"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (step && found.length > 0) {
              e.preventDefault();
              setAt((active + step + found.length) % found.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(found[active]);
            }
          }}
        />
        <ul id="finder-list" role="listbox" aria-label="Found" className="text-sm">
          {found.map((e, i) => (
            <li
              key={e.id}
              id={`finder-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setAt(i)}
              onClick={() => pick(e)}
              className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 ${i === active ? "bg-primary/20" : ""}`}
            >
              <span className="min-w-0 flex-1 truncate">{e.label}</span>
              <span className="text-xs text-muted-foreground">{e.kind}</span>
            </li>
          ))}
        </ul>
        <p role="status" className="text-xs text-muted-foreground">
          {found.length === 0
            ? "Nothing has that name."
            : all.length > SHOWN && `${all.length - SHOWN} more. Type to narrow the list.`}
        </p>
      </DialogContent>
    </Dialog>
  );
}
