import { useEffect, useRef, useState } from "react";
import { Field } from "../panels/fields";

/** A slider that tells where it is while it moves, and saves once, when it is let go. */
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
  const letGo = () => {
    const v = at.current;
    if (v === null) return;
    at.current = null;
    if (v !== value) onCommit(v);
    setDraft(null);
  };
  // Taken off the page while it moves: nothing was saved, so the preview goes back too.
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
          onPointerUp={letGo}
          onPointerCancel={letGo}
          onKeyUp={letGo}
          onBlur={letGo}
          ref={(el) => {
            // React's onChange is the browser's `input`; `change` comes once, at the end.
            if (el) el.onchange = letGo;
          }}
          className="w-full accent-primary"
        />
      )}
    </Field>
  );
}
