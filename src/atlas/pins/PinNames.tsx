/**
 * What a note's pins are called, beside its title in a list a search made: "on the map: Quiet Inn".
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import { sanitizeAtlasHtml } from "../sanitizeHtml";

/** Enough to know the place again. */
const SHOWN = 2;

export function PinNames({
  names,
  mark,
}: {
  names: readonly string[];
  /** The name with what was typed marked, as HTML; null when nothing of it is there. Those come first. */
  mark?: (name: string) => string | null;
}) {
  if (names.length === 0) return null;
  const all = names.map((name) => ({ name, html: mark?.(name) ?? null }));
  const shown = [...all.filter((n) => n.html), ...all.filter((n) => !n.html)].slice(0, SHOWN);
  return (
    <span className="text-xs text-muted-foreground">
      on the map:{" "}
      {shown.map(({ name, html }, i) => (
        <span key={name}>
          {i > 0 && ", "}
          {html ? <span dangerouslySetInnerHTML={{ __html: sanitizeAtlasHtml(html) }} /> : name}
        </span>
      ))}
      {all.length > SHOWN && ` and ${all.length - SHOWN} more`}
    </span>
  );
}
