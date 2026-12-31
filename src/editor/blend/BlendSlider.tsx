import { useEffect, useRef, useState } from "react";
import { Field } from "../panels/fields";

/** The keys that move a slider. */
const MOVES = /^(Arrow|Page|Home$|End$)/;
/** Presses closer together than this are one move, as a drag is. */
const PRESSES_MS = 800;

/**
 * A slider that tells where it is while it moves, and saves once, when it is let go: after a
 * drag at once, by the keyboard after a pause, or with any other key, on leaving it or when it
 * goes off the page.
 */
export function BlendSlider({
  label,
  value,
  max,
  step,
  say = (v) => `${Math.round(v * 100)}%`,
  onMove,
  onCommit,
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  /** The value in words. */
  say?: (v: number) => string;
  /** null: it is let go. */
  onMove: (v: number | null) => void;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const now = draft ?? value;
  const moving = draft !== null;
  // Where it is on its way. Two ends can come before the next render: only the first one counts.
  const at = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const byKey = useRef(false);
  const letGo = () => {
    clearTimeout(timer.current);
    byKey.current = false;
    const v = at.current;
    if (v === null) return;
    at.current = null;
    if (v !== value) onCommit(v);
    setDraft(null);
  };
  // The browser sends `change` and the key goes up at every press.
  const ended = () => {
    if (!byKey.current) return letGo();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => end.current(), PRESSES_MS);
  };
  // The pause ends in a later render than the one it began in.
  const end = useRef(letGo);
  useEffect(() => {
    end.current = letGo;
  });
  // Taken off the page in that pause, as by zooming into another map. It saves what it was made for.
  useEffect(
    () => () => {
      if (byKey.current) end.current();
      clearTimeout(timer.current);
    },
    [],
  );
  // Taken off the page while it is dragged: nothing was saved, so the preview goes back too.
  const latest = useRef(onMove);
  useEffect(() => {
    latest.current = onMove;
  });
  useEffect(() => (moving ? () => latest.current(null) : undefined), [moving]);
  return (
    <Field label={`${label}: ${say(now)}`}>
      {(id) => (
        <input
          id={id}
          type="range"
          min={0}
          max={max}
          step={step}
          value={now}
          onChange={(e) => {
            const v = Number(e.target.value);
            at.current = v;
            setDraft(v);
            onMove(v);
          }}
          // Let go where it was, the browser sends no `change`.
          onPointerDown={letGo}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          onKeyDown={(e) => {
            // Any other key may do something with it, such as Ctrl+Z: it is saved first.
            if (MOVES.test(e.key)) byKey.current = true;
            else letGo();
          }}
          onKeyUp={ended}
          onBlur={letGo}
          ref={(el) => {
            // React's onChange is the browser's `input`; `change` comes once, at the end.
            if (el) el.onchange = ended;
          }}
          className="w-full accent-primary"
        />
      )}
    </Field>
  );
}
