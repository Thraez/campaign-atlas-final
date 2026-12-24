/** What differs in one file between an earlier version and now, as lines of text. */
import { parseSourceText, readSourcePath, sourceText } from "@/atlas/content/v2SourceSet";
import type { VersionFile } from "./api";
import type { Now } from "./restore";

/** The lines only one of two texts has, in order. */
export function lineChanges(then: string, now: string): { then: string[]; now: string[] } {
  const lines = (t: string) => t.replace(/\r\n/g, "\n").split("\n");
  const only = (a: string[], b: string[]) => {
    const left = new Map<string, number>();
    for (const l of b) left.set(l, (left.get(l) ?? 0) + 1);
    return a.filter((l) => {
      const n = left.get(l) ?? 0;
      if (n > 0) left.set(l, n - 1);
      return n === 0 && l.trim() !== "";
    });
  };
  return { then: only(lines(then), lines(now)), now: only(lines(now), lines(then)) };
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
