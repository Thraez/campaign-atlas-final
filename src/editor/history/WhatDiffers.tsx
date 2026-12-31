/** What differs from now in one file, in words and as lines, and its old text to copy. */
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { readSourcePath } from "@/atlas/content/v2SourceSet";
import { Fold, Hint, Problem } from "../panels/fields";
import type { EditorState, EditorStore } from "../store";
import type { VersionFile } from "./api";
import { differsInWords } from "./differs";
import { changesIn } from "./lines";
import type { Version } from "./restore";
import { refuse, say } from "../shell/say";

const MOST_LINES = 40;

export function WhatDiffers({
  store,
  state,
  then,
  file,
}: {
  store: EditorStore;
  state: Extract<EditorState, { status: "ready" }>;
  then: Version;
  file: VersionFile;
}) {
  const isNote = !readSourcePath(file.path);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!isNote || !file.there) return;
    let live = true;
    void store.openNote(file.path).then((p) => live && setProblem(p));
    return () => {
      live = false;
    };
  }, [store, isNote, file]);

  const now = isNote && file.there ? state.texts.get(file.path) : "";
  const { set, notes } = state;
  const lines = useMemo(
    () => (typeof now === "string" ? changesIn(file, set, now) : null),
    [file, set, now],
  );
  const words = useMemo(() => differsInWords(file, then, { set, notes }), [file, then, set, notes]);
  if (problem) return <Problem>{problem}</Problem>;
  if (!lines) return <Hint>Reading it.</Hint>;
  const { text } = file;
  const raw = (
    <>
      <Lines title="Only then" lines={lines.then} />
      <Lines title="Only now" lines={lines.now} />
    </>
  );
  return (
    <div className="space-y-2">
      {words.length > 0 ? (
        <>
          <ul className="list-disc space-y-1 break-words pl-4 text-xs">
            {words.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
          <Fold title="In the file itself">{raw}</Fold>
        </>
      ) : (
        raw
      )}
      {text !== null && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => say("The old text is copied."),
              () => refuse("The text couldn't be copied. Select it here instead."),
            )
          }
        >
          Copy the whole old text
        </Button>
      )}
    </div>
  );
}

export function Lines({ title, lines }: { title: string; lines: readonly ReactNode[] }) {
  if (lines.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-semibold">{title}</p>
      <pre
        tabIndex={0}
        aria-label={title}
        className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs"
      >
        {lines.slice(0, MOST_LINES).map((line, i) => (
          <Fragment key={i}>
            {i > 0 && "\n"}
            {line}
          </Fragment>
        ))}
      </pre>
      {lines.length > MOST_LINES && <Hint>And {lines.length - MOST_LINES} more lines.</Hint>}
    </div>
  );
}
