/** What a conflict on disk is about, by name. */
import { readSourcePath, type SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { listWords } from "../history/words";

const FEW = 3;

export function whatChanged(
  paths: readonly string[],
  set: SourceSet,
  notes: readonly EditorNote[],
): string {
  const names = paths.map((path) => {
    const at = readSourcePath(path);
    if (!at) return notes.find((n) => n.path === path)?.title ?? path;
    if (at.kind === "atlas") return "the ocean";
    return at.kind === "world"
      ? `the maps of ${set.worlds.get(at.id)?.world.name ?? at.id}`
      : `what ${set.campaigns.get(at.id)?.name ?? at.id} sees`;
  });
  const shown = names.length > FEW ? [...names.slice(0, FEW - 1), `${names.length - FEW + 1} more`] : names; // prettier-ignore
  const said = listWords(shown);
  return `${said.charAt(0).toUpperCase()}${said.slice(1)} changed`;
}
