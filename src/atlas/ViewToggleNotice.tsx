import { useEffect, useRef, useState } from "react";
import { useCalmMode } from "@/hooks/use-reduce-motion";

/** How long the label stays before it goes by itself. */
export const TOGGLE_NOTICE_MS = 1800;

/**
 * Q-05: a short label that answers the calm mode and ruler switches ("Calm
 * mode on", "Ruler off"). It sits in the map's notice dock (MapNoticeDock), so
 * it never covers the zoom bar, Reset or the bottom row. One at a time: a new
 * switch replaces the label and restarts its clock. Nothing on first load.
 * Its fade is `.atlas-toggle-notice` in src/index.css; with calm mode or the
 * OS setting it just appears and goes.
 */
export function ViewToggleNotice({ rulerActive }: { rulerActive: boolean }) {
  const calm = useCalmMode();
  const [label, setLabel] = useState<{ text: string; n: number } | null>(null);
  const last = useRef({ calm, rulerActive });

  useEffect(() => {
    const before = last.current;
    last.current = { calm, rulerActive };
    let text: string | null = null;
    if (before.calm !== calm) text = calm ? "Calm mode on" : "Calm mode off";
    else if (before.rulerActive !== rulerActive) text = rulerActive ? "Ruler on" : "Ruler off";
    if (text === null) return;
    const said = text;
    setLabel((l) => ({ text: said, n: (l?.n ?? 0) + 1 }));
  }, [calm, rulerActive]);

  useEffect(() => {
    if (!label) return;
    const t = window.setTimeout(() => setLabel(null), TOGGLE_NOTICE_MS);
    return () => window.clearTimeout(t);
  }, [label]);

  if (!label) return null;
  return (
    <div
      // A new key restarts the fade when one label replaces another.
      key={label.n}
      role="status"
      data-testid="view-toggle-notice"
      className="atlas-toggle-notice rounded-full border bg-background/95 px-3 py-1.5 text-xs text-foreground shadow-sm"
    >
      {label.text}
    </div>
  );
}
