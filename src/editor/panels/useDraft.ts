import { useEffect, useRef, useState } from "react";
import { useSaysTyping } from "./typing";

/**
 * What is typed in a field, reported once: with `commit`, or when the field is
 * taken off the page while it is typed in, as when the wheel goes to another
 * map (there is no blur then). `type(null)` drops it.
 */
export function useDraft(value: string, onCommit: (v: string) => unknown) {
  const [draft, setDraft] = useState<string | null>(null);
  // What `draft` is, at once: leaving the field can take it off the page too.
  const typed = useRef<string | null>(null);
  useSaysTyping(draft !== null && draft !== value);
  const type = (v: string | null) => {
    typed.current = v;
    setDraft(v);
  };
  const commit = () => {
    const v = typed.current;
    type(null);
    if (v !== null && v !== value) onCommit(v);
  };
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => () => latest.current(), []);
  return { text: draft ?? value, type, commit };
}
