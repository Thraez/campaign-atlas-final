/** The notes an import would touch, to tick (R-65), and what an import did. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ImportLine, ImportResult, NoteChoice } from "@/atlas/sync/importLine";
import { gainsPlayers, losesPlayers } from "@/atlas/sync/lineEffects";
import type { EditorNote } from "../api";
import { noteLineChanges, type Piece } from "../history/lines";
import { Lines } from "../history/WhatDiffers";
import { Group, Hint } from "./fields";
import { NoteChoices } from "./NoteChoices";
import { typeName } from "./noteUi";
import {
  isOverwrite,
  isShown,
  leftOutText,
  lineReasons,
  notesCount,
  resultText,
  some,
  whoText,
  type ImportKind,
} from "./importWords";

const GROUPS: { title: string; has: (l: ImportLine) => boolean }[] = [
  {
    title: "DM only until now, for players after this",
    has: (l) => l.was !== undefined && gainsPlayers(l),
  },
  {
    title: "Players still have these",
    has: (l) => losesPlayers(l) && !l.ticked && (l.leftOut === true || l.what !== "gone"),
  },
  { title: "Look at these first", has: (l) => l.hold !== undefined && !l.ticked },
  { title: "Look at the names in these", has: (l) => l.hiddenNames !== undefined },
  { title: "New for players", has: (l) => l.what === "new" && isShown(l.visibility) },
  { title: "New, for you only", has: (l) => l.what === "new" },
  { title: "Changed", has: (l) => l.what === "update" },
  { title: "Renamed", has: (l) => l.what === "rename" },
  { title: "Gone from your vault", has: (l) => l.what === "gone" },
];

export function ImportList({
  lines,
  kind,
  ticked,
  onTicked,
  choices,
}: {
  lines: readonly ImportLine[];
  kind: ImportKind;
  ticked: ReadonlySet<string>;
  onTicked: (keys: ReadonlySet<string>) => void;
  /** To change what a new note becomes. */
  choices?: {
    of: Readonly<Record<string, NoteChoice>>;
    folders: readonly string[];
    onChange: (key: string, patch: NoteChoice) => void;
  };
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const left = new Set(lines);
  const groups = GROUPS.map(({ title, has }) => {
    const mine = lines.filter((l) => left.has(l) && has(l));
    for (const l of mine) left.delete(l);
    return { title, lines: mine };
  }).filter((g) => g.lines.length > 0);
  // Was DM only, would go to players, and isn't ticked by itself: only its own tick shows it.
  const waits = (l: ImportLine) => l.was !== undefined && gainsPlayers(l) && !l.ticked;
  // Ticking everything never decides a note that has to be looked at, or removes one.
  const plain = lines.filter((l) => l.canTick && !l.hold && l.what !== "gone" && !waits(l));
  const overwrites = lines.filter(isOverwrite);
  // Said once when it is the same for many notes.
  const guessed = kind === "sync" ? lines.filter((l) => l.typeGuessed) : [];
  const guessedTypes = [...new Set(guessed.map((l) => typeName(l.type)))].flatMap((type) => {
    const count = guessed.filter((l) => typeName(l.type) === type).length;
    return count > 3 ? [{ type, count }] : [];
  });
  const isSaid = (l: ImportLine) => guessedTypes.some(({ type }) => type === typeName(l.type));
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
      {overwrites.length > 0 && (
        <div className="space-y-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onTicked(new Set([...ticked, ...overwrites.map((l) => l.key)]))}
          >
            Tick all overwrites ({overwrites.length})
          </Button>
          <Hint>
            These were written or edited here. Your vault's text then replaces the text here. You
            can undo the sync.
          </Hint>
        </div>
      )}
      {guessedTypes.map(({ type, count }) => (
        <Hint key={type}>
          {notesCount(count)} don&apos;t say what kind of note they are, so they come in as {type}.
        </Hint>
      ))}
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
                      {typeName(l.type)}, {whoText(l)}
                    </span>
                  </span>
                </label>
                <div className="ml-6 space-y-1">
                  {lineReasons(isSaid(l) ? { ...l, typeGuessed: undefined } : l, kind).map((r) => (
                    <p key={r} className="break-words text-xs">
                      {r}
                    </p>
                  ))}
                  {l.text && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      aria-expanded={reading === l.key}
                      onClick={() => setReading(reading === l.key ? null : l.key)}
                    >
                      {l.text.now === undefined ? "Read the text" : "See what changes in the text"}
                      <span className="sr-only"> of {l.title || l.key}</span>
                    </Button>
                  )}
                  {l.text && reading === l.key && <TextChanges {...l.text} />}
                  {choices && canChoose(l) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      aria-expanded={open === l.key}
                      onClick={() => setOpen(open === l.key ? null : l.key)}
                    >
                      Change type, who sees it or folder
                      <span className="sr-only"> of {l.title || l.key}</span>
                    </Button>
                  )}
                  {choices && canChoose(l) && open === l.key && (
                    <div className="space-y-2 rounded border p-2">
                      <NoteChoices
                        line={l}
                        choice={choices.of[l.key] ?? {}}
                        folders={choices.folders}
                        isNew
                        onChange={(patch) => choices.onChange(l.key, patch)}
                      />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Group>
      ))}
    </div>
  );
}

