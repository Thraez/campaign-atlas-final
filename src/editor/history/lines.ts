/** What differs in one file between an earlier version and now, as lines of text. */
import type { Span } from "@/atlas/content/dmMarkup";
import { parseSourceText, readSourcePath, sourceText } from "@/atlas/content/v2SourceSet";
import type { VersionFile } from "./api";
import type { Now } from "./restore";

const linesOf = (t: string) => t.replace(/\r\n/g, "\n").split("\n");

/** Those of `a` that `b` doesn't have, in order. `keyOf`: what makes two lines the same. */
function only<T>(a: readonly T[], b: readonly T[], keyOf: (line: T) => string): T[] {
  const left = new Map<string, number>();
  for (const l of b) left.set(keyOf(l), (left.get(keyOf(l)) ?? 0) + 1);
  return a.filter((l) => {
    const n = left.get(keyOf(l)) ?? 0;
    if (n > 0) left.set(keyOf(l), n - 1);
    return n === 0;
  });
}

/** The lines only one of two texts has, in order. */
export function lineChanges(then: string, now: string): { then: string[]; now: string[] } {
  const differ = (a: string, b: string) =>
    only(linesOf(a), linesOf(b), (l) => l).filter((l) => l.trim() !== "");
  return { then: differ(then, now), now: differ(now, then) };
}

/** A piece of a line, and whether players don't get it. */
export interface Piece {
  text: string;
  hidden: boolean;
}

/** The lines of a note's text, cut where a hidden part begins or ends. */
function piecesOf(text: string, hidden: readonly Span[]): Piece[][] {
  let at = 0;
  return text.split("\n").map((line) => {
    const [start, end] = [at, at + line.length];
    at = end + 1;
    const cuts = hidden.flatMap((s) => [s.start, s.end]).filter((c) => c > start && c < end);
    const edges = [...new Set([start, ...cuts, end])].sort((a, b) => a - b);
    return edges.slice(1).map((to, i) => ({
      text: text.slice(edges[i], to).replace(/\r$/, ""),
      hidden: hidden.some((s) => s.start <= edges[i] && s.end >= to),
    }));
  });
}

/** As `lineChanges`, for a note's text: a line that is only hidden or shown now differs too. */
export function noteLineChanges(
  then: { text: string; hidden: readonly Span[] },
  now: { text: string; hidden: readonly Span[] },
): { then: Piece[][]; now: Piece[][] } {
  const [a, b] = [piecesOf(then.text, then.hidden), piecesOf(now.text, now.hidden)];
  const key = (line: Piece[]) => JSON.stringify(line.map((p) => [p.text, p.hidden]));
  const written = (line: Piece[]) => line.some((p) => p.text.trim() !== "");
  return { then: only(a, b, key).filter(written), now: only(b, a, key).filter(written) };
}

/** `noteNow`: the note's text now; not used for the atlas's own files. */
export function changesIn(file: VersionFile, set: Now["set"], noteNow: string) {
  const at = readSourcePath(file.path);
  const then = file.text ?? "";
  if (!at) return lineChanges(then, noteNow);
  // Both written the same way, so only what differs shows.
  const write = (v: Parameters<typeof sourceText>[1] | null | undefined) =>
    v ? sourceText(file.path, v, null) : null;
  const now =
    at.kind === "atlas"
      ? set.atlas
      : at.kind === "world"
        ? set.worlds.get(at.id)
        : set.campaigns.get(at.id);
  return lineChanges(write(parseSourceText(file.path, then)) ?? then, write(now) ?? "");
}
