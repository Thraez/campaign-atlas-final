/** What ticking a line of a Sync does to who sees the note (R-118). */
import { isPlayerVisible } from "../content/visibility";
import type { EntityVisibility } from "../content/schema";
import type { ImportLine } from "./importLine";

const shown = (v: string | undefined) => v !== undefined && isPlayerVisible(v as EntityVisibility);

type Line = Pick<ImportLine, "what" | "was" | "visibility" | "hideOnly">;

/** Players have the note, and lose it when the line is ticked. */
export const losesPlayers = (l: Line): boolean =>
  shown(l.was) && ((l.what === "gone" && !l.hideOnly) || !shown(l.visibility));

/** Players don't have the note, and get it when the line is ticked. */
export const gainsPlayers = (l: Line): boolean =>
  l.what !== "gone" && !shown(l.was) && shown(l.visibility);

/** Which ticks to remember: `on` are ticked again, `off` were unticked. */
export interface TickMarks {
  on: string[];
  off: string[];
}

/** What changed from one set of ticks to the next, by `ImportLine.mark`. */
export function tickMarks(
  lines: readonly ImportLine[],
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
): TickMarks {
  const marks = (keep: (key: string) => boolean) =>
    lines.flatMap((l) => (l.mark !== undefined && keep(l.key) ? [l.mark] : []));
  return {
    on: marks((k) => !before.has(k) && after.has(k)),
    off: marks((k) => before.has(k) && !after.has(k)),
  };
}
