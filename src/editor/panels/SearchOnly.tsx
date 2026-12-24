/**
 * Said where a campaign gets a note but no pin of it (R-99): hiding a place
 * never hides its note (ADR-0004, rules 6 and 9). The build's resolver decides
 * which notes (`searchOnlyNotes`); this only says it, with the way to hide them.
 */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { EditorNote } from "../api";

const LINK = "h-auto min-h-6 whitespace-normal px-0 py-0 text-left text-xs underline";

/** Under a campaign's own choice for the note. */
export function StillFoundNote({ campaign, onHide }: { campaign: string; onHide: () => void }) {
  return (
    <p className="text-xs text-primary">
      Players can still find it by search or a link, though no pin of it is shown to them.{" "}
      <Button
        variant="link"
        size="sm"
        className={LINK}
        aria-label={`Set the note to DM only for ${campaign}`}
        onClick={onHide}
      >
        Set it to DM only
      </Button>
    </p>
  );
}

/** Beside the key, while a map is seen as one campaign sees it. */
export function StillFoundHere({
  campaign,
  notes,
  onHide,
}: {
  campaign: string;
  notes: readonly EditorNote[];
  onHide: (note: EditorNote) => void;
}) {
  const [open, setOpen] = useState(false);
  if (notes.length === 0) return null;
  const hide = (n: EditorNote, words: string) => (
    <Button
      variant="link"
      size="sm"
      className={`${LINK} shrink-0`}
      aria-label={`Set ${n.title} to DM only for ${campaign}`}
      onClick={() => onHide(n)}
    >
      {words}
    </Button>
  );
  const [first] = notes;
  return (
    <div
      role="group"
      aria-label="Notes without a pin they see"
      className="pointer-events-auto min-w-0 max-w-2xl space-y-1 rounded-md border bg-card/95 px-3 py-1.5 text-xs"
    >
      {notes.length === 1 ? (
        <p>
          They can still find <strong className="font-semibold">{first.title}</strong> by search or
          a link, though no pin of it is shown to them. {hide(first, "Set it to DM only")}
        </p>
      ) : (
        <>
          <p>
            They can still find {notes.length} notes of this map by search or a link, though no pin
            of them is shown to them.{" "}
            <Button
              variant="link"
              size="sm"
              className={LINK}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? "Hide the list" : "Show which"}
            </Button>
          </p>
          {open && (
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {notes.map((n) => (
                <li key={n.id} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words">{n.title}</span>
                  {hide(n, "Set to DM only")}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