/** What ticking a note does to its text. */
function TextChanges({ now, after, hiddenNow, hidden }: NonNullable<ImportLine["text"]>) {
  const lines = noteLineChanges(
    { text: after, hidden: hidden ?? [] },
    { text: now ?? "", hidden: hiddenNow ?? [] },
  );
  if (lines.then.length + lines.now.length === 0) {
    return <Hint>{now === undefined ? "It has no text." : "The text stays the same."}</Hint>;
  }
  return (
    <div className="space-y-2">
      <Lines title="Goes away" lines={withMarks(lines.now)} />
      <Lines
        title={now === undefined ? "The text" : "Comes in its place"}
        lines={withMarks(lines.then)}
      />
    </div>
  );
}

/** Each run of hidden text says so where it begins. */
const withMarks = (lines: readonly Piece[][]) =>
  lines.map((line, n) =>
    line.map((p, i) => {
      if (!p.hidden) return p.text;
      const before = i > 0 ? line[i - 1] : n > 0 ? lines[n - 1].at(-1) : undefined;
      return (
        <span key={i} className="bg-primary/10 text-muted-foreground">
          {!before?.hidden && (
            <span className="mr-1 rounded bg-primary/20 px-1 font-sans font-semibold text-primary">
              Hidden from players:
            </span>
          )}
          {p.text}
        </span>
      );
    }),
  );

/** A new note, unless nothing chosen here could bring it in. */
const canChoose = (l: ImportLine) =>
  l.what === "new" &&
  // What stops the build may stop only a note for players.
  (l.canTick || l.hold === "bad-folder" || l.hold === "name-taken" || l.hold === "wont-build");

export function ImportDone({
  result,
  unplaced,
  notTicked = [],
  forPlayers,
  undoLabel,
  busy,
  onPlace,
  onUndo,
}: {
  result: ImportResult;
  /** Of the new notes just brought in, those on no map. */
  unplaced: readonly EditorNote[];
  /** The titles of what was in the list and wasn't ticked. */
  notTicked?: readonly string[];
  /** What a Sync did to what players have, in the words of the list. */
  forPlayers?: string;
  undoLabel: string;
  busy: boolean;
  onPlace: () => void;
  onUndo: () => void;
}) {
  return (
    <Group title="Done">
      <p role="status">
        {resultText(result)}.
        {notTicked.length > 0 && ` ${notTicked.length} left out: ${some(notTicked)}.`}
        {forPlayers && ` ${forPlayers}`}
      </p>
      {result.skippedImages > 0 && (
        <Hint>
          {result.skippedImages === 1 ? "1 picture was" : `${result.skippedImages} pictures were`}{" "}
          left out: missing, not a PNG, JPEG or WebP, larger than 6 MB, or in a folder that isn't
          ticked.
        </Hint>
      )}
      {!!result.leftOut?.length && (
        <ul
          className="max-h-40 list-disc overflow-y-auto pl-4 text-xs"
          aria-label="Pictures left out"
        >
          {result.leftOut.map((p, i) => (
            <li key={i} className="break-words">
              {leftOutText(p)}
            </li>
          ))}
        </ul>
      )}
      {result.stale.length > 0 && (
        <p className="text-xs">
          Set who sees these again for each campaign. Until then no player sees them:{" "}
          {result.stale.map((n) => n.title).join(", ")}.
        </p>
      )}
      {unplaced.length > 0 && (
        <div className="space-y-2">
          <p>{notesCount(unplaced.length)} on no map yet.</p>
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
