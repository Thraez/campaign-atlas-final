/** What a DM needs to know on the first evening. Folded, it stays folded on this computer. */
import { useState } from "react";
import { ChevronRight } from "lucide-react";

const KEY = "atlas-editor-first-steps";
const ADD = ["Add your first map.", "Add map is on the left."] as const;
const STEPS = [
  ["Open a map.", "Click one, or zoom in on it."],
  ["Put something on it.", "Place pin, Draw route and the rest are on the left."],
  ["Show it.", "New things start hidden. Pick one and set who sees it."],
  ["Look through your players' eyes.", "Choose a campaign at the top."],
  ["Publish.", "Until then, players get nothing of what you change."],
] as const;

/** `empty`: there is no map yet. */
export function FirstSteps({ empty = false }: { empty?: boolean }) {
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== "closed");
  return (
    <details
      open={open}
      className="editor-fold rounded-md border"
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        localStorage.setItem(KEY, e.currentTarget.open ? "open" : "closed");
      }}
    >
      <summary className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 font-medium hover:bg-secondary">
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        First steps
      </summary>
      <ol className="list-decimal space-y-2 pb-3 pl-8 pr-3 pt-1 text-xs leading-relaxed text-muted-foreground">
        {(empty ? [ADD, ...STEPS] : STEPS).map(([what, how]) => (
          <li key={what}>
            <span className="font-medium text-foreground">{what}</span> {how}
          </li>
        ))}
      </ol>
      <p className="px-3 pb-3 text-xs leading-relaxed text-muted-foreground">
        Everything is saved as you go. Undo takes back what you did since you opened this page.
      </p>
    </details>
  );
}
