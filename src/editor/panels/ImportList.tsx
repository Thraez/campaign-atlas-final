/** The notes an import would touch, to tick (R-65), and what an import did. */
import { Button } from "@/components/ui/button";
import type { ImportLine, ImportResult } from "@/atlas/sync/importLine";
import type { EditorNote } from "../api";
import { Group, Hint } from "./fields";
import { lineReasons, notesCount, resultText, whoText, type ImportKind } from "./importWords";

const GROUPS: { title: string; has: (l: ImportLine) => boolean }[] = [
  { title: "Look at these first", has: (l) => l.hold !== undefined },
  { title: "New", has: (l) => l.what === "new" },
  { title: "Changed", has: (l) => l.what === "update" },
  { title: "Renamed", has: (l) => l.what === "rename" },
  { title: "Gone from your vault", has: (l) => l.what === "gone" },
];

export function ImportList({
  lines,
  kind,
  ticked,
  onTicked,
}: {
  lines: readonly ImportLine[];
  kind: ImportKind;
  ticked: ReadonlySet<string>;
  onTicked: (keys: ReadonlySet<string>) => void;
}) {
  const left = new Set(lines);
  const groups = GROUPS.map(({ title, has }) => {
    const mine = lines.filter((l) => left.has(l) && has(l));
    for (const l of mine) left.delete(l);
    return { title, lines: mine };
  }).filter((g) => g.lines.length > 0);
  // Ticking everything never decides a note that has to be looked at, or removes one.
  const plain = lines.filter((l) => l.canTick && !l.hold && l.what !== "gone");
  return (
    <div className="space-y-4">
      {plain.length > 1 && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onTicked(new Set([...ticked, ...plain.map((l) => l.key)]))}
          >
            Tick all
          </Button>
          <Button variant="outline" size="sm" onClick={() => onTicked(new Set())}>
            Untick all
          </Button>
        </div>
      )}
      {groups.map((g) => (
        <Group key={g.title} title={`${g.title} (${g.lines.length})`}>
          <ul className="space-y-3">
            {g.lines.map((l) => (
              <li key={l.key}>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 shrink-0 accent-primary"
                    checked={ticked.has(l.key)}
                    disabled={!l.canTick}
                    onChange={(e) => {
                      const next = new Set(ticked);
                      if (e.target.checked) next.add(l.key);
                      else next.delete(l.key);
                      onTicked(next);
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium">{l.title || l.key}</span>
                    <span className="block text-xs text-muted-foreground">
                      {l.type}, {whoText(l)}
                    </span>
                  </span>
                </label>
                <div className="ml-6 space-y-1">
                  {lineReasons(l, kind).map((r) => (
                    <p key={r} className="break-words text-xs">
                      {r}
                    </p>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </Group>
      ))}
    </div>
  );
}

export function ImportDone({
  result,
  unplaced,
  undoLabel,
  busy,
  onPlace,
  onUndo,
}: {
  result: ImportResult;
  /** Of the notes just brought in, those with no pin. */
  unplaced: readonly EditorNote[];
  undoLabel: string;
  busy: boolean;
  onPlace: () => void;
  onUndo: () => void;
}) {
  return (
    <Group title="Done">
      <p role="status">{resultText(result)}.</p>
      {result.skippedImages > 0 && (
        <Hint>
          {result.skippedImages === 1 ? "1 picture was" : `${result.skippedImages} pictures were`}{" "}
          left out: missing, not a PNG, JPEG or WebP, or in a folder that isn't ticked.
        </Hint>
      )}
      {result.stale.length > 0 && (
        <p className="text-xs">
          Set who sees these again for each campaign. Until then no player sees them:{" "}
          {result.stale.map((n) => n.title).join(", ")}.
        </p>
      )}
      {unplaced.length > 0 && (
        <div className="space-y-2">
          <p>{notesCount(unplaced.length)} with no place yet.</p>
          <Button size="sm" onClick={onPlace}>
            Place them
          </Button>
        </div>
      )}
      <Button variant="outline" size="sm" disabled={busy} onClick={onUndo}>
        {undoLabel}
      </Button>
    </Group>
  );
}
