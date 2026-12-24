/** Says that a picture is very big, before it is kept (`model/bigPicture.ts`). */
import type { ReactNode } from "react";

export function BigPicture({
  words,
  children,
}: {
  words: readonly string[];
  children?: ReactNode;
}) {
  const [first, ...rest] = words;
  if (!first) return null;
  return (
    <div
      role="alert"
      className="space-y-1 rounded border border-destructive/60 bg-destructive/15 p-2 text-xs"
    >
      <p className="break-words font-semibold">{first}</p>
      {rest.map((w) => (
        <p key={w}>{w}</p>
      ))}
      {children}
    </div>
  );
}
