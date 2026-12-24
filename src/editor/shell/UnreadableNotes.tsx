/** Notes whose file is empty, half written or holds a git merge (R-97): players don't get them. */
import { AlertTriangle } from "lucide-react";
import type { EditorNote } from "../api";

export function UnreadableNotes({
  notes,
  onOpen,
}: {
  notes: readonly EditorNote[];
  onOpen: (path: string) => void;
}) {
  const bad = notes.filter((n) => n.unreadable);
  if (bad.length === 0) return null;
  return (
    <section
      aria-label="Notes that can't be read"
      className="max-h-28 shrink-0 overflow-y-auto border-b border-destructive bg-destructive/20 px-3 py-1.5 text-xs"
    >
      <p className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
        {bad.length === 1 ? "A note can't be read" : `${bad.length} notes can't be read`}. Players
        don&apos;t get {bad.length === 1 ? "it" : "them"}, and nothing is saved over the file.
        Earlier versions may still have the text.
      </p>
      <ul className="pl-6">
        {bad.map((n) => (
          <li key={n.path}>
            <button
              type="button"
              className="underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onOpen(n.path)}
            >
              {n.path}
            </button>{" "}
            {n.unreadable}
          </li>
        ))}
      </ul>
    </section>
  );
}
